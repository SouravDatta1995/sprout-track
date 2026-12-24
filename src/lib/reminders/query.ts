import prisma from '@/app/api/db';
import {
  foodCountsForTimer,
  parseFeedTimerTypes,
} from '@/src/utils/feedTimerConfig';
import { buildReminderItems, ReminderItem } from './status';

const ACTIVITY_LOOKBACK_MS = 48 * 60 * 60 * 1000;

export interface BabyRemindersResult {
  babyId: string;
  generatedAt: string;
  items: ReminderItem[];
  medications: ReminderItem[];
}

/**
 * Server-only loader for a baby's unified reminder state, scoped to `familyId`
 * and attaching active snoozes for `ownerKey` (when provided).
 */
export async function getBabyReminders(
  babyId: string,
  familyId: string,
  ownerKey: string | null,
  now: Date = new Date(),
): Promise<BabyRemindersResult | null> {
  const baby = await prisma.baby.findFirst({
    where: {
      id: babyId,
      familyId,
      deletedAt: null,
    },
    select: {
      id: true,
      familyId: true,
      feedWarningTime: true,
      diaperWarningTime: true,
      pumpWarningTime: true,
      feedTimerFrom: true,
      feedTimerTypes: true,
      family: {
        select: { slug: true },
      },
    },
  });

  if (!baby || !baby.family) {
    return null;
  }

  const lookback = new Date(now.getTime() - ACTIVITY_LOOKBACK_MS);
  const categories = parseFeedTimerTypes(baby.feedTimerTypes);
  const includeFood = foodCountsForTimer(categories);

  const [
    feedLogs,
    foodLogs,
    diaperLog,
    pumpLogs,
    activeBreastFeed,
    medicines,
    snoozes,
  ] = await Promise.all([
    prisma.feedLog.findMany({
      where: {
        babyId,
        deletedAt: null,
        time: { gte: lookback },
      },
      orderBy: { time: 'desc' },
      select: {
        id: true,
        type: true,
        bottleType: true,
        amount: true,
        time: true,
        startTime: true,
        endTime: true,
        side: true,
        feedDuration: true,
        sessionId: true,
      },
    }),
    includeFood
      ? prisma.foodLog.findMany({
          where: {
            babyId,
            deletedAt: null,
            time: { gte: lookback },
          },
          orderBy: { time: 'desc' },
          select: {
            id: true,
            foodId: true,
            time: true,
          },
        })
      : Promise.resolve([]),
    prisma.diaperLog.findFirst({
      where: {
        babyId,
        deletedAt: null,
        time: { gte: lookback },
      },
      orderBy: { time: 'desc' },
      select: {
        id: true,
        condition: true,
        time: true,
      },
    }),
    prisma.pumpLog.findMany({
      where: {
        babyId,
        deletedAt: null,
        OR: [{ endTime: { gte: lookback } }, { startTime: { gte: lookback } }],
      },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        leftAmount: true,
        rightAmount: true,
        totalAmount: true,
      },
    }),
    prisma.activeBreastFeed.findUnique({
      where: { babyId },
      select: { id: true },
    }),
    prisma.medicine.findMany({
      where: {
        familyId,
        active: true,
        deletedAt: null,
        AND: [
          { OR: [{ babyId: null }, { babyId }] },
          { OR: [{ doseMinTime: { not: null } }, { scheduleTimes: { not: null } }] },
        ],
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        babyId: true,
        isSupplement: true,
        typicalDoseSize: true,
        unitAbbr: true,
        doseMinTime: true,
        scheduleTimes: true,
        courseEndDate: true,
        alertPriority: true,
        active: true,
        deletedAt: true,
      },
    }),
    ownerKey
      ? prisma.reminderSnooze.findMany({
          where: {
            ownerKey,
            babyId,
            familyId,
            snoozedUntil: { gt: now },
          },
          select: {
            targetKey: true,
            snoozedUntil: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const latestDoseByMedicineId = new Map<string, Date | null>();
  const recentDosesByMedicineId = new Map<string, Date[]>();
  if (medicines.length > 0) {
    const medIds = medicines.map((m) => m.id);
    const [grouped, recentLogs] = await Promise.all([
      prisma.medicineLog.groupBy({
        by: ['medicineId'],
        where: {
          babyId,
          medicineId: { in: medIds },
          deletedAt: null,
        },
        _max: { time: true },
      }),
      medicines.some((m) => Boolean(m.scheduleTimes))
        ? prisma.medicineLog.findMany({
            where: {
              babyId,
              medicineId: { in: medIds },
              deletedAt: null,
              time: { gte: lookback },
            },
            orderBy: { time: 'asc' },
            select: { medicineId: true, time: true },
          })
        : Promise.resolve([]),
    ]);
    for (const row of grouped) {
      latestDoseByMedicineId.set(row.medicineId, row._max.time);
    }
    for (const log of recentLogs) {
      const list = recentDosesByMedicineId.get(log.medicineId) ?? [];
      list.push(log.time);
      recentDosesByMedicineId.set(log.medicineId, list);
    }
  }

  // Normalize Date fields to ISO strings because computeLatestStatus /
  // findLatestPumpTime expect string timestamps on PumpLog rows.
  const activities: object[] = [
    ...feedLogs.map((row) => ({
      ...row,
      time: row.time.toISOString(),
      startTime: row.startTime?.toISOString() ?? null,
      endTime: row.endTime?.toISOString() ?? null,
    })),
    ...foodLogs.map((row) => ({
      ...row,
      time: row.time.toISOString(),
    })),
    ...(diaperLog
      ? [
          {
            ...diaperLog,
            time: diaperLog.time.toISOString(),
          },
        ]
      : []),
    ...pumpLogs.map((row) => ({
      ...row,
      startTime: row.startTime.toISOString(),
      endTime: row.endTime?.toISOString() ?? null,
    })),
  ];

  const { items, medications } = buildReminderItems({
    baby: {
      id: baby.id,
      familySlug: baby.family.slug,
      feedWarningTime: baby.feedWarningTime,
      diaperWarningTime: baby.diaperWarningTime,
      pumpWarningTime: baby.pumpWarningTime,
      feedTimerFrom: baby.feedTimerFrom,
      feedTimerTypes: baby.feedTimerTypes,
    },
    activities,
    hasActiveBreastFeed: Boolean(activeBreastFeed),
    medicines: medicines.map((med) => ({
      ...med,
      lastDoseTime: latestDoseByMedicineId.get(med.id) ?? null,
      recentDoseTimes: recentDosesByMedicineId.get(med.id) ?? [],
    })),
    snoozes,
    now,
  });

  return {
    babyId: baby.id,
    generatedAt: now.toISOString(),
    items,
    medications,
  };
}
