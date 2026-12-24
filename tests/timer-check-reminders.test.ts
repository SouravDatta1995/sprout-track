import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationEventType } from '@prisma/client';

interface MockStateRow {
  id: string;
  preferenceId: string;
  targetKey: string;
  lastNotifiedAt: Date | null;
  lastMilestone: string | null;
  updatedAt: Date;
}

interface MockSnoozeRow {
  id: string;
  familyId: string;
  babyId: string;
  targetKey: string;
  ownerKey: string;
  accountId: string | null;
  caretakerId: string | null;
  snoozedUntil: Date;
}

const {
  mockDb,
  stateRows,
  snoozeRows,
  sendNotificationWithLogging,
  sendNtfyWithLogging,
  sendToDeviceTokens,
  isNotificationsEnabled,
  isAnyReminderChannelEnabled,
  getNotificationConfig,
  recordCronHealth,
} = vi.hoisted(() => {
  const stateRows: MockStateRow[] = [];
  const snoozeRows: MockSnoozeRow[] = [];

  const mockPrefs: { current: any[] } = { current: [] };

  const matchStateWhere = (row: MockStateRow, where: any): boolean => {
    if (!where) return true;
    if (where.preferenceId && typeof where.preferenceId === 'string' && row.preferenceId !== where.preferenceId) return false;
    if (where.preferenceId?.in && !where.preferenceId.in.includes(row.preferenceId)) return false;
    if (where.targetKey && typeof where.targetKey === 'string' && row.targetKey !== where.targetKey) return false;
    if (where.targetKey && typeof where.targetKey === 'object' && where.targetKey.startsWith && !row.targetKey.startsWith(where.targetKey.startsWith)) return false;
    if (where.preference) {
      const pref = mockPrefs.current.find((p) => p.id === row.preferenceId);
      if (!pref) return false;
      if (where.preference.babyId && pref.babyId !== where.preference.babyId) return false;
      if (where.preference.eventType && pref.eventType !== where.preference.eventType) return false;
    }
    return true;
  };

  const matchSnoozeWhere = (row: MockSnoozeRow, where: any): boolean => {
    if (!where) return true;
    if (where.babyId && row.babyId !== where.babyId) return false;
    if (where.familyId && row.familyId !== where.familyId) return false;
    if (where.ownerKey && row.ownerKey !== where.ownerKey) return false;
    if (where.targetKey && typeof where.targetKey === 'string' && row.targetKey !== where.targetKey) return false;
    if (where.targetKey && typeof where.targetKey === 'object' && where.targetKey.startsWith && !row.targetKey.startsWith(where.targetKey.startsWith)) return false;
    if (where.snoozedUntil?.gt && !(row.snoozedUntil.getTime() > where.snoozedUntil.gt.getTime())) return false;
    return true;
  };

  const mockDb = {
    __setPrefs(prefs: any[]) {
      mockPrefs.current = prefs;
    },
    baby: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    feedLog: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    foodLog: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    diaperLog: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    pumpLog: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    activeBreastFeed: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    medicine: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    medicineLog: {
      groupBy: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    account: {
      findUnique: vi.fn().mockResolvedValue({ language: 'en' }),
    },
    caretaker: {
      findUnique: vi.fn().mockResolvedValue({ language: 'en' }),
    },
    notificationPreference: {
      findMany: vi.fn().mockImplementation(async () => mockPrefs.current),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    reminderNotificationState: {
      findMany: vi.fn().mockImplementation(async ({ where }: any) =>
        stateRows.filter((r) => matchStateWhere(r, where)),
      ),
      upsert: vi.fn().mockImplementation(async ({ where, create, update }: any) => {
        const key = where.preferenceId_targetKey;
        const existing = stateRows.find(
          (r) => r.preferenceId === key.preferenceId && r.targetKey === key.targetKey,
        );
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return existing;
        }
        const created: MockStateRow = {
          id: `state-${stateRows.length + 1}`,
          preferenceId: create.preferenceId,
          targetKey: create.targetKey,
          lastNotifiedAt: create.lastNotifiedAt ?? null,
          lastMilestone: create.lastMilestone ?? null,
          updatedAt: new Date(),
        };
        stateRows.push(created);
        return created;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }: any) => {
        const key = where.preferenceId_targetKey;
        const existing = stateRows.find(
          (r) => r.preferenceId === key.preferenceId && r.targetKey === key.targetKey,
        );
        if (existing) {
          Object.assign(existing, data, { updatedAt: new Date() });
        }
        return existing;
      }),
      delete: vi.fn().mockImplementation(async ({ where }: any) => {
        const key = where.preferenceId_targetKey;
        const idx = stateRows.findIndex(
          (r) => r.preferenceId === key.preferenceId && r.targetKey === key.targetKey,
        );
        if (idx >= 0) return stateRows.splice(idx, 1)[0];
        return null;
      }),
      deleteMany: vi.fn().mockImplementation(async ({ where }: any) => {
        let count = 0;
        for (let i = stateRows.length - 1; i >= 0; i--) {
          if (matchStateWhere(stateRows[i], where)) {
            stateRows.splice(i, 1);
            count++;
          }
        }
        return { count };
      }),
    },
    reminderSnooze: {
      findMany: vi.fn().mockImplementation(async ({ where }: any) =>
        snoozeRows.filter((r) => matchSnoozeWhere(r, where)),
      ),
      deleteMany: vi.fn().mockImplementation(async ({ where }: any) => {
        let count = 0;
        for (let i = snoozeRows.length - 1; i >= 0; i--) {
          if (matchSnoozeWhere(snoozeRows[i], where)) {
            snoozeRows.splice(i, 1);
            count++;
          }
        }
        return { count };
      }),
    },
  };

  return {
    mockDb,
    stateRows,
    snoozeRows,
    sendNotificationWithLogging: vi.fn().mockResolvedValue({ success: true }),
    sendNtfyWithLogging: vi.fn().mockResolvedValue({ success: true }),
    sendToDeviceTokens: vi.fn().mockResolvedValue(1),
    isNotificationsEnabled: vi.fn().mockResolvedValue(true),
    isAnyReminderChannelEnabled: vi.fn().mockResolvedValue(true),
    getNotificationConfig: vi.fn().mockResolvedValue({
      id: 'cfg1',
      enabled: true,
      publicBaseUrl: 'https://sprout.example.com',
    }),
    recordCronHealth: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/app/api/db', () => ({ default: mockDb }));
vi.mock('@/src/lib/notifications/push', () => ({
  sendNotificationWithLogging,
}));
vi.mock('@/src/lib/notifications/ntfyPush', () => ({
  sendNtfyWithLogging,
}));
vi.mock('@/src/lib/notifications/nativePush', () => ({
  sendToDeviceTokens,
}));
vi.mock('@/src/lib/notifications/config', () => ({
  isNotificationsEnabled,
  isAnyReminderChannelEnabled,
  getNotificationConfig,
  recordCronHealth,
}));

import { checkTimerExpirations } from '@/src/lib/notifications/timerCheck';
import { resetTimerNotificationState } from '@/src/lib/notifications/activityHook';
import { dispatchTimerPush } from '@/src/lib/notifications/timerDispatch';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const ORIGINAL_SECRET = process.env.NOTIFICATION_ACTION_SECRET;

function makeBaby(overrides: Record<string, any> = {}) {
  return {
    id: 'baby1',
    firstName: 'Maya',
    lastName: 'Lee',
    familyId: 'fam1',
    family: { slug: 'lee-family' },
    feedWarningTime: '03:00',
    diaperWarningTime: '03:00',
    pumpWarningTime: null,
    feedTimerFrom: 'start',
    feedTimerTypes: null,
    ...overrides,
  };
}

function makeWebSub(id: string, accountId: string | null = 'acct1', caretakerId: string | null = null) {
  return {
    id,
    endpoint: `https://push.example/${id}`,
    p256dh: 'p256dh',
    auth: 'auth',
    accountId,
    caretakerId,
    familyId: 'fam1',
  };
}

function makeNtfyEndpoint(
  id: string,
  accountId: string | null = 'acct1',
  caretakerId: string | null = null,
  overrides: Record<string, any> = {},
) {
  return {
    id,
    serverUrl: 'https://ntfy.sh',
    topic: `sprout-${id}`,
    authToken: null,
    includeImage: true,
    enabled: true,
    accountId,
    caretakerId,
    familyId: 'fam1',
    ...overrides,
  };
}

describe('dispatchTimerPush ntfy & webPushEnabled', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('dispatches ONLY to ntfy when ntfyEndpoint is present (never native or web)', async () => {
    const sendWeb = vi.fn().mockResolvedValue({ success: true });
    const sendNtfy = vi.fn().mockResolvedValue({ success: true });
    const sendNative = vi.fn().mockResolvedValue(1);
    const ntfy = makeNtfyEndpoint('ntfy1');

    await dispatchTimerPush(
      {
        subscription: makeWebSub('sub1'),
        ntfyEndpoint: ntfy,
        payload: { title: 'T', body: 'B' },
        eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        activityType: 'feed',
        babyId: 'baby1',
        familyId: 'fam1',
        owner: { accountId: 'acct1', caretakerId: null, familyId: 'fam1' },
        nativeSent: new Set(),
      },
      { sendWeb, sendNtfy, sendNative },
    );

    expect(sendNtfy).toHaveBeenCalledOnce();
    expect(sendWeb).not.toHaveBeenCalled();
    expect(sendNative).not.toHaveBeenCalled();
  });

  it('skips web push when webPushEnabled is false while still dispatching native', async () => {
    const sendWeb = vi.fn().mockResolvedValue({ success: true });
    const sendNtfy = vi.fn().mockResolvedValue({ success: true });
    const sendNative = vi.fn().mockResolvedValue(1);

    await dispatchTimerPush(
      {
        subscription: makeWebSub('sub1'),
        webPushEnabled: false,
        payload: { title: 'T', body: 'B' },
        eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        activityType: 'feed',
        babyId: 'baby1',
        familyId: 'fam1',
        owner: { accountId: 'acct1', caretakerId: null, familyId: 'fam1' },
        nativeSent: new Set(),
      },
      { sendWeb, sendNtfy, sendNative },
    );

    expect(sendWeb).not.toHaveBeenCalled();
    expect(sendNtfy).not.toHaveBeenCalled();
    expect(sendNative).toHaveBeenCalledOnce();
  });
});

describe('checkTimerExpirations (upgraded reminder engine)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.clearAllMocks();
    stateRows.length = 0;
    snoozeRows.length = 0;
    process.env.NOTIFICATION_ACTION_SECRET = 'test-secret-for-task-6';

    isNotificationsEnabled.mockResolvedValue(true);
    isAnyReminderChannelEnabled.mockResolvedValue(true);
    getNotificationConfig.mockResolvedValue({
      id: 'cfg1',
      enabled: true,
      publicBaseUrl: 'https://sprout.example.com',
    });
    mockDb.baby.findFirst.mockResolvedValue(makeBaby());
    mockDb.feedLog.findMany.mockResolvedValue([]);
    mockDb.foodLog.findMany.mockResolvedValue([]);
    mockDb.diaperLog.findFirst.mockResolvedValue(null);
    mockDb.pumpLog.findMany.mockResolvedValue([]);
    mockDb.activeBreastFeed.findUnique.mockResolvedValue(null);
    mockDb.medicine.findMany.mockResolvedValue([]);
    mockDb.medicineLog.groupBy.mockResolvedValue([]);
    mockDb.account.findUnique.mockResolvedValue({ language: 'en' });
    mockDb.caretaker.findUnique.mockResolvedValue({ language: 'en' });
    mockDb.__setPrefs([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    if (ORIGINAL_SECRET === undefined) {
      delete process.env.NOTIFICATION_ACTION_SECRET;
    } else {
      process.env.NOTIFICATION_ACTION_SECRET = ORIGINAL_SECRET;
    }
  });

  it('tracks multi-medicine state separately: A overdue sends, B not due does not', async () => {
    const baby = makeBaby();
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.medicine.findMany.mockResolvedValue([
      {
        id: 'A',
        name: 'Tylenol',
        isSupplement: false,
        typicalDoseSize: 2.5,
        unitAbbr: 'mL',
        doseMinTime: '00:04:00', // 240 min
        active: true,
        deletedAt: null,
      },
      {
        id: 'B',
        name: 'Vitamin D',
        isSupplement: true,
        typicalDoseSize: 1,
        unitAbbr: 'drop',
        doseMinTime: '01:00:00', // 1440 min
        active: true,
        deletedAt: null,
      },
    ]);
    // A: 320 min ago -> 133% (overdue). B: 60 min ago -> 4% (ok).
    mockDb.medicineLog.groupBy.mockResolvedValue([
      { medicineId: 'A', _max: { time: new Date(NOW.getTime() - 320 * 60_000) } },
      { medicineId: 'B', _max: { time: new Date(NOW.getTime() - 60 * 60_000) } },
    ]);

    mockDb.__setPrefs([
      {
        id: 'pref-med',
        babyId: 'baby1',
        eventType: NotificationEventType.MEDICINE_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        lastTimerNotifiedAt: null,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: makeWebSub('sub1', 'acct1'),
        ntfyEndpoint: null,
        baby,
      },
    ]);

    const sent = await checkTimerExpirations();

    expect(sent).toBe(1);
    expect(sendNotificationWithLogging).toHaveBeenCalledOnce();
    const sentPayload = sendNotificationWithLogging.mock.calls[0][2];
    expect(sentPayload.title).toContain('Tylenol');
    expect(sentPayload.body).not.toContain('**');
    expect(sentPayload.body).not.toMatch(/[▓░]/);
    expect(sentPayload.requireInteraction).toBe(true);
    expect(sentPayload.renotify).toBe(true);
    expect(sentPayload.actions).toEqual([
      { action: 'mark_given', title: expect.any(String) },
      { action: 'snooze', title: expect.any(String) },
    ]);
    expect(sentPayload.reminder?.markGivenUrl).toContain('/api/notifications/action/mark-given?token=');
    expect(sentPayload.image).toMatch(/\/api\/notifications\/card\/.+\.png$/);
    expect(sentPayload.reminder?.snoozeUrl).toContain('/api/notifications/action/snooze?token=');
    expect(sentPayload.reminder?.openUrl).toContain('/lee-family/log-entry?babyId=baby1&open=medicine&medicineId=A');
    expect(sentPayload.data?.url).toBe(sentPayload.reminder?.openUrl);

    expect(stateRows).toHaveLength(1);
    expect(stateRows[0].preferenceId).toBe('pref-med');
    expect(stateRows[0].targetKey).toBe('medicine:A');
    expect(stateRows[0].lastMilestone).toBe('overdue');
    expect(recordCronHealth).toHaveBeenCalledWith({ sentCount: 1, error: null });
  });

  it('never triggers push for a never-logged active medicine (state: none)', async () => {
    const baby = makeBaby();
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.medicine.findMany.mockResolvedValue([
      {
        id: 'never-logged',
        name: 'Ibuprofen',
        isSupplement: false,
        typicalDoseSize: 5,
        unitAbbr: 'mL',
        doseMinTime: '00:06:00',
        active: true,
        deletedAt: null,
      },
    ]);
    mockDb.medicineLog.groupBy.mockResolvedValue([]);

    mockDb.__setPrefs([
      {
        id: 'pref-med',
        babyId: 'baby1',
        eventType: NotificationEventType.MEDICINE_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: true,
        lastTimerNotifiedAt: null,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: makeWebSub('sub1', 'acct1'),
        ntfyEndpoint: null,
        baby,
      },
    ]);

    const sent = await checkTimerExpirations();

    expect(sent).toBe(0);
    expect(sendNotificationWithLogging).not.toHaveBeenCalled();
    expect(sendNtfyWithLogging).not.toHaveBeenCalled();
    expect(sendToDeviceTokens).not.toHaveBeenCalled();
  });

  it('once-per-expiration sends once at due (100%) and NOT a second time at overdue (130%)', async () => {
    const baby = makeBaby({ feedWarningTime: '02:00' }); // 120 min
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.__setPrefs([
      {
        id: 'pref-feed',
        babyId: 'baby1',
        eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null, // Once per expiration
        notifyApproaching: false,
        lastTimerNotifiedAt: null,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: makeWebSub('sub1', 'acct1'),
        ntfyEndpoint: null,
        baby,
      },
    ]);

    // At 120 min (100%, state: due)
    const feedTime = new Date(NOW.getTime() - 120 * 60_000);
    mockDb.feedLog.findMany.mockResolvedValue([
      { id: 'f1', type: 'BOTTLE', bottleType: 'FORMULA', amount: 4, time: feedTime, startTime: null, endTime: null, side: null, feedDuration: null, sessionId: null },
    ]);

    const sentDue = await checkTimerExpirations();
    expect(sentDue).toBe(1);
    expect(sendNotificationWithLogging).toHaveBeenCalledTimes(1);
    expect(sendNotificationWithLogging.mock.calls[0][2].requireInteraction).toBe(false);
    expect(stateRows[0].lastMilestone).toBe('due');

    // Advance 36 min -> 156 min elapsed (130%, state: overdue)
    vi.setSystemTime(new Date(NOW.getTime() + 36 * 60_000));
    const sentOverdue = await checkTimerExpirations();
    expect(sentOverdue).toBe(0);
    expect(sendNotificationWithLogging).toHaveBeenCalledTimes(1);
  });

  it('notifyApproaching sends once at 85% (approaching), then again at 100% (due)', async () => {
    const baby = makeBaby({ diaperWarningTime: '02:00' }); // 120 min
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.__setPrefs([
      {
        id: 'pref-diaper',
        babyId: 'baby1',
        eventType: NotificationEventType.DIAPER_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: true,
        lastTimerNotifiedAt: null,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: makeWebSub('sub1', 'acct1'),
        ntfyEndpoint: null,
        baby,
      },
    ]);

    // 102 min ago = 85% (approaching)
    const diaperTime = new Date(NOW.getTime() - 102 * 60_000);
    mockDb.diaperLog.findFirst.mockResolvedValue({ id: 'd1', condition: 'WET', time: diaperTime });

    expect(await checkTimerExpirations()).toBe(1);
    expect(stateRows[0].lastMilestone).toBe('approaching');

    // Repeat at 90% -> should NOT resend approaching
    vi.setSystemTime(new Date(NOW.getTime() + 6 * 60_000));
    expect(await checkTimerExpirations()).toBe(0);

    // Advance to 100% (120 min) -> SHOULD send due
    vi.setSystemTime(new Date(NOW.getTime() + 18 * 60_000));
    expect(await checkTimerExpirations()).toBe(1);
    expect(stateRows[0].lastMilestone).toBe('due');
    expect(sendNotificationWithLogging).toHaveBeenCalledTimes(2);

    // Advance to 130% -> once-per-expiration suppresses overdue resend
    vi.setSystemTime(new Date(NOW.getTime() + 54 * 60_000));
    expect(await checkTimerExpirations()).toBe(0);
    expect(sendNotificationWithLogging).toHaveBeenCalledTimes(2);
  });

  it('per-owner ReminderSnooze suppresses web, ntfy, and native for snoozed owner while partner still receives alert', async () => {
    const baby = makeBaby({ diaperWarningTime: '02:00' });
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.diaperLog.findFirst.mockResolvedValue({
      id: 'd1',
      condition: 'WET',
      time: new Date(NOW.getTime() - 150 * 60_000), // 125% overdue
    });

    // acct1 snoozed diaper; acct2 did NOT
    snoozeRows.push({
      id: 'snz1',
      familyId: 'fam1',
      babyId: 'baby1',
      targetKey: 'diaper',
      ownerKey: 'account:acct1',
      accountId: 'acct1',
      caretakerId: null,
      snoozedUntil: new Date(NOW.getTime() + 15 * 60_000),
    });

    mockDb.__setPrefs([
      {
        id: 'pref-acct1-web',
        babyId: 'baby1',
        eventType: NotificationEventType.DIAPER_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: makeWebSub('sub-acct1', 'acct1'),
        ntfyEndpoint: null,
        baby,
      },
      {
        id: 'pref-acct1-ntfy',
        babyId: 'baby1',
        eventType: NotificationEventType.DIAPER_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: null,
        ntfyEndpoint: makeNtfyEndpoint('ntfy-acct1', 'acct1'),
        baby,
      },
      {
        id: 'pref-acct2-web',
        babyId: 'baby1',
        eventType: NotificationEventType.DIAPER_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        accountId: 'acct2',
        caretakerId: null,
        familyId: 'fam1',
        subscription: makeWebSub('sub-acct2', 'acct2'),
        ntfyEndpoint: null,
        baby,
      },
    ]);

    const sent = await checkTimerExpirations();

    expect(sent).toBe(1);
    expect(sendNtfyWithLogging).not.toHaveBeenCalled();
    expect(sendNotificationWithLogging).toHaveBeenCalledOnce();
    expect(sendNotificationWithLogging.mock.calls[0][0]).toBe('sub-acct2');
    expect(sendToDeviceTokens).toHaveBeenCalledOnce();
    expect(sendToDeviceTokens.mock.calls[0][0]).toEqual({
      familyId: 'fam1',
      caretakerId: null,
      accountId: 'acct2',
    });
  });

  it('ntfy preference row sends ONLY to ntfy and never fans out to native push, even when web push is disabled', async () => {
    isNotificationsEnabled.mockResolvedValue(false);
    isAnyReminderChannelEnabled.mockResolvedValue(true);

    const baby = makeBaby({ diaperWarningTime: '02:00' });
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.diaperLog.findFirst.mockResolvedValue({
      id: 'd1',
      condition: 'WET',
      time: new Date(NOW.getTime() - 130 * 60_000),
    });

    mockDb.__setPrefs([
      {
        id: 'pref-ntfy',
        babyId: 'baby1',
        eventType: NotificationEventType.DIAPER_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: null,
        ntfyEndpoint: makeNtfyEndpoint('ntfy1', 'acct1'),
        baby,
      },
    ]);

    const sent = await checkTimerExpirations();

    expect(sent).toBe(1);
    expect(sendNtfyWithLogging).toHaveBeenCalledOnce();
    expect(sendNotificationWithLogging).not.toHaveBeenCalled();
    expect(sendToDeviceTokens).not.toHaveBeenCalled();
  });

  it('honors Baby.feedTimerFrom: "end" and stops alerting past the 24h cutoff', async () => {
    const baby = makeBaby({ feedWarningTime: '02:00', feedTimerFrom: 'end' });
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.__setPrefs([
      {
        id: 'pref-feed',
        babyId: 'baby1',
        eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: makeWebSub('sub1', 'acct1'),
        ntfyEndpoint: null,
        baby,
      },
    ]);

    // Started 150 min ago (> 120 min), ENDED 90 min ago (< 120 min) -> should NOT alert under 'end' mode
    mockDb.feedLog.findMany.mockResolvedValue([
      {
        id: 'f1',
        type: 'BREAST',
        bottleType: null,
        amount: null,
        time: new Date(NOW.getTime() - 90 * 60_000),
        startTime: new Date(NOW.getTime() - 150 * 60_000),
        endTime: new Date(NOW.getTime() - 90 * 60_000),
        side: 'LEFT',
        feedDuration: 60,
        sessionId: null,
      },
    ]);

    expect(await checkTimerExpirations()).toBe(0);
    expect(sendNotificationWithLogging).not.toHaveBeenCalled();

    // Ended 25 hours ago -> past 24h cutoff (state: 'none') -> must NOT alert
    mockDb.feedLog.findMany.mockResolvedValue([
      {
        id: 'f2',
        type: 'BOTTLE',
        bottleType: 'FORMULA',
        amount: 4,
        time: new Date(NOW.getTime() - 25 * 60 * 60_000),
        startTime: null,
        endTime: new Date(NOW.getTime() - 25 * 60 * 60_000),
        side: null,
        feedDuration: null,
        sessionId: null,
      },
    ]);

    expect(await checkTimerExpirations()).toBe(0);
    expect(sendNotificationWithLogging).not.toHaveBeenCalled();
  });

  it('records cron health error in finally when an unexpected DB error occurs', async () => {
    mockDb.notificationPreference.findMany.mockRejectedValueOnce(new Error('DB down'));

    const sent = await checkTimerExpirations();

    expect(sent).toBe(0);
    expect(recordCronHealth).toHaveBeenCalledWith({
      sentCount: 0,
      error: 'DB down',
    });
  });

  it('rolls back ReminderNotificationState and does not increment notificationsSent on transient ntfy 503/timeout failure', async () => {
    isNotificationsEnabled.mockResolvedValue(false);
    isAnyReminderChannelEnabled.mockResolvedValue(true);
    sendNtfyWithLogging.mockResolvedValueOnce({
      success: false,
      httpStatus: 503,
      error: 'Service Unavailable',
    });

    const baby = makeBaby({ diaperWarningTime: '02:00' });
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.diaperLog.findFirst.mockResolvedValue({
      id: 'd1',
      condition: 'WET',
      time: new Date(NOW.getTime() - 130 * 60_000),
    });

    mockDb.__setPrefs([
      {
        id: 'pref-ntfy-503',
        babyId: 'baby1',
        eventType: NotificationEventType.DIAPER_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: null,
        ntfyEndpoint: makeNtfyEndpoint('ntfy-503', 'acct1'),
        baby,
      },
    ]);

    const sent = await checkTimerExpirations();

    expect(sent).toBe(0);
    expect(sendNtfyWithLogging).toHaveBeenCalledOnce();
    expect(stateRows).toHaveLength(0);
    expect(recordCronHealth).toHaveBeenCalledWith({ sentCount: 0, error: null });
  });

  it('keeps ReminderNotificationState and does not increment notificationsSent on permanent ntfy 401 failure', async () => {
    isNotificationsEnabled.mockResolvedValue(false);
    isAnyReminderChannelEnabled.mockResolvedValue(true);
    sendNtfyWithLogging.mockResolvedValueOnce({
      success: false,
      httpStatus: 401,
      error: 'Unauthorized',
    });

    const baby = makeBaby({ diaperWarningTime: '02:00' });
    mockDb.baby.findFirst.mockResolvedValue(baby);
    mockDb.diaperLog.findFirst.mockResolvedValue({
      id: 'd1',
      condition: 'WET',
      time: new Date(NOW.getTime() - 130 * 60_000),
    });

    mockDb.__setPrefs([
      {
        id: 'pref-ntfy-401',
        babyId: 'baby1',
        eventType: NotificationEventType.DIAPER_TIMER_EXPIRED,
        enabled: true,
        timerIntervalMinutes: null,
        notifyApproaching: false,
        accountId: 'acct1',
        caretakerId: null,
        familyId: 'fam1',
        subscription: null,
        ntfyEndpoint: makeNtfyEndpoint('ntfy-401', 'acct1'),
        baby,
      },
    ]);

    const sent = await checkTimerExpirations();

    expect(sent).toBe(0);
    expect(sendNtfyWithLogging).toHaveBeenCalledOnce();
    expect(stateRows).toHaveLength(1);
    expect(stateRows[0].preferenceId).toBe('pref-ntfy-401');
    expect(stateRows[0].lastMilestone).toBe('due');
    expect(recordCronHealth).toHaveBeenCalledWith({ sentCount: 0, error: null });
  });
});

describe('resetTimerNotificationState targeted reset', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stateRows.length = 0;
    snoozeRows.length = 0;
    // Simulate ntfy-only deployment where Web Push is globally disabled
    isNotificationsEnabled.mockResolvedValue(false);
  });

  it('clears only medicine:A state and snooze for baby1, leaving medicine:B and other babies untouched', async () => {
    mockDb.__setPrefs([
      { id: 'pref-b1', babyId: 'baby1', eventType: NotificationEventType.MEDICINE_TIMER_EXPIRED },
      { id: 'pref-b2', babyId: 'baby2', eventType: NotificationEventType.MEDICINE_TIMER_EXPIRED },
    ]);

    stateRows.push(
      { id: 's1', preferenceId: 'pref-b1', targetKey: 'medicine:A', lastNotifiedAt: NOW, lastMilestone: 'overdue', updatedAt: NOW },
      { id: 's2', preferenceId: 'pref-b1', targetKey: 'medicine:B', lastNotifiedAt: NOW, lastMilestone: 'due', updatedAt: NOW },
      { id: 's3', preferenceId: 'pref-b2', targetKey: 'medicine:A', lastNotifiedAt: NOW, lastMilestone: 'overdue', updatedAt: NOW },
    );

    snoozeRows.push(
      { id: 'z1', familyId: 'fam1', babyId: 'baby1', targetKey: 'medicine:A', ownerKey: 'account:acct1', accountId: 'acct1', caretakerId: null, snoozedUntil: NOW },
      { id: 'z2', familyId: 'fam1', babyId: 'baby1', targetKey: 'medicine:B', ownerKey: 'account:acct1', accountId: 'acct1', caretakerId: null, snoozedUntil: NOW },
      { id: 'z3', familyId: 'fam1', babyId: 'baby2', targetKey: 'medicine:A', ownerKey: 'account:acct1', accountId: 'acct1', caretakerId: null, snoozedUntil: NOW },
    );

    await resetTimerNotificationState('baby1', 'medicine', { medicineId: 'A' });

    expect(mockDb.reminderNotificationState.deleteMany).toHaveBeenCalledWith({
      where: { targetKey: 'medicine:A', preference: { babyId: 'baby1' } },
    });
    expect(stateRows.map((r) => r.id)).toEqual(['s2', 's3']);
    expect(snoozeRows.map((r) => r.id)).toEqual(['z2', 'z3']);
    // Shared preference row lastTimerNotifiedAt must NOT be wiped when medicineId is specified
    expect(mockDb.notificationPreference.updateMany).not.toHaveBeenCalled();
  });
});
