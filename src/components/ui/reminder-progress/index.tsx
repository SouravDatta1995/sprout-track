import React from 'react';
import type { ReminderItem, ReminderState } from '@/src/lib/reminders/status';
import { cn } from '@/src/lib/utils';
import './reminder-progress.css';

export type ReminderProgressSize = 'sm' | 'md';
export type ReminderProgressVariant = 'light' | 'nursery';

export interface ReminderProgressBarProps {
  /** Completion ratio where 1.0 = due threshold (clamped visually to 0..100%). */
  progress: number;
  /** Semantic reminder state controlling bar color and animation. */
  state: ReminderState;
  /** Track height: `sm` (4px) or `md` (5px). */
  size?: ReminderProgressSize;
  /** Surface variant: `light` (adapts to `.dark`) or `nursery` (muted low-glare). */
  variant?: ReminderProgressVariant;
  /** Optional extra className for spacing/layout. */
  className?: string;
  /** Optional accessible label for the progressbar role. */
  ariaLabel?: string;
}

/** Format a minute duration compactly, e.g. `42m`, `2h`, `2h 5m`. */
export function formatDurationShort(minutes: number): string {
  const absMinutes = Math.max(0, Math.round(Math.abs(minutes)));
  const hours = Math.floor(absMinutes / 60);
  const mins = absMinutes % 60;

  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/** Return true when `snoozedUntil` is a valid ISO timestamp strictly after `nowMs`. */
export function isReminderSnoozed(
  snoozedUntil: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!snoozedUntil) return false;
  const targetMs = Date.parse(snoozedUntil);
  return Number.isFinite(targetMs) && targetMs > nowMs;
}

/** Format a concise snooze indicator string such as `"Snoozed until 3:30 PM"`. */
export function formatSnoozeLabel(
  snoozedUntil: string,
  t: (key: string) => string,
): string {
  const date = new Date(snoozedUntil);
  if (!Number.isFinite(date.getTime())) {
    return t('Snoozed');
  }
  const formattedTime = date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  return t('Snoozed until {time}').replace('{time}', formattedTime);
}

function untimedReminderRank(item: ReminderItem): number {
  if (item.courseEnded) return 3;
  if (item.state === 'active') return 0;
  if (item.state === 'ok') return 1;
  return 2;
}

/**
 * Sort reminder items by remaining time ascending (most overdue / soonest due
 * first). Items without a numeric `remainingMinutes` follow in order: active,
 * ok (no interval), none (no entries/doses yet), and ended courses last.
 */
export function sortRemindersByRemainingTime(
  items: readonly ReminderItem[],
): ReminderItem[] {
  return [...items].sort((a, b) => {
    const aHasTime =
      !a.courseEnded &&
      typeof a.remainingMinutes === 'number' &&
      Number.isFinite(a.remainingMinutes);
    const bHasTime =
      !b.courseEnded &&
      typeof b.remainingMinutes === 'number' &&
      Number.isFinite(b.remainingMinutes);

    if (aHasTime && bHasTime) {
      return a.remainingMinutes! - b.remainingMinutes!;
    }
    if (aHasTime) return -1;
    if (bHasTime) return 1;

    return untimedReminderRank(a) - untimedReminderRank(b);
  });
}

/**
 * Return true when a reminder should appear in the always-visible
 * **Needs attention** row (overdue, due now, approaching, in-progress, or an
 * unlogged high-priority medicine). Snoozed items and ended courses stay calm
 * in the expandable **Upcoming & on track** row.
 */
export function isUrgentReminder(
  item: ReminderItem,
  nowMs: number = Date.now(),
): boolean {
  if (item.courseEnded) return false;
  if (isReminderSnoozed(item.snoozedUntil, nowMs)) return false;
  if (
    item.state === 'overdue' ||
    item.state === 'due' ||
    item.state === 'approaching' ||
    item.state === 'active'
  ) {
    return true;
  }
  return (
    item.kind === 'medicine' &&
    item.alertPriority === 5 &&
    item.state === 'none'
  );
}

/** Split sorted reminder items into **Needs attention** vs **Upcoming & on track**. */
export function partitionReminders(
  items: readonly ReminderItem[],
  nowMs: number = Date.now(),
): { urgent: ReminderItem[]; nonUrgent: ReminderItem[] } {
  const urgent: ReminderItem[] = [];
  const nonUrgent: ReminderItem[] = [];
  for (const item of items) {
    if (isUrgentReminder(item, nowMs)) {
      urgent.push(item);
    } else {
      nonUrgent.push(item);
    }
  }
  return { urgent, nonUrgent };
}

/**
 * Pure, client-safe status meta formatter shared by `RemindersStrip`,
 * Nursery Mode, and unit tests.
 */
export function formatReminderMeta(
  item: ReminderItem,
  t: (key: string) => string,
  nowMs: number = Date.now(),
): string {
  let base = '';

  if (item.courseEnded) {
    base = t('Course ended');
  } else if (item.state === 'active') {
    base = t('In progress');
  } else if (item.state === 'none') {
    base =
      item.kind === 'medicine' ? t('No doses yet') : t('No entries yet');
  } else if (item.remainingMinutes !== null) {
    const rounded = Math.round(item.remainingMinutes);
    if (rounded > 0) {
      base = t('Due in {time}').replace('{time}', formatDurationShort(rounded));
    } else if (rounded === 0) {
      base = t('Due now');
    } else {
      base = t('Overdue by {time}').replace(
        '{time}',
        formatDurationShort(rounded),
      );
    }
  } else if (item.targetMinutes === null && item.elapsedMinutes !== null) {
    base = t('No interval set');
  }

  if (
    !item.courseEnded &&
    item.kind === 'medicine' &&
    typeof item.dosesScheduledToday === 'number' &&
    item.dosesScheduledToday > 0
  ) {
    const countLabel = `${item.dosesGivenToday ?? 0}/${item.dosesScheduledToday}`;
    base = base ? `${base} · ${countLabel}` : countLabel;
  }

  if (isReminderSnoozed(item.snoozedUntil, nowMs)) {
    const snoozeText = formatSnoozeLabel(item.snoozedUntil!, t);
    return base ? `${base} · ${snoozeText}` : snoozeText;
  }

  return base;
}

/**
 * Thin, rounded progress bar shared across Summary cards and Nursery Mode.
 */
export function ReminderProgressBar({
  progress,
  state,
  size = 'sm',
  variant = 'light',
  className,
  ariaLabel,
}: ReminderProgressBarProps) {
  const safeProgress = Number.isFinite(progress) ? progress : 0;
  const clampedPercent = Math.min(100, Math.max(0, safeProgress * 100));
  const valueNow = Math.round(clampedPercent);
  const displayWidth = state === 'active' ? 100 : clampedPercent;

  return (
    <div
      role="progressbar"
      aria-valuenow={valueNow}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={ariaLabel}
      className={cn(
        'reminder-progress-track',
        size === 'md' ? 'reminder-progress-track--md' : 'reminder-progress-track--sm',
        variant === 'nursery' && 'reminder-progress-track--nursery',
        className,
      )}
    >
      <div
        className={cn(
          'reminder-progress-fill',
          `reminder-progress-fill--${state}`,
        )}
        style={{ width: `${displayWidth}%` }}
      />
    </div>
  );
}
