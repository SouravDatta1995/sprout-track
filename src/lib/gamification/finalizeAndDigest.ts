import { NotificationEventType } from '@prisma/client';
import prisma from '@/app/api/db';
import { getNotificationConfig } from '@/src/lib/notifications/config';
import { sendToDeviceTokens } from '@/src/lib/notifications/nativePush';
import { sendNtfyWithLogging } from '@/src/lib/notifications/ntfyPush';
import { sendNotificationWithLogging } from '@/src/lib/notifications/push';
import { hydrateConfig } from './constants';
import { getWeekBounds, shiftDateKey } from './engine';
import { ensureStarterBadgesSeeded, finalizeWeekSnapshot } from './query';
import type { WeeklyGamificationSummary } from './types';

function formatDigestMessage(summary: WeeklyGamificationSummary): { title: string; body: string } {
  const parts: string[] = [];
  if (summary.teamStats.status === 'paused') {
    parts.push('Week paused — ready for a fresh start.');
  } else {
    if (summary.teamStats.teamOnTimeRate !== null) {
      parts.push(`Team hit ${summary.teamStats.teamOnTimeRate}% on-time`);
    }
    parts.push(`${summary.teamStats.totalTeamXp}/${summary.teamStats.effectiveTeamXpGoal} XP`);
    if (summary.teamStats.trophyUnlocked) {
      parts.push('Team trophy unlocked');
    }
  }

  const leaders = summary.leaderboard
    .filter((s) => summary.leaderCaretakerIds.includes(s.caretakerId))
    .map((s) => `${s.name} (${s.totalWithBadges} XP)`);
  if (leaders.length > 0) {
    parts.push(`Led by ${leaders.join(' & ')}`);
  }

  const earnedBadges = summary.badges.filter((b) => b.earned);
  if (earnedBadges.length > 0) {
    const names = earnedBadges.slice(0, 3).map((b) => b.name).join(', ');
    parts.push(`Badges: ${names}${earnedBadges.length > 3 ? ` +${earnedBadges.length - 3}` : ''}`);
  }

  return {
    title: `Care Team Recap (${summary.weekStartKey.slice(5)}–${summary.weekEndKey.slice(5)})`,
    body: parts.join(' · '),
  };
}

/**
 * Idempotently finalize the previous closed week for every family with gamification enabled.
 * Safe to run even when push/ntfy channels are disabled.
 */
export async function finalizeClosedWeeksForAllFamilies(now: Date = new Date()): Promise<number> {
  const configs = await prisma.gamificationConfig.findMany({
    where: { enabled: true },
  });

  let finalizedCount = 0;
  for (const raw of configs) {
    try {
      const config = hydrateConfig(raw);
      if (!config.badgesSeeded) {
        await ensureStarterBadgesSeeded(raw.familyId);
      }
      const currentBounds = getWeekBounds({
        referenceDate: now,
        weekStartsOn: config.weekStartsOn,
        timeZone: config.timeZone,
      });
      const prevStartKey = shiftDateKey(currentBounds.weekStartKey, -7);
      const existing = await prisma.gamificationWeekAward.findUnique({
        where: { familyId_weekStartKey: { familyId: raw.familyId, weekStartKey: prevStartKey } },
        select: { id: true },
      });
      if (!existing) {
        const res = await finalizeWeekSnapshot(raw.familyId, prevStartKey, config, now);
        if (res) finalizedCount += 1;
      }
    } catch (error) {
      console.error(`[gamification] Failed to finalize week for family ${raw.familyId}:`, error);
    }
  }
  return finalizedCount;
}

/**
 * Send one calm WEEKLY_CARE_RECAP digest per unsent closed week snapshot.
 * Anchors NotificationPreference/NotificationLog lookups to the family's oldest active baby
 * so existing non-nullable babyId constraints require zero schema breakage, and deep-links
 * to `/${slug}/log-entry` to preserve the native-shell NOTIFICATION_ROUTES contract.
 */
export async function sendPendingWeeklyDigests(): Promise<number> {
  const pending = await prisma.gamificationWeekAward.findMany({
    where: { digestSentAt: null },
    take: 25,
    orderBy: { finalizedAt: 'asc' },
  });
  if (pending.length === 0) return 0;

  const notifConfig = await getNotificationConfig();
  const webPushAvailable = Boolean(notifConfig?.enabled && notifConfig.vapidPublicKey);

  let sentTotal = 0;

  for (const award of pending) {
    try {
      const rawCfg = await prisma.gamificationConfig.findUnique({
        where: { familyId: award.familyId },
      });
      if (!rawCfg || !rawCfg.enabled || !rawCfg.weeklyDigestEnabled) {
        await prisma.gamificationWeekAward.update({
          where: { id: award.id },
          data: { digestSentAt: new Date() },
        });
        continue;
      }

      const [family, anchorBaby, optedOutPrefs, subs, ntfyEndpoints, deviceTokens] = await Promise.all([
        prisma.family.findUnique({
          where: { id: award.familyId },
          select: { slug: true },
        }),
        prisma.baby.findFirst({
          where: { familyId: award.familyId, deletedAt: null, inactive: false },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        }),
        prisma.notificationPreference.findMany({
          where: {
            familyId: award.familyId,
            eventType: NotificationEventType.WEEKLY_CARE_RECAP,
            enabled: false,
          },
          select: { caretakerId: true, accountId: true },
        }),
        webPushAvailable
          ? prisma.pushSubscription.findMany({
              where: { familyId: award.familyId, active: true },
              select: { id: true, endpoint: true, p256dh: true, auth: true, caretakerId: true, accountId: true },
            })
          : Promise.resolve([]),
        prisma.ntfyEndpoint.findMany({
          where: { familyId: award.familyId, enabled: true },
          select: {
            id: true,
            serverUrl: true,
            topic: true,
            authToken: true,
            includeImage: true,
            caretakerId: true,
            accountId: true,
          },
        }),
        prisma.deviceToken.findMany({
          where: { familyId: award.familyId },
          select: { caretakerId: true, accountId: true },
        }),
      ]);

      if (!family || !anchorBaby) {
        await prisma.gamificationWeekAward.update({
          where: { id: award.id },
          data: { digestSentAt: new Date() },
        });
        continue;
      }

      const isOptedOut = (caretakerId?: string | null, accountId?: string | null) =>
        optedOutPrefs.some(
          (p) =>
            (caretakerId && p.caretakerId === caretakerId) ||
            (accountId && p.accountId === accountId),
        );

      const summary = JSON.parse(award.summaryJson) as WeeklyGamificationSummary;
      const { title, body } = formatDigestMessage(summary);
      const url = `/${encodeURIComponent(family.slug)}/log-entry`;

      const payload = {
        title,
        body,
        tag: `weekly-recap-${award.weekStartKey}`,
        data: {
          eventType: NotificationEventType.WEEKLY_CARE_RECAP,
          babyId: anchorBaby.id,
          familySlug: family.slug,
          route: 'log-entry',
          url,
        },
      };

      for (const sub of subs) {
        if (isOptedOut(sub.caretakerId, sub.accountId)) continue;
        await sendNotificationWithLogging(
          sub.id,
          { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
          payload,
          NotificationEventType.WEEKLY_CARE_RECAP,
          null,
          anchorBaby.id,
        );
        sentTotal += 1;
      }

      for (const ep of ntfyEndpoints) {
        if (isOptedOut(ep.caretakerId, ep.accountId)) continue;
        await sendNtfyWithLogging(
          {
            id: ep.id,
            serverUrl: ep.serverUrl,
            topic: ep.topic,
            authToken: ep.authToken,
            includeImage: ep.includeImage,
          },
          payload,
          NotificationEventType.WEEKLY_CARE_RECAP,
          null,
          anchorBaby.id,
          { publicBaseUrl: notifConfig?.publicBaseUrl ?? null },
        );
        sentTotal += 1;
      }

      const seenNativeOwners = new Set<string>();
      for (const dt of deviceTokens) {
        if (isOptedOut(dt.caretakerId, dt.accountId)) continue;
        const ownerKey = `${dt.accountId ?? ''}::${dt.caretakerId ?? ''}`;
        if (seenNativeOwners.has(ownerKey)) continue;
        seenNativeOwners.add(ownerKey);
        sentTotal += await sendToDeviceTokens(
          { familyId: award.familyId, caretakerId: dt.caretakerId, accountId: dt.accountId },
          payload,
        );
      }

      await prisma.gamificationWeekAward.update({
        where: { id: award.id },
        data: { digestSentAt: new Date() },
      });
    } catch (error) {
      console.error(`[gamification] Failed to dispatch digest for award ${award.id}:`, error);
    }
  }

  return sentTotal;
}
