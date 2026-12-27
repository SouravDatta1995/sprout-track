import { NotificationEventType } from '@prisma/client';
import prisma from '@/app/api/db';
import { getNotificationConfig, isNotificationsEnabled } from './config';
import { canonicalOwnerKey, resolvePreferenceOwner } from './preferenceOwner';
import { dispatchTimerPush } from './timerDispatch';

function formatGoalLabel(goalSeconds: number | null): string {
  if (!goalSeconds || goalSeconds <= 0) return '';
  const mins = Math.round(goalSeconds / 60);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${Math.max(1, mins)}m`;
}

function buildGoalMessage(kind: string, label: string | null, goalSeconds: number | null, babyName: string): { title: string; body: string } {
  const durationText = formatGoalLabel(goalSeconds);
  if (kind === 'WAKE_WINDOW') {
    return {
      title: `${babyName} · Wake window ending`,
      body: durationText
        ? `Wake window (${durationText}) reached — time to wind down for sleep.`
        : 'Wake window reached — time to wind down for sleep.',
    };
  }
  const name = label || kind.replace(/_/g, ' ').toLowerCase();
  return {
    title: `${babyName} · Timer complete`,
    body: durationText
      ? `${name} goal reached (${durationText}).`
      : `${name} timer goal reached.`,
  };
}

/**
 * Checks running ActiveTimer countdowns (`targetEndAt <= now`) and dispatches
 * opt-in TIMER_GOAL_REACHED notifications using ReminderNotificationState
 * (`timer:<id>:<goalVersion>`) for idempotency and rollback on transient failure.
 */
export async function checkGoalTimers(now: Date = new Date()): Promise<number> {
  if (!prisma.activeTimer?.findMany) return 0;
  const dueTimers = await prisma.activeTimer.findMany({
    where: {
      isPaused: false,
      targetEndAt: { lte: now },
    },
    include: {
      baby: {
        select: {
          id: true,
          firstName: true,
          family: { select: { slug: true } },
        },
      },
    },
  });

  if (dueTimers.length === 0) return 0;

  const babyIds = Array.from(new Set(dueTimers.map((t) => t.babyId)));
  const [webPushEnabled, config, preferences] = await Promise.all([
    isNotificationsEnabled(),
    getNotificationConfig().catch(() => null),
    prisma.notificationPreference.findMany({
      where: {
        eventType: NotificationEventType.TIMER_GOAL_REACHED,
        enabled: true,
        babyId: { in: babyIds },
      },
      include: {
        subscription: {
          select: {
            id: true,
            endpoint: true,
            p256dh: true,
            auth: true,
            accountId: true,
            caretakerId: true,
            familyId: true,
          },
        },
        ntfyEndpoint: {
          select: {
            id: true,
            serverUrl: true,
            topic: true,
            authToken: true,
            includeImage: true,
            enabled: true,
            accountId: true,
            caretakerId: true,
            familyId: true,
          },
        },
        baby: {
          select: {
            id: true,
            firstName: true,
            familyId: true,
            family: { select: { slug: true } },
          },
        },
      },
    }),
  ]);

  if (preferences.length === 0) return 0;

  const publicBaseUrl = (
    config?.publicBaseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ''
  ).replace(/\/$/, '');

  let sentCount = 0;

  for (const timer of dueTimers) {
    const babyPrefs = preferences.filter((p) => p.babyId === timer.babyId);
    if (babyPrefs.length === 0) continue;

    const targetKey = `timer:${timer.id}:${timer.goalVersion}`;
    const prefIds = babyPrefs.map((p) => p.id);

    const [existingStates, activeSnoozes] = await Promise.all([
      prisma.reminderNotificationState.findMany({
        where: { preferenceId: { in: prefIds }, targetKey },
      }),
      prisma.reminderSnooze.findMany({
        where: {
          babyId: timer.babyId,
          targetKey,
          snoozedUntil: { gt: now },
        },
        select: { ownerKey: true },
      }),
    ]);

    const sentPrefIds = new Set(
      existingStates.filter((s) => s.lastNotifiedAt !== null).map((s) => s.preferenceId)
    );
    const snoozedOwners = new Set(activeSnoozes.map((s) => s.ownerKey));
    const nativeSent = new Set<string>();
    const familySlug = timer.baby?.family?.slug || '';
    const deepLinkPath = familySlug
      ? `/${familySlug}/log-entry?babyId=${encodeURIComponent(timer.babyId)}&open=timers`
      : '/log-entry?open=timers';
    const url = publicBaseUrl ? `${publicBaseUrl}${deepLinkPath}` : deepLinkPath;
    const message = buildGoalMessage(
      timer.kind,
      timer.label,
      timer.goalSeconds,
      timer.baby?.firstName || 'Baby'
    );

    for (const pref of babyPrefs) {
      if (sentPrefIds.has(pref.id)) continue;

      const owner = resolvePreferenceOwner(pref);
      const ownerKey = canonicalOwnerKey(owner);
      const ntfyEndpoint = pref.ntfyEndpoint ?? null;
      const hasNtfy = Boolean(ntfyEndpoint);

      if (hasNtfy && !ntfyEndpoint!.enabled) continue;
      if (ownerKey && snoozedOwners.has(ownerKey)) continue;
      if (!hasNtfy && !(pref.subscription && webPushEnabled) && !owner.accountId && !owner.caretakerId) {
        continue;
      }

      await prisma.reminderNotificationState.upsert({
        where: {
          preferenceId_targetKey: {
            preferenceId: pref.id,
            targetKey,
          },
        },
        create: {
          preferenceId: pref.id,
          targetKey,
          lastNotifiedAt: now,
          lastMilestone: 'due',
        },
        update: {
          lastNotifiedAt: now,
          lastMilestone: 'due',
        },
      });

      try {
        const result = await dispatchTimerPush({
          subscription: pref.subscription,
          ntfyEndpoint: ntfyEndpoint
            ? {
                id: ntfyEndpoint.id,
                serverUrl: ntfyEndpoint.serverUrl,
                topic: ntfyEndpoint.topic,
                authToken: ntfyEndpoint.authToken,
                includeImage: ntfyEndpoint.includeImage,
              }
            : null,
          webPushEnabled,
          publicBaseUrl,
          payload: {
            title: message.title,
            body: message.body,
            url,
            tag: targetKey,
            icon: '/sprout-192.png',
            badge: '/sprout-128.png',
            data: {
              type: 'timer-goal',
              eventType: NotificationEventType.TIMER_GOAL_REACHED,
              babyId: timer.babyId,
              timerId: timer.id,
              url,
            },
          } as any,
          eventType: NotificationEventType.TIMER_GOAL_REACHED,
          activityType: timer.kind.toLowerCase(),
          babyId: timer.babyId,
          familyId: timer.familyId || pref.baby?.familyId || '',
          owner,
          nativeSent,
        });

        if (hasNtfy) {
          if (result?.delivered) {
            sentCount++;
          } else if (result?.retryableFailure) {
            await prisma.reminderNotificationState.deleteMany({
              where: { preferenceId: pref.id, targetKey },
            });
          }
        } else {
          sentCount++;
        }
      } catch {
        await prisma.reminderNotificationState.deleteMany({
          where: { preferenceId: pref.id, targetKey },
        });
      }
    }
  }

  return sentCount;
}
