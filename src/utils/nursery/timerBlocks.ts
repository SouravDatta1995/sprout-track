/**
 * Nursery Mode timer blocks (issue #219): view models for the "awake for" /
 * "sleeping for", "since last feed" and "since last diaper" blocks. Inputs come from
 * computeLatestStatus, and the rules (24 h cutoff, feedTimerFrom, warning
 * threshold) match the log-entry page's status bubbles.
 */
import type { LatestStatusData } from '@/src/components/Timeline/types';
import { parseIntervalMinutes } from '@/src/lib/reminders/intervals';
import { classifyReminderState, type ReminderItem, type ReminderState } from '@/src/lib/reminders/status';
import { sortRemindersByRemainingTime } from '@/src/components/ui/reminder-progress';
import { effectiveFeedTime, elapsedMinutes, isPastWarning, isWithinStatusWindow } from '@/src/utils/latestStatus';

export type WakeTimer =
  | { kind: 'awake' | 'sleeping'; minutes: number }
  | { kind: 'none' };

export type SinceTimer =
  | { kind: 'since'; minutes: number; warning: boolean }
  | { kind: 'none' };

export type FeedTimer = SinceTimer | { kind: 'feeding' };

export interface FeedTimerBaby {
  feedTimerFrom?: string | null;
  feedWarningTime?: string | null;
}

export interface DiaperTimerBaby {
  diaperWarningTime?: string | null;
}

export interface TimerProgress {
  progress: number;
  state: ReminderState;
}

/** Minutes since `from`, or null when 24 h or older. Future times clamp to 0. */
function recentMinutes(from: Date | string | undefined, now: Date): number | null {
  if (!from) return null;
  const minutes = Math.max(0, elapsedMinutes(new Date(from), now));
  return isWithinStatusWindow(minutes) ? minutes : null;
}

export function wakeTimer(status: Pick<LatestStatusData, 'ongoingSleep' | 'lastSleepEndTime'>, now: Date): WakeTimer {
  if (status.ongoingSleep) {
    const minutes = recentMinutes(status.ongoingSleep.startTime, now);
    return minutes === null ? { kind: 'none' } : { kind: 'sleeping', minutes };
  }
  const minutes = recentMinutes(status.lastSleepEndTime, now);
  return minutes === null ? { kind: 'none' } : { kind: 'awake', minutes };
}

export function feedTimer(
  status: Pick<LatestStatusData, 'lastFeedTime' | 'lastFeedEndTime'>,
  baby: FeedTimerBaby,
  now: Date,
  feeding = false
): FeedTimer {
  if (feeding) return { kind: 'feeding' };
  return sinceTimer(effectiveFeedTime(status.lastFeedTime, status.lastFeedEndTime, baby.feedTimerFrom), baby.feedWarningTime, now);
}

/** Time since the last diaper change, warning at diaperWarningTime like the log-entry diaper bubble. */
export function diaperTimer(status: Pick<LatestStatusData, 'lastDiaperTime'>, baby: DiaperTimerBaby, now: Date): SinceTimer {
  return sinceTimer(status.lastDiaperTime, baby.diaperWarningTime, now);
}

function sinceTimer(from: Date | undefined, warningTime: string | null | undefined, now: Date): SinceTimer {
  const minutes = recentMinutes(from, now);
  return minutes === null ? { kind: 'none' } : { kind: 'since', minutes, warning: isPastWarning(minutes, warningTime) };
}

export function splitDuration(minutes: number): { hours: number; minutes: number } {
  const total = Math.max(0, minutes);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/**
 * Compute unclamped completion ratio (`0..1+`) and semantic reminder state
 * from elapsed minutes and a `"HH:MM"` / `"DD:HH:MM"` warning interval.
 * Returns `null` when no valid interval is configured.
 */
export function timerProgress(
  minutes: number,
  warningTime: string | null | undefined,
): TimerProgress | null {
  const targetMinutes = parseIntervalMinutes(warningTime);
  if (targetMinutes === null) return null;
  const progress = Math.max(0, minutes) / targetMinutes;
  return { progress, state: classifyReminderState(progress) };
}

/**
 * In Nursery Mode, hide never-logged active medications (`lastTime === null`)
 * so switching babies in a dark room never shows another baby's unlogged meds.
 */
export function filterLoggedMedications(
  medications: readonly ReminderItem[],
): ReminderItem[] {
  return medications.filter((item) => {
    if (item.courseEnded) return false;
    if (item.lastTime !== null) return true;
    return (
      Boolean(item.babyId) &&
      (Boolean(item.scheduleTimes && item.scheduleTimes.length > 0) ||
        (typeof item.dosesScheduledToday === 'number' && item.dosesScheduledToday > 0))
    );
  });
}

/**
 * Partition logged Nursery Mode medications into overdue/due (`urgent`) shown
 * directly at the top and remaining (`upcoming`) items collapsed behind a toggle.
 * Both groups are sorted by remaining time ascending so overdue items never sit
 * buried alphabetically beneath on-track meds.
 */
export function partitionNurseryMedications(
  medications: readonly ReminderItem[],
): { urgent: ReminderItem[]; upcoming: ReminderItem[] } {
  const sorted = sortRemindersByRemainingTime(filterLoggedMedications(medications));
  const urgent: ReminderItem[] = [];
  const upcoming: ReminderItem[] = [];
  for (const item of sorted) {
    if (item.state === 'overdue' || item.state === 'due') {
      urgent.push(item);
    } else {
      upcoming.push(item);
    }
  }
  return { urgent, upcoming };
}

/**
 * Concise dark-room status label for a Nursery Mode medication pill:
 * `"in 35m"`, `"Ready"`, or `"Overdue"`.
 */
export function formatMedicationPillStatus(
  item: ReminderItem,
  t: (key: string) => string,
): string {
  if (item.state === 'overdue') return t('Overdue');
  if (
    item.state === 'due' ||
    (item.remainingMinutes !== null && Math.round(item.remainingMinutes) <= 0)
  ) {
    return t('Ready');
  }
  if (item.remainingMinutes !== null) {
    const { hours, minutes } = splitDuration(Math.round(Math.abs(item.remainingMinutes)));
    const short =
      hours === 0 ? `${minutes}m` : minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
    return t('in {time}').replace('{time}', short);
  }
  return '';
}
