import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const prismaMock = vi.hoisted(() => ({
  baby: { findFirst: vi.fn() },
  medicine: { findFirst: vi.fn() },
  medicineLog: { findFirst: vi.fn(), create: vi.fn() },
}));

const activityHookMock = vi.hoisted(() => ({
  resetTimerNotificationState: vi.fn().mockResolvedValue(undefined),
  notifyActivityCreated: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/app/api/db', () => ({ default: prismaMock }));
vi.mock('@/src/lib/notifications/activityHook', () => activityHookMock);

import {
  computeScheduleStatus,
  isCourseEnded,
  normalizeAlertPriority,
  parseScheduleTimes,
} from '@/src/lib/reminders/schedules';
import { buildReminderItems } from '@/src/lib/reminders/status';
import {
  signActionToken,
  verifyActionToken,
  type MarkGivenTokenPayload,
} from '@/src/lib/notifications/actionToken';
import { buildNtfyPayload } from '@/src/lib/notifications/ntfyPush';
import { POST as markGivenPost } from '@/app/api/notifications/action/mark-given/route';
import { formatReminderMeta } from '@/src/components/ui/reminder-progress';
import { filterLoggedMedications } from '@/src/utils/nursery/timerBlocks';

const t = (key: string) => key;

describe('schedule helpers', () => {
  it('parses, deduplicates, and sorts HH:mm schedule times', () => {
    expect(parseScheduleTimes('["20:00","08:00","08:00","25:00","bad"]')).toEqual([
      '08:00',
      '20:00',
    ]);
    expect(parseScheduleTimes('09:30, 21:15')).toEqual(['09:30', '21:15']);
    expect(parseScheduleTimes('')).toEqual([]);
  });

  it('validates alert priority overrides 1..5', () => {
    expect(normalizeAlertPriority(5)).toBe(5);
    expect(normalizeAlertPriority('2')).toBe(2);
    expect(normalizeAlertPriority(0)).toBeNull();
    expect(normalizeAlertPriority(6)).toBeNull();
    expect(normalizeAlertPriority(null)).toBeNull();
  });

  it('detects ended courses in the configured timezone', () => {
    const now = new Date('2026-12-24T04:00:00Z'); // 09:30 IST on Dec 24
    expect(isCourseEnded('2026-12-23', now, 'Asia/Kolkata')).toBe(true);
    expect(isCourseEnded('2026-12-24', now, 'Asia/Kolkata')).toBe(false);
    expect(isCourseEnded('2026-12-25', now, 'Asia/Kolkata')).toBe(false);
  });

  it('computes fixed-time schedule progress and daily dose counts in IST', () => {
    // 08:30 IST on Dec 24 = 03:00Z
    const now = new Date('2026-12-24T03:00:00Z');
    const unpaid = computeScheduleStatus({
      scheduleTimes: ['08:00', '20:00'],
      doseTimes: [],
      now,
      timeZone: 'Asia/Kolkata',
    });
    expect(unpaid.dosesGivenToday).toBe(0);
    expect(unpaid.dosesScheduledToday).toBe(2);
    expect(unpaid.remainingMinutes).toBe(-30);
    expect(unpaid.progress).toBeGreaterThan(1);

    // Log 08:00 dose at 08:05 IST (02:35Z) -> advances target to 20:00 IST
    const paid = computeScheduleStatus({
      scheduleTimes: ['08:00', '20:00'],
      doseTimes: [new Date('2026-12-24T02:35:00Z')],
      now,
      timeZone: 'Asia/Kolkata',
    });
    expect(paid.dosesGivenToday).toBe(1);
    expect(paid.dosesScheduledToday).toBe(2);
    expect(paid.remainingMinutes).toBe(690); // 11h 30m until 20:00 IST
    expect(paid.progress).toBeLessThan(0.1);
  });

  it('tracks pending items when medications are provided more than 60m early', () => {
    // Once daily at 08:00 IST, given at 06:30 IST (01:00Z), checked at 07:00 IST (01:30Z)
    const onceDailyEarly = computeScheduleStatus({
      scheduleTimes: ['08:00'],
      doseTimes: [new Date('2026-12-24T01:00:00Z')],
      now: new Date('2026-12-24T01:30:00Z'),
      timeZone: 'Asia/Kolkata',
    });
    expect(onceDailyEarly.dosesGivenToday).toBe(1);
    expect(onceDailyEarly.dosesScheduledToday).toBe(1);
    expect(onceDailyEarly.nextScheduledAt).toBe('2026-12-25T02:30:00.000Z'); // tomorrow 08:00 IST
    expect(onceDailyEarly.remainingMinutes).toBe(1500);
    expect(onceDailyEarly.progress).toBe(0);

    // Twice daily 08:00 / 20:00 IST, 08:00 given at 08:00 IST and 20:00 given at 18:30 IST (13:00Z)
    const twiceDailySecondEarly = computeScheduleStatus({
      scheduleTimes: ['08:00', '20:00'],
      doseTimes: [
        new Date('2026-12-24T02:30:00Z'),
        new Date('2026-12-24T13:00:00Z'),
      ],
      now: new Date('2026-12-24T13:05:00Z'),
      timeZone: 'Asia/Kolkata',
    });
    expect(twiceDailySecondEarly.dosesGivenToday).toBe(2);
    expect(twiceDailySecondEarly.dosesScheduledToday).toBe(2);
    expect(twiceDailySecondEarly.nextScheduledAt).toBe('2026-12-25T02:30:00.000Z'); // tomorrow 08:00 IST
    expect(twiceDailySecondEarly.progress).toBe(0);

    // Thrice daily 08:00 / 14:00 / 20:00 IST, 2nd dose given 90m early at 12:30 IST (07:00Z)
    const thriceDailySecondEarly = computeScheduleStatus({
      scheduleTimes: ['08:00', '14:00', '20:00'],
      doseTimes: [
        new Date('2026-12-24T02:20:00Z'), // 07:50 IST
        new Date('2026-12-24T07:00:00Z'), // 12:30 IST
      ],
      now: new Date('2026-12-24T07:10:00Z'), // 12:40 IST
      timeZone: 'Asia/Kolkata',
    });
    expect(thriceDailySecondEarly.dosesGivenToday).toBe(2);
    expect(thriceDailySecondEarly.dosesScheduledToday).toBe(3);
    expect(thriceDailySecondEarly.nextScheduledAt).toBe('2026-12-24T14:30:00.000Z'); // today 20:00 IST
  });

  it('assigns very early doses (before midpoint) and ignores late previous-night doses', () => {
    // 08:00 / 20:00 IST, 08:00 given on time and 20:00 given early at 13:00 IST (07:30Z)
    const beforeMidpoint = computeScheduleStatus({
      scheduleTimes: ['08:00', '20:00'],
      doseTimes: [
        new Date('2026-12-24T02:30:00Z'), // 08:00 IST
        new Date('2026-12-24T07:30:00Z'), // 13:00 IST (before 14:00 midpoint)
      ],
      now: new Date('2026-12-24T07:35:00Z'),
      timeZone: 'Asia/Kolkata',
    });
    expect(beforeMidpoint.dosesGivenToday).toBe(2);
    expect(beforeMidpoint.nextScheduledAt).toBe('2026-12-25T02:30:00.000Z');

    // Late previous-night dose logged at 00:15 IST (Dec 23 18:45Z) must not satisfy Dec 24 08:00 IST
    const latePreviousNight = computeScheduleStatus({
      scheduleTimes: ['08:00', '20:00'],
      doseTimes: [new Date('2026-12-23T18:45:00Z')], // Dec 24 00:15 IST
      now: new Date('2026-12-24T03:00:00Z'), // Dec 24 08:30 IST
      timeZone: 'Asia/Kolkata',
    });
    expect(latePreviousNight.nextScheduledAt).toBe('2026-12-24T02:30:00.000Z'); // today 08:00 IST
    expect(latePreviousNight.remainingMinutes).toBe(-30);
  });
});

describe('buildReminderItems per-baby, schedule, course end, and priority', () => {
  it('excludes medicines assigned to a different baby and marks ended courses complete', () => {
    const now = new Date('2026-12-24T03:00:00Z');
    const result = buildReminderItems({
      baby: { id: 'baby-a', familySlug: 'fam' },
      activities: [],
      timeZone: 'Asia/Kolkata',
      now,
      medicines: [
        {
          id: 'med-b',
          name: 'Baby B Med',
          babyId: 'baby-b',
          doseMinTime: '00:06:00',
          lastDoseTime: '2026-12-23T20:00:00Z',
        },
        {
          id: 'med-a-sched',
          name: 'Amoxicillin',
          babyId: 'baby-a',
          typicalDoseSize: 2.5,
          unitAbbr: 'mL',
          scheduleTimes: '["08:00","20:00"]',
          alertPriority: 5,
          recentDoseTimes: ['2026-12-24T02:35:00Z'],
        },
        {
          id: 'med-ended',
          name: 'Old Antibiotic',
          babyId: null,
          doseMinTime: '00:08:00',
          courseEndDate: '2026-12-20',
          lastDoseTime: '2026-12-20T12:00:00Z',
        },
      ],
    });

    expect(result.medications.map((m) => m.medicineId)).toEqual([
      'med-a-sched',
      'med-ended',
    ]);
    const sched = result.medications[0];
    expect(sched.dosesGivenToday).toBe(1);
    expect(sched.dosesScheduledToday).toBe(2);
    expect(sched.alertPriority).toBe(5);
    expect(sched.typicalDoseSize).toBe(2.5);
    expect(formatReminderMeta(sched, t)).toContain('1/2');

    const ended = result.medications[1];
    expect(ended.courseEnded).toBe(true);
    expect(ended.state).toBe('none');
    expect(formatReminderMeta(ended, t)).toBe('Course ended');

    // Nursery filter hides ended courses and shows baby-assigned scheduled meds
    expect(filterLoggedMedications(result.medications).map((m) => m.medicineId)).toEqual([
      'med-a-sched',
    ]);
  });
});

describe('mark_given action token, route, ntfy priority/action, and sw.js', () => {
  beforeEach(() => {
    process.env.NOTIFICATION_ACTION_SECRET = 'test-secret-key';
    vi.clearAllMocks();
  });

  it('signs and verifies mark_given tokens and rejects wrong action', () => {
    const token = signActionToken({
      action: 'mark_given',
      familyId: 'fam-1',
      babyId: 'baby-a',
      medicineId: 'med-1',
      doseAmount: 2.5,
      unitAbbr: 'mL',
      ownerKey: 'account:u1',
      accountId: 'u1',
    });
    const verified = verifyActionToken<MarkGivenTokenPayload>(token, 'mark_given');
    expect(verified?.medicineId).toBe('med-1');
    expect(verified?.doseAmount).toBe(2.5);
    expect(verifyActionToken(token, 'snooze')).toBeNull();
  });

  it('logs MedicineLog via POST /api/notifications/action/mark-given and deduplicates rapid repeats', async () => {
    const token = signActionToken({
      action: 'mark_given',
      familyId: 'fam-1',
      babyId: 'baby-a',
      medicineId: 'med-1',
      doseAmount: 2.5,
      unitAbbr: 'mL',
      ownerKey: 'account:u1',
      accountId: 'u1',
    });

    prismaMock.baby.findFirst.mockResolvedValue({ id: 'baby-a' });
    prismaMock.medicine.findFirst.mockResolvedValue({
      id: 'med-1',
      name: 'Vitamin D',
      isSupplement: true,
      unitAbbr: 'mL',
    });
    prismaMock.medicineLog.findFirst.mockResolvedValueOnce(null);
    prismaMock.medicineLog.create.mockResolvedValueOnce({
      id: 'log-1',
      time: new Date('2026-12-24T03:00:00Z'),
    });

    const req1 = new NextRequest(
      `https://baby.example.com/api/notifications/action/mark-given?token=${encodeURIComponent(token)}`,
      { method: 'POST' },
    );
    const res1 = await markGivenPost(req1);
    const body1 = await res1.json();
    expect(res1.status).toBe(200);
    expect(body1.success).toBe(true);
    expect(body1.alreadyLogged).toBe(false);
    expect(activityHookMock.resetTimerNotificationState).toHaveBeenCalledWith(
      'baby-a',
      'medicine',
      { medicineId: 'med-1' },
    );

    // Rapid second tap hits 2-minute idempotency window
    prismaMock.medicineLog.findFirst.mockResolvedValueOnce({
      id: 'log-1',
      time: new Date('2026-12-24T03:00:00Z'),
    });
    const req2 = new NextRequest(
      `https://baby.example.com/api/notifications/action/mark-given?token=${encodeURIComponent(token)}`,
      { method: 'POST' },
    );
    const res2 = await markGivenPost(req2);
    const body2 = await res2.json();
    expect(body2.alreadyLogged).toBe(true);
    expect(prismaMock.medicineLog.create).toHaveBeenCalledTimes(1);
  });

  it('builds ntfy payload with priorityOverride and Mark Given HTTP action', () => {
    const payload = buildNtfyPayload(
      'sprout-topic',
      {
        title: 'Vitamin D Due',
        body: 'Due now',
        reminder: {
          kind: 'medicine',
          targetKey: 'medicine:med-1',
          progress: 1.0,
          state: 'due',
          elapsedMinutes: 240,
          targetMinutes: 240,
          remainingMinutes: 0,
          label: 'Vitamin D',
          priorityOverride: 2,
          markGivenUrl: '/api/notifications/action/mark-given?token=abc',
          openUrl: '/fam/log-entry?babyId=b1&open=medicine&medicineId=med-1',
          snoozeUrl: '/api/notifications/action/snooze?token=xyz',
        },
      },
      { publicBaseUrl: 'https://baby.spoileraiostream.duckdns.org' },
    );

    expect(payload.priority).toBe(2);
    const actions = payload.actions as Array<{ label: string; url: string; method?: string }>;
    expect(actions[0]).toEqual({
      action: 'http',
      label: 'Mark Given',
      url: 'https://baby.spoileraiostream.duckdns.org/api/notifications/action/mark-given?token=abc',
      method: 'POST',
      clear: true,
    });
  });

  it('handles same-origin mark_given POST and rejects cross-origin in sw.js', async () => {
    const listeners = new Map<string, (e: any) => void>();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    const swCode = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
    vm.runInNewContext(swCode, {
      self: {
        location: { origin: 'https://baby.example.com' },
        addEventListener: (name: string, fn: (e: any) => void) => listeners.set(name, fn),
        skipWaiting: vi.fn(),
        clients: { claim: vi.fn() },
        registration: { showNotification: vi.fn() },
      },
      clients: { matchAll: vi.fn(), openWindow: vi.fn() },
      fetch: fetchMock,
      URL,
      console,
    });

    const clickHandler = listeners.get('notificationclick')!;
    const waits: Promise<unknown>[] = [];
    clickHandler({
      action: 'mark_given',
      notification: {
        close: vi.fn(),
        data: {
          reminder: {
            markGivenUrl: '/api/notifications/action/mark-given?token=tok1',
          },
        },
      },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/notifications/action/mark-given?token=tok1',
      { method: 'POST' },
    );

    fetchMock.mockClear();
    clickHandler({
      action: 'mark_given',
      notification: {
        close: vi.fn(),
        data: {
          reminder: {
            markGivenUrl: 'https://evil.example/api/notifications/action/mark-given?token=tok1',
          },
        },
      },
      waitUntil: vi.fn(),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
