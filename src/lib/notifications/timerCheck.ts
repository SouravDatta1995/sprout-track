import prisma from '../../../app/api/db';
import { NotificationEventType } from '@prisma/client';
import { NotificationPayload } from './push';
import { dispatchTimerPush } from './timerDispatch';
import { t, formatTimeElapsed, DEFAULT_LANGUAGE } from './i18n';
import {
  getNotificationConfig,
  isAnyReminderChannelEnabled,
  isNotificationsEnabled,
  recordCronHealth,
} from './config';
import { routeForNotification } from './routes';
import {
  canonicalOwnerKey,
  resolvePreferenceOwner,
  PreferenceOwner,
} from './preferenceOwner';
import { getBabyReminders } from '../reminders/query';
import { type ReminderItem } from '../reminders/status';
import { signActionToken } from './actionToken';
import { isPublicReachableUrl } from './ntfyValidation';
import { checkGoalTimers } from './goalTimerCheck';

type AlertState = 'approaching' | 'due' | 'overdue';

const DEFAULT_SNOOZE_MINUTES = 15;

function isAlertState(state: ReminderItem['state']): state is AlertState {
  return state === 'approaching' || state === 'due' || state === 'overdue';
}

function normalizeBaseUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed || null;
}

/**
 * Determine whether a reminder notification should fire for a preference row
 * and target item based on its milestone state and per-target history.
 *
 * - `approaching` (80% to <100%): sends strictly once when `notifyApproaching` is true.
 * - `due` (100% to <125%) / `overdue` (>=125%):
 *   - First post-100% alert always fires (including after an earlier `approaching` alert).
 *   - When `timerIntervalMinutes === null` ("Once per expiration"), never sends a second
 *     alert after crossing 100% (even upon transitioning from `due` to `overdue`).
 *   - Otherwise repeats when at least `timerIntervalMinutes` have elapsed since `lastNotifiedAt`.
 */
function isMilestoneNotificationEligible(
  state: AlertState,
  notifyApproaching: boolean,
  lastNotifiedAt: Date | null,
  lastMilestone: string | null,
  timerIntervalMinutes: number | null,
  now: Date,
): boolean {
  if (state === 'approaching') {
    if (!notifyApproaching) return false;
    return lastMilestone === null;
  }

  // state is 'due' or 'overdue'
  if (!lastNotifiedAt || lastMilestone === null || lastMilestone === 'approaching') {
    return true;
  }

  if (timerIntervalMinutes === null) {
    return false;
  }

  const minutesSinceLast = (now.getTime() - lastNotifiedAt.getTime()) / (1000 * 60);
  return minutesSinceLast >= timerIntervalMinutes;
}

/**
 * Get user language preference from resolved owner
 */
async function getUserLanguage(
  accountId: string | null,
  caretakerId: string | null,
): Promise<string> {
  if (accountId) {
    const account = await prisma.account.findUnique({
      where: { id: accountId },
      select: { language: true },
    });
    return account?.language || DEFAULT_LANGUAGE;
  }
  if (caretakerId) {
    const caretaker = await prisma.caretaker.findUnique({
      where: { id: caretakerId },
      select: { language: true },
    });
    return caretaker?.language || DEFAULT_LANGUAGE;
  }
  return DEFAULT_LANGUAGE;
}

function buildTitle(
  item: ReminderItem,
  state: AlertState,
  babyName: string,
  lang: string,
): string {
  const key = `notification.timer.${item.kind}.${state}.title`;
  return t(key, lang, {
    babyName,
    medicineName: item.label,
  });
}

function buildBodyText(
  item: ReminderItem,
  state: AlertState,
  babyName: string,
  lang: string,
): string {
  const elapsedMinutes = Math.max(0, item.elapsedMinutes ?? 0);
  const remainingMinutes = Math.max(0, item.remainingMinutes ?? 0);
  const timeElapsed = formatTimeElapsed(elapsedMinutes, lang);
  const timeRemaining = formatTimeElapsed(remainingMinutes, lang);

  if (state === 'approaching') {
    if (item.kind === 'medicine') {
      return t('notification.timer.medicine.approaching.body', lang, {
        babyName,
        medicineName: item.label,
        timeRemaining,
      });
    }
    return t('notification.timer.approaching.body', lang, {
      babyName,
      activityType: item.kind,
      timeRemaining,
    });
  }

  if (item.kind === 'medicine') {
    return t('notification.timer.medicine.body', lang, {
      babyName,
      medicineName: item.label,
      timeElapsed,
    });
  }

  return t('notification.timer.body', lang, {
    babyName,
    activityType: item.kind,
    timeElapsed,
  });
}

function buildCardSubtitle(
  item: ReminderItem,
  state: AlertState,
  lang: string,
): string {
  const elapsedMinutes = Math.max(0, item.elapsedMinutes ?? 0);
  const remainingMinutes = Math.max(0, item.remainingMinutes ?? 0);
  const timeElapsed = formatTimeElapsed(elapsedMinutes, lang);
  const timeRemaining = formatTimeElapsed(remainingMinutes, lang);
  return t(`notification.timer.card.subtitle.${state}`, lang, {
    timeElapsed,
    timeRemaining,
  });
}

function safeBuildCardUrl(
  item: ReminderItem,
  state: AlertState,
  lang: string,
  publicBaseUrl: string | null,
  isNtfyTarget: boolean,
): string | undefined {
  if (item.elapsedMinutes === null || item.targetMinutes === null) {
    return undefined;
  }

  try {
    const token = signActionToken({
      action: 'card',
      label: item.label,
      kind: item.kind,
      elapsedMinutes: Math.max(0, item.elapsedMinutes),
      targetMinutes: item.targetMinutes,
      progress: item.progress,
      state,
      subtitle: buildCardSubtitle(item, state, lang),
    });
    const relativePath = `/api/notifications/card/${encodeURIComponent(token)}.png`;
    const resolved = publicBaseUrl ? `${publicBaseUrl}${relativePath}` : relativePath;

    if (isNtfyTarget) {
      return isPublicReachableUrl(resolved) ? resolved : undefined;
    }
    return resolved;
  } catch (error) {
    console.warn('[TimerCheck] Could not sign progress card token:', error);
    return undefined;
  }
}

function safeBuildSnoozeUrl(
  familyId: string,
  babyId: string,
  targetKey: string,
  owner: PreferenceOwner,
  ownerKey: string | null,
  publicBaseUrl: string | null,
): string | null {
  if (!ownerKey) return null;

  try {
    const token = signActionToken({
      action: 'snooze',
      familyId,
      babyId,
      targetKey,
      ownerKey,
      accountId: owner.accountId,
      caretakerId: owner.caretakerId,
      minutes: DEFAULT_SNOOZE_MINUTES,
    });
    const relativePath = `/api/notifications/action/snooze?token=${encodeURIComponent(token)}`;
    return publicBaseUrl ? `${publicBaseUrl}${relativePath}` : relativePath;
  } catch (error) {
    console.warn('[TimerCheck] Could not sign snooze action token:', error);
    return null;
  }
}

function safeBuildMarkGivenUrl(
  item: ReminderItem,
  familyId: string,
  babyId: string,
  owner: PreferenceOwner,
  ownerKey: string | null,
  publicBaseUrl: string | null,
): string | null {
  if (
    !ownerKey ||
    item.kind !== 'medicine' ||
    !item.medicineId ||
    typeof item.typicalDoseSize !== 'number' ||
    !Number.isFinite(item.typicalDoseSize) ||
    item.typicalDoseSize <= 0
  ) {
    return null;
  }

  try {
    const token = signActionToken({
      action: 'mark_given',
      familyId,
      babyId,
      medicineId: item.medicineId,
      doseAmount: item.typicalDoseSize,
      unitAbbr: item.unitAbbr ?? null,
      scheduledFor: item.activeSlotKey ?? null,
      ownerKey,
      accountId: owner.accountId,
      caretakerId: owner.caretakerId,
    });
    const relativePath = `/api/notifications/action/mark-given?token=${encodeURIComponent(token)}`;
    return publicBaseUrl ? `${publicBaseUrl}${relativePath}` : relativePath;
  } catch (error) {
    console.warn('[TimerCheck] Could not sign mark_given action token:', error);
    return null;
  }
}

function buildTag(babyId: string, eventType: NotificationEventType, item: ReminderItem): string {
  if (item.kind === 'medicine' && item.medicineId) {
    return `timer-${babyId}-medicine-${item.medicineId}`;
  }
  return `timer-${babyId}-${eventType}`;
}

function buildReminderPayload(params: {
  item: ReminderItem;
  alertState: AlertState;
  eventType: NotificationEventType;
  baby: {
    id: string;
    firstName: string;
    familyId: string;
    family: { slug: string } | null;
  };
  owner: PreferenceOwner;
  ownerKey: string | null;
  userLanguage: string;
  publicBaseUrl: string | null;
  isNtfyTarget: boolean;
  now: Date;
}): NotificationPayload {
  const {
    item,
    alertState,
    eventType,
    baby,
    owner,
    ownerKey,
    userLanguage,
    publicBaseUrl,
    isNtfyTarget,
    now,
  } = params;

  const textBody = buildBodyText(item, alertState, baby.firstName, userLanguage);
  const dailySummary =
    item.kind === 'medicine' &&
    typeof item.dosesScheduledToday === 'number' &&
    item.dosesScheduledToday > 0
      ? ` (${item.dosesGivenToday ?? 0}/${item.dosesScheduledToday} today)`
      : '';
  const openUrl = item.openUrl;
  const snoozeUrl = safeBuildSnoozeUrl(
    baby.familyId,
    baby.id,
    item.key,
    owner,
    ownerKey,
    publicBaseUrl,
  );
  const markGivenUrl = safeBuildMarkGivenUrl(
    item,
    baby.familyId,
    baby.id,
    owner,
    ownerKey,
    publicBaseUrl,
  );
  const image = safeBuildCardUrl(
    item,
    alertState,
    userLanguage,
    publicBaseUrl,
    isNtfyTarget,
  );
  const pct = Math.round(Math.max(0, item.progress) * 100);
  const body = image
    ? `${textBody}${dailySummary}`
    : `${textBody}${dailySummary} · ${pct}%`;

  const actions: Array<{ action: string; title: string }> = [];
  if (markGivenUrl) {
    actions.push({
      action: 'mark_given',
      title: t('notification.timer.action.markGiven', userLanguage),
    });
  } else {
    actions.push({
      action: 'log',
      title: t('notification.timer.action.log', userLanguage),
    });
  }
  if (snoozeUrl) {
    actions.push({
      action: 'snooze',
      title: t('notification.timer.action.snooze', userLanguage),
    });
  }

  return {
    title: buildTitle(item, alertState, baby.firstName, userLanguage),
    body,
    icon: '/sprout-128.png',
    badge: '/sprout-128.png',
    ...(image ? { image } : {}),
    tag: buildTag(baby.id, eventType, item),
    renotify: true,
    requireInteraction: alertState === 'overdue' || item.alertPriority === 5,
    actions,
    timestamp: now.getTime(),
    reminder: {
      kind: item.kind,
      targetKey: item.key,
      progress: item.progress,
      state: alertState,
      elapsedMinutes: item.elapsedMinutes,
      targetMinutes: item.targetMinutes,
      remainingMinutes: item.remainingMinutes,
      label: item.label,
      snoozeUrl,
      markGivenUrl,
      priorityOverride: item.alertPriority ?? null,
      openUrl,
    },
    data: {
      eventType,
      babyId: baby.id,
      activityType: item.kind,
      url: openUrl,
      familySlug: baby.family?.slug,
      route: routeForNotification(item.kind),
      targetKey: item.key,
      snoozeUrl,
      markGivenUrl,
    },
  };
}

function getItemsForEventType(
  eventType: NotificationEventType,
  items: ReminderItem[],
  medications: ReminderItem[],
): ReminderItem[] {
  switch (eventType) {
    case NotificationEventType.FEED_TIMER_EXPIRED:
      return items.filter((item) => item.kind === 'feed');
    case NotificationEventType.DIAPER_TIMER_EXPIRED:
      return items.filter((item) => item.kind === 'diaper');
    case NotificationEventType.MEDICINE_TIMER_EXPIRED:
      return medications;
    default:
      return [];
  }
}

/**
 * Check timer expirations via the shared reminder engine and dispatch alerts
 * across Web Push, ntfy, and native channels with per-target milestone tracking
 * and per-owner snooze suppression.
 * @returns Number of notifications sent
 */
export async function checkTimerExpirations(): Promise<number> {
  if (!(await isAnyReminderChannelEnabled())) {
    console.log('[TimerCheck] All notification channels disabled, skipping timer check');
    return 0;
  }

  console.log('[TimerCheck] Starting timer expiration check...');
  const startTime = Date.now();
  const now = new Date();
  let notificationsSent = 0;
  let cronError: string | null = null;

  try {
    const [webPushEnabled, config] = await Promise.all([
      isNotificationsEnabled(),
      getNotificationConfig().catch(() => null),
    ]);
    const publicBaseUrl = normalizeBaseUrl(
      config?.publicBaseUrl || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL,
    );

    const timerPreferences = await prisma.notificationPreference.findMany({
      where: {
        eventType: {
          in: [
            NotificationEventType.FEED_TIMER_EXPIRED,
            NotificationEventType.DIAPER_TIMER_EXPIRED,
            NotificationEventType.MEDICINE_TIMER_EXPIRED,
          ],
        },
        enabled: true,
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
            lastName: true,
            familyId: true,
            family: { select: { slug: true } },
          },
        },
      },
    });

    if (timerPreferences.length === 0) {
      const goalSent = await checkGoalTimers(now).catch((err) => {
        console.error('[TimerCheck] Error checking goal timers:', err);
        return 0;
      });
      notificationsSent += goalSent;
      console.log(`[TimerCheck] No enabled feed/diaper/med preferences; ${goalSent} goal alert(s) sent`);
      return notificationsSent;
    }

    // Group preferences by baby and event type
    const babyEventMap = new Map<
      string,
      Map<NotificationEventType, typeof timerPreferences>
    >();

    for (const preference of timerPreferences) {
      if (!preference.baby) continue;

      const babyId = preference.baby.id;
      if (!babyEventMap.has(babyId)) {
        babyEventMap.set(babyId, new Map());
      }
      const eventMap = babyEventMap.get(babyId)!;
      if (!eventMap.has(preference.eventType)) {
        eventMap.set(preference.eventType, []);
      }
      eventMap.get(preference.eventType)!.push(preference);
    }

    const babyEventEntries = Array.from(babyEventMap.entries());
    for (const [babyId, eventMap] of babyEventEntries) {
      const baby = timerPreferences.find((p) => p.baby?.id === babyId)?.baby;
      if (!baby || !baby.familyId) {
        console.warn(`[TimerCheck] Baby ${babyId} missing or has no familyId, skipping`);
        continue;
      }

      // Compute reminders once per baby with ownerKey = null; snoozes are checked per owner below.
      const reminders = await getBabyReminders(babyId, baby.familyId, null, now);
      if (!reminders) {
        console.warn(`[TimerCheck] Could not load reminders for baby ${babyId}, skipping`);
        continue;
      }

      const eventEntries = Array.from(eventMap.entries());
      for (const [eventType, preferences] of eventEntries) {
        const items = getItemsForEventType(
          eventType,
          reminders.items,
          reminders.medications,
        );

        for (const item of items) {
          if (!isAlertState(item.state)) {
            continue;
          }
          const alertState = item.state;

          const prefIds = preferences.map((p) => p.id);
          const [existingStates, activeSnoozes] = await Promise.all([
            prisma.reminderNotificationState.findMany({
              where: {
                preferenceId: { in: prefIds },
                targetKey: item.key,
              },
            }),
            prisma.reminderSnooze.findMany({
              where: {
                babyId,
                targetKey: item.key,
                snoozedUntil: { gt: now },
              },
              select: { ownerKey: true },
            }),
          ]);

          const stateByPrefId = new Map(
            existingStates.map((s) => [s.preferenceId, s]),
          );
          const snoozedOwnerKeys = new Set(activeSnoozes.map((s) => s.ownerKey));

          // Fresh per (baby, eventType, targetKey) so distinct medicines do not dedup each other.
          const nativeSent = new Set<string>();

          for (const preference of preferences) {
            const owner = resolvePreferenceOwner(preference);
            const ownerKey = canonicalOwnerKey(owner);
            const ntfyEndpoint = preference.ntfyEndpoint ?? null;
            const hasNtfy = Boolean(ntfyEndpoint);

            if (hasNtfy && !ntfyEndpoint!.enabled) {
              continue;
            }

            if (
              !preference.subscription &&
              !hasNtfy &&
              !owner.caretakerId &&
              !owner.accountId
            ) {
              console.warn(
                `[TimerCheck] Preference ${preference.id} has no subscription, ntfy endpoint, or owner; skipping`,
              );
              continue;
            }

            if (
              !hasNtfy &&
              !(preference.subscription && webPushEnabled) &&
              !owner.caretakerId &&
              !owner.accountId
            ) {
              continue;
            }

            // Per-owner snooze suppresses ALL channels (web, ntfy, native) for that owner only.
            if (ownerKey && snoozedOwnerKeys.has(ownerKey)) {
              console.log(
                `[TimerCheck] Skipping ${item.key} for snoozed owner ${ownerKey}`,
              );
              continue;
            }

            const prevState = stateByPrefId.get(preference.id);
            const eligible = isMilestoneNotificationEligible(
              alertState,
              Boolean(preference.notifyApproaching),
              prevState?.lastNotifiedAt ?? null,
              prevState?.lastMilestone ?? null,
              preference.timerIntervalMinutes,
              now,
            );

            if (!eligible) {
              continue;
            }

            try {
              const userLanguage = await getUserLanguage(
                owner.accountId,
                owner.caretakerId,
              );

              const payload = buildReminderPayload({
                item,
                alertState,
                eventType,
                baby: {
                  id: baby.id,
                  firstName: baby.firstName,
                  familyId: baby.familyId,
                  family: baby.family,
                },
                owner,
                ownerKey,
                userLanguage,
                publicBaseUrl,
                isNtfyTarget: hasNtfy,
                now,
              });

              const previousNotifiedAt = prevState?.lastNotifiedAt ?? null;
              const previousMilestone = prevState?.lastMilestone ?? null;

              // Persist state BEFORE sending to avoid duplicate sends if the process crashes mid-flight.
              await prisma.reminderNotificationState.upsert({
                where: {
                  preferenceId_targetKey: {
                    preferenceId: preference.id,
                    targetKey: item.key,
                  },
                },
                create: {
                  preferenceId: preference.id,
                  targetKey: item.key,
                  lastNotifiedAt: now,
                  lastMilestone: alertState,
                },
                update: {
                  lastNotifiedAt: now,
                  lastMilestone: alertState,
                },
              });

              const rollbackState = async () => {
                if (prevState) {
                  await prisma.reminderNotificationState.update({
                    where: {
                      preferenceId_targetKey: {
                        preferenceId: preference.id,
                        targetKey: item.key,
                      },
                    },
                    data: {
                      lastNotifiedAt: previousNotifiedAt,
                      lastMilestone: previousMilestone,
                    },
                  });
                } else {
                  await prisma.reminderNotificationState.delete({
                    where: {
                      preferenceId_targetKey: {
                        preferenceId: preference.id,
                        targetKey: item.key,
                      },
                    },
                  });
                }
              };

              try {
                const dispatchResult = await dispatchTimerPush({
                  subscription: preference.subscription,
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
                  payload,
                  eventType,
                  activityType: item.kind,
                  babyId: baby.id,
                  familyId: baby.familyId,
                  owner,
                  nativeSent,
                });

                if (hasNtfy) {
                  if (dispatchResult?.delivered) {
                    notificationsSent++;
                  } else if (dispatchResult?.retryableFailure) {
                    console.warn(
                      `[TimerCheck] Transient ntfy failure, rolling back state for preference ${preference.id}, target ${item.key}`,
                    );
                    await rollbackState();
                  }
                } else {
                  notificationsSent++;
                }
              } catch (sendError) {
                console.error(
                  `[TimerCheck] Send failed, rolling back state for preference ${preference.id}, target ${item.key}`,
                );
                await rollbackState();
                throw sendError;
              }
            } catch (error) {
              console.error(
                `[TimerCheck] Error sending ${item.key} notification for preference ${preference.id}:`,
                error,
              );
            }
          }
        }
      }
    }

    const goalSent = await checkGoalTimers(now).catch((err) => {
      console.error('[TimerCheck] Error checking goal timers:', err);
      return 0;
    });
    notificationsSent += goalSent;

    const duration = Date.now() - startTime;
    console.log(
      `[TimerCheck] Timer check completed: ${notificationsSent} notification(s) sent in ${duration}ms`,
    );
    return notificationsSent;
  } catch (error) {
    cronError = error instanceof Error ? error.message : String(error);
    console.error('[TimerCheck] Error in checkTimerExpirations:', error);
    // Don't throw - this should never block cron execution
    return 0;
  } finally {
    await recordCronHealth({
      sentCount: notificationsSent,
      error: cronError,
    }).catch((healthError) => {
      console.error('[TimerCheck] Error recording cron health:', healthError);
    });
  }
}
