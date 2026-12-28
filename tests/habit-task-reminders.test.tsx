import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

import {
  computeScheduleStatus,
  formatSlotKey,
  isValidSlotKey,
  parseSlotKey,
} from '@/src/lib/reminders/schedules';
import { buildReminderItems } from '@/src/lib/reminders/status';
import {
  signActionToken,
  verifyActionToken,
  type MarkGivenTokenPayload,
} from '@/src/lib/notifications/actionToken';
import { RemindersStripContent } from '@/src/components/RemindersStrip';

describe('slot key helpers', () => {
  it('formats, parses, and validates local YYYY-MM-DDTHH:mm slot keys', () => {
    expect(formatSlotKey({ year: 2026, month: 12, day: 26 }, '23:30')).toBe('2026-12-26T23:30');
    expect(parseSlotKey('2026-12-26T23:30')).toEqual({ dateKey: '2026-12-26', time: '23:30' });
    expect(isValidSlotKey('2026-12-26T23:30')).toBe(true);
    expect(isValidSlotKey('2026-12-26T25:00')).toBe(false);
    expect(isValidSlotKey('bad')).toBe(false);
  });
});

describe('OpenTodo-style continuous task/habit schedule engine', () => {
  const tz = 'Asia/Kolkata';

  it('keeps an 11:30 PM reminder overdue past midnight and past midpoint until the next reminder arrives', () => {
    // Dec 26 08:00 IST = 2026-12-26T02:30Z
    const dec26MorningDose = new Date('2026-12-26T02:30:00Z');

    // Checked at Dec 27 00:30 IST (2026-12-26T19:00Z)
    const atMidnightHalf = computeScheduleStatus({
      scheduleTimes: ['08:00', '23:30'],
      doseTimes: [dec26MorningDose],
      now: new Date('2026-12-26T19:00:00Z'),
      timeZone: tz,
    });
    expect(atMidnightHalf.activeSlotKey).toBe('2026-12-26T23:30');
    expect(atMidnightHalf.carryOver).toBe(true);
    expect(atMidnightHalf.remainingMinutes).toBe(-60);
    expect(atMidnightHalf.dosesGivenToday).toBe(0);
    expect(atMidnightHalf.dosesScheduledToday).toBe(2);

    // Checked at Dec 27 05:00 IST (2026-12-26T23:30Z) — past 03:45 midpoint, STILL before 08:00 next reminder!
    const atFiveAm = computeScheduleStatus({
      scheduleTimes: ['08:00', '23:30'],
      doseTimes: [dec26MorningDose],
      now: new Date('2026-12-26T23:30:00Z'),
      timeZone: tz,
    });
    expect(atFiveAm.activeSlotKey).toBe('2026-12-26T23:30');
    expect(atFiveAm.carryOver).toBe(true);
    expect(atFiveAm.remainingMinutes).toBe(-330);

    // Checked at Dec 27 08:05 IST (2026-12-27T02:35Z) — next reminder arrived! Resets active task to 08:00 and marks Dec 26 23:30 missed.
    const afterNextArrives = computeScheduleStatus({
      scheduleTimes: ['08:00', '23:30'],
      doseTimes: [dec26MorningDose],
      now: new Date('2026-12-27T02:35:00Z'),
      timeZone: tz,
    });
    expect(afterNextArrives.activeSlotKey).toBe('2026-12-27T08:00');
    expect(afterNextArrives.carryOver).toBe(false);
    expect(afterNextArrives.remainingMinutes).toBe(-5);
    expect(afterNextArrives.missedSlots.some((s) => s.slotKey === '2026-12-26T23:30')).toBe(true);
  });

  it('credits a 1:00 AM dose to the 11:30 PM carry-over slot instead of stealing today’s morning slot', () => {
    const dec26Morning = new Date('2026-12-26T02:30:00Z'); // Dec 26 08:00 IST
    const dec27OneAm = new Date('2026-12-26T19:30:00Z'); // Dec 27 01:00 IST

    const result = computeScheduleStatus({
      scheduleTimes: ['08:00', '23:30'],
      doseTimes: [dec26Morning, dec27OneAm],
      now: new Date('2026-12-26T19:35:00Z'), // Dec 27 01:05 IST
      timeZone: tz,
    });

    // Dec 26 23:30 is marked done_late; Dec 27 stays 0/2 and targets Dec 27 08:00 IST!
    expect(result.dosesGivenToday).toBe(0);
    expect(result.dosesScheduledToday).toBe(2);
    expect(result.activeSlotKey).toBe('2026-12-27T08:00');
    expect(result.carryOver).toBe(false);
    expect(result.nextScheduledAt).toBe('2026-12-27T02:30:00.000Z');
    const dec26Day = result.habitDays.find((d) => d.dateKey === '2026-12-26');
    expect(dec26Day?.kept).toBe(2);
    expect(dec26Day?.slots.find((s) => s.slotKey === '2026-12-26T23:30')?.status).toBe('done_late');
  });

  it('supports explicit scheduledFor backfill (even after midpoint) without stealing upcoming slots', () => {
    const result = computeScheduleStatus({
      scheduleTimes: ['08:00', '23:30'],
      doseLogs: [
        { id: 'log-1', time: new Date('2026-12-26T02:30:00Z'), scheduledFor: '2026-12-26T08:00' },
        { id: 'log-2', time: new Date('2026-12-27T00:30:00Z'), scheduledFor: '2026-12-26T23:30' }, // logged at 06:00 AM IST!
      ],
      now: new Date('2026-12-27T01:00:00Z'), // 06:30 AM IST
      timeZone: tz,
    });

    expect(result.dosesGivenToday).toBe(0);
    expect(result.activeSlotKey).toBe('2026-12-27T08:00');
    const dec26Day = result.habitDays.find((d) => d.dateKey === '2026-12-26');
    expect(dec26Day?.slots.find((s) => s.slotKey === '2026-12-26T23:30')?.medicineLogId).toBe('log-2');
    expect(dec26Day?.slots.find((s) => s.slotKey === '2026-12-26T23:30')?.status).toBe('done_late');
  });

  it('handles OpenTodo-style skipped days (keeps streak chain without incrementing count)', () => {
    const result = computeScheduleStatus({
      scheduleTimes: ['08:00'],
      doseLogs: [
        { id: 'l1', time: new Date('2026-12-24T02:30:00Z') }, // Dec 24 done
        { id: 'l2', time: new Date('2026-12-26T02:30:00Z') }, // Dec 26 done
      ],
      skippedSlotKeys: ['2026-12-25T08:00'], // Dec 25 skipped
      now: new Date('2026-12-27T01:00:00Z'), // Dec 27 06:30 AM IST
      timeZone: tz,
    });

    expect(result.habitDays).toHaveLength(7);
    expect(result.streak).toBe(2); // Dec 24 + Dec 26; Dec 25 skipped holds chain without adding
    expect(result.missedSlots.some((s) => s.slotKey === '2026-12-25T08:00')).toBe(false);
    expect(result.habitDays.find((d) => d.dateKey === '2026-12-25')?.status).toBe('skipped');
  });

  it('exposes count_gap mode, gapMinutes, habitDays, missedSlots, and streak on ReminderItem', () => {
    const built = buildReminderItems({
      baby: { id: 'baby-1', familySlug: 'fam' },
      activities: [],
      timeZone: tz,
      now: new Date('2026-12-26T19:00:00Z'), // Dec 27 00:30 IST
      medicines: [
        {
          id: 'med-1',
          name: 'Toba',
          typicalDoseSize: 1,
          unitAbbr: 'drop',
          doseMinTime: '00:06:00',
          dosesPerDay: 2,
          recentDoseLogs: [
            { id: 'l1', time: new Date('2026-12-26T02:30:00Z') }, // Dec 26 08:00 IST
          ],
        },
      ],
    });
    const med = built.medications[0];
    expect(med.scheduleMode).toBe('count_gap');
    expect(med.dosesScheduledToday).toBe(2);
    expect(med.dosesGivenToday).toBe(0);
    expect(med.gapMinutes).toBe(360);
    expect(med.carryOver).toBe(false);
    expect(med.habitDays).toHaveLength(7);
    expect(med.missedSlots?.length).toBeGreaterThan(0);

    const html = renderToStaticMarkup(
      <RemindersStripContent
        items={[med]}
        showNonUrgent={false}
        onToggleNonUrgent={() => {}}
        onLogReminder={() => {}}
        nowMs={Date.parse('2026-12-26T19:00:00Z')}
      />,
    );
    expect(html).not.toContain('Yesterday');
    expect(html).toContain('reminder-habit-thread');
    expect(html).toContain('0/2');
  });
});

describe('mark_given action token supports scheduledFor', () => {
  it('preserves scheduledFor slotKey in signed mark_given token', () => {
    process.env.NOTIFICATION_ACTION_SECRET = 'test-secret-habit';
    const token = signActionToken({
      action: 'mark_given',
      familyId: 'fam-1',
      babyId: 'baby-1',
      medicineId: 'med-1',
      doseAmount: 1,
      unitAbbr: 'drop',
      scheduledFor: '2026-12-26T23:30',
      ownerKey: 'account:u1',
      accountId: 'u1',
    });
    const verified = verifyActionToken<MarkGivenTokenPayload>(token, 'mark_given');
    expect(verified?.scheduledFor).toBe('2026-12-26T23:30');
  });
});
