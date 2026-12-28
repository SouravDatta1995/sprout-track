import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    baby: { findFirst: vi.fn() },
    feedLog: { findMany: vi.fn() },
    foodLog: { findMany: vi.fn() },
    diaperLog: { findFirst: vi.fn() },
    pumpLog: { findMany: vi.fn() },
    activeBreastFeed: { findUnique: vi.fn() },
    medicine: { findMany: vi.fn() },
    medicineLog: { groupBy: vi.fn() },
    reminderSnooze: { findMany: vi.fn() },
  },
}));

vi.mock('@/app/api/db', () => ({ default: mocks.prisma }));

import { parseIntervalMinutes } from '@/src/lib/reminders/intervals';
import {
  REMINDER_THRESHOLDS,
  buildReminderItems,
  classifyReminderState,
  renderUnicodeBar,
} from '@/src/lib/reminders/status';
import { getBabyReminders } from '@/src/lib/reminders/query';

const now = new Date('2026-12-23T12:00:00.000Z');
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const baseBaby = {
  id: 'baby-1',
  familySlug: 'smith-family',
  feedWarningTime: '03:00',
  diaperWarningTime: '02:00',
  pumpWarningTime: '03:00',
  feedTimerFrom: 'start',
  feedTimerTypes: null,
};

const bottle = (id: string, time: Date, bottleType: string | null = 'Formula') => ({
  id,
  type: 'BOTTLE',
  bottleType,
  amount: 4,
  time: time.toISOString(),
  startTime: null,
  endTime: null,
  sessionId: null,
  side: null,
});

const breast = (
  id: string,
  side: 'LEFT' | 'RIGHT',
  start: Date,
  end: Date,
  sessionId: string | null = null,
) => ({
  id,
  type: 'BREAST',
  bottleType: null,
  amount: null,
  side,
  time: end.toISOString(),
  startTime: start.toISOString(),
  endTime: end.toISOString(),
  sessionId,
  feedDuration: Math.round((end.getTime() - start.getTime()) / 1000),
});

const diaper = (id: string, time: Date) => ({
  id,
  time: time.toISOString(),
  condition: 'wet',
});

const pump = (id: string, start: Date, end: Date | null) => ({
  id,
  startTime: start.toISOString(),
  endTime: end ? end.toISOString() : null,
  leftAmount: 2,
  rightAmount: 2,
  totalAmount: 4,
});

describe('parseIntervalMinutes', () => {
  it('parses DD:HH:MM and HH:MM intervals into minutes', () => {
    expect(parseIntervalMinutes('00:04:00')).toBe(240);
    expect(parseIntervalMinutes('01:02:30')).toBe(1590);
    expect(parseIntervalMinutes('03:00')).toBe(180);
    expect(parseIntervalMinutes('1:30')).toBe(90);
  });

  it('returns null for zero, empty, null, undefined, or malformed values', () => {
    expect(parseIntervalMinutes('00:00')).toBeNull();
    expect(parseIntervalMinutes('00:00:00')).toBeNull();
    expect(parseIntervalMinutes('')).toBeNull();
    expect(parseIntervalMinutes(null)).toBeNull();
    expect(parseIntervalMinutes(undefined)).toBeNull();
    expect(parseIntervalMinutes('bad')).toBeNull();
    expect(parseIntervalMinutes('00:75')).toBeNull();
    expect(parseIntervalMinutes('00:24:00')).toBeNull();
    expect(parseIntervalMinutes('00:01:60')).toBeNull();
    expect(parseIntervalMinutes('-1:30')).toBeNull();
    expect(parseIntervalMinutes('01:02:03:04')).toBeNull();
  });
});

describe('classifyReminderState', () => {
  it('exports the canonical thresholds', () => {
    expect(REMINDER_THRESHOLDS).toEqual({
      approaching: 0.8,
      due: 1.0,
      overdue: 1.25,
    });
  });

  it('classifies progress ratios against thresholds', () => {
    expect(classifyReminderState(0.79)).toBe('ok');
    expect(classifyReminderState(0.8)).toBe('approaching');
    expect(classifyReminderState(0.99)).toBe('approaching');
    expect(classifyReminderState(1.0)).toBe('due');
    expect(classifyReminderState(1.24)).toBe('due');
    expect(classifyReminderState(1.25)).toBe('overdue');
    expect(classifyReminderState(2.0)).toBe('overdue');
  });
});

describe('renderUnicodeBar', () => {
  it('clamps fill to width and preserves raw percentage', () => {
    expect(renderUnicodeBar(0)).toBe('░░░░░░░░░░ 0%');
    expect(renderUnicodeBar(0.8)).toBe('▓▓▓▓▓▓▓▓░░ 80%');
    expect(renderUnicodeBar(1.35)).toBe('▓▓▓▓▓▓▓▓▓▓ 135%');
  });

  it('supports custom widths and negative/non-finite inputs', () => {
    expect(renderUnicodeBar(0.5, 6)).toBe('▓▓▓░░░ 50%');
    expect(renderUnicodeBar(-0.2)).toBe('░░░░░░░░░░ 0%');
    expect(renderUnicodeBar(Number.NaN)).toBe('░░░░░░░░░░ 0%');
  });
});

describe('buildReminderItems', () => {
  it('honors feedTimerFrom start vs end and breastfeed session grouping', () => {
    const activities = [
      breast('b-left', 'LEFT', ago(160), ago(150), 'sess-1'),
      breast('b-right', 'RIGHT', ago(148), ago(130), 'sess-1'),
    ];

    const fromStart = buildReminderItems({
      baby: { ...baseBaby, feedTimerFrom: 'start', feedWarningTime: '03:00' },
      activities,
      medicines: [],
      now,
    });
    const feedStart = fromStart.items.find((i) => i.key === 'feed')!;
    expect(feedStart.elapsedMinutes).toBe(160);
    expect(feedStart.remainingMinutes).toBe(20);
    expect(feedStart.lastTime).toBe(ago(160).toISOString());
    expect(feedStart.progress).toBeCloseTo(160 / 180, 5);
    expect(feedStart.state).toBe('approaching');
    expect(feedStart.openUrl).toBe('/smith-family/log-entry?babyId=baby-1&open=feed');

    const fromEnd = buildReminderItems({
      baby: { ...baseBaby, feedTimerFrom: 'end', feedWarningTime: '03:00' },
      activities,
      medicines: [],
      now,
    });
    const feedEnd = fromEnd.items.find((i) => i.key === 'feed')!;
    expect(feedEnd.elapsedMinutes).toBe(130);
    expect(feedEnd.remainingMinutes).toBe(50);
    expect(feedEnd.lastTime).toBe(ago(130).toISOString());
    expect(feedEnd.progress).toBeCloseTo(130 / 180, 5);
    expect(feedEnd.state).toBe('ok');
  });

  it('marks feed as active when there is an active breastfeed session', () => {
    const result = buildReminderItems({
      baby: baseBaby,
      activities: [bottle('f1', ago(200))],
      hasActiveBreastFeed: true,
      medicines: [],
      now,
    });
    const feed = result.items.find((i) => i.key === 'feed')!;
    expect(feed.state).toBe('active');
    expect(feed.progress).toBe(0);
    expect(feed.elapsedMinutes).toBeNull();
    expect(feed.remainingMinutes).toBeNull();
  });

  it('treats feed and diaper logs 24h (1440 min) or older as state none', () => {
    const result = buildReminderItems({
      baby: baseBaby,
      activities: [bottle('f1', ago(1440)), diaper('d1', ago(1440)), pump('p1', ago(1500), ago(1440))],
      medicines: [],
      now,
    });

    for (const key of ['feed', 'diaper', 'pump']) {
      const item = result.items.find((i) => i.key === key)!;
      expect(item.state).toBe('none');
      expect(item.lastTime).toBeNull();
      expect(item.elapsedMinutes).toBeNull();
      expect(item.remainingMinutes).toBeNull();
      expect(item.progress).toBe(0);
    }
  });

  it('keeps diaper openUrl and progress accurate within the 24h window', () => {
    const result = buildReminderItems({
      baby: baseBaby,
      activities: [diaper('d1', ago(150))],
      medicines: [],
      now,
    });
    const item = result.items.find((i) => i.key === 'diaper')!;
    expect(item.state).toBe('overdue');
    expect(item.elapsedMinutes).toBe(150);
    expect(item.remainingMinutes).toBe(-30);
    expect(item.progress).toBeCloseTo(1.25, 5);
    expect(item.openUrl).toBe('/smith-family/log-entry?babyId=baby-1&open=diaper');
  });

  it('keeps multi-day medicines visible beyond 24h without staleness cutoff', () => {
    const result = buildReminderItems({
      baby: baseBaby,
      activities: [],
      medicines: [
        {
          id: 'med-vit-d',
          name: 'Vitamin D',
          isSupplement: true,
          typicalDoseSize: 1,
          unitAbbr: 'DROP',
          doseMinTime: '02:00:00',
          active: true,
          deletedAt: null,
          lastDoseTime: ago(36 * 60),
        },
      ],
      now,
    });

    expect(result.medications).toHaveLength(1);
    const med = result.medications[0];
    expect(med.key).toBe('medicine:med-vit-d');
    expect(med.kind).toBe('medicine');
    expect(med.label).toBe('Vitamin D');
    expect(med.isSupplement).toBe(true);
    expect(med.doseLabel).toBe('1 drop');
    expect(med.medicineId).toBe('med-vit-d');
    expect(med.targetMinutes).toBe(2880);
    expect(med.elapsedMinutes).toBe(2160);
    expect(med.remainingMinutes).toBe(720);
    expect(med.progress).toBe(0.75);
    expect(med.state).toBe('ok');
    expect(med.openUrl).toBe(
      '/smith-family/log-entry?babyId=baby-1&open=medicine&medicineId=med-vit-d',
    );
    expect(result.items.find((i) => i.key === 'medicine:med-vit-d')).toEqual(med);
  });

  it('includes never-logged active medicines with state none and doseLabel populated', () => {
    const result = buildReminderItems({
      baby: baseBaby,
      activities: [],
      medicines: [
        {
          id: 'med-1',
          name: 'Ibuprofen',
          isSupplement: false,
          typicalDoseSize: 2.5,
          unitAbbr: 'ML',
          doseMinTime: '00:06:00',
          active: true,
          deletedAt: null,
          lastDoseTime: null,
        },
      ],
      now,
    });

    expect(result.medications).toHaveLength(1);
    const med = result.medications[0];
    expect(med.state).toBe('none');
    expect(med.lastTime).toBeNull();
    expect(med.targetMinutes).toBe(360);
    expect(med.elapsedMinutes).toBeNull();
    expect(med.remainingMinutes).toBeNull();
    expect(med.progress).toBe(0);
    expect(med.doseLabel).toBe('2.5 ml');
    expect(result.items.some((i) => i.key === 'medicine:med-1')).toBe(true);
  });

  it('excludes soft-deleted, inactive, and invalid-interval medicines', () => {
    const result = buildReminderItems({
      baby: baseBaby,
      activities: [],
      medicines: [
        {
          id: 'med-deleted',
          name: 'Deleted',
          doseMinTime: '00:04:00',
          active: true,
          deletedAt: ago(60),
          lastDoseTime: ago(120),
        },
        {
          id: 'med-inactive',
          name: 'Inactive',
          doseMinTime: '00:04:00',
          active: false,
          deletedAt: null,
          lastDoseTime: ago(120),
        },
        {
          id: 'med-zero',
          name: 'Zero Interval',
          doseMinTime: '00:00:00',
          active: true,
          deletedAt: null,
          lastDoseTime: ago(120),
        },
        {
          id: 'med-valid',
          name: 'Valid Med',
          doseMinTime: '00:04:00',
          active: true,
          deletedAt: null,
          lastDoseTime: ago(120),
        },
      ],
      now,
    });

    expect(result.medications.map((m) => m.medicineId)).toEqual(['med-valid']);
    expect(result.items.filter((i) => i.kind === 'medicine').map((m) => m.medicineId)).toEqual([
      'med-valid',
    ]);
  });

  it('attaches active snoozedUntil per targetKey and omits expired snoozes', () => {
    const activeUntil = new Date(now.getTime() + 15 * 60_000);
    const medActiveUntil = new Date(now.getTime() + 30 * 60_000);
    const expiredUntil = new Date(now.getTime() - 1 * 60_000);

    const result = buildReminderItems({
      baby: baseBaby,
      activities: [bottle('f1', ago(190)), diaper('d1', ago(130))],
      medicines: [
        {
          id: 'med-1',
          name: 'Med 1',
          doseMinTime: '00:04:00',
          active: true,
          deletedAt: null,
          lastDoseTime: ago(250),
        },
      ],
      snoozes: [
        { targetKey: 'feed', snoozedUntil: activeUntil },
        { targetKey: 'diaper', snoozedUntil: expiredUntil },
        { targetKey: 'medicine:med-1', snoozedUntil: medActiveUntil },
      ],
      now,
    });

    expect(result.items.find((i) => i.key === 'feed')!.snoozedUntil).toBe(
      activeUntil.toISOString(),
    );
    expect(result.items.find((i) => i.key === 'diaper')!.snoozedUntil).toBeNull();
    expect(result.items.find((i) => i.key === 'medicine:med-1')!.snoozedUntil).toBe(
      medActiveUntil.toISOString(),
    );
  });
});

describe('getBabyReminders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns null when baby is not found in the family', async () => {
    mocks.prisma.baby.findFirst.mockResolvedValue(null);
    const res = await getBabyReminders('missing', 'fam-1', 'account:acc-1', now);
    expect(res).toBeNull();
  });

  it('queries recent logs (including PumpLog Dates converted to ISO), active meds, and owner snoozes', async () => {
    mocks.prisma.baby.findFirst.mockResolvedValue({
      id: 'baby-1',
      familyId: 'fam-1',
      feedWarningTime: '03:00',
      diaperWarningTime: '02:00',
      pumpWarningTime: '03:00',
      feedTimerFrom: 'end',
      feedTimerTypes: JSON.stringify(['BREAST', 'FOOD']),
      family: { slug: 'smith-family' },
    });
    mocks.prisma.feedLog.findMany.mockResolvedValue([
      {
        id: 'f1',
        type: 'BREAST',
        bottleType: null,
        amount: null,
        time: ago(120),
        startTime: ago(140),
        endTime: ago(120),
        side: 'LEFT',
        feedDuration: 1200,
        sessionId: 's1',
      },
    ]);
    mocks.prisma.foodLog.findMany.mockResolvedValue([
      { id: 'food-1', foodId: 'banana', time: ago(60) },
    ]);
    mocks.prisma.diaperLog.findFirst.mockResolvedValue({
      id: 'd1',
      condition: 'wet',
      time: ago(90),
    });
    mocks.prisma.pumpLog.findMany.mockResolvedValue([
      {
        id: 'p1',
        startTime: ago(210),
        endTime: ago(180),
        leftAmount: 3,
        rightAmount: 2,
        totalAmount: 5,
      },
    ]);
    mocks.prisma.activeBreastFeed.findUnique.mockResolvedValue(null);
    mocks.prisma.medicine.findMany.mockResolvedValue([
      {
        id: 'med-1',
        name: 'Tylenol',
        isSupplement: false,
        typicalDoseSize: 2.5,
        unitAbbr: 'ML',
        doseMinTime: '00:04:00',
        active: true,
        deletedAt: null,
      },
    ]);
    mocks.prisma.medicineLog.groupBy.mockResolvedValue([
      { medicineId: 'med-1', _max: { time: ago(240) } },
    ]);
    const snoozeUntil = new Date(now.getTime() + 15 * 60_000);
    mocks.prisma.reminderSnooze.findMany.mockResolvedValue([
      { targetKey: 'medicine:med-1', snoozedUntil: snoozeUntil },
    ]);

    const res = await getBabyReminders('baby-1', 'fam-1', 'account:acc-1', now);
    expect(res).not.toBeNull();
    expect(res!.babyId).toBe('baby-1');
    expect(res!.generatedAt).toBe(now.toISOString());

    // FOOD counts for timer, so food-1 (60m ago) resets feed timer
    const feed = res!.items.find((i) => i.key === 'feed')!;
    expect(feed.elapsedMinutes).toBe(60);
    expect(feed.state).toBe('ok');

    // PumpLog Dates were normalized to ISO strings so findLatestPumpTime picked them up
    const pumpItem = res!.items.find((i) => i.key === 'pump')!;
    expect(pumpItem.elapsedMinutes).toBe(180);
    expect(pumpItem.state).toBe('due');

    // Medicine with snooze attached
    expect(res!.medications).toHaveLength(1);
    expect(res!.medications[0].state).toBe('due');
    expect(res!.medications[0].snoozedUntil).toBe(snoozeUntil.toISOString());

    expect(mocks.prisma.medicine.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          familyId: 'fam-1',
          active: true,
          deletedAt: null,
          AND: [
            { OR: [{ babyId: null }, { babyId: 'baby-1' }] },
            {
              OR: [
                { doseMinTime: { not: null } },
                { scheduleTimes: { not: null } },
                { dosesPerDay: { not: null } },
              ],
            },
          ],
        },
      }),
    );
    expect(mocks.prisma.reminderSnooze.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ownerKey: 'account:acc-1',
          babyId: 'baby-1',
          familyId: 'fam-1',
          snoozedUntil: { gt: now },
        },
      }),
    );
  });

  it('skips foodLog and reminderSnooze queries when not needed', async () => {
    mocks.prisma.baby.findFirst.mockResolvedValue({
      id: 'baby-1',
      familyId: 'fam-1',
      feedWarningTime: '03:00',
      diaperWarningTime: '02:00',
      pumpWarningTime: '03:00',
      feedTimerFrom: 'start',
      feedTimerTypes: JSON.stringify(['BREAST']),
      family: { slug: 'smith-family' },
    });
    mocks.prisma.feedLog.findMany.mockResolvedValue([]);
    mocks.prisma.diaperLog.findFirst.mockResolvedValue(null);
    mocks.prisma.pumpLog.findMany.mockResolvedValue([]);
    mocks.prisma.activeBreastFeed.findUnique.mockResolvedValue(null);
    mocks.prisma.medicine.findMany.mockResolvedValue([]);

    const res = await getBabyReminders('baby-1', 'fam-1', null, now);
    expect(res).not.toBeNull();
    expect(mocks.prisma.foodLog.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.reminderSnooze.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.medicineLog.groupBy).not.toHaveBeenCalled();
  });
});
