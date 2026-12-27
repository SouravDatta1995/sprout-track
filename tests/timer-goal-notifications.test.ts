import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  activeTimerFindMany: vi.fn(),
  notificationPreferenceFindMany: vi.fn(),
  reminderNotificationStateFindMany: vi.fn(),
  reminderNotificationStateUpsert: vi.fn(),
  reminderNotificationStateDeleteMany: vi.fn(),
  reminderSnoozeFindMany: vi.fn(),
  dispatchTimerPush: vi.fn(),
  isNotificationsEnabled: vi.fn(),
  getNotificationConfig: vi.fn(),
}));

vi.mock('@/app/api/db', () => ({
  default: {
    activeTimer: { findMany: mocks.activeTimerFindMany },
    notificationPreference: { findMany: mocks.notificationPreferenceFindMany },
    reminderNotificationState: {
      findMany: mocks.reminderNotificationStateFindMany,
      upsert: mocks.reminderNotificationStateUpsert,
      deleteMany: mocks.reminderNotificationStateDeleteMany,
    },
    reminderSnooze: { findMany: mocks.reminderSnoozeFindMany },
  },
}));

vi.mock('@/src/lib/notifications/timerDispatch', () => ({
  dispatchTimerPush: mocks.dispatchTimerPush,
}));

vi.mock('@/src/lib/notifications/config', () => ({
  isNotificationsEnabled: mocks.isNotificationsEnabled,
  getNotificationConfig: mocks.getNotificationConfig,
}));

import { checkGoalTimers } from '@/src/lib/notifications/goalTimerCheck';

const NOW = new Date('2026-12-26T10:15:00.000Z');

const PREF = {
  id: 'pref-1',
  eventType: 'TIMER_GOAL_REACHED',
  enabled: true,
  accountId: 'acc-1',
  caretakerId: null,
  familyId: 'fam-1',
  babyId: 'baby-1',
  subscription: null,
  ntfyEndpoint: {
    id: 'ntfy-1',
    serverUrl: 'https://ntfy.example.com',
    topic: 'baby-alerts',
    authToken: null,
    includeImage: false,
    enabled: true,
    accountId: 'acc-1',
    caretakerId: null,
    familyId: 'fam-1',
  },
  baby: {
    id: 'baby-1',
    firstName: 'Aarav',
    familyId: 'fam-1',
    family: { slug: 'datta-family' },
  },
};

const TIMER_DUE = {
  id: 'timer-1',
  babyId: 'baby-1',
  familyId: 'fam-1',
  kind: 'WAKE_WINDOW',
  label: 'Wake Window',
  goalSeconds: 8100,
  goalVersion: 1,
  isPaused: false,
  targetEndAt: new Date('2026-12-26T10:14:00.000Z'),
  baby: {
    id: 'baby-1',
    firstName: 'Aarav',
    family: { slug: 'datta-family' },
  },
};

describe('checkGoalTimers (TIMER_GOAL_REACHED)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isNotificationsEnabled.mockResolvedValue(true);
    mocks.getNotificationConfig.mockResolvedValue({ publicBaseUrl: 'https://baby.example.com' });
    mocks.reminderSnoozeFindMany.mockResolvedValue([]);
    mocks.reminderNotificationStateUpsert.mockResolvedValue({});
    mocks.reminderNotificationStateDeleteMany.mockResolvedValue({ count: 1 });
    mocks.dispatchTimerPush.mockResolvedValue({ delivered: true, retryableFailure: false });
  });

  it('sends nothing when no TIMER_GOAL_REACHED preference is enabled (opt-in)', async () => {
    mocks.activeTimerFindMany.mockResolvedValue([TIMER_DUE]);
    mocks.notificationPreferenceFindMany.mockResolvedValue([]);

    const count = await checkGoalTimers(NOW);
    expect(count).toBe(0);
    expect(mocks.dispatchTimerPush).not.toHaveBeenCalled();
  });

  it('dedups on timer:<id>:<goalVersion> and re-arms when goalVersion increments', async () => {
    mocks.activeTimerFindMany.mockResolvedValue([TIMER_DUE]);
    mocks.notificationPreferenceFindMany.mockResolvedValue([PREF]);
    mocks.reminderNotificationStateFindMany.mockResolvedValue([
      { preferenceId: 'pref-1', targetKey: 'timer:timer-1:1', lastNotifiedAt: NOW, lastMilestone: 'due' },
    ]);

    const skipped = await checkGoalTimers(NOW);
    expect(skipped).toBe(0);
    expect(mocks.dispatchTimerPush).not.toHaveBeenCalled();

    // Now edit bumps goalVersion to 2
    mocks.activeTimerFindMany.mockResolvedValue([{ ...TIMER_DUE, goalVersion: 2 }]);
    mocks.reminderNotificationStateFindMany.mockResolvedValue([]);
    const sent = await checkGoalTimers(NOW);
    expect(sent).toBe(1);
    expect(mocks.reminderNotificationStateUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          preferenceId_targetKey: {
            preferenceId: 'pref-1',
            targetKey: 'timer:timer-1:2',
          },
        },
      })
    );
  });

  it('rolls back ReminderNotificationState claim on transient dispatch failure', async () => {
    mocks.activeTimerFindMany.mockResolvedValue([TIMER_DUE]);
    mocks.notificationPreferenceFindMany.mockResolvedValue([PREF]);
    mocks.reminderNotificationStateFindMany.mockResolvedValue([]);
    mocks.dispatchTimerPush.mockResolvedValue({ delivered: false, retryableFailure: true });

    const sent = await checkGoalTimers(NOW);
    expect(sent).toBe(0);
    expect(mocks.reminderNotificationStateDeleteMany).toHaveBeenCalledWith({
      where: { preferenceId: 'pref-1', targetKey: 'timer:timer-1:1' },
    });
  });

  it('respects ReminderSnooze for the preference owner', async () => {
    mocks.activeTimerFindMany.mockResolvedValue([TIMER_DUE]);
    mocks.notificationPreferenceFindMany.mockResolvedValue([PREF]);
    mocks.reminderNotificationStateFindMany.mockResolvedValue([]);
    mocks.reminderSnoozeFindMany.mockResolvedValue([{ ownerKey: 'account:acc-1' }]);

    const sent = await checkGoalTimers(NOW);
    expect(sent).toBe(0);
    expect(mocks.dispatchTimerPush).not.toHaveBeenCalled();
  });

  it('exposes TIMER_GOAL_REACHED toggles in NotificationSettings and NotificationSplashModal', () => {
    const root = process.cwd();
    const settings = readFileSync(
      join(root, 'src/components/forms/SettingsForm/NotificationSettings.tsx'),
      'utf8'
    );
    const modal = readFileSync(
      join(root, 'src/components/modals/NotificationSplashModal/index.tsx'),
      'utf8'
    );
    expect(settings).toContain('TIMER_GOAL_REACHED');
    expect(modal).toContain('TIMER_GOAL_REACHED');
  });
});
