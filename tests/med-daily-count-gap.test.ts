import { describe, expect, it } from 'vitest';
import {
  computeDailyCountStatus,
  formatGapDuration,
  normalizeDosesPerDay,
} from '@/src/lib/reminders/schedules';
import { buildReminderItems } from '@/src/lib/reminders/status';

describe('daily count + gap helpers', () => {
  it('validates dosesPerDay 1..24 and formats gap durations compactly', () => {
    expect(normalizeDosesPerDay(1)).toBe(1);
    expect(normalizeDosesPerDay('3')).toBe(3);
    expect(normalizeDosesPerDay(24)).toBe(24);
    expect(normalizeDosesPerDay(0)).toBeNull();
    expect(normalizeDosesPerDay(25)).toBeNull();
    expect(normalizeDosesPerDay(1.5)).toBeNull();
    expect(formatGapDuration(360)).toBe('6h');
    expect(formatGapDuration(90)).toBe('1h 30m');
    expect(formatGapDuration(45)).toBe('45m');
  });
});

describe('computeDailyCountStatus (count per day + gap between doses)', () => {
  const tz = 'Asia/Kolkata';

  it('counts doses strictly by day and calculates next due strictly from lastDose + gap', () => {
    // 3x/day, 6h gap. Dose #1 given at Dec 27 10:00 IST (04:30Z).
    const dose1 = new Date('2026-12-27T04:30:00Z');

    // Checked at 12:00 IST (06:30Z) -> 1/3, due in 4h (16:00 IST)
    const atNoon = computeDailyCountStatus({
      dosesPerDay: 3,
      gapMinutes: 360,
      doseTimes: [dose1],
      now: new Date('2026-12-27T06:30:00Z'),
      timeZone: tz,
    });
    expect(atNoon.dosesGivenToday).toBe(1);
    expect(atNoon.dosesScheduledToday).toBe(3);
    expect(atNoon.remainingMinutes).toBe(240);
    expect(atNoon.nextScheduledAt).toBe('2026-12-27T10:30:00.000Z'); // 16:00 IST
    expect(atNoon.progress).toBeCloseTo(120 / 360, 2);

    // Dose #2 given at 16:30 IST (11:00Z) -> next due 22:30 IST (17:00Z)
    const dose2 = new Date('2026-12-27T11:00:00Z');
    // Checked at 17:30 IST (12:00Z) -> 2/3, due in 5h
    const afterSecond = computeDailyCountStatus({
      dosesPerDay: 3,
      gapMinutes: 360,
      doseTimes: [dose1, dose2],
      now: new Date('2026-12-27T12:00:00Z'),
      timeZone: tz,
    });
    expect(afterSecond.dosesGivenToday).toBe(2);
    expect(afterSecond.remainingMinutes).toBe(300);
    expect(afterSecond.nextScheduledAt).toBe('2026-12-27T17:00:00.000Z'); // 22:30 IST

    // Dose #3 given at 22:45 IST (17:15Z) -> 3/3 done for today, rests until tomorrow 04:45 IST (23:15Z)
    const dose3 = new Date('2026-12-27T17:15:00Z');
    const afterThird = computeDailyCountStatus({
      dosesPerDay: 3,
      gapMinutes: 360,
      doseTimes: [dose1, dose2, dose3],
      now: new Date('2026-12-27T17:30:00Z'), // 23:00 IST
      timeZone: tz,
    });
    expect(afterThird.dosesGivenToday).toBe(3);
    expect(afterThird.nextScheduledAt).toBe('2026-12-27T23:15:00.000Z'); // Dec 28 04:45 IST
    expect(afterThird.progress).toBeLessThan(0.8);
    expect(afterThird.habitDays[afterThird.habitDays.length - 1].status).toBe('done');
  });

  it('stays calm for the rest of the day once daily count is met even with a short gap', () => {
    const result = computeDailyCountStatus({
      dosesPerDay: 2,
      gapMinutes: 120, // 2h gap
      doseTimes: [
        new Date('2026-12-27T04:30:00Z'), // 10:00 IST
        new Date('2026-12-27T07:30:00Z'), // 13:00 IST
      ],
      now: new Date('2026-12-27T16:30:00Z'), // 22:00 IST (9h later!)
      timeZone: tz,
    });
    expect(result.dosesGivenToday).toBe(2);
    expect(result.nextScheduledAt).toBe('2026-12-27T18:30:00.000Z'); // Dec 28 00:00 IST
    expect(result.progress).toBeLessThan(0.8);
  });

  it('respects the gap across midnight after a late-night dose', () => {
    // Dec 26 23:30 IST = 2026-12-26T18:00Z, gap = 6h -> next due Dec 27 05:30 IST (00:00Z)
    const lateDose = new Date('2026-12-26T18:00:00Z');
    const atOneAm = computeDailyCountStatus({
      dosesPerDay: 2,
      gapMinutes: 360,
      doseTimes: [lateDose],
      now: new Date('2026-12-26T19:30:00Z'), // Dec 27 01:00 IST
      timeZone: tz,
    });
    expect(atOneAm.dosesGivenToday).toBe(0);
    expect(atOneAm.remainingMinutes).toBe(270); // 4h 30m until 05:30 IST
    expect(atOneAm.progress).toBeCloseTo(90 / 360, 2);
    expect(atOneAm.carryOver).toBe(false);
  });

  it('credits explicit backfill to the past day while keeping gap math tied to latest actual dose time', () => {
    const result = computeDailyCountStatus({
      dosesPerDay: 2,
      gapMinutes: 360,
      doseLogs: [
        { id: 'd1', time: new Date('2026-12-26T04:30:00Z') }, // Dec 26 10:00 IST
        { id: 'd2', time: new Date('2026-12-26T19:30:00Z'), scheduledFor: '2026-12-26T00:02' }, // given Dec 27 01:00 IST, credited to Dec 26!
      ],
      now: new Date('2026-12-26T20:00:00Z'), // Dec 27 01:30 IST
      timeZone: tz,
    });
    expect(result.dosesGivenToday).toBe(0);
    expect(result.habitDays.find((d) => d.dateKey === '2026-12-26')?.kept).toBe(2);
    // Gap still respects actual dose at 01:00 IST -> next due 07:00 IST (01:30Z)
    expect(result.remainingMinutes).toBe(330);
    expect(result.nextScheduledAt).toBe('2026-12-27T01:30:00.000Z');
  });

  it('derives count_gap mode automatically for legacy scheduleTimes medicines and keeps interval mode for PRN', () => {
    const built = buildReminderItems({
      baby: { id: 'baby-1', familySlug: 'fam' },
      activities: [],
      timeZone: tz,
      now: new Date('2026-12-27T06:30:00Z'), // 12:00 IST
      medicines: [
        {
          id: 'legacy-med',
          name: 'Amoxicillin',
          scheduleTimes: '["08:00","20:00"]',
          recentDoseTimes: ['2026-12-27T04:30:00Z'], // 10:00 IST
        },
        {
          id: 'prn-med',
          name: 'Fever Syrup',
          doseMinTime: '00:06:00',
          lastDoseTime: '2026-12-27T04:30:00Z',
        },
      ],
    });
    const legacy = built.medications.find((m) => m.medicineId === 'legacy-med')!;
    expect(legacy.scheduleMode).toBe('count_gap');
    expect(legacy.dosesScheduledToday).toBe(2);
    expect(legacy.gapMinutes).toBe(720); // auto 12h gap
    expect(legacy.dosesGivenToday).toBe(1);
    expect(legacy.remainingMinutes).toBe(600); // 10:00 + 12h = 22:00 IST (10h from 12:00 IST)

    const prn = built.medications.find((m) => m.medicineId === 'prn-med')!;
    expect(prn.scheduleMode).toBe('interval');
    expect(prn.missedSlots).toBeUndefined();
  });

  it('preserves OpenTodo streak chain across skipped days without inflating kept count', () => {
    const result = computeDailyCountStatus({
      dosesPerDay: 1,
      gapMinutes: 1440,
      doseLogs: [
        { id: 'l1', time: new Date('2026-12-24T04:30:00Z') },
        { id: 'l2', time: new Date('2026-12-26T04:30:00Z') },
      ],
      skippedSlotKeys: ['2026-12-25T00:01'],
      now: new Date('2026-12-27T03:00:00Z'),
      timeZone: tz,
    });
    expect(result.streak).toBe(2);
    expect(result.habitDays.find((d) => d.dateKey === '2026-12-25')?.status).toBe('skipped');
    expect(result.missedSlots.some((s) => s.dateKey === '2026-12-25')).toBe(false);
  });
});
