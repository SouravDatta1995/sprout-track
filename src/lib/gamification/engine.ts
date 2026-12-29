import { parseIntervalMinutes } from '@/src/lib/reminders/intervals';
import {
  computeDailyCountStatus,
  getLocalDateParts,
  normalizeDosesPerDay,
  parseScheduleTimes,
  resolveReminderTimeZone,
  slotKeyToUtcDate,
} from '@/src/lib/reminders/schedules';
import { REMINDER_THRESHOLDS } from '@/src/lib/reminders/status';
import {
  ALL_TASK_KEYS,
  DEFAULT_ACTIVITY_META,
  MAX_TASK_POINTS,
  MIN_TASK_POINTS,
  clampInt,
} from './constants';
import type {
  BadgeActivityFilter,
  BadgeEvaluationResult,
  CaretakerStanding,
  GamificationBabyInfo,
  GamificationBadgeDefinition,
  GamificationCaretakerInfo,
  GamificationConfigData,
  GamificationMedicineInfo,
  GamificationPriority,
  GamificationTaskKey,
  LastScoreResult,
  LogScoreStatus,
  PausedDayInfo,
  PriorityTableEntry,
  RawGamificationEvent,
  ScoredEvent,
  TaskOverride,
  TeamStats,
  WeeklyGamificationSummary,
} from './types';

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const MEMORY_TASKS: ReadonlySet<GamificationTaskKey> = new Set(['note', 'milestone', 'photo']);

export interface WeekBounds {
  weekStartKey: string;
  weekEndKey: string;
  weekStartUtc: Date;
  weekEndUtc: Date; // Inclusive end of last day (start of day after weekEnd - 1ms)
  dayKeys: string[];
  timeZone: string;
}

export function isValidDateKey(raw: string | null | undefined): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  return DATE_KEY_PATTERN.test(raw.trim());
}

/** Shift a `"YYYY-MM-DD"` calendar key by `deltaDays` (timezone-free UTC calendar math). */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) return dateKey;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  const y = d.getUTCFullYear().toString().padStart(4, '0');
  const m = (d.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = d.getUTCDate().toString().padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Return day of week (0 = Sunday .. 6 = Saturday) for a calendar dateKey. */
export function getDayOfWeekForDateKey(dateKey: string): number {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) return 0;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay();
}

/** Convert local `"YYYY-MM-DD"` midnight in `timeZone` to a UTC `Date`. */
export function dateKeyToUtcStart(dateKey: string, timeZone: string): Date {
  const resolved = slotKeyToUtcDate(`${dateKey}T00:00`, timeZone);
  if (resolved) return resolved;
  return new Date(`${dateKey}T00:00:00.000Z`);
}

/** Compute the 7-day week bounds containing `referenceDate` (or starting at `explicitStartKey`). */
export function getWeekBounds(params: {
  referenceDate?: Date;
  weekStartKey?: string | null;
  weekStartsOn?: number;
  timeZone?: string | null;
}): WeekBounds {
  const tz = resolveReminderTimeZone(params.timeZone);
  const weekStartsOn = clampInt(params.weekStartsOn ?? 0, 0, 6);
  let startKey: string;

  if (params.weekStartKey && isValidDateKey(params.weekStartKey)) {
    const trimmed = params.weekStartKey.trim();
    const dow = getDayOfWeekForDateKey(trimmed);
    const diff = (dow - weekStartsOn + 7) % 7;
    startKey = shiftDateKey(trimmed, -diff);
  } else {
    const local = getLocalDateParts(params.referenceDate ?? new Date(), tz);
    const dow = getDayOfWeekForDateKey(local.dateKey);
    const diff = (dow - weekStartsOn + 7) % 7;
    startKey = shiftDateKey(local.dateKey, -diff);
  }

  const dayKeys: string[] = [];
  for (let i = 0; i < 7; i++) {
    dayKeys.push(shiftDateKey(startKey, i));
  }
  const endKey = dayKeys[6];
  const nextWeekStartKey = shiftDateKey(startKey, 7);
  const weekStartUtc = dateKeyToUtcStart(startKey, tz);
  const weekEndUtc = new Date(dateKeyToUtcStart(nextWeekStartKey, tz).getTime() - 1);

  return {
    weekStartKey: startKey,
    weekEndKey: endKey,
    weekStartUtc,
    weekEndUtc,
    dayKeys,
    timeZone: tz,
  };
}

export function isNightHour(localHour: number, nightStartHour: number, nightEndHour: number): boolean {
  if (nightStartHour === nightEndHour) return false;
  if (nightStartHour > nightEndHour) {
    // Wraps midnight (default 22..5)
    return localHour >= nightStartHour || localHour < nightEndHour;
  }
  return localHour >= nightStartHour && localHour < nightEndHour;
}

export interface ResolvedTaskRule {
  priority: GamificationPriority;
  basePoints: number;
  onTrackBonus: number;
  dailyCap: number | null;
  backfillPenaltyEnabled: boolean;
}

/** Resolve priority, basePoints, onTrackBonus, dailyCap, and penalty flag for one event/task. */
export function resolveTaskRule(
  taskKey: GamificationTaskKey,
  config: GamificationConfigData,
  opts?: {
    medicineId?: string | null;
    medicineAlertPriority?: number | null;
    customActivityName?: string | null;
  },
): ResolvedTaskRule {
  const meta = DEFAULT_ACTIVITY_META[taskKey];
  let priority: GamificationPriority = meta.priority;

  if (taskKey === 'medicine' && typeof opts?.medicineAlertPriority === 'number' && opts.medicineAlertPriority >= 4) {
    priority = 5;
  }

  const findOverride = (
    targetType: TaskOverride['targetType'],
    targetKey: string,
    caseInsensitive = false,
  ): TaskOverride | undefined => {
    const needle = caseInsensitive ? targetKey.toLowerCase() : targetKey;
    return config.taskOverrides.find((o) => {
      if (o.targetType !== targetType) return false;
      return caseInsensitive ? o.targetKey.toLowerCase() === needle : o.targetKey === needle;
    });
  };

  const activityOverride = findOverride('activity', taskKey);
  const medicineOverride =
    taskKey === 'medicine' && opts?.medicineId ? findOverride('medicine', opts.medicineId) : undefined;
  const customOverride =
    taskKey === 'play' && opts?.customActivityName
      ? findOverride('custom_activity', opts.customActivityName.trim(), true)
      : undefined;

  if (activityOverride?.priority) priority = activityOverride.priority;
  if (customOverride?.priority) priority = customOverride.priority;
  if (medicineOverride?.priority) priority = medicineOverride.priority;

  const pRule = config.priorityDefaults[String(priority) as '1' | '2' | '3' | '4' | '5'];

  let basePoints = pRule.basePoints;
  let onTrackBonus = pRule.onTrackBonus;
  let backfillPenaltyEnabled =
    activityOverride?.backfillPenaltyEnabled ??
    (priority === meta.priority ? meta.backfillPenaltyEnabled : pRule.backfillPenaltyEnabled);
  let dailyCap: number | null = meta.dailyCap;

  for (const ov of [activityOverride, customOverride, medicineOverride]) {
    if (!ov) continue;
    if (ov.basePoints !== undefined) basePoints = ov.basePoints;
    if (ov.onTrackBonus !== undefined) onTrackBonus = ov.onTrackBonus;
    if (ov.dailyCap !== undefined) dailyCap = ov.dailyCap;
    if (ov.backfillPenaltyEnabled !== undefined) backfillPenaltyEnabled = ov.backfillPenaltyEnabled;
  }

  return {
    priority,
    basePoints: clampInt(basePoints, MIN_TASK_POINTS, MAX_TASK_POINTS),
    onTrackBonus: clampInt(onTrackBonus, 0, 25),
    dailyCap: dailyCap === null ? null : clampInt(dailyCap, 1, 100),
    backfillPenaltyEnabled,
  };
}

export function buildPriorityTable(config: GamificationConfigData): PriorityTableEntry[] {
  return ALL_TASK_KEYS.map((taskKey) => {
    const rule = resolveTaskRule(taskKey, config);
    return {
      taskKey,
      label: DEFAULT_ACTIVITY_META[taskKey].label,
      priority: rule.priority,
      basePoints: rule.basePoints,
      onTrackBonus: rule.onTrackBonus,
      backfillPenaltyEnabled: rule.backfillPenaltyEnabled,
      dailyCap: rule.dailyCap,
    };
  }).sort((a, b) => b.priority - a.priority || b.basePoints - a.basePoints || a.label.localeCompare(b.label));
}

function deduplicateEvents(rawEvents: readonly RawGamificationEvent[]): {
  scorable: RawGamificationEvent[];
  baselineFeedByBaby: Map<string, number[]>;
  baselineDiaperByBaby: Map<string, number[]>;
  baselinePumpByBaby: Map<string, number[]>;
} {
  const solidFeedIds = new Set<string>();
  for (const e of rawEvents) {
    if (e.sourceTable === 'FeedLog' && e.taskKey === 'food') {
      solidFeedIds.add(e.id);
    }
  }

  // Collapse breastfeeding sessions sharing a sessionId to 1 scorable feed event
  const breastSessions = new Map<string, RawGamificationEvent>();
  const nonSessionEvents: RawGamificationEvent[] = [];

  for (const e of rawEvents) {
    if (e.sourceTable === 'FeedLog' && e.sessionId) {
      const existing = breastSessions.get(e.sessionId);
      if (!existing) {
        breastSessions.set(e.sessionId, e);
      } else {
        const nextEventTime =
          e.eventTime.getTime() >= existing.eventTime.getTime() ? e.eventTime : existing.eventTime;
        const nextCreatedAt =
          e.createdAt.getTime() >= existing.createdAt.getTime() ? e.createdAt : existing.createdAt;
        breastSessions.set(e.sessionId, {
          ...existing,
          id: e.eventTime.getTime() >= existing.eventTime.getTime() ? e.id : existing.id,
          eventTime: nextEventTime,
          createdAt: nextCreatedAt,
          caretakerId: existing.caretakerId ?? e.caretakerId,
        });
      }
    } else {
      nonSessionEvents.push(e);
    }
  }

  const merged = [...nonSessionEvents, ...breastSessions.values()].sort(
    (a, b) => a.eventTime.getTime() - b.eventTime.getTime() || a.id.localeCompare(b.id),
  );

  const baselineFeedByBaby = new Map<string, number[]>();
  const baselineDiaperByBaby = new Map<string, number[]>();
  const baselinePumpByBaby = new Map<string, number[]>();
  const pushTime = (map: Map<string, number[]>, babyId: string, ms: number) => {
    const arr = map.get(babyId);
    if (arr) arr.push(ms);
    else map.set(babyId, [ms]);
  };

  const scorable: RawGamificationEvent[] = [];
  for (const e of merged) {
    const ms = e.eventTime.getTime();
    if (
      (e.sourceTable === 'FeedLog' && e.taskKey === 'feed') ||
      (e.sourceTable === 'FeedLog' && e.taskKey === 'food' && e.countsForFeedReminder) ||
      (e.sourceTable === 'FoodLog' && e.countsForFeedReminder && !e.linkedFeedLogId)
    ) {
      pushTime(baselineFeedByBaby, e.babyId, ms);
    }
    if (e.sourceTable === 'DiaperLog') {
      pushTime(baselineDiaperByBaby, e.babyId, ms);
    }
    if (e.sourceTable === 'PumpLog') {
      pushTime(baselinePumpByBaby, e.babyId, ms);
    }

    // Dedup / exclusion rules for XP scoring
    if (e.isAutoFromPump) continue;
    if (e.sourceTable === 'FoodLog' && e.linkedFeedLogId && solidFeedIds.has(e.linkedFeedLogId)) {
      continue;
    }
    scorable.push(e);
  }

  for (const map of [baselineFeedByBaby, baselineDiaperByBaby, baselinePumpByBaby]) {
    for (const arr of map.values()) arr.sort((a, b) => a - b);
  }

  return { scorable, baselineFeedByBaby, baselineDiaperByBaby, baselinePumpByBaby };
}

function findPrevTimestamp(sortedTimes: readonly number[] | undefined, targetMs: number): number | null {
  if (!sortedTimes || sortedTimes.length === 0) return null;
  let prev: number | null = null;
  for (const t of sortedTimes) {
    if (t < targetMs) prev = t;
    else break;
  }
  return prev;
}

function resolveMedicineGapMinutes(med: GamificationMedicineInfo): {
  dosesPerDay: number;
  gapMinutes: number;
} | null {
  const scheduleTimes = parseScheduleTimes(med.scheduleTimes);
  const dosesPerDay =
    normalizeDosesPerDay(med.dosesPerDay) ??
    (scheduleTimes.length > 0 ? scheduleTimes.length : null);
  const explicitGap = parseIntervalMinutes(med.doseMinTime);
  if (dosesPerDay) {
    return {
      dosesPerDay,
      gapMinutes: explicitGap ?? Math.max(1, Math.round(1440 / dosesPerDay)),
    };
  }
  if (explicitGap) {
    return {
      dosesPerDay: Math.max(1, Math.min(24, Math.round(1440 / explicitGap))),
      gapMinutes: explicitGap,
    };
  }
  return null;
}

export interface ComputeWeeklyInput {
  config: GamificationConfigData;
  bounds: WeekBounds;
  now: Date;
  babies: readonly GamificationBabyInfo[];
  caretakers: readonly GamificationCaretakerInfo[];
  medicines: readonly GamificationMedicineInfo[];
  badges: readonly GamificationBadgeDefinition[];
  pausedDays: readonly PausedDayInfo[];
  events: readonly RawGamificationEvent[];
}

export interface ComputeWeeklyOutput {
  summary: WeeklyGamificationSummary;
  scoredEvents: ScoredEvent[];
}

export function computeWeeklyGamification(input: ComputeWeeklyInput): ComputeWeeklyOutput {
  const { config, bounds, now, babies, caretakers, medicines, badges, pausedDays, events } = input;
  const tz = bounds.timeZone;
  const nowMs = now.getTime();
  const isCurrentWeek = nowMs >= bounds.weekStartUtc.getTime() && nowMs <= bounds.weekEndUtc.getTime();
  const isClosedWeek = nowMs > bounds.weekEndUtc.getTime();
  const todayDateKey = getLocalDateParts(now, tz).dateKey;

  const weekDaySet = new Set(bounds.dayKeys);
  const activePausedDays = pausedDays.filter((p) => weekDaySet.has(p.dateKey));
  const pausedSet = new Set(activePausedDays.map((p) => p.dateKey));
  const isTodayPaused = pausedSet.has(todayDateKey);
  const activeDaysInWeek = Math.max(0, 7 - pausedSet.size);

  const caretakerById = new Map<string, GamificationCaretakerInfo>();
  for (const c of caretakers) caretakerById.set(c.id, c);

  const isSystemOrUnassigned = (caretakerId: string | null): boolean => {
    if (!caretakerId) return true;
    const c = caretakerById.get(caretakerId);
    return !c || c.loginId === '00';
  };

  const babyById = new Map<string, GamificationBabyInfo>();
  for (const b of babies) babyById.set(b.id, b);

  const { scorable, baselineFeedByBaby, baselineDiaperByBaby, baselinePumpByBaby } = deduplicateEvents(events);

  // Build medicine dose-level on-time evaluation & missed slot counts mirroring status.ts (count_gap)
  const medLogOnTimeMap = new Map<string, boolean>();
  const medBaselineByMedId = new Map<string, number[]>();
  const medGapByMedId = new Map<string, number>();
  let medicineMissedSlots = 0;
  let medicineOnTimeTeam = 0;
  let medicineDueTeam = 0;

  for (const med of medicines) {
    if (!med.active) continue;
    const schedule = resolveMedicineGapMinutes(med);
    if (!schedule) continue;
    medGapByMedId.set(med.id, schedule.gapMinutes);

    const sortedDoseTimes = med.recentDoseLogs
      .map((l) => (l.time instanceof Date ? l.time : new Date(l.time)).getTime())
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    medBaselineByMedId.set(med.id, sortedDoseTimes);

    // Evaluate logged doses in the week against gap * 1.25
    const overdueFactor = REMINDER_THRESHOLDS.overdue;
    for (const log of med.recentDoseLogs) {
      const dt = log.time instanceof Date ? log.time : new Date(log.time);
      const ms = dt.getTime();
      if (!Number.isFinite(ms)) continue;
      const localDate = getLocalDateParts(dt, tz).dateKey;
      if (!weekDaySet.has(localDate) || pausedSet.has(localDate)) continue;

      const prevMs = findPrevTimestamp(sortedDoseTimes, ms);
      if (prevMs === null) {
        medLogOnTimeMap.set(log.id, true);
        medicineDueTeam += 1;
        medicineOnTimeTeam += 1;
      } else {
        const onTime = ms <= prevMs + schedule.gapMinutes * 60_000 * overdueFactor;
        medLogOnTimeMap.set(log.id, onTime);
        medicineDueTeam += 1;
        if (onTime) medicineOnTimeTeam += 1;
      }
    }

    // Count unlogged missed slots using status.ts's computeDailyCountStatus (excludes MedicineSlotSkip)
    const refNow = isClosedWeek ? bounds.weekEndUtc : now;
    const computed = computeDailyCountStatus({
      dosesPerDay: schedule.dosesPerDay,
      gapMinutes: schedule.gapMinutes,
      doseLogs: med.recentDoseLogs.map((l) => ({
        id: l.id,
        time: l.time instanceof Date ? l.time : new Date(l.time),
        scheduledFor: l.scheduledFor,
      })),
      skippedSlotKeys: med.skippedSlotKeys,
      now: refNow,
      timeZone: tz,
      historyDays: 14,
    });

    for (const slot of computed.missedSlots) {
      if (weekDaySet.has(slot.dateKey) && !pausedSet.has(slot.dateKey)) {
        medicineMissedSlots += 1;
        medicineDueTeam += 1;
      }
    }
  }

  // Track night logs per (babyId, localDateKey, caretakerId) for Morning Relief handoff check
  const nightLogsByBabyDate = new Map<string, Map<string, number>>();
  for (const e of scorable) {
    if (e.isExternallyImported || isSystemOrUnassigned(e.caretakerId)) continue;
    const parts = getLocalDateParts(e.eventTime, tz);
    if (!isNightHour(parts.hour, config.nightStartHour, config.nightEndHour)) continue;
    // Map overnight hours < nightEndHour to the same morning's dateKey, and >= nightStartHour to next morning's dateKey
    const morningKey = parts.hour >= config.nightStartHour ? shiftDateKey(parts.dateKey, 1) : parts.dateKey;
    const mapKey = `${e.babyId}::${morningKey}`;
    let inner = nightLogsByBabyDate.get(mapKey);
    if (!inner) {
      inner = new Map();
      nightLogsByBabyDate.set(mapKey, inner);
    }
    inner.set(e.caretakerId!, (inner.get(e.caretakerId!) ?? 0) + 1);
  }

  // Score week events chronologically
  const capCounters = new Map<string, number>();
  const handoffDailyCounters = new Map<string, number>();
  const lastNonSystemByBaby = new Map<string, { caretakerId: string; ms: number }>();
  const morningReliefCredited = new Set<string>();

  const scoredEvents: ScoredEvent[] = [];

  for (const e of scorable) {
    const ms = e.eventTime.getTime();
    const parts = getLocalDateParts(e.eventTime, tz);
    const inWeek = weekDaySet.has(parts.dateKey);

    const isSys = isSystemOrUnassigned(e.caretakerId);
    const isNight = isNightHour(parts.hour, config.nightStartHour, config.nightEndHour);
    const isPausedDay = pausedSet.has(parts.dateKey);

    // Update shift handoff tracker even on lookback events (within 48h prior)
    const prevNonSys = lastNonSystemByBaby.get(e.babyId);

    if (!inWeek) {
      if (!isSys && !e.isExternallyImported) {
        lastNonSystemByBaby.set(e.babyId, { caretakerId: e.caretakerId!, ms });
      }
      continue;
    }

    const rule = resolveTaskRule(e.taskKey, config, {
      medicineId: e.medicineId,
      medicineAlertPriority: e.medicineAlertPriority,
      customActivityName: e.customActivityName,
    });

    // Determine reminder on-track eligibility
    let isReminderEvent = false;
    let reminderOnTime: boolean | null = null;
    if (!isPausedDay) {
      if (e.taskKey === 'feed' || e.taskKey === 'diaper' || e.taskKey === 'pump') {
        const baby = babyById.get(e.babyId);
        const warningRaw =
          e.taskKey === 'feed'
            ? baby?.feedWarningTime
            : e.taskKey === 'diaper'
              ? baby?.diaperWarningTime
              : baby?.pumpWarningTime;
        const intervalMin = parseIntervalMinutes(warningRaw);
        if (intervalMin) {
          isReminderEvent = true;
          const baseline =
            e.taskKey === 'feed'
              ? baselineFeedByBaby.get(e.babyId)
              : e.taskKey === 'diaper'
                ? baselineDiaperByBaby.get(e.babyId)
                : baselinePumpByBaby.get(e.babyId);
          const prevMs = findPrevTimestamp(baseline, ms);
          if (prevMs === null) {
            reminderOnTime = true;
          } else {
            reminderOnTime = ms <= prevMs + intervalMin * 60_000 * REMINDER_THRESHOLDS.overdue;
          }
        }
      } else if (e.taskKey === 'medicine' && e.medicineId && medLogOnTimeMap.has(e.id)) {
        isReminderEvent = true;
        reminderOnTime = medLogOnTimeMap.get(e.id) ?? null;
      }
    }

    const lagMinutes = Math.max(0, (e.createdAt.getTime() - ms) / 60_000);

    // Externally imported rows remain baseline-only
    if (e.isExternallyImported) {
      scoredEvents.push({
        id: e.id,
        sourceTable: e.sourceTable,
        taskKey: e.taskKey,
        babyId: e.babyId,
        caretakerId: e.caretakerId,
        isSystemOrUnassigned: isSys,
        eventTime: e.eventTime.toISOString(),
        createdAt: e.createdAt.toISOString(),
        dateKey: parts.dateKey,
        isPausedDay,
        isNight,
        priority: rule.priority,
        basePoints: rule.basePoints,
        penaltyPct: 0,
        onTrackEligible: false,
        onTrackBonus: 0,
        handoffBonus: 0,
        totalPoints: 0,
        status: 'excluded',
        dailyCapped: false,
        isReminderEvent,
        reminderOnTime,
        lagMinutes: Math.round(lagMinutes),
        customActivityName: e.customActivityName ?? null,
        medicineId: e.medicineId ?? null,
      });
      continue;
    }

    // Per-baby daily cap key
    const capGroup = `${e.caretakerId ?? 'system'}::${e.babyId}::${e.taskKey}::${parts.dateKey}`;
    const usedToday = capCounters.get(capGroup) ?? 0;
    const isCapped = rule.dailyCap !== null && usedToday >= rule.dailyCap;
    capCounters.set(capGroup, usedToday + 1);

    let status: LogScoreStatus = 'prompt';
    let penaltyPct = 0;
    let onTrackBonus = 0;
    let handoffBonus = 0;
    let totalPoints = 0;

    if (isCapped) {
      status = 'capped';
    } else {
      const onTrackEligible = isReminderEvent && reminderOnTime === true;
      if (!rule.backfillPenaltyEnabled || lagMinutes <= config.timelyWindowMinutes) {
        status = 'prompt';
        onTrackBonus = onTrackEligible ? rule.onTrackBonus : 0;
        totalPoints = rule.basePoints + onTrackBonus;
      } else if (lagMinutes <= config.tier1LateMinutes) {
        status = 'backfill_light';
        penaltyPct = config.tier1PenaltyPct;
        totalPoints = Math.round(rule.basePoints * (1 - penaltyPct / 100));
      } else {
        status = 'backfill_late';
        penaltyPct = config.tier2PenaltyPct;
        totalPoints = Math.round(rule.basePoints * (1 - penaltyPct / 100));
      }

      // Smooth Handoff / Relay Bonus (only between distinct non-system caretakers)
      if (!isSys && config.handoffBonusPoints > 0 && config.handoffMaxPerDay > 0) {
        const handoffKey = `${e.caretakerId}::${parts.dateKey}`;
        const usedHandoffs = handoffDailyCounters.get(handoffKey) ?? 0;
        if (usedHandoffs < config.handoffMaxPerDay) {
          let qualifiesRelay = false;
          let qualifiesMorningRelief = false;

          if (prevNonSys && prevNonSys.caretakerId !== e.caretakerId && ms - prevNonSys.ms <= SIX_HOURS_MS && ms > prevNonSys.ms) {
            qualifiesRelay = true;
          }

          if (!qualifiesRelay && parts.hour >= 5 && parts.hour < 10) {
            const reliefKey = `${e.babyId}::${parts.dateKey}`;
            if (!morningReliefCredited.has(reliefKey)) {
              const nightMap = nightLogsByBabyDate.get(reliefKey);
              if (nightMap) {
                for (const [nightCtId, count] of nightMap.entries()) {
                  if (nightCtId !== e.caretakerId && count >= 2) {
                    qualifiesMorningRelief = true;
                    morningReliefCredited.add(reliefKey);
                    break;
                  }
                }
              }
            }
          }

          if (qualifiesRelay || qualifiesMorningRelief) {
            handoffBonus = config.handoffBonusPoints;
            totalPoints += handoffBonus;
            handoffDailyCounters.set(handoffKey, usedHandoffs + 1);
          }
        }
      }

      // Clamp every scored non-capped single log strictly to [10, 100]
      totalPoints = clampInt(totalPoints, MIN_TASK_POINTS, MAX_TASK_POINTS);
    }

    if (!isSys) {
      lastNonSystemByBaby.set(e.babyId, { caretakerId: e.caretakerId!, ms });
    }

    scoredEvents.push({
      id: e.id,
      sourceTable: e.sourceTable,
      taskKey: e.taskKey,
      babyId: e.babyId,
      caretakerId: e.caretakerId,
      isSystemOrUnassigned: isSys,
      eventTime: e.eventTime.toISOString(),
      createdAt: e.createdAt.toISOString(),
      dateKey: parts.dateKey,
      isPausedDay,
      isNight,
      priority: rule.priority,
      basePoints: rule.basePoints,
      penaltyPct,
      onTrackEligible: isReminderEvent && reminderOnTime === true,
      onTrackBonus,
      handoffBonus,
      totalPoints,
      status,
      dailyCapped: isCapped,
      isReminderEvent,
      reminderOnTime,
      lagMinutes: Math.round(lagMinutes),
      customActivityName: e.customActivityName ?? null,
      medicineId: e.medicineId ?? null,
    });
  }

  // Live current-week pending-overdue check for interval reminders
  let pendingOverdueCount = 0;
  if (isCurrentWeek && !isTodayPaused) {
    for (const baby of babies) {
      const checks: Array<{ raw: string | null; times: number[] | undefined }> = [
        { raw: baby.feedWarningTime, times: baselineFeedByBaby.get(baby.id) },
        { raw: baby.diaperWarningTime, times: baselineDiaperByBaby.get(baby.id) },
        { raw: baby.pumpWarningTime, times: baselinePumpByBaby.get(baby.id) },
      ];
      for (const chk of checks) {
        const intervalMin = parseIntervalMinutes(chk.raw);
        if (!intervalMin || !chk.times || chk.times.length === 0) continue;
        const latestMs = chk.times[chk.times.length - 1];
        if (nowMs - latestMs <= FORTY_EIGHT_HOURS_MS && nowMs > latestMs + intervalMin * 60_000 * REMINDER_THRESHOLDS.overdue) {
          pendingOverdueCount += 1;
        }
      }
    }
  }

  // Aggregate per-caretaker and team stats
  interface MutableStanding extends CaretakerStanding {
    daySet: Set<string>;
  }
  const standingMap = new Map<string, MutableStanding>();
  for (const c of caretakers) {
    if (c.loginId === '00') continue;
    standingMap.set(c.id, {
      caretakerId: c.id,
      name: c.name,
      badgeColor: c.badgeColor,
      type: c.type,
      rank: 1,
      isCoLeader: false,
      weeklyXp: 0,
      projectedBadgeBonus: 0,
      totalWithBadges: 0,
      logCount: 0,
      dayLogs: 0,
      nightLogs: 0,
      activeDays: 0,
      onTimeCount: 0,
      reminderTotal: 0,
      onTimeRate: null,
      promptCount: 0,
      promptEligibleCount: 0,
      promptRate: null,
      handoffCount: 0,
      memoryLogs: 0,
      medicineOnTimeCount: 0,
      medicineReminderTotal: 0,
      medicineOnTimeRate: null,
      activityCounts: {},
      daySet: new Set(),
    });
  }

  let baseTeamXp = 0;
  let teamDayLogs = 0;
  let teamNightLogs = 0;
  let teamTotalLogs = 0;
  let intervalOnTimeTeam = 0;
  let intervalDueTeam = 0;
  const caretakersByDay = new Map<string, Set<string>>();

  for (const ev of scoredEvents) {
    if (ev.status === 'excluded') continue;
    baseTeamXp += ev.totalPoints;
    teamTotalLogs += 1;
    if (ev.isNight) teamNightLogs += 1;
    else teamDayLogs += 1;

    if (ev.isReminderEvent && ev.taskKey !== 'medicine' && !ev.isPausedDay) {
      intervalDueTeam += 1;
      if (ev.reminderOnTime) intervalOnTimeTeam += 1;
    }

    if (!ev.isSystemOrUnassigned && ev.caretakerId) {
      const s = standingMap.get(ev.caretakerId);
      if (s) {
        s.weeklyXp += ev.totalPoints;
        s.logCount += 1;
        if (ev.isNight) s.nightLogs += 1;
        else s.dayLogs += 1;
        s.daySet.add(ev.dateKey);
        s.activityCounts[ev.taskKey] = (s.activityCounts[ev.taskKey] ?? 0) + 1;
        if (MEMORY_TASKS.has(ev.taskKey)) s.memoryLogs += 1;
        if (ev.handoffBonus > 0) s.handoffCount += 1;

        if (ev.isReminderEvent && !ev.isPausedDay) {
          s.reminderTotal += 1;
          if (ev.reminderOnTime) s.onTimeCount += 1;
          if (ev.taskKey === 'medicine') {
            s.medicineReminderTotal += 1;
            if (ev.reminderOnTime) s.medicineOnTimeCount += 1;
          }
        }

        const rule = resolveTaskRule(ev.taskKey, config, {
          medicineId: ev.medicineId,
          customActivityName: ev.customActivityName,
        });
        if (!ev.dailyCapped && rule.backfillPenaltyEnabled) {
          s.promptEligibleCount += 1;
          if (ev.status === 'prompt') s.promptCount += 1;
        }
      }

      let dayCaretakers = caretakersByDay.get(ev.dateKey);
      if (!dayCaretakers) {
        dayCaretakers = new Set();
        caretakersByDay.set(ev.dateKey, dayCaretakers);
      }
      dayCaretakers.add(ev.caretakerId);
    }
  }

  for (const s of standingMap.values()) {
    s.activeDays = s.daySet.size;
    s.onTimeRate = s.reminderTotal > 0 ? Math.round((s.onTimeCount / s.reminderTotal) * 100) : null;
    s.promptRate = s.promptEligibleCount > 0 ? Math.round((s.promptCount / s.promptEligibleCount) * 100) : null;
    s.medicineOnTimeRate =
      s.medicineReminderTotal > 0
        ? Math.round((s.medicineOnTimeCount / s.medicineReminderTotal) * 100)
        : null;
  }

  const totalDueEvents = intervalDueTeam + medicineDueTeam + pendingOverdueCount;
  const totalOnTimeEvents = intervalOnTimeTeam + medicineOnTimeTeam;
  const teamOnTimeRate =
    totalDueEvents > 0 ? Math.round((totalOnTimeEvents / totalDueEvents) * 100) : null;
  const medicineOnTimeRate =
    medicineDueTeam > 0 ? Math.round((medicineOnTimeTeam / medicineDueTeam) * 100) : null;

  const distinctCaretakers = [...standingMap.values()].filter((s) => s.logCount > 0).length;
  let multiCaretakerDays = 0;
  for (const ctSet of caretakersByDay.values()) {
    if (ctSet.size >= 2) multiCaretakerDays += 1;
  }

  const standings = [...standingMap.values()].map(({ daySet: _ignored, ...rest }) => rest);

  // Evaluate badges
  const getCaretakerMetric = (
    s: CaretakerStanding,
    metric: GamificationBadgeDefinition['metric'],
    activityFilter: BadgeActivityFilter | null,
  ): { value: number | null; count: number } => {
    switch (metric) {
      case 'total_points':
        return { value: s.weeklyXp, count: s.logCount };
      case 'log_count':
        return { value: s.logCount, count: s.logCount };
      case 'activity_type_count':
        if (activityFilter === 'memory_logs') return { value: s.memoryLogs, count: s.memoryLogs };
        if (activityFilter) {
          const c = s.activityCounts[activityFilter] ?? 0;
          return { value: c, count: c };
        }
        return { value: 0, count: 0 };
      case 'night_logs':
        return { value: s.nightLogs, count: s.nightLogs };
      case 'on_time_rate':
        return { value: s.onTimeRate, count: s.reminderTotal };
      case 'medicine_on_time_rate':
        return { value: s.medicineOnTimeRate, count: s.medicineReminderTotal };
      case 'prompt_log_rate':
        return { value: s.promptRate, count: s.promptEligibleCount };
      case 'active_days':
        return { value: s.activeDays, count: s.logCount };
      case 'handoff_count':
        return { value: s.handoffCount, count: s.handoffCount };
      case 'distinct_caretakers':
        return { value: distinctCaretakers, count: s.logCount };
      case 'multi_caretaker_days':
        return { value: multiCaretakerDays, count: s.logCount };
    }
  };

  const getTeamMetric = (
    metric: GamificationBadgeDefinition['metric'],
    activityFilter: BadgeActivityFilter | null,
  ): { value: number | null; count: number } => {
    switch (metric) {
      case 'total_points':
        return { value: baseTeamXp, count: teamTotalLogs };
      case 'log_count':
        return { value: teamTotalLogs, count: teamTotalLogs };
      case 'activity_type_count': {
        if (activityFilter === 'memory_logs') {
          const c = scoredEvents.filter((e) => e.status !== 'excluded' && MEMORY_TASKS.has(e.taskKey)).length;
          return { value: c, count: c };
        }
        if (activityFilter) {
          const c = scoredEvents.filter((e) => e.status !== 'excluded' && e.taskKey === activityFilter).length;
          return { value: c, count: c };
        }
        return { value: 0, count: 0 };
      }
      case 'night_logs':
        return { value: teamNightLogs, count: teamNightLogs };
      case 'on_time_rate':
        return { value: teamOnTimeRate, count: totalDueEvents };
      case 'medicine_on_time_rate':
        return { value: medicineOnTimeRate, count: medicineDueTeam };
      case 'prompt_log_rate': {
        const eligible = scoredEvents.filter((e) => e.status !== 'excluded' && !e.dailyCapped);
        if (eligible.length === 0) return { value: null, count: 0 };
        const prompt = eligible.filter((e) => e.status === 'prompt').length;
        return { value: Math.round((prompt / eligible.length) * 100), count: eligible.length };
      }
      case 'active_days': {
        const uniqueDays = new Set(scoredEvents.filter((e) => e.status !== 'excluded').map((e) => e.dateKey));
        return { value: uniqueDays.size, count: teamTotalLogs };
      }
      case 'handoff_count':
        return {
          value: standings.reduce((sum, s) => sum + s.handoffCount, 0),
          count: standings.reduce((sum, s) => sum + s.handoffCount, 0),
        };
      case 'distinct_caretakers':
        return { value: distinctCaretakers, count: distinctCaretakers };
      case 'multi_caretaker_days':
        return { value: multiCaretakerDays, count: multiCaretakerDays };
    }
  };

  const badgeResults: BadgeEvaluationResult[] = [];
  let teamBadgeBonus = 0;

  for (const badge of [...badges].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))) {
    if (!badge.active) continue;

    // Built-in Steady Rhythm tracks config.teamAccuracyGoal dynamically
    const effectiveThreshold =
      badge.slug === 'steady-rhythm' ? config.teamAccuracyGoal : badge.threshold;

    let earned = false;
    let winnerIds: string[] = [];
    let currentValue: number | null = null;
    let targetValue: number | null = effectiveThreshold;
    let progressPct = 0;

    if (badge.scope === 'team') {
      const m = getTeamMetric(badge.metric, badge.activityFilter);
      currentValue = m.value;
      const meetsMinLogs = m.count >= badge.minLogs;
      const tagTeamOk = badge.slug === 'tag-team' ? distinctCaretakers >= 2 : true;
      if (meetsMinLogs && tagTeamOk && m.value !== null) {
        if (badge.operator === 'lte' && effectiveThreshold !== null) {
          earned = m.value <= effectiveThreshold;
          progressPct = effectiveThreshold === 0 ? (earned ? 100 : 0) : earned ? 100 : clampInt((effectiveThreshold / Math.max(m.value, 1)) * 100, 0, 99);
        } else if (effectiveThreshold !== null) {
          earned = m.value >= effectiveThreshold;
          progressPct = effectiveThreshold <= 0 ? 100 : clampInt((m.value / effectiveThreshold) * 100, 0, 100);
        } else {
          earned = m.value > 0;
          progressPct = earned ? 100 : 0;
        }
      } else if (effectiveThreshold && m.value !== null && effectiveThreshold > 0) {
        progressPct = clampInt((m.value / effectiveThreshold) * 100, 0, 99);
      }

      if (earned) {
        winnerIds = standings.filter((s) => s.logCount > 0).map((s) => s.caretakerId);
        teamBadgeBonus += badge.bonusPoints;
        for (const s of standings) {
          if (winnerIds.includes(s.caretakerId)) {
            s.projectedBadgeBonus += badge.bonusPoints;
          }
        }
      }
    } else if (badge.scope === 'qualifier') {
      let bestVal: number | null = null;
      for (const s of standings) {
        const m = getCaretakerMetric(s, badge.metric, badge.activityFilter);
        if (m.value !== null && (bestVal === null || m.value > bestVal)) bestVal = m.value;
        if (m.count < badge.minLogs || m.value === null) continue;
        const ok =
          badge.operator === 'lte' && effectiveThreshold !== null
            ? m.value <= effectiveThreshold
            : effectiveThreshold !== null
              ? m.value >= effectiveThreshold
              : m.value > 0;
        if (ok) {
          winnerIds.push(s.caretakerId);
          s.projectedBadgeBonus += badge.bonusPoints;
        }
      }
      earned = winnerIds.length > 0;
      currentValue = bestVal;
      if (effectiveThreshold && bestVal !== null && effectiveThreshold > 0) {
        progressPct = clampInt((bestVal / effectiveThreshold) * 100, 0, 100);
      }
    } else {
      // winner scope — tie-friendly co-winners!
      const candidates: Array<{ id: string; value: number }> = [];
      let bestRaw: number | null = null;
      for (const s of standings) {
        const m = getCaretakerMetric(s, badge.metric, badge.activityFilter);
        if (m.value !== null && (bestRaw === null || m.value > bestRaw)) bestRaw = m.value;
        if (m.count < badge.minLogs || m.value === null) continue;
        if (effectiveThreshold !== null) {
          if (badge.operator === 'lte' && m.value > effectiveThreshold) continue;
          if ((badge.operator === 'gte' || badge.operator === 'highest') && m.value < effectiveThreshold) continue;
        }
        if (m.value <= 0 && badge.operator === 'highest') continue;
        candidates.push({ id: s.caretakerId, value: m.value });
      }
      if (candidates.length > 0) {
        const best =
          badge.operator === 'lte'
            ? Math.min(...candidates.map((c) => c.value))
            : Math.max(...candidates.map((c) => c.value));
        winnerIds = candidates.filter((c) => c.value === best).map((c) => c.id);
        earned = winnerIds.length > 0;
        currentValue = best;
        targetValue = effectiveThreshold ?? best;
        progressPct = 100;
        for (const s of standings) {
          if (winnerIds.includes(s.caretakerId)) {
            s.projectedBadgeBonus += badge.bonusPoints;
          }
        }
      } else {
        currentValue = bestRaw;
        if (effectiveThreshold && bestRaw !== null && effectiveThreshold > 0) {
          progressPct = clampInt((bestRaw / effectiveThreshold) * 100, 0, 99);
        }
      }
    }

    const winnerNames = winnerIds
      .map((id) => caretakerById.get(id)?.name)
      .filter((n): n is string => Boolean(n));

    badgeResults.push({
      badgeId: badge.id,
      slug: badge.slug,
      name: badge.name,
      description: badge.description,
      icon: badge.icon,
      colorId: badge.colorId,
      scope: badge.scope,
      metric: badge.metric,
      activityFilter: badge.activityFilter,
      operator: badge.operator,
      threshold: effectiveThreshold,
      minLogs: badge.minLogs,
      bonusPoints: badge.bonusPoints,
      rewardNote: badge.rewardNote,
      isBuiltIn: badge.isBuiltIn,
      active: badge.active,
      earned,
      winnerCaretakerIds: winnerIds,
      winnerNames,
      currentValue,
      targetValue,
      progressPct,
    });
  }

  // Finalize leaderboard totals & tie-friendly ranks
  for (const s of standings) {
    s.totalWithBadges = s.weeklyXp + s.projectedBadgeBonus;
  }
  standings.sort(
    (a, b) =>
      b.totalWithBadges - a.totalWithBadges ||
      b.weeklyXp - a.weeklyXp ||
      (b.onTimeRate ?? -1) - (a.onTimeRate ?? -1) ||
      a.name.localeCompare(b.name),
  );

  let currentRank = 1;
  for (let i = 0; i < standings.length; i++) {
    if (i > 0 && standings[i].totalWithBadges < standings[i - 1].totalWithBadges) {
      currentRank = i + 1;
    }
    standings[i].rank = currentRank;
  }

  const topScore = standings.length > 0 ? standings[0].totalWithBadges : 0;
  const leaderCaretakerIds =
    topScore > 0 ? standings.filter((s) => s.totalWithBadges === topScore).map((s) => s.caretakerId) : [];
  for (const s of standings) {
    s.isCoLeader = leaderCaretakerIds.length > 1 && leaderCaretakerIds.includes(s.caretakerId);
  }

  const effectiveTeamXpGoal =
    activeDaysInWeek === 0 ? 0 : Math.round(config.teamXpGoal * (activeDaysInWeek / 7));
  const totalTeamXp = baseTeamXp + teamBadgeBonus;
  const xpProgressPct =
    effectiveTeamXpGoal <= 0 ? (activeDaysInWeek === 0 ? 0 : 100) : clampInt((totalTeamXp / effectiveTeamXpGoal) * 100, 0, 100);

  const trophyUnlocked =
    activeDaysInWeek > 0 &&
    totalTeamXp >= effectiveTeamXpGoal &&
    (teamOnTimeRate === null || teamOnTimeRate >= config.teamAccuracyGoal);

  const teamStatus: TeamStats['status'] =
    activeDaysInWeek === 0 ? 'paused' : trophyUnlocked ? 'completed' : 'in_progress';

  const teamStats: TeamStats = {
    totalTeamXp,
    baseTeamXp,
    effectiveTeamXpGoal,
    rawTeamXpGoal: config.teamXpGoal,
    xpProgressPct,
    onTimeCount: totalOnTimeEvents,
    totalDueEvents,
    missedMedicineSlots: medicineMissedSlots,
    pendingOverdueCount,
    teamOnTimeRate,
    teamAccuracyGoal: config.teamAccuracyGoal,
    medicineOnTimeCount: medicineOnTimeTeam,
    medicineTotalDue: medicineDueTeam,
    medicineOnTimeRate,
    dayLogs: teamDayLogs,
    nightLogs: teamNightLogs,
    totalLogs: teamTotalLogs,
    distinctCaretakers,
    multiCaretakerDays,
    activeDaysInWeek,
    pausedDaysCount: pausedSet.size,
    trophyUnlocked,
    status: teamStatus,
    teamRewardNote: config.teamRewardNote,
    leaderRewardNote: config.leaderRewardNote,
  };

  return {
    summary: {
      enabled: config.enabled,
      weekStartKey: bounds.weekStartKey,
      weekEndKey: bounds.weekEndKey,
      timeZone: tz,
      weekStartsOn: config.weekStartsOn,
      isCurrentWeek,
      isClosedWeek,
      isLockedSnapshot: false,
      activeBabyCount: babies.length,
      todayDateKey,
      isTodayPaused,
      pausedDays: activePausedDays,
      leaderCaretakerIds,
      teamStats,
      leaderboard: standings,
      badges: badgeResults,
      priorityTable: buildPriorityTable(config),
      config: {
        timelyWindowMinutes: config.timelyWindowMinutes,
        tier1LateMinutes: config.tier1LateMinutes,
        tier1PenaltyPct: config.tier1PenaltyPct,
        tier2PenaltyPct: config.tier2PenaltyPct,
        nightStartHour: config.nightStartHour,
        nightEndHour: config.nightEndHour,
        handoffBonusPoints: config.handoffBonusPoints,
        handoffMaxPerDay: config.handoffMaxPerDay,
        teamXpGoal: config.teamXpGoal,
        teamAccuracyGoal: config.teamAccuracyGoal,
        teamRewardNote: config.teamRewardNote,
        leaderRewardNote: config.leaderRewardNote,
      },
    },
    scoredEvents,
  };
}

export function extractLastScore(scoredEvents: readonly ScoredEvent[], id: string): LastScoreResult | null {
  const found = scoredEvents.find((e) => e.id === id);
  if (!found) return null;
  return {
    id: found.id,
    taskKey: found.taskKey,
    points: found.totalPoints,
    basePoints: found.basePoints,
    penaltyPct: found.penaltyPct,
    onTrackBonus: found.onTrackBonus,
    handoffBonus: found.handoffBonus,
    status: found.status,
    dailyCapped: found.dailyCapped,
    reminderOnTime: found.reminderOnTime,
  };
}
