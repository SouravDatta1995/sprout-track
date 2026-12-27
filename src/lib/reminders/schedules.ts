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
  label?: string;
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

/**
 * Validate optional doses-per-day target (`1..24`).
 */
export function normalizeDosesPerDay(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 24) return null;
  return num;
}

/**
 * Format a gap in minutes compactly for subtitles/helpers (e.g. `6h`, `1h 30m`, `45m`).
 */
export function formatGapDuration(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export interface ComputedDailyCountStatus extends ComputedScheduleStatus {
  gapMinutes: number;
  dosesPerDay: number;
}

/**
 * Count-and-gap medication scheduler (no fixed clock times):
 * - Counts the number of doses given per local calendar day (`0/3`, `1/3`, ...).
 * - Calculates the next due time strictly from the gap since the last actual dose
 *   (`lastDose + gapMinutes`). Once today's target count is reached, rests until
 *   `max(startOfTomorrow, lastDose + gapMinutes)` so no extra alerts fire today.
 * - Supports OpenTodo-style 7-day habit threads, skips, streaks, and backfills
 *   using local day slot keys (`YYYY-MM-DDT00:01` .. `YYYY-MM-DDT00:0N`).
 */
export function computeDailyCountStatus(params: {
  dosesPerDay: number;
  gapMinutes?: number | null;
  doseTimes?: readonly Date[];
  doseLogs?: readonly DoseLogEntry[];
  skippedSlotKeys?: readonly string[];
  now: Date;
  timeZone?: string | null;
  historyDays?: number;
}): ComputedDailyCountStatus {
  const tz = resolveReminderTimeZone(params.timeZone);
  const dosesPerDay = Math.max(1, Math.min(24, Math.floor(params.dosesPerDay)));
  const gapMinutes =
    typeof params.gapMinutes === 'number' &&
    Number.isFinite(params.gapMinutes) &&
    params.gapMinutes > 0
      ? Math.round(params.gapMinutes)
      : Math.max(1, Math.round(1440 / dosesPerDay));
  const gapMs = gapMinutes * 60_000;
  const now = params.now;
  const nowMs = now.getTime();
  const today = getLocalDateParts(now, tz);
  const tomorrow = shiftDateParts(today.year, today.month, today.day, 1);
  const startOfTomorrowMs = zonedTimeToUtcMs(
    tomorrow.year,
    tomorrow.month,
    tomorrow.day,
    0,
    0,
    tz,
  );
  const historyDays = Math.max(2, Math.min(31, params.historyDays ?? 7));

  const normalizedLogs: Array<{ id: string | null; ms: number; scheduledFor: string | null; dateKey: string }> = [];
  if (params.doseLogs && params.doseLogs.length > 0) {
    for (const log of params.doseLogs) {
      const ms = log.time.getTime();
      if (!Number.isFinite(ms)) continue;
      const sf = isValidSlotKey(log.scheduledFor) ? log.scheduledFor.trim() : null;
      const dateKey = sf ? sf.slice(0, 10) : getLocalDateParts(new Date(ms), tz).dateKey;
      normalizedLogs.push({ id: log.id ?? null, ms, scheduledFor: sf, dateKey });
    }
  } else if (params.doseTimes && params.doseTimes.length > 0) {
    for (const d of params.doseTimes) {
      const ms = d.getTime();
      if (!Number.isFinite(ms)) continue;
      normalizedLogs.push({
        id: null,
        ms,
        scheduledFor: null,
        dateKey: getLocalDateParts(new Date(ms), tz).dateKey,
      });
    }
  }
  normalizedLogs.sort((a, b) => a.ms - b.ms);

  const lastDoseMs =
    normalizedLogs.length > 0 ? normalizedLogs[normalizedLogs.length - 1].ms : null;

  const logsByDay = new Map<string, typeof normalizedLogs>();
  for (const log of normalizedLogs) {
    const bucket = logsByDay.get(log.dateKey) ?? [];
    bucket.push(log);
    logsByDay.set(log.dateKey, bucket);
  }

  const skipsByDay = new Map<string, string[]>();
  for (const rawKey of params.skippedSlotKeys ?? []) {
    if (!isValidSlotKey(rawKey)) continue;
    const key = rawKey.trim();
    const dayKey = key.slice(0, 10);
    const list = skipsByDay.get(dayKey) ?? [];
    if (!list.includes(key)) list.push(key);
    skipsByDay.set(dayKey, list);
  }

  const todayLogs = logsByDay.get(today.dateKey) ?? [];
  const todaySkipKeys = skipsByDay.get(today.dateKey) ?? [];
  const dosesGivenToday = todayLogs.length;
  // Cap kept count per day when evaluating whether today's quota is complete
  const todaySatisfied = Math.min(dosesPerDay, dosesGivenToday) + todaySkipKeys.length;

  let nextDueMs: number;
  let targetMinutes: number;
  let elapsedMinutes: number;
  let remainingMinutes: number;
  let progress: number;

  if (todaySatisfied >= dosesPerDay) {
    // Daily target met: stay calm until tomorrow (and still honor the gap since last dose).
    nextDueMs =
      lastDoseMs !== null
        ? Math.max(startOfTomorrowMs, lastDoseMs + gapMs)
        : startOfTomorrowMs;
    targetMinutes =
      lastDoseMs !== null
        ? Math.max(1, Math.round((nextDueMs - lastDoseMs) / 60_000))
        : gapMinutes;
    elapsedMinutes =
      lastDoseMs !== null
        ? Math.max(0, Math.round((nowMs - lastDoseMs) / 60_000))
        : 0;
    remainingMinutes = Math.round((nextDueMs - nowMs) / 60_000);
    progress = Math.max(0, elapsedMinutes / targetMinutes);
    if (nowMs < startOfTomorrowMs && progress >= 0.8) {
      // Never show approaching/due/overdue when today's dose count is already complete.
      progress = 0.79;
    }
  } else if (lastDoseMs === null) {
    // No dose ever recorded: ready to start today's first dose now.
    nextDueMs = nowMs;
    targetMinutes = gapMinutes;
    elapsedMinutes = gapMinutes;
    remainingMinutes = 0;
    progress = 1;
  } else {
    // More doses remaining today: calculate next due strictly from lastDose + gap.
    nextDueMs = lastDoseMs + gapMs;
    targetMinutes = gapMinutes;
    elapsedMinutes = Math.max(0, Math.round((nowMs - lastDoseMs) / 60_000));
    remainingMinutes = Math.round((nextDueMs - nowMs) / 60_000);
    progress = Math.max(0, elapsedMinutes / targetMinutes);
  }

  // Build visible 7-day habit summaries (oldest -> newest, ending on today)
  const historyDateKeys: string[] = [];
  for (let offset = -(historyDays - 1); offset <= 0; offset++) {
    historyDateKeys.push(shiftDateParts(today.year, today.month, today.day, offset).dateKey);
  }

  const habitDays: HabitDaySummary[] = historyDateKeys.map((dateKey) => {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dayLogs = logsByDay.get(dateKey) ?? [];
    const daySkips = skipsByDay.get(dateKey) ?? [];
    const isToday = dateKey === today.dateKey;
    const isPastDay = dateKey < today.dateKey;

    const usedLog = new Array<boolean>(dayLogs.length).fill(false);
    const usedSkip = new Set<string>();

    const slotDefs = Array.from({ length: dosesPerDay }, (_, idx) => {
      const mm = String(idx + 1).padStart(2, '0');
      const time = `00:${mm}`;
      return {
        idx,
        slotKey: `${dateKey}T${time}`,
        time,
        label: `Dose ${idx + 1}`,
        scheduledMs: zonedTimeToUtcMs(y, m, d, 0, idx + 1, tz),
        boundLog: null as { id: string | null; ms: number } | null,
        skipKey: null as string | null,
      };
    });

    // Pass 0: bind exact scheduledFor matches first
    for (const def of slotDefs) {
      const matchIdx = dayLogs.findIndex(
        (log, lIdx) => !usedLog[lIdx] && log.scheduledFor === def.slotKey,
      );
      if (matchIdx !== -1) {
        def.boundLog = { id: dayLogs[matchIdx].id, ms: dayLogs[matchIdx].ms };
        usedLog[matchIdx] = true;
      } else if (daySkips.includes(def.slotKey)) {
        def.skipKey = def.slotKey;
        usedSkip.add(def.slotKey);
      }
    }

    // Pass 1: fill remaining slots chronologically with any other logs on that day
    for (const def of slotDefs) {
      if (def.boundLog || def.skipKey) continue;
      const matchIdx = dayLogs.findIndex((_log, lIdx) => !usedLog[lIdx]);
      if (matchIdx !== -1) {
        def.boundLog = { id: dayLogs[matchIdx].id, ms: dayLogs[matchIdx].ms };
        usedLog[matchIdx] = true;
      }
    }

    // Pass 2: fill remaining empty slots with any remaining skip keys for that day
    for (const def of slotDefs) {
      if (def.boundLog || def.skipKey) continue;
      const nextSkip = daySkips.find((k) => !usedSkip.has(k));
      if (nextSkip) {
        def.skipKey = nextSkip;
        usedSkip.add(nextSkip);
      }
    }

    let firstOpenTodayAssigned = false;
    const slots: ScheduledSlotItem[] = slotDefs.map((def) => {
      let status: ScheduledSlotStatus;
      if (def.boundLog) {
        status = 'done';
      } else if (def.skipKey) {
        status = 'skipped';
      } else if (isPastDay) {
        status = 'missed';
      } else if (isToday && !firstOpenTodayAssigned) {
        firstOpenTodayAssigned = true;
        if (progress >= 1 + OVERDUE_RATIO) {
          status = 'overdue';
        } else if (progress >= 1) {
          status = 'due';
        } else {
          status = 'upcoming';
        }
      } else {
        status = 'upcoming';
      }

      return {
        slotKey: def.skipKey ?? def.slotKey,
        dateKey,
        time: def.time,
        label: def.label,
        scheduledAt: new Date(isToday && !def.boundLog ? nextDueMs : def.scheduledMs).toISOString(),
        status,
        loggedAt: def.boundLog ? new Date(def.boundLog.ms).toISOString() : null,
        medicineLogId: def.boundLog?.id ?? null,
      };
    });

    const kept = slots.filter((s) => s.status === 'done').length;
    const skipped = slots.filter((s) => s.status === 'skipped').length;
    const missed = slots.filter((s) => s.status === 'missed').length;
    const total = dosesPerDay;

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

    return { dateKey, kept, skipped, missed, total, status, slots };
  });

  const missedSlots: ScheduledSlotItem[] = habitDays
    .flatMap((d) => d.slots)
    .filter((s) => s.status === 'missed')
    .sort((a, b) => {
      const dateCmp = b.dateKey.localeCompare(a.dateKey);
      return dateCmp !== 0 ? dateCmp : a.slotKey.localeCompare(b.slotKey);
    });

  // OpenTodo streak rule: walk backwards from yesterday (+ today if complete).
  let streak = 0;
  for (let i = habitDays.length - 1; i >= 0; i--) {
    const day = habitDays[i];
    if (i === habitDays.length - 1) {
      if (day.status === 'done' && day.kept > 0) {
        streak += 1;
      }
      continue;
    }
    if (day.missed > 0) {
      break;
    }
    if (day.kept > 0) {
      streak += 1;
    }
  }

  const todaySummary = habitDays[habitDays.length - 1];
  const nextTodayOpen = todaySummary?.slots.find(
    (s) => s.status === 'due' || s.status === 'overdue' || s.status === 'upcoming',
  );

  return {
    dosesGivenToday,
    dosesScheduledToday: dosesPerDay,
    dosesPerDay,
    gapMinutes,
    nextScheduledAt: new Date(nextDueMs).toISOString(),
    activeSlotKey: nextTodayOpen?.slotKey ?? `${today.dateKey}T00:01`,
    activeSlotDateKey: today.dateKey,
    activeSlotTime: nextTodayOpen?.label ?? 'Dose 1',
    carryOver: false,
    targetMinutes,
    elapsedMinutes,
    remainingMinutes,
    progress,
    habitDays,
    missedSlots,
    streak,
  };
}
