const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SLOT_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
const LATE_GRACE_MS = 60 * 60_000;
const OVERDUE_RATIO = 0.25;

export interface LocalDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateKey: string;
}

export type ScheduledSlotStatus =
  | 'done'
  | 'done_late'
  | 'skipped'
  | 'due'
  | 'overdue'
  | 'missed'
  | 'upcoming';

export interface DoseLogEntry {
  id?: string | null;
  time: Date;
  scheduledFor?: string | null;
}

export interface ScheduledSlotItem {
  slotKey: string;
  dateKey: string;
  time: string;
  scheduledAt: string;
  status: ScheduledSlotStatus;
  loggedAt: string | null;
  medicineLogId: string | null;
}

export type HabitDayStatus =
  | 'done'
  | 'partial'
  | 'skipped'
  | 'missed'
  | 'pending'
  | 'today';

export interface HabitDaySummary {
  dateKey: string;
  kept: number;
  skipped: number;
  missed: number;
  total: number;
  status: HabitDayStatus;
  slots: ScheduledSlotItem[];
}

export function resolveReminderTimeZone(timeZone?: string | null): string {
  const candidate =
    timeZone ||
    process.env.TZ ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function getLocalDateParts(date: Date, timeZone: string): LocalDateParts {
  const tz = resolveReminderTimeZone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const raw = parts.find((p) => p.type === type)?.value ?? '0';
    return Number.parseInt(raw, 10);
  };

  const year = lookup('year');
  const month = lookup('month');
  const day = lookup('day');
  const rawHour = lookup('hour');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = lookup('minute');
  const dateKey = `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;

  return { year, month, day, hour, minute, dateKey };
}

function zonedTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const desiredUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guessMs = desiredUtcMs;
  for (let i = 0; i < 2; i++) {
    const local = getLocalDateParts(new Date(guessMs), timeZone);
    const localAsUtcMs = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      0,
      0,
    );
    const diff = desiredUtcMs - localAsUtcMs;
    if (diff === 0) break;
    guessMs += diff;
  }
  return guessMs;
}

function shiftDateParts(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number; dateKey: string } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const dy = d.getUTCDate();
  return {
    year: y,
    month: m,
    day: dy,
    dateKey: `${y.toString().padStart(4, '0')}-${m.toString().padStart(2, '0')}-${dy.toString().padStart(2, '0')}`,
  };
}

/** Build a local slot identifier `"YYYY-MM-DDTHH:mm"`. */
export function formatSlotKey(
  dateParts: { year: number; month: number; day: number },
  hhmm: string,
): string {
  const dateKey = `${dateParts.year.toString().padStart(4, '0')}-${dateParts.month.toString().padStart(2, '0')}-${dateParts.day.toString().padStart(2, '0')}`;
  return `${dateKey}T${hhmm}`;
}

export function isValidSlotKey(raw: string | null | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  return SLOT_KEY_PATTERN.test(raw.trim());
}

export function parseSlotKey(
  raw: string | null | undefined,
): { dateKey: string; time: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = SLOT_KEY_PATTERN.exec(raw.trim());
  if (!match) return null;
  return {
    dateKey: `${match[1]}-${match[2]}-${match[3]}`,
    time: `${match[4]}:${match[5]}`,
  };
}

/** Convert a local slot key (`YYYY-MM-DDTHH:mm`) to its UTC `Date` in `timeZone`. */
export function slotKeyToUtcDate(slotKey: string, timeZone?: string | null): Date | null {
  const match = SLOT_KEY_PATTERN.exec(slotKey.trim());
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const hour = Number.parseInt(match[4], 10);
  const minute = Number.parseInt(match[5], 10);
  return new Date(zonedTimeToUtcMs(year, month, day, hour, minute, resolveReminderTimeZone(timeZone)));
}

/**
 * Parse scheduleTimes from a JSON array string, raw array, or comma-separated string.
 * Returns deduplicated, sorted "HH:mm" values.
 */
export function parseScheduleTimes(
  raw: string | readonly string[] | null | undefined,
): string[] {
  if (!raw) return [];

  let entries: unknown[] = [];
  if (Array.isArray(raw)) {
    entries = [...raw];
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (!Array.isArray(parsed)) return [];
        entries = parsed;
      } catch {
        return [];
      }
    } else {
      entries = trimmed.split(',').map((s) => s.trim());
    }
  } else {
    return [];
  }

  const valid = new Set<string>();
  for (const item of entries) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim();
    const match = TIME_PATTERN.exec(cleaned);
    if (!match) continue;
    valid.add(`${match[1]}:${match[2]}`);
  }

  return Array.from(valid).sort();
}

/**
 * Validate optional alert priority override (ntfy scale: 1..5).
 */
export function normalizeAlertPriority(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 5) return null;
  return num;
}

/**
 * Extract YYYY-MM-DD key from a courseEndDate (preserving date-only ISO inputs
 * without shifting across timezones).
 */
export function getCourseEndDateKey(
  courseEndDate: Date | string | null | undefined,
): string | null {
  if (!courseEndDate) return null;
  if (typeof courseEndDate === 'string') {
    const dateOnlyMatch = /^(\d{4}-\d{2}-\d{2})/.exec(courseEndDate.trim());
    if (dateOnlyMatch) return dateOnlyMatch[1];
  }
  const date = courseEndDate instanceof Date ? courseEndDate : new Date(courseEndDate);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function isCourseEnded(
  courseEndDate: Date | string | null | undefined,
  now: Date,
  timeZone?: string | null,
): boolean {
  const endKey = getCourseEndDateKey(courseEndDate);
  if (!endKey) return false;
  const todayKey = getLocalDateParts(now, resolveReminderTimeZone(timeZone)).dateKey;
  return endKey < todayKey;
}

export interface ComputedScheduleStatus {
  dosesGivenToday: number;
  dosesScheduledToday: number;
  nextScheduledAt: string | null;
  activeSlotKey: string;
  activeSlotDateKey: string;
  activeSlotTime: string;
  carryOver: boolean;
  targetMinutes: number;
  elapsedMinutes: number;
  remainingMinutes: number;
  progress: number;
  habitDays: HabitDaySummary[];
  missedSlots: ScheduledSlotItem[];
  streak: number;
}

interface InternalSlot {
  slotKey: string;
  dateKey: string;
  time: string;
  slotMs: number;
  skipped: boolean;
  boundLog: { id: string | null; ms: number } | null;
}

/**
 * Compute OpenTodo-Habits-inspired continuous task/slot timing across days.
 *
 * Key guarantees:
 * 1. An unsatisfied slot (e.g. 11:30 PM) stays active/overdue past midnight and
 *    even past the midpoint until either completed/skipped OR the next scheduled
 *    reminder actually arrives.
 * 2. Unattributed doses (e.g. given at 1:00 AM after an 11:30 PM slot) bind to
 *    their closest midpoint window across days WITHOUT clamping at midnight, so
 *    a late night dose satisfies 11:30 PM instead of stealing the next morning slot.
 * 3. Explicit `scheduledFor` binds 1-to-1 for exact late check-ins and backfills.
 * 4. Skipped slots keep habit streaks alive without inflating kept counts.
 */
export function computeScheduleStatus(params: {
  scheduleTimes: readonly string[];
  doseTimes?: readonly Date[];
  doseLogs?: readonly DoseLogEntry[];
  skippedSlotKeys?: readonly string[];
  now: Date;
  timeZone?: string | null;
  historyDays?: number;
}): ComputedScheduleStatus {
  const tz = resolveReminderTimeZone(params.timeZone);
  const { scheduleTimes, now } = params;
  const nowMs = now.getTime();
  const today = getLocalDateParts(now, tz);
  const historyDays = Math.max(2, Math.min(31, params.historyDays ?? 7));

  const normalizedLogs: Array<{ id: string | null; ms: number; scheduledFor: string | null }> = [];
  if (params.doseLogs && params.doseLogs.length > 0) {
    for (const log of params.doseLogs) {
      const ms = log.time.getTime();
      if (!Number.isFinite(ms)) continue;
      normalizedLogs.push({
        id: log.id ?? null,
        ms,
        scheduledFor: isValidSlotKey(log.scheduledFor) ? log.scheduledFor.trim() : null,
      });
    }
  } else if (params.doseTimes && params.doseTimes.length > 0) {
    for (const d of params.doseTimes) {
      const ms = d.getTime();
      if (!Number.isFinite(ms)) continue;
      normalizedLogs.push({ id: null, ms, scheduledFor: null });
    }
  }
  normalizedLogs.sort((a, b) => a.ms - b.ms);

  const skipSet = new Set(
    (params.skippedSlotKeys ?? [])
      .filter((k) => isValidSlotKey(k))
      .map((k) => k.trim()),
  );

  // Build chronological slots from `today - historyDays` through `tomorrow + 1`
  // so midpoint boundaries exist cleanly on both edges of the visible 7-day window.
  const firstDayOffset = -historyDays;
  const lastDayOffset = 1;
  const slots: InternalSlot[] = [];

  const slotMs = (
    dateParts: { year: number; month: number; day: number },
    hhmm: string,
  ): number => {
    const [hh, mm] = hhmm.split(':').map(Number);
    return zonedTimeToUtcMs(dateParts.year, dateParts.month, dateParts.day, hh, mm, tz);
  };

  for (let offset = firstDayOffset; offset <= lastDayOffset; offset++) {
    const dp = shiftDateParts(today.year, today.month, today.day, offset);
    for (const hhmm of scheduleTimes) {
      const key = formatSlotKey(dp, hhmm);
      slots.push({
        slotKey: key,
        dateKey: dp.dateKey,
        time: hhmm,
        slotMs: slotMs(dp, hhmm),
        skipped: skipSet.has(key),
        boundLog: null,
      });
    }
  }

  const slotIndexByKey = new Map<string, number>();
  slots.forEach((slot, idx) => slotIndexByKey.set(slot.slotKey, idx));

  const usedLog = new Array<boolean>(normalizedLogs.length).fill(false);

  // Pass 0: bind explicit `scheduledFor` backfill / task check-in logs directly.
  for (let lIdx = 0; lIdx < normalizedLogs.length; lIdx++) {
    const log = normalizedLogs[lIdx];
    if (!log.scheduledFor) continue;
    const sIdx = slotIndexByKey.get(log.scheduledFor);
    if (sIdx === undefined) continue;
    const slot = slots[sIdx];
    if (!slot.boundLog) {
      slot.boundLog = { id: log.id, ms: log.ms };
      slot.skipped = false; // explicit logged dose supersedes skip
      usedLog[lIdx] = true;
    }
  }

  // Pass 1: assign remaining unattributed logs by midpoint windows across the
  // continuous multi-day timeline (NO midnight clamp!).
  const visibleStartIdx = scheduleTimes.length; // skips extra leading buffer day
  for (let i = visibleStartIdx; i < slots.length; i++) {
    const slot = slots[i];
    if (slot.boundLog || slot.skipped) continue;
    const prevMs = i > 0 ? slots[i - 1].slotMs : slot.slotMs - 86_400_000;
    const nextMs = i + 1 < slots.length ? slots[i + 1].slotMs : slot.slotMs + 86_400_000;
    const windowStart = Math.floor((prevMs + slot.slotMs) / 2);
    const windowEnd = Math.floor((slot.slotMs + nextMs) / 2);

    const matchIdx = normalizedLogs.findIndex(
      (log, lIdx) => !usedLog[lIdx] && log.ms >= windowStart && log.ms < windowEnd,
    );
    if (matchIdx !== -1) {
      slot.boundLog = { id: normalizedLogs[matchIdx].id, ms: normalizedLogs[matchIdx].ms };
      usedLog[matchIdx] = true;
    }
  }

  // Pass 2: assign any remaining unattributed same-day logs (e.g. a very early
  // second dose taken before the midpoint boundary) to the earliest unsatisfied
  // slot on that local day.
  for (let lIdx = 0; lIdx < normalizedLogs.length; lIdx++) {
    if (usedLog[lIdx]) continue;
    const log = normalizedLogs[lIdx];
    const logDateKey = getLocalDateParts(new Date(log.ms), tz).dateKey;
    const slot = slots.find((s) => s.dateKey === logDateKey && !s.boundLog && !s.skipped);
    if (slot) {
      slot.boundLog = { id: log.id, ms: log.ms };
      usedLog[lIdx] = true;
    }
  }

  // Active slot selection ("only reset once it reaches the next reminder"):
  // Find the latest slot whose scheduled time has arrived (slotMs <= nowMs).
  let latestPastIdx = -1;
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].slotMs <= nowMs) {
      latestPastIdx = i;
    } else {
      break;
    }
  }

  const hasLaterSatisfiedSlot =
    latestPastIdx !== -1 &&
    slots.some((s, idx) => idx > latestPastIdx && (Boolean(s.boundLog) || s.skipped));

  let activeIdx: number;
  if (
    latestPastIdx !== -1 &&
    !slots[latestPastIdx].boundLog &&
    !slots[latestPastIdx].skipped &&
    !hasLaterSatisfiedSlot
  ) {
    // Keep the most recent past slot open/overdue across midnight & midpoint until
    // completed/skipped, the next scheduled reminder arrives, or a newer slot is
    // logged early.
    activeIdx = latestPastIdx;
  } else {
    // Otherwise pick the earliest unsatisfied slot strictly after latestPastIdx
    const startSearch = Math.max(0, latestPastIdx + 1);
    const nextUnsatisfied = slots.findIndex(
      (s, idx) => idx >= startSearch && !s.boundLog && !s.skipped,
    );
    activeIdx = nextUnsatisfied !== -1 ? nextUnsatisfied : slots.length - 1;
  }

  const activeSlot = slots[activeIdx];
  const prevSlotMs = activeIdx > 0 ? slots[activeIdx - 1].slotMs : activeSlot.slotMs - 86_400_000;
  const targetMinutes = Math.max(1, Math.round((activeSlot.slotMs - prevSlotMs) / 60_000));
  const elapsedMinutes = Math.max(0, Math.round((nowMs - prevSlotMs) / 60_000));
  const remainingMinutes = Math.round((activeSlot.slotMs - nowMs) / 60_000);
  const progress = Math.max(0, elapsedMinutes / targetMinutes);

  // Build visible 7-day habit summaries (oldest -> newest, ending on today)
  const historyDateKeys: string[] = [];
  for (let offset = -(historyDays - 1); offset <= 0; offset++) {
    historyDateKeys.push(shiftDateParts(today.year, today.month, today.day, offset).dateKey);
  }

  const classifySlotItem = (slot: InternalSlot, idx: number): ScheduledSlotItem => {
    let status: ScheduledSlotStatus;
    if (slot.boundLog) {
      status = slot.boundLog.ms > slot.slotMs + LATE_GRACE_MS ? 'done_late' : 'done';
    } else if (slot.skipped) {
      status = 'skipped';
    } else if (idx === activeIdx) {
      const prevMs = idx > 0 ? slots[idx - 1].slotMs : slot.slotMs - 86_400_000;
      const intervalMs = Math.max(60_000, slot.slotMs - prevMs);
      if (nowMs >= slot.slotMs + intervalMs * OVERDUE_RATIO) {
        status = 'overdue';
      } else if (nowMs >= slot.slotMs) {
        status = 'due';
      } else {
        status = 'upcoming';
      }
    } else if (idx < activeIdx && slot.slotMs <= nowMs) {
      status = 'missed';
    } else {
      status = 'upcoming';
    }

    return {
      slotKey: slot.slotKey,
      dateKey: slot.dateKey,
      time: slot.time,
      scheduledAt: new Date(slot.slotMs).toISOString(),
      status,
      loggedAt: slot.boundLog ? new Date(slot.boundLog.ms).toISOString() : null,
      medicineLogId: slot.boundLog?.id ?? null,
    };
  };

  const habitDays: HabitDaySummary[] = historyDateKeys.map((dateKey) => {
    const daySlots = slots
      .map((slot, idx) => ({ slot, idx }))
      .filter(({ slot }) => slot.dateKey === dateKey)
      .map(({ slot, idx }) => classifySlotItem(slot, idx));

    const kept = daySlots.filter((s) => s.status === 'done' || s.status === 'done_late').length;
    const skipped = daySlots.filter((s) => s.status === 'skipped').length;
    const missed = daySlots.filter((s) => s.status === 'missed').length;
    const total = daySlots.length;
    const isToday = dateKey === today.dateKey;

    let status: HabitDayStatus;
    if (kept === total && total > 0) {
      status = 'done';
    } else if (skipped > 0 && kept === 0 && missed === 0) {
      status = 'skipped';
    } else if (kept > 0 && kept + skipped === total) {
      status = 'done';
    } else if (missed > 0) {
      status = kept > 0 ? 'partial' : 'missed';
    } else if (isToday) {
      status = kept > 0 ? 'partial' : 'today';
    } else {
      status = 'pending';
    }

    return { dateKey, kept, skipped, missed, total, status, slots: daySlots };
  });

  // Collect unresolved missed slots across the visible history window (newest first)
  const missedSlots: ScheduledSlotItem[] = habitDays
    .flatMap((d) => d.slots)
    .filter((s) => s.status === 'missed')
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));

  // Today's satisfied slot count (late previous-night doses belong to yesterday!)
  const todaySummary = habitDays[habitDays.length - 1];
  const dosesGivenToday = todaySummary
    ? todaySummary.slots.filter((s) => s.status === 'done' || s.status === 'done_late').length
    : 0;

  // Streak (OpenTodo rule): walk backwards from yesterday (plus today if fully done).
  // Kept days increment streak; skipped-only days preserve chain without incrementing;
  // missed days break the streak.
  let streak = 0;
  for (let i = habitDays.length - 1; i >= 0; i--) {
    const day = habitDays[i];
    if (i === habitDays.length - 1) {
      if (day.status === 'done' && day.kept > 0) {
        streak += 1;
      }
      // Incomplete today never breaks yesterday's running streak
      continue;
    }
    if (day.missed > 0) {
      break;
    }
    if (day.kept > 0) {
      streak += 1;
    }
    // Skipped-only day keeps the chain intact without incrementing
  }

  return {
    dosesGivenToday,
    dosesScheduledToday: scheduleTimes.length,
    nextScheduledAt: new Date(activeSlot.slotMs).toISOString(),
    activeSlotKey: activeSlot.slotKey,
    activeSlotDateKey: activeSlot.dateKey,
    activeSlotTime: activeSlot.time,
    carryOver: activeSlot.dateKey < today.dateKey,
    targetMinutes,
    elapsedMinutes,
    remainingMinutes,
    progress,
    habitDays,
    missedSlots,
    streak,
  };
}
