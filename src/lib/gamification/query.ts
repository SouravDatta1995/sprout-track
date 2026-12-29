import prisma from '@/app/api/db';
import { foodCountsForTimer, parseFeedTimerTypes } from '@/src/utils/feedTimerConfig';
import {
  BUILT_IN_BADGES,
  DEFAULT_PRIORITY_RULES,
  hydrateConfig,
} from './constants';
import {
  computeWeeklyGamification,
  extractLastScore,
  getWeekBounds,
  shiftDateKey,
  type WeekBounds,
} from './engine';
import type {
  BadgeActivityFilter,
  BadgeMetric,
  BadgeOperator,
  BadgeScope,
  EntryScoresResponse,
  GamificationBabyInfo,
  GamificationBadgeDefinition,
  GamificationCaretakerInfo,
  GamificationConfigData,
  GamificationMedicineInfo,
  HallOfFameResponse,
  LastScoreResult,
  RawGamificationEvent,
  WeeklyGamificationSummary,
} from './types';
export type { HallOfFameResponse };

const LOOKBACK_MS = 48 * 60 * 60 * 1000;
const MED_HISTORY_LOOKBACK_MS = 16 * 24 * 60 * 60 * 1000;

export async function getOrCreateGamificationConfig(
  familyId: string,
  preferredTimeZone?: string | null,
): Promise<GamificationConfigData> {
  const existing = await prisma.gamificationConfig.findUnique({
    where: { familyId },
  });
  if (existing) {
    return hydrateConfig(existing);
  }
  const created = await prisma.gamificationConfig.create({
    data: {
      familyId,
      enabled: false,
      weekStartsOn: 0,
      timeZone: preferredTimeZone?.trim() || 'UTC',
      priorityDefaults: JSON.stringify(DEFAULT_PRIORITY_RULES),
      taskOverrides: JSON.stringify([]),
      badgesSeeded: false,
    },
  });
  return hydrateConfig(created);
}

/** Seed built-in starter badges idempotently once per family. */
export async function ensureStarterBadgesSeeded(familyId: string): Promise<void> {
  const config = await prisma.gamificationConfig.findUnique({
    where: { familyId },
    select: { id: true, badgesSeeded: true },
  });
  if (config?.badgesSeeded) return;

  for (const tpl of BUILT_IN_BADGES) {
    if (!tpl.slug) continue;
    await prisma.gamificationBadge.upsert({
      where: {
        familyId_slug: { familyId, slug: tpl.slug },
      },
      create: {
        familyId,
        slug: tpl.slug,
        name: tpl.name,
        description: tpl.description,
        icon: tpl.icon,
        colorId: tpl.colorId,
        scope: tpl.scope,
        metric: tpl.metric,
        activityFilter: tpl.activityFilter,
        operator: tpl.operator,
        threshold: tpl.threshold,
        minLogs: tpl.minLogs,
        bonusPoints: tpl.bonusPoints,
        rewardNote: tpl.rewardNote,
        isBuiltIn: true,
        active: tpl.active,
        sortOrder: tpl.sortOrder,
      },
      update: {},
    });
  }

  if (config) {
    await prisma.gamificationConfig.update({
      where: { id: config.id },
      data: { badgesSeeded: true },
    });
  }
}

export async function listFamilyBadges(familyId: string): Promise<GamificationBadgeDefinition[]> {
  const rows = await prisma.gamificationBadge.findMany({
    where: { familyId },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    icon: r.icon,
    colorId: r.colorId,
    scope: r.scope as BadgeScope,
    metric: r.metric as BadgeMetric,
    activityFilter: (r.activityFilter as BadgeActivityFilter | null) ?? null,
    operator: r.operator as BadgeOperator,
    threshold: r.threshold,
    minLogs: r.minLogs,
    bonusPoints: r.bonusPoints,
    rewardNote: r.rewardNote,
    isBuiltIn: r.isBuiltIn,
    active: r.active,
    sortOrder: r.sortOrder,
  }));
}

async function loadWeekScoringInputs(
  familyId: string,
  bounds: WeekBounds,
  now: Date,
) {
  const queryStart = new Date(bounds.weekStartUtc.getTime() - LOOKBACK_MS);
  const queryEnd = bounds.weekEndUtc;
  const medHistoryStart = new Date(bounds.weekStartUtc.getTime() - MED_HISTORY_LOOKBACK_MS);

  const [
    babies,
    caretakers,
    medicines,
    medSkips,
    badges,
    pausedDays,
    imports,
    feedLogs,
    diaperLogs,
    sleepLogs,
    pumpLogs,
    playLogs,
    bathLogs,
    moodLogs,
    foodLogs,
    medicineLogs,
    medHistoryLogs,
    vaccineLogs,
    measurements,
    notes,
    milestones,
    photos,
  ] = await Promise.all([
    prisma.baby.findMany({
      where: { familyId, deletedAt: null, inactive: false },
      select: {
        id: true,
        firstName: true,
        feedWarningTime: true,
        diaperWarningTime: true,
        pumpWarningTime: true,
        feedTimerTypes: true,
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.caretaker.findMany({
      where: { familyId, deletedAt: null, inactive: false },
      select: { id: true, name: true, loginId: true, badgeColor: true, type: true },
    }),
    prisma.medicine.findMany({
      where: { familyId, deletedAt: null },
      select: {
        id: true,
        name: true,
        babyId: true,
        alertPriority: true,
        doseMinTime: true,
        dosesPerDay: true,
        scheduleTimes: true,
        courseEndDate: true,
        active: true,
        isSupplement: true,
      },
    }),
    prisma.medicineSlotSkip.findMany({
      where: { familyId },
      select: { medicineId: true, slotKey: true },
    }),
    listFamilyBadges(familyId),
    prisma.gamificationPausedDay.findMany({
      where: { familyId, dateKey: { in: bounds.dayKeys } },
      select: { dateKey: true, reason: true },
    }),
    prisma.externalImportRecord.findMany({
      where: { familyId },
      select: { targetRecordId: true },
    }),
    prisma.feedLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: {
        id: true,
        babyId: true,
        caretakerId: true,
        time: true,
        startTime: true,
        endTime: true,
        createdAt: true,
        type: true,
        sessionId: true,
        sourcePumpId: true,
      },
    }),
    prisma.diaperLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, time: true, createdAt: true },
    }),
    prisma.sleepLog.findMany({
      where: {
        familyId,
        deletedAt: null,
        OR: [
          { endTime: { gte: queryStart, lte: queryEnd } },
          { startTime: { gte: queryStart, lte: queryEnd } },
        ],
      },
      select: {
        id: true,
        babyId: true,
        caretakerId: true,
        startTime: true,
        endTime: true,
        createdAt: true,
      },
    }),
    prisma.pumpLog.findMany({
      where: {
        familyId,
        deletedAt: null,
        OR: [
          { endTime: { gte: queryStart, lte: queryEnd } },
          { startTime: { gte: queryStart, lte: queryEnd } },
        ],
      },
      select: {
        id: true,
        babyId: true,
        caretakerId: true,
        startTime: true,
        endTime: true,
        createdAt: true,
      },
    }),
    prisma.playLog.findMany({
      where: {
        familyId,
        deletedAt: null,
        OR: [
          { endTime: { gte: queryStart, lte: queryEnd } },
          { startTime: { gte: queryStart, lte: queryEnd } },
        ],
      },
      select: {
        id: true,
        babyId: true,
        caretakerId: true,
        startTime: true,
        endTime: true,
        type: true,
        activities: true,
        createdAt: true,
      },
    }),
    prisma.bathLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, time: true, createdAt: true },
    }),
    prisma.moodLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, time: true, createdAt: true },
    }),
    prisma.foodLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: {
        id: true,
        babyId: true,
        caretakerId: true,
        time: true,
        feedLogId: true,
        createdAt: true,
      },
    }),
    prisma.medicineLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: {
        id: true,
        babyId: true,
        caretakerId: true,
        medicineId: true,
        time: true,
        scheduledFor: true,
        createdAt: true,
      },
    }),
    prisma.medicineLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: medHistoryStart, lte: queryEnd } },
      select: {
        id: true,
        medicineId: true,
        caretakerId: true,
        time: true,
        scheduledFor: true,
      },
    }),
    prisma.vaccineLog.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, time: true, createdAt: true },
    }),
    prisma.measurement.findMany({
      where: { familyId, deletedAt: null, date: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, date: true, createdAt: true },
    }),
    prisma.note.findMany({
      where: { familyId, deletedAt: null, time: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, time: true, createdAt: true },
    }),
    prisma.milestone.findMany({
      where: { familyId, deletedAt: null, date: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, date: true, createdAt: true },
    }),
    prisma.photo.findMany({
      where: { familyId, deletedAt: null, takenAt: { gte: queryStart, lte: queryEnd } },
      select: { id: true, babyId: true, caretakerId: true, takenAt: true, createdAt: true },
    }),
  ]);

  const importedIds = new Set(imports.map((i) => i.targetRecordId));
  const babyInfoMap = new Map<string, GamificationBabyInfo>();
  for (const b of babies) babyInfoMap.set(b.id, b);

  const medPriorityMap = new Map<string, number | null>();
  const medLogsByMedId = new Map<string, GamificationMedicineInfo['recentDoseLogs']>();
  const medSkipsByMedId = new Map<string, string[]>();

  for (const m of medicines) medPriorityMap.set(m.id, m.alertPriority);
  for (const ml of medHistoryLogs) {
    const arr = medLogsByMedId.get(ml.medicineId);
    const entry = {
      id: ml.id,
      time: ml.time,
      scheduledFor: ml.scheduledFor,
      caretakerId: ml.caretakerId,
    };
    if (arr) arr.push(entry);
    else medLogsByMedId.set(ml.medicineId, [entry]);
  }
  for (const sk of medSkips) {
    const arr = medSkipsByMedId.get(sk.medicineId);
    if (arr) arr.push(sk.slotKey);
    else medSkipsByMedId.set(sk.medicineId, [sk.slotKey]);
  }

  const medInfos: GamificationMedicineInfo[] = medicines.map((m) => ({
    ...m,
    recentDoseLogs: medLogsByMedId.get(m.id) ?? [],
    skippedSlotKeys: medSkipsByMedId.get(m.id) ?? [],
  }));

  const events: RawGamificationEvent[] = [];

  for (const f of feedLogs) {
    const baby = babyInfoMap.get(f.babyId);
    const categories = parseFeedTimerTypes(baby?.feedTimerTypes);
    const countsForFeed = foodCountsForTimer(categories);
    const isSolids = f.type === 'SOLIDS';
    events.push({
      id: f.id,
      sourceTable: 'FeedLog',
      taskKey: isSolids ? 'food' : 'feed',
      babyId: f.babyId,
      caretakerId: f.caretakerId,
      eventTime: f.endTime ?? f.time,
      createdAt: f.createdAt,
      sessionId: f.sessionId,
      isAutoFromPump: Boolean(f.sourcePumpId),
      isExternallyImported: importedIds.has(f.id),
      countsForFeedReminder: isSolids ? countsForFeed : true,
    });
  }

  for (const d of diaperLogs) {
    events.push({
      id: d.id,
      sourceTable: 'DiaperLog',
      taskKey: 'diaper',
      babyId: d.babyId,
      caretakerId: d.caretakerId,
      eventTime: d.time,
      createdAt: d.createdAt,
      isExternallyImported: importedIds.has(d.id),
    });
  }

  for (const s of sleepLogs) {
    events.push({
      id: s.id,
      sourceTable: 'SleepLog',
      taskKey: 'sleep',
      babyId: s.babyId,
      caretakerId: s.caretakerId,
      eventTime: s.endTime ?? s.startTime,
      createdAt: s.createdAt,
      isOpenSleep: s.endTime === null,
      isExternallyImported: importedIds.has(s.id),
    });
  }

  for (const p of pumpLogs) {
    events.push({
      id: p.id,
      sourceTable: 'PumpLog',
      taskKey: 'pump',
      babyId: p.babyId,
      caretakerId: p.caretakerId,
      eventTime: p.endTime ?? p.startTime,
      createdAt: p.createdAt,
      isExternallyImported: importedIds.has(p.id),
    });
  }

  for (const pl of playLogs) {
    events.push({
      id: pl.id,
      sourceTable: 'PlayLog',
      taskKey: 'play',
      babyId: pl.babyId,
      caretakerId: pl.caretakerId,
      eventTime: pl.endTime ?? pl.startTime,
      createdAt: pl.createdAt,
      customActivityName: pl.type === 'CUSTOM' ? pl.activities : null,
      isExternallyImported: importedIds.has(pl.id),
    });
  }

  for (const b of bathLogs) {
    events.push({
      id: b.id,
      sourceTable: 'BathLog',
      taskKey: 'bath',
      babyId: b.babyId,
      caretakerId: b.caretakerId,
      eventTime: b.time,
      createdAt: b.createdAt,
      isExternallyImported: importedIds.has(b.id),
    });
  }

  for (const m of moodLogs) {
    events.push({
      id: m.id,
      sourceTable: 'MoodLog',
      taskKey: 'mood',
      babyId: m.babyId,
      caretakerId: m.caretakerId,
      eventTime: m.time,
      createdAt: m.createdAt,
      isExternallyImported: importedIds.has(m.id),
    });
  }

  for (const fd of foodLogs) {
    const baby = babyInfoMap.get(fd.babyId);
    const categories = parseFeedTimerTypes(baby?.feedTimerTypes);
    events.push({
      id: fd.id,
      sourceTable: 'FoodLog',
      taskKey: 'food',
      babyId: fd.babyId,
      caretakerId: fd.caretakerId,
      eventTime: fd.time,
      createdAt: fd.createdAt,
      linkedFeedLogId: fd.feedLogId,
      isExternallyImported: importedIds.has(fd.id),
      countsForFeedReminder: foodCountsForTimer(categories),
    });
  }

  for (const ml of medicineLogs) {
    events.push({
      id: ml.id,
      sourceTable: 'MedicineLog',
      taskKey: 'medicine',
      babyId: ml.babyId,
      caretakerId: ml.caretakerId,
      eventTime: ml.time,
      createdAt: ml.createdAt,
      medicineId: ml.medicineId,
      medicineAlertPriority: medPriorityMap.get(ml.medicineId) ?? null,
      isExternallyImported: importedIds.has(ml.id),
    });
  }

  for (const v of vaccineLogs) {
    events.push({
      id: v.id,
      sourceTable: 'VaccineLog',
      taskKey: 'vaccine',
      babyId: v.babyId,
      caretakerId: v.caretakerId,
      eventTime: v.time,
      createdAt: v.createdAt,
      isExternallyImported: importedIds.has(v.id),
    });
  }

  for (const ms of measurements) {
    events.push({
      id: ms.id,
      sourceTable: 'Measurement',
      taskKey: 'measurement',
      babyId: ms.babyId,
      caretakerId: ms.caretakerId,
      eventTime: ms.date,
      createdAt: ms.createdAt,
      isExternallyImported: importedIds.has(ms.id),
    });
  }

  for (const n of notes) {
    events.push({
      id: n.id,
      sourceTable: 'Note',
      taskKey: 'note',
      babyId: n.babyId,
      caretakerId: n.caretakerId,
      eventTime: n.time,
      createdAt: n.createdAt,
      isExternallyImported: importedIds.has(n.id),
    });
  }

  for (const mi of milestones) {
    events.push({
      id: mi.id,
      sourceTable: 'Milestone',
      taskKey: 'milestone',
      babyId: mi.babyId,
      caretakerId: mi.caretakerId,
      eventTime: mi.date,
      createdAt: mi.createdAt,
      isExternallyImported: importedIds.has(mi.id),
    });
  }

  for (const ph of photos) {
    events.push({
      id: ph.id,
      sourceTable: 'Photo',
      taskKey: 'photo',
      babyId: ph.babyId,
      caretakerId: ph.caretakerId,
      eventTime: ph.takenAt,
      createdAt: ph.createdAt,
      isExternallyImported: importedIds.has(ph.id),
    });
  }

  return {
    babies: babies as GamificationBabyInfo[],
    caretakers: caretakers as GamificationCaretakerInfo[],
    medicines: medInfos,
    badges,
    pausedDays,
    events,
    now,
  };
}

/** Compute and persist a closed week snapshot idempotently into GamificationWeekAward. */
export async function finalizeWeekSnapshot(
  familyId: string,
  weekStartKey: string,
  config: GamificationConfigData,
  now: Date = new Date(),
): Promise<WeeklyGamificationSummary | null> {
  const bounds = getWeekBounds({
    weekStartKey,
    weekStartsOn: config.weekStartsOn,
    timeZone: config.timeZone,
  });
  if (now.getTime() <= bounds.weekEndUtc.getTime()) {
    return null; // Not yet closed
  }

  const existing = await prisma.gamificationWeekAward.findUnique({
    where: {
      familyId_weekStartKey: { familyId, weekStartKey: bounds.weekStartKey },
    },
  });
  if (existing) {
    try {
      return { ...(JSON.parse(existing.summaryJson) as WeeklyGamificationSummary), isLockedSnapshot: true };
    } catch {
      return null;
    }
  }

  const inputs = await loadWeekScoringInputs(familyId, bounds, now);
  const { summary } = computeWeeklyGamification({
    config,
    bounds,
    ...inputs,
  });
  const locked: WeeklyGamificationSummary = {
    ...summary,
    isClosedWeek: true,
    isLockedSnapshot: true,
  };

  await prisma.gamificationWeekAward.upsert({
    where: {
      familyId_weekStartKey: { familyId, weekStartKey: bounds.weekStartKey },
    },
    create: {
      familyId,
      weekStartKey: bounds.weekStartKey,
      weekEndKey: bounds.weekEndKey,
      timeZone: bounds.timeZone,
      status: locked.teamStats.status === 'paused' ? 'paused' : 'completed',
      summaryJson: JSON.stringify(locked),
    },
    update: {},
  });

  return locked;
}

/** Load weekly summary for a family (live for current week, locked snapshot for closed past weeks). */
export async function getFamilyGamificationSummary(params: {
  familyId: string;
  weekStartKey?: string | null;
  timeZoneOverride?: string | null;
  now?: Date;
}): Promise<WeeklyGamificationSummary> {
  const now = params.now ?? new Date();
  const config = await getOrCreateGamificationConfig(params.familyId, params.timeZoneOverride);
  if (config.enabled && !config.badgesSeeded) {
    await ensureStarterBadgesSeeded(params.familyId);
  }

  const tz = params.timeZoneOverride?.trim() || config.timeZone;
  const bounds = getWeekBounds({
    referenceDate: now,
    weekStartKey: params.weekStartKey,
    weekStartsOn: config.weekStartsOn,
    timeZone: tz,
  });

  // Lazily finalize the immediately preceding closed week when enabled
  const currentBounds = getWeekBounds({
    referenceDate: now,
    weekStartsOn: config.weekStartsOn,
    timeZone: tz,
  });
  let previousWeekAward: WeeklyGamificationSummary['previousWeekAward'] = null;
  if (config.enabled) {
    const prevWeekStartKey = shiftDateKey(currentBounds.weekStartKey, -7);
    const finalizedPrev = await finalizeWeekSnapshot(
      params.familyId,
      prevWeekStartKey,
      { ...config, timeZone: tz },
      now,
    );
    if (finalizedPrev) {
      const leaderNames = finalizedPrev.leaderboard
        .filter((s) => finalizedPrev.leaderCaretakerIds.includes(s.caretakerId))
        .map((s) => s.name);
      previousWeekAward = {
        weekStartKey: finalizedPrev.weekStartKey,
        weekEndKey: finalizedPrev.weekEndKey,
        trophyUnlocked: finalizedPrev.teamStats.trophyUnlocked,
        teamOnTimeRate: finalizedPrev.teamStats.teamOnTimeRate,
        leaderNames,
        badgesCount: finalizedPrev.badges.filter((b) => b.earned).length,
      };
    }
  }

  // If requesting a past closed week, prefer its locked snapshot
  if (now.getTime() > bounds.weekEndUtc.getTime() && config.enabled) {
    const locked = await finalizeWeekSnapshot(
      params.familyId,
      bounds.weekStartKey,
      { ...config, timeZone: tz },
      now,
    );
    if (locked) {
      return { ...locked, previousWeekAward };
    }
  }

  const inputs = await loadWeekScoringInputs(params.familyId, bounds, now);
  const { summary } = computeWeeklyGamification({
    config: { ...config, timeZone: tz },
    bounds,
    ...inputs,
  });

  return {
    ...summary,
    previousWeekAward,
  };
}

/** Return the exact computed score breakdown for a single just-created log entry. */
export async function getLastScoreForLog(params: {
  familyId: string;
  logId: string;
  timeZoneOverride?: string | null;
  now?: Date;
}): Promise<LastScoreResult | null> {
  const now = params.now ?? new Date();
  const config = await getOrCreateGamificationConfig(params.familyId, params.timeZoneOverride);
  if (!config.enabled) return null;

  const tz = params.timeZoneOverride?.trim() || config.timeZone;
  const bounds = getWeekBounds({
    referenceDate: now,
    weekStartsOn: config.weekStartsOn,
    timeZone: tz,
  });
  const inputs = await loadWeekScoringInputs(params.familyId, bounds, now);
  const { scoredEvents } = computeWeeklyGamification({
    config: { ...config, timeZone: tz },
    bounds,
    ...inputs,
  });
  return extractLastScore(scoredEvents, params.logId);
}

export async function getHallOfFameAwards(
  familyId: string,
  limit = 12,
): Promise<HallOfFameResponse> {
  const rows = await prisma.gamificationWeekAward.findMany({
    where: { familyId },
    orderBy: { weekStartKey: 'desc' },
    take: Math.max(1, Math.min(52, limit)),
  });

  const weeks: WeeklyGamificationSummary[] = [];
  const allTimeMap = new Map<
    string,
    { caretakerId: string; name: string; badgeColor: string | null; totalXp: number; weeksWon: number; badgesWon: number; totalLogs: number }
  >();

  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.summaryJson) as WeeklyGamificationSummary;
      weeks.push({ ...parsed, isLockedSnapshot: true });
      for (const s of parsed.leaderboard) {
        const cur = allTimeMap.get(s.caretakerId) ?? {
          caretakerId: s.caretakerId,
          name: s.name,
          badgeColor: s.badgeColor,
          totalXp: 0,
          weeksWon: 0,
          badgesWon: 0,
          totalLogs: 0,
        };
        cur.totalXp += s.totalWithBadges;
        cur.totalLogs += s.logCount;
        if (parsed.leaderCaretakerIds.includes(s.caretakerId)) cur.weeksWon += 1;
        cur.badgesWon += parsed.badges.filter(
          (b) => b.earned && b.winnerCaretakerIds.includes(s.caretakerId),
        ).length;
        allTimeMap.set(s.caretakerId, cur);
      }
    } catch {
      // Skip malformed historical snapshot
    }
  }

  return {
    weeks,
    allTime: [...allTimeMap.values()].sort((a, b) => b.totalXp - a.totalXp || a.name.localeCompare(b.name)),
  };
}

const MAX_ENTRY_SCORE_WEEKS = 8;

/**
 * Compute per-entry gamification scores strictly for one logged-in caretaker
 * across the weeks overlapping [startDate, endDate] (capped at 8 weeks).
 */
export async function getCaretakerEntryScores(params: {
  familyId: string;
  caretakerId: string | null;
  startDate: Date;
  endDate: Date;
  timeZoneOverride?: string | null;
  now?: Date;
}): Promise<EntryScoresResponse> {
  const config = await getOrCreateGamificationConfig(params.familyId, params.timeZoneOverride);
  if (!config.enabled || !params.caretakerId) {
    return {
      enabled: config.enabled,
      caretakerId: params.caretakerId,
      scores: {},
    };
  }

  const now = params.now ?? new Date();
  const tz = params.timeZoneOverride?.trim() || config.timeZone;
  const startBounds = getWeekBounds({
    referenceDate: params.startDate,
    weekStartsOn: config.weekStartsOn,
    timeZone: tz,
  });
  const endBounds = getWeekBounds({
    referenceDate: params.endDate,
    weekStartsOn: config.weekStartsOn,
    timeZone: tz,
  });

  // Collect distinct weekStartKeys from end backwards so recent entries always win if range > 8 weeks
  const weekStartKeys: string[] = [];
  let cursor = endBounds.weekStartKey;
  while (cursor >= startBounds.weekStartKey && weekStartKeys.length < MAX_ENTRY_SCORE_WEEKS) {
    weekStartKeys.push(cursor);
    cursor = shiftDateKey(cursor, -7);
  }

  const scores: EntryScoresResponse['scores'] = {};
  for (const weekStartKey of weekStartKeys) {
    const bounds = getWeekBounds({
      weekStartKey,
      weekStartsOn: config.weekStartsOn,
      timeZone: tz,
    });
    const inputs = await loadWeekScoringInputs(params.familyId, bounds, now);
    const { scoredEvents } = computeWeeklyGamification({
      config: { ...config, timeZone: tz },
      bounds,
      ...inputs,
    });
    for (const ev of scoredEvents) {
      if (ev.caretakerId !== params.caretakerId) continue;
      if (ev.status === 'excluded') continue;
      scores[ev.id] = {
        points: ev.totalPoints,
        basePoints: ev.basePoints,
        penaltyPct: ev.penaltyPct,
        onTrackBonus: ev.onTrackBonus,
        handoffBonus: ev.handoffBonus,
        status: ev.status,
        dailyCapped: ev.dailyCapped,
        reminderOnTime: ev.reminderOnTime,
      };
    }
  }

  return {
    enabled: true,
    caretakerId: params.caretakerId,
    scores,
  };
}
