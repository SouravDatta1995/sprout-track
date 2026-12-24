import { NextRequest, NextResponse } from 'next/server';
import { NotificationEventType } from '@prisma/client';
import prisma from '../../db';
import { withAuthContext, AuthResult } from '../../utils/auth';
import { signActionToken } from '@/src/lib/notifications/actionToken';
import { getNotificationConfig, isNotificationsEnabled } from '@/src/lib/notifications/config';
import {
  sendNtfyWithLogging,
  type NtfyNotificationPayload,
} from '@/src/lib/notifications/ntfyPush';
import { canonicalOwnerKey } from '@/src/lib/notifications/preferenceOwner';
import { sendNotificationWithLogging } from '@/src/lib/notifications/push';
import { renderUnicodeBar } from '@/src/lib/reminders/status';

function doesCallerOwnTarget(
  target: { familyId: string; accountId: string | null; caretakerId: string | null },
  authContext: AuthResult,
): boolean {
  if (!authContext.familyId || target.familyId !== authContext.familyId) {
    return false;
  }
  if (authContext.accountId && target.accountId === authContext.accountId) {
    return true;
  }
  if (authContext.caretakerId && target.caretakerId === authContext.caretakerId) {
    return true;
  }
  return false;
}

/**
 * POST /api/notifications/test
 * Sends a realistic 75% approaching sample reminder notification immediately
 * to an owned PushSubscription or NtfyEndpoint.
 */
async function handlePost(req: NextRequest, authContext: AuthResult) {
  try {
    const { familyId, accountId, caretakerId } = authContext;

    if (!familyId) {
      return NextResponse.json(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 },
      );
    }

    const ownerKey = canonicalOwnerKey({
      accountId: accountId ?? null,
      caretakerId: caretakerId ?? null,
      familyId,
    });

    if (!ownerKey) {
      return NextResponse.json(
        { success: false, error: 'User is not associated with an account or caretaker.' },
        { status: 403 },
      );
    }

    let body: Record<string, unknown> | null = null;
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = null;
    }

    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body' },
        { status: 400 },
      );
    }

    const channel = body.channel;
    const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
    const requestedBabyId =
      typeof body.babyId === 'string' && body.babyId.trim() ? body.babyId.trim() : undefined;

    if ((channel !== 'web' && channel !== 'ntfy') || !targetId) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid request: channel must be 'web' or 'ntfy' and targetId is required",
        },
        { status: 400 },
      );
    }

    let ntfyEndpoint: Awaited<ReturnType<typeof prisma.ntfyEndpoint.findUnique>> = null;
    let subscription: Awaited<ReturnType<typeof prisma.pushSubscription.findUnique>> = null;

    if (channel === 'ntfy') {
      ntfyEndpoint = await prisma.ntfyEndpoint.findUnique({
        where: { id: targetId },
      });

      if (!ntfyEndpoint) {
        return NextResponse.json(
          { success: false, error: 'ntfy endpoint not found' },
          { status: 404 },
        );
      }

      if (!doesCallerOwnTarget(ntfyEndpoint, authContext)) {
        return NextResponse.json(
          { success: false, error: 'Access denied' },
          { status: 403 },
        );
      }
    } else {
      subscription = await prisma.pushSubscription.findUnique({
        where: { id: targetId },
      });

      if (!subscription) {
        return NextResponse.json(
          { success: false, error: 'Subscription not found' },
          { status: 404 },
        );
      }

      if (!doesCallerOwnTarget(subscription, authContext)) {
        return NextResponse.json(
          { success: false, error: 'Access denied' },
          { status: 403 },
        );
      }

      if (!(await isNotificationsEnabled())) {
        return NextResponse.json(
          { success: false, error: 'Push notifications are disabled' },
          { status: 503 },
        );
      }
    }

    let baby: {
      id: string;
      familyId: string | null;
      firstName: string;
      deletedAt: Date | null;
      family: { slug: string } | null;
    } | null = null;

    if (requestedBabyId) {
      baby = await prisma.baby.findUnique({
        where: { id: requestedBabyId },
        select: {
          id: true,
          familyId: true,
          firstName: true,
          deletedAt: true,
          family: { select: { slug: true } },
        },
      });

      if (!baby || baby.deletedAt) {
        return NextResponse.json(
          { success: false, error: 'Baby not found' },
          { status: 404 },
        );
      }

      if (baby.familyId !== familyId) {
        return NextResponse.json(
          { success: false, error: 'Access denied' },
          { status: 403 },
        );
      }
    } else {
      baby = await prisma.baby.findFirst({
        where: { familyId, deletedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          familyId: true,
          firstName: true,
          deletedAt: true,
          family: { select: { slug: true } },
        },
      });
    }

    const targetBabyId = baby?.id ?? 'test';
    const babyName = baby?.firstName ?? 'Baby';
    const familySlug = baby?.family?.slug ?? authContext.familySlug ?? null;
    const openUrl = familySlug
      ? `/${encodeURIComponent(familySlug)}/log-entry?babyId=${encodeURIComponent(targetBabyId)}&open=feed`
      : '/';

    const config = await getNotificationConfig();
    const publicBaseUrl =
      (
        config?.publicBaseUrl ||
        process.env.NEXT_PUBLIC_APP_URL ||
        process.env.APP_URL ||
        ''
      )
        .trim()
        .replace(/\/+$/, '') || null;

    const cardToken = signActionToken({
      action: 'card',
      label: 'Feed',
      kind: 'feed',
      elapsedMinutes: 135,
      targetMinutes: 180,
      progress: 0.75,
      state: 'approaching',
      subtitle: `${babyName} · 45m left (Test)`,
    });
    const cardPath = `/api/notifications/card/${encodeURIComponent(cardToken)}`;

    let snoozeUrl: string | null = null;
    if (baby) {
      const snoozeToken = signActionToken({
        action: 'snooze',
        familyId,
        babyId: baby.id,
        targetKey: 'feed',
        ownerKey,
        accountId: accountId ?? null,
        caretakerId: caretakerId ?? null,
        minutes: 15,
      });
      snoozeUrl = `/api/notifications/action/snooze?token=${encodeURIComponent(snoozeToken)}`;
    }

    const bar = renderUnicodeBar(0.75);
    const headline = `${babyName} · Feed in 45m`;
    const messageBody =
      channel === 'web' ? `${headline}\n${bar}` : `**${headline}**\n${bar}`;

    const actions: Array<{ action: string; title: string }> = [
      { action: 'log', title: 'Log now' },
      ...(snoozeUrl ? [{ action: 'snooze', title: 'Snooze 15m' }] : []),
    ];

    const payload: NtfyNotificationPayload = {
      title: `Test Reminder — ${babyName} Feed approaching`,
      body: messageBody,
      icon: '/sprout-128.png',
      badge: '/sprout-128.png',
      image: cardPath,
      tag: `test-reminder-${targetBabyId}`,
      renotify: true,
      timestamp: Date.now(),
      actions,
      data: {
        eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        babyId: targetBabyId,
        activityType: 'feed',
        url: openUrl,
        ...(familySlug ? { familySlug } : {}),
      },
      reminder: {
        kind: 'feed',
        targetKey: 'feed',
        progress: 0.75,
        state: 'approaching',
        elapsedMinutes: 135,
        targetMinutes: 180,
        remainingMinutes: 45,
        label: 'Feed',
        openUrl,
        ...(snoozeUrl ? { snoozeUrl } : {}),
      },
    };

    if (channel === 'ntfy') {
      const endpoint = ntfyEndpoint!;
      const result = await sendNtfyWithLogging(
        {
          id: endpoint.id,
          serverUrl: endpoint.serverUrl,
          topic: endpoint.topic,
          authToken: endpoint.authToken,
          includeImage: endpoint.includeImage,
        },
        payload,
        NotificationEventType.FEED_TIMER_EXPIRED,
        'feed',
        targetBabyId,
        { publicBaseUrl },
      );

      return NextResponse.json({
        success: result.success,
        ...(result.error !== undefined ? { error: result.error } : {}),
        ...(result.httpStatus !== undefined ? { httpStatus: result.httpStatus } : {}),
      });
    }

    const webSubscription = subscription!;
    const result = await sendNotificationWithLogging(
      webSubscription.id,
      {
        endpoint: webSubscription.endpoint,
        p256dh: webSubscription.p256dh,
        auth: webSubscription.auth,
      },
      payload,
      NotificationEventType.FEED_TIMER_EXPIRED,
      'feed',
      targetBabyId,
    );

    return NextResponse.json({
      success: result.success,
      ...(result.error !== undefined ? { error: result.error } : {}),
      ...(result.httpStatus !== undefined ? { httpStatus: result.httpStatus } : {}),
    });
  } catch (error: unknown) {
    console.error('Error sending test notification:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to send test notification',
      },
      { status: 500 },
    );
  }
}

export const POST = withAuthContext(handlePost);
