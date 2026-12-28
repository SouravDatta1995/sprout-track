import { parseFeedTimerTypes } from '@/src/utils/feedTimerConfig';
import {
  computeLatestStatus,
  effectiveFeedTime,
  elapsedMinutes as computeElapsedMinutes,
  isWithinStatusWindow,
} from '@/src/utils/latestStatus';
import { parseIntervalMinutes } from './intervals';
import {
  computeDailyCountStatus,
  getCourseEndDateKey,
  isCourseEnded,
  normalizeAlertPriority,
  normalizeDosesPerDay,
  parseScheduleTimes,
  type DoseLogEntry,
  type HabitDaySummary,
  type ScheduledSlotItem,
} from './schedules';

export type ReminderKind = 'feed' | 'diaper' | 'pump' | 'medicine';
export type ReminderState =
  | 'ok'
  | 'approaching'
  | 'due'
  | 'overdue'
  | 'active'
  | 'none';

export interface ReminderItem {
  key: string;
  kind: ReminderKind;
  label: string;
  isSupplement?: boolean;
  doseLabel?: string;
  medicineId?: string;
  babyId?: string | null;
  typicalDoseSize?: number | null;
  unitAbbr?: string | null;
  scheduleMode?: 'count_gap' | 'interval' | 'fixed_times';
  dosesPerDay?: number | null;
  gapMinutes?: number | null;
  scheduleTimes?: string[];
  dosesGivenToday?: number;
  dosesScheduledToday?: number;
  nextScheduledAt?: string | null;
  activeSlotKey?: string | null;
  activeSlotDateKey?: string | null;
  activeSlotTime?: string | null;
  carryOver?: boolean;
  habitDays?: HabitDaySummary[];
  missedSlots?: ScheduledSlotItem[];
  streak?: number;
  courseEndDate?: string | null;
  courseEnded?: boolean;
  alertPriority?: number | null;
  lastTime: string | null;
  targetMinutes: number | null;
  elapsedMinutes: number | null;
  remainingMinutes: number | null;
  progress: number;
  state: ReminderState;
  snoozedUntil: string | null;
  openUrl: string;
}

export const REMINDER_THRESHOLDS = {
  approaching: 0.8,
  due: 1.0,
  overdue: 1.25,
} as const;

export interface ReminderBabyInput {
  id: string;
  familySlug: string;
  feedWarningTime?: string | null;
  diaperWarningTime?: string | null;
  pumpWarningTime?: string | null;
  feedTimerFrom?: string | null;
  feedTimerTypes?: string | null;
}

export interface ReminderMedicineInput {
  id: string;
  name: string;
  babyId?: string | null;
  isSupplement?: boolean | null;
  typicalDoseSize?: number | null;
  unitAbbr?: string | null;
  doseMinTime?: string | null;
  dosesPerDay?: number | null;
  scheduleTimes?: string | readonly string[] | null;
  courseEndDate?: Date | string | null;
  alertPriority?: number | null;
  active?: boolean | null;
  deletedAt?: Date | string | null;
  lastDoseTime?: Date | string | null;
  recentDoseTimes?: readonly (Date | string)[];
  recentDoseLogs?: readonly {
    id?: string | null;
    time: Date | string;
    scheduledFor?: string | null;
  }[];
  skippedSlotKeys?: readonly string[];
}

export interface ReminderSnoozeInput {
  targetKey: string;
  snoozedUntil: Date | string;
}

export interface BuildReminderItemsInput {
  baby: ReminderBabyInput;
  activities: readonly object[];
  hasActiveBreastFeed?: boolean;
  medicines: readonly ReminderMedicineInput[];
  snoozes?: readonly ReminderSnoozeInput[];
  timeZone?: string | null;
  now?: Date;
}

export function classifyReminderState(
  progress: number,
): Exclude<ReminderState, 'active' | 'none'> {
  if (progress >= REMINDER_THRESHOLDS.overdue) return 'overdue';
  if (progress >= REMINDER_THRESHOLDS.due) return 'due';
  if (progress >= REMINDER_THRESHOLDS.approaching) return 'approaching';
  return 'ok';
}

export function renderUnicodeBar(progress: number, width = 10): string {
  const safeProgress =
    Number.isFinite(progress) && progress > 0 ? progress : 0;
  const safeWidth = Math.max(1, Math.floor(width));
  const filled = Math.min(safeWidth, Math.round(safeProgress * safeWidth));
  const pct = Math.round(safeProgress * 100);
  return `${'▓'.repeat(filled)}${'░'.repeat(safeWidth - filled)} ${pct}%`;
}

function buildOpenUrl(
  familySlug: string,
  babyId: string,
  kind: ReminderKind,
  medicineId?: string,
): string {
  const params = new URLSearchParams({ babyId, open: kind });
  if (medicineId) {
    params.set('medicineId', medicineId);
  }
  return `/${encodeURIComponent(familySlug)}/log-entry?${params.toString()}`;
}

function buildActiveSnoozeMap(
  snoozes: readonly ReminderSnoozeInput[] | undefined,
  nowMs: number,
): Map<string, string> {
  const map = new Map<string, { ms: number; iso: string }>();
  if (!snoozes) return new Map();

  for (const snooze of snoozes) {
    const dt =
      snooze.snoozedUntil instanceof Date
        ? snooze.snoozedUntil
        : new Date(snooze.snoozedUntil);
    const ms = dt.getTime();
    if (!Number.isFinite(ms) || ms <= nowMs) continue;

    const existing = map.get(snooze.targetKey);
    if (!existing || ms > existing.ms) {
      map.set(snooze.targetKey, { ms, iso: dt.toISOString() });
    }
  }

  const result = new Map<string, string>();
  for (const [key, value] of map.entries()) {
    result.set(key, value.iso);
  }
  return result;
}

function formatDoseLabel(
  typicalDoseSize: number | null | undefined,
  unitAbbr: string | null | undefined,
): string | undefined {
  if (
    typeof typicalDoseSize !== 'number' ||
    !Number.isFinite(typicalDoseSize) ||
    typicalDoseSize <= 0
  ) {
    return undefined;
  }
  return unitAbbr
    ? `${typicalDoseSize} ${unitAbbr.toLowerCase()}`
    : `${typicalDoseSize}`;
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function buildWindowItem(options: {
  key: 'feed' | 'diaper' | 'pump';
  label: string;
  lastDate: Date | undefined;
  targetMinutes: number | null;
  active: boolean;
  snoozedUntil: string | null;
  openUrl: string;
  now: Date;
}): ReminderItem {
  const { key, label, lastDate, targetMinutes, active, snoozedUntil, openUrl, now } =
    options;

  if (active) {
    return {
      key,
      kind: key,
      label,
      lastTime: lastDate ? lastDate.toISOString() : null,
      targetMinutes,
      elapsedMinutes: null,
      remainingMinutes: null,
      progress: 0,
      state: 'active',
      snoozedUntil,
      openUrl,
    };
  }

  if (!lastDate) {
    return {
      key,
      kind: key,
      label,
      lastTime: null,
      targetMinutes,
      elapsedMinutes: null,
      remainingMinutes: null,
      progress: 0,
      state: 'none',
      snoozedUntil,
      openUrl,
    };
  }

  const elapsed = Math.max(0, computeElapsedMinutes(lastDate, now));
  if (!isWithinStatusWindow(elapsed)) {
    return {
      key,
      kind: key,
      label,
      lastTime: null,
      targetMinutes,
      elapsedMinutes: null,
      remainingMinutes: null,
      progress: 0,
      state: 'none',
      snoozedUntil,
      openUrl,
    };
  }

  if (targetMinutes === null) {
    return {
      key,
      kind: key,
      label,
      lastTime: lastDate.toISOString(),
      targetMinutes: null,
      elapsedMinutes: elapsed,
      remainingMinutes: null,
      progress: 0,
      state: 'ok',
      snoozedUntil,
      openUrl,
    };
  }

  const progress = elapsed / targetMinutes;
  return {
    key,
    kind: key,
    label,
    lastTime: lastDate.toISOString(),
    targetMinutes,
    elapsedMinutes: elapsed,
    remainingMinutes: targetMinutes - elapsed,
    progress,
    state: classifyReminderState(progress),
    snoozedUntil,
    openUrl,
  };
}

/**
 * Pure reminder item builder shared by the server API, cron timer checker,
 * Nursery Mode, and Summary view. Contains no Prisma/server imports.
 */
export function buildReminderItems(input: BuildReminderItemsInput): {
  items: ReminderItem[];
  medications: ReminderItem[];
} {
  const { baby, activities, hasActiveBreastFeed = false, medicines, snoozes } = input;
  const now = input.now ?? new Date();
  const activeSnoozes = buildActiveSnoozeMap(snoozes, now.getTime());

  const categories = parseFeedTimerTypes(baby.feedTimerTypes);
  const latest = computeLatestStatus(activities, categories);

  const feedItem = buildWindowItem({
    key: 'feed',
    label: 'Feed',
    lastDate: effectiveFeedTime(
      latest.lastFeedTime,
      latest.lastFeedEndTime,
      baby.feedTimerFrom,
    ),
    targetMinutes: parseIntervalMinutes(baby.feedWarningTime),
    active: hasActiveBreastFeed,
    snoozedUntil: activeSnoozes.get('feed') ?? null,
    openUrl: buildOpenUrl(baby.familySlug, baby.id, 'feed'),
    now,
  });

  const diaperItem = buildWindowItem({
    key: 'diaper',
    label: 'Diaper',
    lastDate: latest.lastDiaperTime,
    targetMinutes: parseIntervalMinutes(baby.diaperWarningTime),
    active: false,
    snoozedUntil: activeSnoozes.get('diaper') ?? null,
    openUrl: buildOpenUrl(baby.familySlug, baby.id, 'diaper'),
    now,
  });

  const pumpItem = buildWindowItem({
    key: 'pump',
    label: 'Pump',
    lastDate: latest.lastPumpTime,
    targetMinutes: parseIntervalMinutes(baby.pumpWarningTime),
    active: false,
    snoozedUntil: activeSnoozes.get('pump') ?? null,
    openUrl: buildOpenUrl(baby.familySlug, baby.id, 'pump'),
    now,
  });

  const medications: ReminderItem[] = [];
  for (const med of medicines) {
    if (med.deletedAt != null || med.active === false) continue;
    // Per-baby assignment: skip medicines assigned to a different baby.
    if (med.babyId && med.babyId !== baby.id) continue;

    const scheduleTimes = parseScheduleTimes(med.scheduleTimes);
    const intervalMinutes = parseIntervalMinutes(med.doseMinTime);
    const explicitDosesPerDay = normalizeDosesPerDay(med.dosesPerDay);
    const effectiveDosesPerDay =
      explicitDosesPerDay ?? (scheduleTimes.length > 0 ? scheduleTimes.length : null);
    if (effectiveDosesPerDay === null && intervalMinutes === null) continue;

    const key = `medicine:${med.id}`;
    const lastDate = toValidDate(med.lastDoseTime);
    const doseLabel = formatDoseLabel(med.typicalDoseSize, med.unitAbbr);
    const snoozedUntil = activeSnoozes.get(key) ?? null;
    const openUrl = buildOpenUrl(baby.familySlug, baby.id, 'medicine', med.id);
    const courseEndDateKey = getCourseEndDateKey(med.courseEndDate);
    const courseEnded = isCourseEnded(med.courseEndDate, now, input.timeZone);
    const alertPriority = normalizeAlertPriority(med.alertPriority);
    const typicalDoseSize =
      typeof med.typicalDoseSize === 'number' &&
      Number.isFinite(med.typicalDoseSize) &&
      med.typicalDoseSize > 0
        ? med.typicalDoseSize
        : null;
    const unitAbbr = med.unitAbbr ?? null;

    const recentDoseDates = (med.recentDoseTimes ?? [])
      .map((d) => toValidDate(d))
      .filter((d): d is Date => d !== null);
    if (lastDate && !recentDoseDates.some((d) => d.getTime() === lastDate.getTime())) {
      recentDoseDates.push(lastDate);
    }

    const baseMedFields = {
      key,
      kind: 'medicine' as const,
      label: med.name,
      isSupplement: Boolean(med.isSupplement),
      doseLabel,
      medicineId: med.id,
      babyId: med.babyId ?? null,
      typicalDoseSize,
      unitAbbr,
      dosesPerDay: effectiveDosesPerDay,
      scheduleTimes: scheduleTimes.length > 0 ? scheduleTimes : undefined,
      courseEndDate: courseEndDateKey,
      courseEnded,
      alertPriority,
      snoozedUntil,
      openUrl,
    };

    if (courseEnded) {
      medications.push({
        ...baseMedFields,
        dosesScheduledToday: effectiveDosesPerDay ?? undefined,
        lastTime: lastDate ? lastDate.toISOString() : null,
        targetMinutes: intervalMinutes,
        elapsedMinutes: null,
        remainingMinutes: null,
        progress: 1,
        state: 'none',
      });
      continue;
    }

    if (effectiveDosesPerDay !== null) {
      const doseLogs: DoseLogEntry[] = [];
      if (med.recentDoseLogs && med.recentDoseLogs.length > 0) {
        for (const entry of med.recentDoseLogs) {
          const dt = toValidDate(entry.time);
          if (!dt) continue;
          doseLogs.push({
            id: entry.id ?? null,
            time: dt,
            scheduledFor: entry.scheduledFor ?? null,
          });
        }
        if (
          lastDate &&
          !doseLogs.some((entry) => entry.time.getTime() === lastDate.getTime())
        ) {
          doseLogs.push({ id: null, time: lastDate, scheduledFor: null });
        }
      } else {
        for (const dt of recentDoseDates) {
          doseLogs.push({ id: null, time: dt, scheduledFor: null });
        }
      }

      const sched = computeDailyCountStatus({
        dosesPerDay: effectiveDosesPerDay,
        gapMinutes: intervalMinutes,
        doseLogs,
        skippedSlotKeys: med.skippedSlotKeys,
        now,
        timeZone: input.timeZone,
      });
      medications.push({
        ...baseMedFields,
        scheduleMode: 'count_gap',
        dosesPerDay: sched.dosesPerDay,
        gapMinutes: sched.gapMinutes,
        dosesGivenToday: sched.dosesGivenToday,
        dosesScheduledToday: sched.dosesScheduledToday,
        nextScheduledAt: sched.nextScheduledAt,
        // Quick-logging a count-based dose attributes to today; explicit backfill
        // uses slot.slotKey inside HabitHistorySheet.
        activeSlotKey: null,
        activeSlotDateKey: sched.activeSlotDateKey,
        activeSlotTime: sched.activeSlotTime,
        carryOver: false,
        habitDays: sched.habitDays,
        missedSlots: sched.missedSlots,
        streak: sched.streak,
        lastTime: lastDate ? lastDate.toISOString() : null,
        targetMinutes: sched.targetMinutes,
        elapsedMinutes: sched.elapsedMinutes,
        remainingMinutes: sched.remainingMinutes,
        progress: sched.progress,
        state: classifyReminderState(sched.progress),
      });
      continue;
    }

    if (!lastDate) {
      medications.push({
        ...baseMedFields,
        scheduleMode: 'interval',
        gapMinutes: intervalMinutes,
        lastTime: null,
        targetMinutes: intervalMinutes,
        elapsedMinutes: null,
        remainingMinutes: null,
        progress: 0,
        state: 'none',
      });
      continue;
    }

    // No 24h cutoff for medicines/supplements so multi-day regimens stay visible.
    const elapsed = Math.max(0, computeElapsedMinutes(lastDate, now));
    const progress = elapsed / intervalMinutes!;
    medications.push({
      ...baseMedFields,
      scheduleMode: 'interval',
      gapMinutes: intervalMinutes,
      lastTime: lastDate.toISOString(),
      targetMinutes: intervalMinutes,
      elapsedMinutes: elapsed,
      remainingMinutes: intervalMinutes! - elapsed,
      progress,
      state: classifyReminderState(progress),
    });
  }

  return {
    items: [feedItem, diaperItem, pumpItem, ...medications],
    medications,
  };
}
