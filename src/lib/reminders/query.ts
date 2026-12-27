import prisma from '@/app/api/db';
import {
  foodCountsForTimer,
  parseFeedTimerTypes,
} from '@/src/utils/feedTimerConfig';
import { buildReminderItems, ReminderItem } from './status';

const ACTIVITY_LOOKBACK_MS = 48 * 60 * 60 * 1000;
const SCHEDULE_HISTORY_LOOKBACK_MS = 8 * 24 * 60 * 60 * 1000;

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
  timeZone?: string | null,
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
          {
            OR: [
              { doseMinTime: { not: null } },
              { scheduleTimes: { not: null } },
              { dosesPerDay: { not: null } },
            ],
          },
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
        dosesPerDay: true,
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
  const recentDoseLogsByMedicineId = new Map<
    string,
    Array<{ id: string; time: Date; scheduledFor: string | null }>
  >();
  const skippedSlotsByMedicineId = new Map<string, string[]>();
  if (medicines.length > 0) {
    const medIds = medicines.map((m) => m.id);
    const hasScheduledMeds = medicines.some(
      (m) => Boolean(m.scheduleTimes) || Boolean(m.dosesPerDay),
    );
    const scheduleLookback = new Date(now.getTime() - SCHEDULE_HISTORY_LOOKBACK_MS);
    const scheduleMinDateKey = scheduleLookback.toISOString().slice(0, 10);

    const [grouped, recentLogs, slotSkips] = await Promise.all([
      prisma.medicineLog.groupBy({
        by: ['medicineId'],
        where: {
          babyId,
          medicineId: { in: medIds },
          deletedAt: null,
        },
        _max: { time: true },
      }),
      hasScheduledMeds
        ? prisma.medicineLog.findMany({
            where: {
              babyId,
              medicineId: { in: medIds },
              deletedAt: null,
              OR: [
                { time: { gte: scheduleLookback } },
                { scheduledFor: { gte: scheduleMinDateKey } },
              ],
            },
            orderBy: { time: 'asc' },
            select: {
              id: true,
              medicineId: true,
              time: true,
              scheduledFor: true,
            },
          })
        : Promise.resolve([]),
      hasScheduledMeds
        ? prisma.medicineSlotSkip.findMany({
            where: {
              babyId,
              familyId,
              medicineId: { in: medIds },
              slotKey: { gte: scheduleMinDateKey },
            },
            select: {
              medicineId: true,
              slotKey: true,
            },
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

      const logList = recentDoseLogsByMedicineId.get(log.medicineId) ?? [];
      logList.push({
        id: log.id,
        time: log.time,
        scheduledFor: log.scheduledFor ?? null,
      });
      recentDoseLogsByMedicineId.set(log.medicineId, logList);
    }
    for (const skip of slotSkips) {
      const list = skippedSlotsByMedicineId.get(skip.medicineId) ?? [];
      list.push(skip.slotKey);
      skippedSlotsByMedicineId.set(skip.medicineId, list);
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
      recentDoseLogs: recentDoseLogsByMedicineId.get(med.id) ?? [],
      skippedSlotKeys: skippedSlotsByMedicineId.get(med.id) ?? [],
    })),
    snoozes,
    timeZone,
    now,
  });

  return {
    babyId: baby.id,
    generatedAt: now.toISOString(),
    items,
    medications,
  };
}
