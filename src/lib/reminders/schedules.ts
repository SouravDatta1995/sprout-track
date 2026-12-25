const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface LocalDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateKey: string;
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
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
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
  targetMinutes: number;
  elapsedMinutes: number;
  remainingMinutes: number;
  progress: number;
}

/**
 * Compute reminder timing and daily dose adherence for a fixed-time schedule
 * (e.g. ["08:00", "20:00"]) in the configured timezone.
 */
export function computeScheduleStatus(params: {
  scheduleTimes: readonly string[];
  doseTimes: readonly Date[];
  now: Date;
  timeZone?: string | null;
}): ComputedScheduleStatus {
  const tz = resolveReminderTimeZone(params.timeZone);
  const { scheduleTimes, doseTimes, now } = params;
  const nowMs = now.getTime();
  const today = getLocalDateParts(now, tz);

  const doseMsList = doseTimes
    .map((d) => d.getTime())
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);

  let dosesGivenToday = 0;
  for (const ms of doseMsList) {
    if (getLocalDateParts(new Date(ms), tz).dateKey === today.dateKey) {
      dosesGivenToday += 1;
    }
  }

  const slotMs = (
    dateParts: { year: number; month: number; day: number },
    hhmm: string,
  ): number => {
    const [hh, mm] = hhmm.split(':').map(Number);
    return zonedTimeToUtcMs(dateParts.year, dateParts.month, dateParts.day, hh, mm, tz);
  };

  const yesterday = shiftDateParts(today.year, today.month, today.day, -1);
  const tomorrow = shiftDateParts(today.year, today.month, today.day, 1);

  const yesterdayLast = slotMs(yesterday, scheduleTimes[scheduleTimes.length - 1]);
  const todaySlots = scheduleTimes.map((hhmm) => slotMs(today, hhmm));
  const tomorrowFirst = slotMs(tomorrow, scheduleTimes[0]);

  const timeline = [yesterdayLast, ...todaySlots, tomorrowFirst];

  const todayStartMs = zonedTimeToUtcMs(today.year, today.month, today.day, 0, 0, tz);
  const tomorrowStartMs = zonedTimeToUtcMs(
    tomorrow.year,
    tomorrow.month,
    tomorrow.day,
    0,
    0,
    tz,
  );

  // Partition today's slots with midpoint boundaries so early doses (>60m before
  // a slot) match their intended slot instead of being swallowed by the prior one.
  // Clamp the first slot's start to local midnight so a late dose from yesterday
  // evening does not steal today's morning slot, and extend the last slot's end
  // to tomorrow's midnight so late-evening doses still count today.
  const windows = todaySlots.map((_, idx) => {
    const timelineIdx = idx + 1;
    const prevSlotMs = timeline[timelineIdx - 1];
    const currentSlotMs = timeline[timelineIdx];
    const nextSlotMs = timeline[timelineIdx + 1];

    const midpointStart = Math.floor((prevSlotMs + currentSlotMs) / 2);
    const midpointEnd = Math.floor((currentSlotMs + nextSlotMs) / 2);

    return {
      start: idx === 0 ? Math.max(todayStartMs, midpointStart) : midpointStart,
      end: idx === todaySlots.length - 1 ? Math.max(tomorrowStartMs, midpointEnd) : midpointEnd,
    };
  });

  const firstWindowStart = windows[0].start;
  const lastWindowEnd = windows[windows.length - 1].end;
  const eligibleDoses = doseMsList.filter(
    (ms) => ms >= firstWindowStart && ms < lastWindowEnd,
  );
  const usedDose = new Array<boolean>(eligibleDoses.length).fill(false);
  const satisfied = new Array<boolean>(todaySlots.length).fill(false);

  // Pass 1: 1-to-1 match each slot with the earliest unused dose in its window.
  for (let i = 0; i < todaySlots.length; i++) {
    const { start, end } = windows[i];
    const matchIdx = eligibleDoses.findIndex(
      (ms, dIdx) => !usedDose[dIdx] && ms >= start && ms < end,
    );
    if (matchIdx !== -1) {
      usedDose[matchIdx] = true;
      satisfied[i] = true;
    }
  }

  // Pass 2: assign any remaining unused eligible doses (e.g. given even earlier
  // than the midpoint boundary) to the earliest unsatisfied today slot.
  for (let dIdx = 0; dIdx < eligibleDoses.length; dIdx++) {
    if (usedDose[dIdx]) continue;
    const slotIdx = satisfied.indexOf(false);
    if (slotIdx === -1) break;
    usedDose[dIdx] = true;
    satisfied[slotIdx] = true;
  }

  // Pick the earliest today slot that has not been satisfied.
  const firstUnsatisfiedIdx = satisfied.indexOf(false);
  const targetIndex =
    firstUnsatisfiedIdx === -1 ? timeline.length - 1 : firstUnsatisfiedIdx + 1;

  const targetSlotMs = timeline[targetIndex];
  const prevSlotMs = timeline[targetIndex - 1];
  const targetMinutes = Math.max(1, Math.round((targetSlotMs - prevSlotMs) / 60_000));
  const elapsedMinutes = Math.max(0, Math.round((nowMs - prevSlotMs) / 60_000));
  const remainingMinutes = Math.round((targetSlotMs - nowMs) / 60_000);
  const progress = Math.max(0, elapsedMinutes / targetMinutes);

  return {
    dosesGivenToday,
    dosesScheduledToday: scheduleTimes.length,
    nextScheduledAt: new Date(targetSlotMs).toISOString(),
    targetMinutes,
    elapsedMinutes,
    remainingMinutes,
    progress,
  };
}
