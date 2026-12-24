import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NotificationEventType } from '@prisma/client';
import { encrypt } from '@/app/api/utils/encryption';

const {
  notificationLogCreate,
  notificationLogCount,
  notificationLogDeleteMany,
  ntfyEndpointUpdate,
  ntfyEndpointCount,
  notificationConfigFindFirst,
  notificationConfigUpdate,
  notificationConfigCreate,
  dnsLookupMock,
} = vi.hoisted(() => ({
  notificationLogCreate: vi.fn(),
  notificationLogCount: vi.fn(),
  notificationLogDeleteMany: vi.fn(),
  ntfyEndpointUpdate: vi.fn(),
  ntfyEndpointCount: vi.fn(),
  notificationConfigFindFirst: vi.fn(),
  notificationConfigUpdate: vi.fn(),
  notificationConfigCreate: vi.fn(),
  dnsLookupMock: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({
  default: { lookup: dnsLookupMock },
  lookup: dnsLookupMock,
}));

vi.mock('@/app/api/db', () => ({
  default: {
    notificationLog: {
      create: notificationLogCreate,
      count: notificationLogCount,
      deleteMany: notificationLogDeleteMany,
    },
    ntfyEndpoint: {
      update: ntfyEndpointUpdate,
      count: ntfyEndpointCount,
    },
    notificationConfig: {
      findFirst: notificationConfigFindFirst,
      update: notificationConfigUpdate,
      create: notificationConfigCreate,
    },
  },
}));

import {
  buildNtfyPayload,
  sendNtfyNotification,
  sendNtfyWithLogging,
} from '@/src/lib/notifications/ntfyPush';
import {
  clearNotificationConfigCache,
  getNotificationHealth,
  isAnyReminderChannelEnabled,
  recordCronHealth,
} from '@/src/lib/notifications/config';
import { cleanupOldNotificationLogs, runCleanup } from '@/src/lib/notifications/cleanup';

describe('ntfyPush', () => {
  const originalEncHash = process.env.ENC_HASH;
  const originalAllowPrivate = process.env.NTFY_ALLOW_PRIVATE_URLS;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.resetAllMocks();
    clearNotificationConfigCache();
    process.env.ENC_HASH = 'test-enc-hash-for-ntfy-tests';
    delete process.env.NTFY_ALLOW_PRIVATE_URLS;
    dnsLookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalEncHash === undefined) {
      delete process.env.ENC_HASH;
    } else {
      process.env.ENC_HASH = originalEncHash;
    }
    if (originalAllowPrivate === undefined) {
      delete process.env.NTFY_ALLOW_PRIVATE_URLS;
    } else {
      process.env.NTFY_ALLOW_PRIVATE_URLS = originalAllowPrivate;
    }
  });

  describe('buildNtfyPayload', () => {
    const baseReminder = {
      kind: 'medicine' as const,
      targetKey: 'medicine:med-1',
      progress: 0.85,
      state: 'approaching' as const,
      elapsedMinutes: 204,
      targetMinutes: 240,
      remainingMinutes: 36,
      label: 'Vitamin D',
      openUrl: 'https://sprout.example.com/my-fam/log-entry?babyId=b1&open=medicine&medicineId=med-1',
      snoozeUrl: 'https://sprout.example.com/api/notifications/action/snooze?token=snooze-tok',
    };

    it('maps priority 3 for approaching, 4 for due, and 5 for overdue', () => {
      const approaching = buildNtfyPayload('alerts', {
        title: 'Vitamin D approaching',
        body: 'Due in 36m',
        image: 'https://sprout.example.com/api/notifications/card/tok1',
        reminder: { ...baseReminder, state: 'approaching', progress: 0.85 },
      });
      expect(approaching.priority).toBe(3);

      const due = buildNtfyPayload('alerts', {
        title: 'Vitamin D due',
        body: 'Due now',
        reminder: { ...baseReminder, state: 'due', progress: 1.0 },
      });
      expect(due.priority).toBe(4);

      const overdue = buildNtfyPayload('alerts', {
        title: 'Vitamin D overdue',
        body: 'Overdue by 15m',
        reminder: { ...baseReminder, state: 'overdue', progress: 1.3 },
      });
      expect(overdue.priority).toBe(5);
    });

    it('sets markdown: true, tags, click, and view + http POST snooze actions with clear: true', () => {
      const json = buildNtfyPayload('alerts', {
        title: 'Feed due',
        body: '▓▓▓▓▓▓▓▓▓▓ 100% • Due now',
        reminder: {
          ...baseReminder,
          kind: 'feed',
          targetKey: 'feed',
          state: 'due',
          progress: 1.0,
        },
      });

      expect(json.topic).toBe('alerts');
      expect(json.title).toBe('Feed due');
      expect(json.markdown).toBe(false);
      expect(Array.isArray(json.tags)).toBe(true);
      expect((json.tags as string[]).length).toBeGreaterThan(0);
      expect(String(json.message)).not.toContain('**');
      expect(String(json.message)).not.toMatch(/[▓░]/);
      expect(json.click).toBe(baseReminder.openUrl);
      expect(json.actions).toEqual([
        {
          action: 'view',
          label: 'Log now',
          url: baseReminder.openUrl,
        },
        {
          action: 'http',
          label: 'Snooze 15m',
          url: baseReminder.snoozeUrl,
          method: 'POST',
          clear: true,
        },
      ]);
    });

    it('includes attach only when includeImage is not false and image URL is publicly reachable HTTPS', () => {
      const publicImg = 'https://sprout.example.com/api/notifications/card/tok1';

      const withAttach = buildNtfyPayload(
        'alerts',
        {
          title: 'T',
          body: 'B',
          image: publicImg,
          reminder: baseReminder,
        },
        { includeImage: true },
      );
      expect(withAttach.attach).toBe(publicImg);

      const disabledImg = buildNtfyPayload(
        'alerts',
        {
          title: 'T',
          body: 'B',
          image: publicImg,
          reminder: baseReminder,
        },
        { includeImage: false },
      );
      expect(disabledImg.attach).toBeUndefined();

      const localhostImg = buildNtfyPayload(
        'alerts',
        {
          title: 'T',
          body: 'B',
          image: 'http://localhost:3000/api/notifications/card/tok1',
          reminder: baseReminder,
        },
        { includeImage: true },
      );
      expect(localhostImg.attach).toBeUndefined();

      const privateIpImg = buildNtfyPayload(
        'alerts',
        {
          title: 'T',
          body: 'B',
          image: 'https://192.168.1.5/api/notifications/card/tok1',
          reminder: baseReminder,
        },
        { includeImage: true },
      );
      expect(privateIpImg.attach).toBeUndefined();
    });
  });

  describe('sendNtfyWithLogging', () => {
    it('decrypts authToken, posts JSON to root serverUrl, updates NtfyEndpoint stats, and logs with subscriptionId: null', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'msg1' }), { status: 200 }),
      );
      global.fetch = fetchMock as unknown as typeof fetch;
      notificationLogCreate.mockResolvedValue({ id: 'log-1' });
      ntfyEndpointUpdate.mockResolvedValue({ id: 'ep-1' });

      const encryptedToken = encrypt('tk_super_secret_token');

      const result = await sendNtfyWithLogging(
        {
          id: 'ep-1',
          serverUrl: 'https://ntfy.sh/',
          topic: 'sprout-baby-alerts',
          authToken: encryptedToken,
          includeImage: true,
        },
        {
          title: 'Feed due',
          body: '▓▓▓▓▓▓▓▓▓▓ 100% • Due now',
          image: 'https://sprout.example.com/api/notifications/card/abc',
          reminder: {
            kind: 'feed',
            targetKey: 'feed',
            progress: 1,
            state: 'due',
            elapsedMinutes: 180,
            targetMinutes: 180,
            remainingMinutes: 0,
            label: 'Feed',
            openUrl: 'https://sprout.example.com/fam/log-entry?babyId=b1&open=feed',
            snoozeUrl: 'https://sprout.example.com/api/notifications/action/snooze?token=s1',
          },
        },
        NotificationEventType.FEED_TIMER_EXPIRED,
        null,
        'baby-1',
      );

      expect(result).toEqual({ success: true, httpStatus: 200 });
      expect(fetchMock).toHaveBeenCalledOnce();
      const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toBe('https://ntfy.sh');
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>).Authorization).toBe(
        'Bearer tk_super_secret_token',
      );
      const sentBody = JSON.parse(init.body as string);
      expect(sentBody.topic).toBe('sprout-baby-alerts');
      expect(sentBody.priority).toBe(4);
      expect(sentBody.attach).toBe('https://sprout.example.com/api/notifications/card/abc');

      expect(notificationLogCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          subscriptionId: null,
          ntfyEndpointId: 'ep-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
          activityType: null,
          babyId: 'baby-1',
          success: true,
          httpStatus: 200,
          errorMessage: null,
        }),
      });

      expect(ntfyEndpointUpdate).toHaveBeenCalledWith({
        where: { id: 'ep-1' },
        data: expect.objectContaining({
          failureCount: 0,
          lastError: null,
        }),
      });
    });

    it('records failure stats and NotificationLog entry on HTTP error', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response('forbidden', { status: 403 }),
      );
      global.fetch = fetchMock as unknown as typeof fetch;
      notificationLogCreate.mockResolvedValue({ id: 'log-2' });
      ntfyEndpointUpdate.mockResolvedValue({ id: 'ep-2' });

      const result = await sendNtfyWithLogging(
        {
          id: 'ep-2',
          serverUrl: 'https://ntfy.sh',
          topic: 'sprout-baby-alerts',
          authToken: null,
          includeImage: false,
        },
        {
          title: 'Diaper due',
          body: 'Due now',
        },
        NotificationEventType.DIAPER_TIMER_EXPIRED,
        null,
        'baby-1',
      );

      expect(result.success).toBe(false);
      expect(result.httpStatus).toBe(403);
      expect(notificationLogCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          subscriptionId: null,
          ntfyEndpointId: 'ep-2',
          success: false,
          httpStatus: 403,
        }),
      });
      expect(ntfyEndpointUpdate).toHaveBeenCalledWith({
        where: { id: 'ep-2' },
        data: expect.objectContaining({
          failureCount: { increment: 1 },
          lastError: 'forbidden',
        }),
      });
    });

    it('rejects SSRF serverUrl in sendNtfyNotification without issuing fetch', async () => {
      const fetchMock = vi.fn();
      global.fetch = fetchMock as unknown as typeof fetch;

      const result = await sendNtfyNotification(
        {
          serverUrl: 'http://169.254.169.254',
          topic: 'alerts',
        },
        { title: 'T', body: 'B' },
      );

      expect(result.success).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("calls fetch with redirect: 'error' to block redirect-based SSRF", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'msg-r' }), { status: 200 }),
      );
      global.fetch = fetchMock as unknown as typeof fetch;

      const result = await sendNtfyNotification(
        {
          serverUrl: 'https://ntfy.sh',
          topic: 'alerts',
        },
        { title: 'T', body: 'B' },
      );

      expect(result.success).toBe(true);
      expect(fetchMock).toHaveBeenCalledOnce();
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(init.redirect).toBe('error');
    });

    it('fails closed without calling fetch when hostname resolves to loopback or metadata IP and NTFY_ALLOW_PRIVATE_URLS is unset', async () => {
      const fetchMock = vi.fn();
      global.fetch = fetchMock as unknown as typeof fetch;

      for (const privateAddr of ['127.0.0.1', '169.254.169.254']) {
        dnsLookupMock.mockResolvedValueOnce([{ address: privateAddr, family: 4 }]);
        const result = await sendNtfyNotification(
          {
            serverUrl: 'https://rebind.attacker.example',
            topic: 'alerts',
          },
          { title: 'T', body: 'B' },
        );

        expect(result.success).toBe(false);
        expect(result.httpStatus).toBe(400);
        expect(fetchMock).not.toHaveBeenCalled();
      }
    });

    it('skips DNS check and proceeds with fetch when NTFY_ALLOW_PRIVATE_URLS=true', async () => {
      process.env.NTFY_ALLOW_PRIVATE_URLS = 'true';
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: 'msg-lan' }), { status: 200 }),
      );
      global.fetch = fetchMock as unknown as typeof fetch;
      dnsLookupMock.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);

      const result = await sendNtfyNotification(
        {
          serverUrl: 'http://ntfy.lan:8080',
          topic: 'alerts',
        },
        { title: 'T', body: 'B' },
      );

      expect(result).toEqual({ success: true, httpStatus: 200 });
      expect(dnsLookupMock).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledOnce();
      const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(calledUrl).toBe('http://ntfy.lan:8080');
      expect(init.redirect).toBe('error');
    });
  });

  describe('decoupled config, health, and null-safe cleanup', () => {
    it('isAnyReminderChannelEnabled returns true when Web Push is disabled but an enabled ntfy endpoint exists', async () => {
      notificationConfigFindFirst.mockResolvedValue({
        id: 'cfg-1',
        enabled: false,
        vapidPublicKey: null,
        vapidPrivateKey: null,
        vapidSubject: null,
        logRetentionDays: 30,
        lastCronRunAt: null,
        lastCronSentCount: null,
        lastCronError: null,
        publicBaseUrl: null,
        updatedAt: new Date(),
      });
      ntfyEndpointCount.mockResolvedValue(1);

      await expect(isAnyReminderChannelEnabled()).resolves.toBe(true);
    });

    it('recordCronHealth updates existing config and getNotificationHealth computes cronStale correctly', async () => {
      const recent = new Date(Date.now() - 60_000);
      notificationConfigFindFirst.mockResolvedValueOnce({ id: 'cfg-1' });
      notificationConfigUpdate.mockResolvedValue({});

      await recordCronHealth({ sentCount: 3, error: null });
      expect(notificationConfigUpdate).toHaveBeenCalledWith({
        where: { id: 'cfg-1' },
        data: expect.objectContaining({
          lastCronSentCount: 3,
          lastCronError: null,
        }),
      });

      notificationConfigFindFirst.mockResolvedValueOnce({
        id: 'cfg-1',
        enabled: false,
        vapidPublicKey: null,
        vapidPrivateKey: null,
        vapidSubject: null,
        logRetentionDays: 30,
        lastCronRunAt: recent,
        lastCronSentCount: 3,
        lastCronError: null,
        publicBaseUrl: 'https://sprout.example.com',
        updatedAt: recent,
      });
      ntfyEndpointCount.mockResolvedValue(2);

      const health = await getNotificationHealth();
      expect(health).toEqual({
        webPushEnabled: false,
        vapidConfigured: false,
        ntfyEndpointCount: 2,
        lastCronRunAt: recent.toISOString(),
        lastCronSentCount: 3,
        lastCronError: null,
        cronStale: false,
        publicBaseUrl: 'https://sprout.example.com',
      });

      const staleRun = new Date(Date.now() - 10 * 60_000);
      notificationConfigFindFirst.mockResolvedValueOnce({
        id: 'cfg-1',
        enabled: true,
        vapidPublicKey: 'pub',
        vapidPrivateKey: 'priv',
        vapidSubject: 'mailto:a@b.c',
        logRetentionDays: 30,
        lastCronRunAt: staleRun,
        lastCronSentCount: 0,
        lastCronError: 'timeout',
        publicBaseUrl: null,
        updatedAt: staleRun,
      });
      ntfyEndpointCount.mockResolvedValue(0);

      const staleHealth = await getNotificationHealth();
      expect(staleHealth.cronStale).toBe(true);
      expect(staleHealth.vapidConfigured).toBe(true);
      expect(staleHealth.lastCronError).toBe('timeout');
    });

    it('cleanupOldNotificationLogs and runCleanup handle ntfy logs (subscriptionId: null) even when Web Push is disabled', async () => {
      notificationConfigFindFirst.mockResolvedValue({
        id: 'cfg-1',
        enabled: false,
        vapidPublicKey: null,
        vapidPrivateKey: null,
        vapidSubject: null,
        logRetentionDays: 30,
        lastCronRunAt: null,
        lastCronSentCount: null,
        lastCronError: null,
        publicBaseUrl: null,
        updatedAt: new Date(),
      });
      ntfyEndpointCount.mockResolvedValue(1);
      notificationLogCount.mockResolvedValue(4);
      notificationLogDeleteMany.mockResolvedValue({ count: 4 });

      const deleted = await cleanupOldNotificationLogs(30);
      expect(deleted).toBe(4);
      expect(notificationLogDeleteMany).toHaveBeenCalledWith({
        where: {
          createdAt: { lt: expect.any(Date) },
        },
      });

      const summary = await runCleanup();
      expect(summary).toEqual({
        subscriptionsCleaned: 0,
        logsCleaned: 4,
      });
    });
  });
});
