import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { NotificationEventType } from '@prisma/client';

const mocks = vi.hoisted(() => ({
  authContext: {
    authenticated: true,
    familyId: 'fam-1',
    familySlug: 'smith-family',
    accountId: 'acct-1',
    caretakerId: 'care-1',
  } as Record<string, unknown>,
  prisma: {
    ntfyEndpoint: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    pushSubscription: {
      findUnique: vi.fn(),
    },
    baby: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
  },
  getBabyReminders: vi.fn(),
  getNotificationHealth: vi.fn(),
  getNotificationConfig: vi.fn(),
  isAnyReminderChannelEnabled: vi.fn(),
  isNotificationsEnabled: vi.fn(),
  sendNtfyWithLogging: vi.fn(),
  sendNotificationWithLogging: vi.fn(),
  checkTimerExpirations: vi.fn(),
  runCleanup: vi.fn(),
}));

vi.mock('@/app/api/db', () => ({
  default: mocks.prisma,
}));

vi.mock('@/app/api/utils/auth', () => ({
  withAuthContext:
    (handler: (req: NextRequest, ctx: unknown) => Promise<Response>) =>
    async (req: NextRequest) =>
      handler(req, mocks.authContext),
}));

vi.mock('@/src/lib/reminders/query', () => ({
  getBabyReminders: mocks.getBabyReminders,
}));

vi.mock('@/src/lib/notifications/config', () => ({
  getNotificationHealth: mocks.getNotificationHealth,
  getNotificationConfig: mocks.getNotificationConfig,
  isAnyReminderChannelEnabled: mocks.isAnyReminderChannelEnabled,
  isNotificationsEnabled: mocks.isNotificationsEnabled,
}));

vi.mock('@/src/lib/notifications/ntfyPush', () => ({
  sendNtfyWithLogging: mocks.sendNtfyWithLogging,
}));

vi.mock('@/src/lib/notifications/push', () => ({
  sendNotificationWithLogging: mocks.sendNotificationWithLogging,
}));

vi.mock('@/src/lib/notifications/timerCheck', () => ({
  checkTimerExpirations: mocks.checkTimerExpirations,
}));

vi.mock('@/src/lib/notifications/cleanup', () => ({
  runCleanup: mocks.runCleanup,
}));

import { decrypt, isEncrypted } from '@/app/api/utils/encryption';
import { verifyActionToken, type CardTokenPayload, type SnoozeTokenPayload } from '@/src/lib/notifications/actionToken';
import { GET as GET_NTFY, POST as POST_NTFY } from '@/app/api/notifications/ntfy/route';
import { PATCH as PATCH_NTFY, DELETE as DELETE_NTFY } from '@/app/api/notifications/ntfy/[id]/route';
import { GET as GET_HEALTH } from '@/app/api/notifications/health/route';
import { GET as GET_REMINDERS } from '@/app/api/reminders/route';
import { POST as POST_TEST } from '@/app/api/notifications/test/route';
import { GET as GET_CRON_ENABLED } from '@/app/api/notifications/cron-enabled/route';
import { POST as POST_CRON } from '@/app/api/notifications/cron/route';

function makeRequest(url: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }) {
  const headers: Record<string, string> = { ...(init?.headers ?? {}) };
  let body: string | undefined;
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  return new NextRequest(url, {
    method: init?.method ?? 'GET',
    headers,
    body,
  });
}

describe('ntfy, health, test, reminders, and cron APIs', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ENC_HASH = 'test-enc-hash-for-ntfy-routes-unit-tests';
    process.env.NOTIFICATION_ACTION_SECRET = 'test-action-secret-32-bytes-minimum!!';
    process.env.NOTIFICATION_CRON_SECRET = 'test-cron-secret-value';
    delete process.env.NTFY_ALLOW_PRIVATE_URLS;

    mocks.authContext = {
      authenticated: true,
      familyId: 'fam-1',
      familySlug: 'smith-family',
      accountId: 'acct-1',
      caretakerId: 'care-1',
    };

    mocks.getNotificationConfig.mockResolvedValue({
      id: 'cfg-1',
      enabled: false,
      publicBaseUrl: 'https://sprout.example.com',
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('POST /api/notifications/ntfy', () => {
    it('encrypts authToken and omits raw/encrypted token from response', async () => {
      mocks.prisma.ntfyEndpoint.create.mockImplementation(async ({ data }) => ({
        id: 'ep-1',
        ...data,
        failureCount: 0,
        lastFailureAt: null,
        lastSuccessAt: null,
        lastError: null,
        createdAt: new Date('2026-12-24T00:00:00.000Z'),
        updatedAt: new Date('2026-12-24T00:00:00.000Z'),
      }));

      const req = makeRequest('http://localhost/api/notifications/ntfy', {
        method: 'POST',
        body: {
          label: 'Kitchen Phone',
          serverUrl: 'https://ntfy.sh/',
          topic: 'sprout-secret-topic',
          authToken: 'tk_super_secret_token',
          includeImage: true,
        },
      });

      const res = await POST_NTFY(req);
      expect(res.status).toBe(201);
      const body = await res.json();

      expect(body.success).toBe(true);
      expect(body.data.hasAuthToken).toBe(true);
      expect(body.data.authToken).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain('tk_super_secret_token');
      expect(body.data.serverUrl).toBe('https://ntfy.sh');

      const createArg = mocks.prisma.ntfyEndpoint.create.mock.calls[0][0];
      expect(createArg.data.familyId).toBe('fam-1');
      expect(createArg.data.accountId).toBe('acct-1');
      expect(createArg.data.caretakerId).toBe('care-1');
      expect(createArg.data.authToken).not.toBe('tk_super_secret_token');
      expect(isEncrypted(createArg.data.authToken)).toBe(true);
      expect(decrypt(createArg.data.authToken)).toBe('tk_super_secret_token');
    });

    it('rejects invalid and SSRF serverUrl values with 400', async () => {
      const badUrls = [
        'http://ntfy.sh',
        'https://127.0.0.1/topic',
        'https://169.254.169.254/latest/meta-data',
        'https://localhost:8080',
        'ftp://example.com',
      ];

      for (const serverUrl of badUrls) {
        const req = makeRequest('http://localhost/api/notifications/ntfy', {
          method: 'POST',
          body: {
            label: 'Bad Server',
            serverUrl,
            topic: 'valid-topic',
          },
        });

        const res = await POST_NTFY(req);
        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.success).toBe(false);
      }

      expect(mocks.prisma.ntfyEndpoint.create).not.toHaveBeenCalled();
    });

    it('rejects invalid topic with 400', async () => {
      const req = makeRequest('http://localhost/api/notifications/ntfy', {
        method: 'POST',
        body: {
          label: 'Bad Topic',
          serverUrl: 'https://ntfy.sh',
          topic: 'bad/topic with spaces',
        },
      });

      const res = await POST_NTFY(req);
      expect(res.status).toBe(400);
      expect(mocks.prisma.ntfyEndpoint.create).not.toHaveBeenCalled();
    });

    it('returns hasAuthToken: false when no authToken is supplied', async () => {
      mocks.prisma.ntfyEndpoint.create.mockImplementation(async ({ data }) => ({
        id: 'ep-2',
        ...data,
        failureCount: 0,
        lastFailureAt: null,
        lastSuccessAt: null,
        lastError: null,
        createdAt: new Date('2026-12-24T00:00:00.000Z'),
        updatedAt: new Date('2026-12-24T00:00:00.000Z'),
      }));

      const req = makeRequest('http://localhost/api/notifications/ntfy', {
        method: 'POST',
        body: {
          label: 'Public Topic',
          serverUrl: 'https://ntfy.sh',
          topic: 'sprout-public-topic',
        },
      });

      const res = await POST_NTFY(req);
      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.data.hasAuthToken).toBe(false);
      expect(body.data.authToken).toBeUndefined();
      expect(mocks.prisma.ntfyEndpoint.create.mock.calls[0][0].data.authToken).toBeNull();
    });
  });

  describe('GET /api/notifications/ntfy', () => {
    it('returns only caller-owned endpoints without leaking authToken', async () => {
      mocks.prisma.ntfyEndpoint.findMany.mockResolvedValue([
        {
          id: 'ep-1',
          familyId: 'fam-1',
          accountId: 'acct-1',
          caretakerId: 'care-1',
          label: 'Phone',
          serverUrl: 'https://ntfy.sh',
          topic: 'topic-1',
          authToken: 'iv:salt:tag:cipher',
          enabled: true,
          includeImage: true,
          failureCount: 0,
          lastFailureAt: null,
          lastSuccessAt: null,
          lastError: null,
          createdAt: new Date('2026-12-24T00:00:00.000Z'),
          updatedAt: new Date('2026-12-24T00:00:00.000Z'),
        },
      ]);

      const req = makeRequest('http://localhost/api/notifications/ntfy');
      const res = await GET_NTFY(req);
      expect(res.status).toBe(200);
      const body = await res.json();

      expect(body.success).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].hasAuthToken).toBe(true);
      expect(body.data[0].authToken).toBeUndefined();
      expect(mocks.prisma.ntfyEndpoint.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            familyId: 'fam-1',
            OR: [{ accountId: 'acct-1' }, { caretakerId: 'care-1' }],
          },
        }),
      );
    });
  });

  describe('PATCH / DELETE /api/notifications/ntfy/[id]', () => {
    it('DELETE rejects non-owner with 403', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-other',
        familyId: 'fam-1',
        accountId: 'acct-2',
        caretakerId: 'care-2',
      });

      const req = makeRequest('http://localhost/api/notifications/ntfy/ep-other', {
        method: 'DELETE',
      });
      const res = await DELETE_NTFY(req);
      expect(res.status).toBe(403);
      expect(mocks.prisma.ntfyEndpoint.delete).not.toHaveBeenCalled();
    });

    it('DELETE rejects endpoint from another family with 403', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-other-fam',
        familyId: 'fam-2',
        accountId: 'acct-1',
        caretakerId: 'care-1',
      });

      const req = makeRequest('http://localhost/api/notifications/ntfy/ep-other-fam', {
        method: 'DELETE',
      });
      const res = await DELETE_NTFY(req);
      expect(res.status).toBe(403);
      expect(mocks.prisma.ntfyEndpoint.delete).not.toHaveBeenCalled();
    });

    it('DELETE returns 404 when endpoint does not exist', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue(null);

      const req = makeRequest('http://localhost/api/notifications/ntfy/missing', {
        method: 'DELETE',
      });
      const res = await DELETE_NTFY(req);
      expect(res.status).toBe(404);
      expect(mocks.prisma.ntfyEndpoint.delete).not.toHaveBeenCalled();
    });

    it('DELETE removes owned endpoint', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
      });
      mocks.prisma.ntfyEndpoint.delete.mockResolvedValue({ id: 'ep-1' });

      const req = makeRequest('http://localhost/api/notifications/ntfy/ep-1', {
        method: 'DELETE',
      });
      const res = await DELETE_NTFY(req);
      expect(res.status).toBe(200);
      expect(mocks.prisma.ntfyEndpoint.delete).toHaveBeenCalledWith({
        where: { id: 'ep-1' },
      });
    });

    it('PATCH validates SSRF serverUrl and encrypts updated authToken', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        serverUrl: 'https://ntfy.sh',
        topic: 'topic-1',
        authToken: null,
      });

      const badReq = makeRequest('http://localhost/api/notifications/ntfy/ep-1', {
        method: 'PATCH',
        body: { serverUrl: 'https://10.0.0.5' },
      });
      expect((await PATCH_NTFY(badReq)).status).toBe(400);
      expect(mocks.prisma.ntfyEndpoint.update).not.toHaveBeenCalled();

      mocks.prisma.ntfyEndpoint.update.mockImplementation(async ({ data }) => ({
        id: 'ep-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        label: 'Updated',
        serverUrl: 'https://ntfy.sh',
        topic: 'topic-1',
        authToken: data.authToken,
        enabled: true,
        includeImage: false,
        failureCount: 0,
        lastFailureAt: null,
        lastSuccessAt: null,
        lastError: null,
        createdAt: new Date('2026-12-24T00:00:00.000Z'),
        updatedAt: new Date('2026-12-24T00:00:00.000Z'),
      }));

      const okReq = makeRequest('http://localhost/api/notifications/ntfy/ep-1', {
        method: 'PATCH',
        body: {
          label: 'Updated',
          authToken: 'tk_new_secret',
          includeImage: false,
        },
      });
      const res = await PATCH_NTFY(okReq);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.data.hasAuthToken).toBe(true);
      expect(body.data.authToken).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain('tk_new_secret');

      const updateData = mocks.prisma.ntfyEndpoint.update.mock.calls[0][0].data;
      expect(isEncrypted(updateData.authToken)).toBe(true);
      expect(decrypt(updateData.authToken)).toBe('tk_new_secret');
    });

    it('PATCH rejects non-owner with 403', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-other',
        familyId: 'fam-1',
        accountId: 'acct-2',
        caretakerId: 'care-2',
      });

      const req = makeRequest('http://localhost/api/notifications/ntfy/ep-other', {
        method: 'PATCH',
        body: { enabled: false },
      });
      const res = await PATCH_NTFY(req);
      expect(res.status).toBe(403);
      expect(mocks.prisma.ntfyEndpoint.update).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/notifications/health', () => {
    it('returns caller-scoped ntfyEndpointCount and hides raw lastCronError for non-sysadmin users', async () => {
      const health = {
        webPushEnabled: false,
        vapidConfigured: false,
        ntfyEndpointCount: 9,
        lastCronRunAt: '2026-12-24T01:00:00.000Z',
        lastCronSentCount: 3,
        lastCronError: 'internal db error for tenant-2',
        cronStale: false,
        publicBaseUrl: 'https://sprout.example.com',
      };
      mocks.getNotificationHealth.mockResolvedValue(health);
      mocks.prisma.ntfyEndpoint.count.mockResolvedValue(1);

      const req = makeRequest('http://localhost/api/notifications/health');
      const res = await GET_HEALTH(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        success: true,
        data: {
          ...health,
          ntfyEndpointCount: 1,
          lastCronError: null,
          hasCronError: true,
        },
      });
      expect(mocks.prisma.ntfyEndpoint.count).toHaveBeenCalledWith({
        where: {
          familyId: 'fam-1',
          enabled: true,
          OR: [{ accountId: 'acct-1' }, { caretakerId: 'care-1' }],
        },
      });
    });

    it('returns full raw health diagnostics to sysadmin users', async () => {
      mocks.authContext = {
        authenticated: true,
        familyId: 'fam-1',
        familySlug: 'smith-family',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        isSysAdmin: true,
      };
      const health = {
        webPushEnabled: false,
        vapidConfigured: false,
        ntfyEndpointCount: 9,
        lastCronRunAt: '2026-12-24T01:00:00.000Z',
        lastCronSentCount: 3,
        lastCronError: 'internal db error',
        cronStale: false,
        publicBaseUrl: 'https://sprout.example.com',
      };
      mocks.getNotificationHealth.mockResolvedValue(health);

      const req = makeRequest('http://localhost/api/notifications/health');
      const res = await GET_HEALTH(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ success: true, data: health });
      expect(mocks.prisma.ntfyEndpoint.count).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/reminders', () => {
    it('returns 400 when babyId is missing', async () => {
      const req = makeRequest('http://localhost/api/reminders');
      const res = await GET_REMINDERS(req);
      expect(res.status).toBe(400);
    });

    it('returns 403 when baby belongs to another family', async () => {
      mocks.prisma.baby.findUnique.mockResolvedValue({
        id: 'baby-other',
        familyId: 'fam-2',
        deletedAt: null,
      });

      const req = makeRequest('http://localhost/api/reminders?babyId=baby-other');
      const res = await GET_REMINDERS(req);
      expect(res.status).toBe(403);
      expect(mocks.getBabyReminders).not.toHaveBeenCalled();
    });

    it('returns 404 when baby does not exist or is soft-deleted', async () => {
      mocks.prisma.baby.findUnique.mockResolvedValue({
        id: 'baby-deleted',
        familyId: 'fam-1',
        deletedAt: new Date(),
      });

      const req = makeRequest('http://localhost/api/reminders?babyId=baby-deleted');
      const res = await GET_REMINDERS(req);
      expect(res.status).toBe(404);
      expect(mocks.getBabyReminders).not.toHaveBeenCalled();
    });

    it('calls getBabyReminders with canonicalOwnerKey and returns items', async () => {
      mocks.prisma.baby.findUnique.mockResolvedValue({
        id: 'baby-1',
        familyId: 'fam-1',
        deletedAt: null,
      });
      const expected = {
        babyId: 'baby-1',
        generatedAt: '2026-12-24T01:00:00.000Z',
        items: [],
        medications: [],
      };
      mocks.getBabyReminders.mockResolvedValue(expected);

      const req = makeRequest('http://localhost/api/reminders?babyId=baby-1');
      const res = await GET_REMINDERS(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ success: true, data: expected });
      expect(mocks.getBabyReminders).toHaveBeenCalledWith('baby-1', 'fam-1', 'account:acct-1');
    });
  });

  describe('POST /api/notifications/test', () => {
    it('rejects non-owner ntfy target with 403 before baby lookup, config read, or token signing', async () => {
      delete process.env.NOTIFICATION_ACTION_SECRET;
      delete process.env.ENC_HASH;
      delete process.env.ENCRYPTION_KEY;
      delete process.env.JWT_SECRET;

      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-other',
        familyId: 'fam-1',
        accountId: 'acct-2',
        caretakerId: 'care-2',
      });

      const req = makeRequest('http://localhost/api/notifications/test', {
        method: 'POST',
        body: { channel: 'ntfy', targetId: 'ep-other', babyId: 'baby-1' },
      });
      const res = await POST_TEST(req);
      expect(res.status).toBe(403);
      expect(mocks.prisma.baby.findUnique).not.toHaveBeenCalled();
      expect(mocks.prisma.baby.findFirst).not.toHaveBeenCalled();
      expect(mocks.getNotificationConfig).not.toHaveBeenCalled();
      expect(mocks.sendNtfyWithLogging).not.toHaveBeenCalled();
    });

    it('rejects missing web target with 404 before baby lookup or config read', async () => {
      delete process.env.NOTIFICATION_ACTION_SECRET;
      delete process.env.ENC_HASH;
      delete process.env.ENCRYPTION_KEY;
      delete process.env.JWT_SECRET;

      mocks.prisma.pushSubscription.findUnique.mockResolvedValue(null);

      const req = makeRequest('http://localhost/api/notifications/test', {
        method: 'POST',
        body: { channel: 'web', targetId: 'sub-missing' },
      });
      const res = await POST_TEST(req);
      expect(res.status).toBe(404);
      expect(mocks.prisma.baby.findUnique).not.toHaveBeenCalled();
      expect(mocks.prisma.baby.findFirst).not.toHaveBeenCalled();
      expect(mocks.getNotificationConfig).not.toHaveBeenCalled();
      expect(mocks.sendNotificationWithLogging).not.toHaveBeenCalled();
    });

    it('sends a realistic 75% approaching test reminder with signed card URL, Unicode bar, and snooze token to ntfy', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        serverUrl: 'https://ntfy.sh',
        topic: 'topic-1',
        authToken: null,
        includeImage: true,
      });
      mocks.prisma.baby.findUnique.mockResolvedValue({
        id: 'baby-1',
        familyId: 'fam-1',
        firstName: 'Mia',
        deletedAt: null,
        family: { slug: 'smith-family' },
      });
      mocks.sendNtfyWithLogging.mockResolvedValue({ success: true, httpStatus: 200 });

      const req = makeRequest('http://localhost/api/notifications/test', {
        method: 'POST',
        body: { channel: 'ntfy', targetId: 'ep-1', babyId: 'baby-1' },
      });
      const res = await POST_TEST(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ success: true, httpStatus: 200 });

      expect(mocks.sendNtfyWithLogging).toHaveBeenCalledTimes(1);
      const [endpoint, payload, eventType, activityType, babyId, opts] =
        mocks.sendNtfyWithLogging.mock.calls[0];
      expect(endpoint.id).toBe('ep-1');
      expect(eventType).toBe(NotificationEventType.FEED_TIMER_EXPIRED);
      expect(activityType).toBe('feed');
      expect(babyId).toBe('baby-1');
      expect(opts).toEqual({ publicBaseUrl: 'https://sprout.example.com' });

      expect(payload.icon).toBe('/sprout-128.png');
      expect(payload.badge).toBe('/sprout-128.png');
      expect(payload.renotify).toBe(true);
      expect(typeof payload.timestamp).toBe('number');
      expect(payload.actions).toEqual([
        { action: 'log', title: 'Log now' },
        { action: 'snooze', title: 'Snooze 15m' },
      ]);
      expect(payload.body).not.toContain('**');
      expect(payload.body).not.toMatch(/[▓░]/);
      expect(payload.image).toMatch(/\.png$/);
      expect(payload.reminder.progress).toBe(0.75);
      expect(payload.reminder.state).toBe('approaching');

      const cardMatch = String(payload.image).match(/\/api\/notifications\/card\/([^/?]+)/);
      expect(cardMatch).not.toBeNull();
      const cardPayload = verifyActionToken<CardTokenPayload>(
        decodeURIComponent(cardMatch![1]).replace(/\.png$/, ''),
        'card',
      );
      expect(cardPayload).not.toBeNull();
      expect(cardPayload!.progress).toBe(0.75);

      const snoozeUrl = new URL(payload.reminder.snoozeUrl, 'https://sprout.example.com');
      const snoozeToken = snoozeUrl.searchParams.get('token')!;
      const snoozePayload = verifyActionToken<SnoozeTokenPayload>(snoozeToken, 'snooze');
      expect(snoozePayload).not.toBeNull();
      expect(snoozePayload!.ownerKey).toBe('account:acct-1');
      expect(snoozePayload!.babyId).toBe('baby-1');
    });

    it('falls back to NEXT_PUBLIC_APP_URL (trimmed) when config.publicBaseUrl is absent', async () => {
      mocks.getNotificationConfig.mockResolvedValue({
        id: 'cfg-1',
        enabled: false,
        publicBaseUrl: null,
      });
      process.env.NEXT_PUBLIC_APP_URL = 'https://env.example.com///';
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        serverUrl: 'https://ntfy.sh',
        topic: 'topic-1',
        authToken: null,
        includeImage: true,
      });
      mocks.prisma.baby.findFirst.mockResolvedValue({
        id: 'baby-1',
        familyId: 'fam-1',
        firstName: 'Mia',
        deletedAt: null,
        family: { slug: 'smith-family' },
      });
      mocks.sendNtfyWithLogging.mockResolvedValue({ success: true, httpStatus: 200 });

      const req = makeRequest('http://localhost/api/notifications/test', {
        method: 'POST',
        body: { channel: 'ntfy', targetId: 'ep-1' },
      });
      const res = await POST_TEST(req);
      expect(res.status).toBe(200);
      expect(mocks.sendNtfyWithLogging.mock.calls[0][5]).toEqual({
        publicBaseUrl: 'https://env.example.com',
      });
    });

    it('omits snoozeUrl and snooze action when the family has no baby', async () => {
      mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
        id: 'ep-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        serverUrl: 'https://ntfy.sh',
        topic: 'topic-1',
        authToken: null,
        includeImage: true,
      });
      mocks.prisma.baby.findFirst.mockResolvedValue(null);
      mocks.sendNtfyWithLogging.mockResolvedValue({ success: true, httpStatus: 200 });

      const req = makeRequest('http://localhost/api/notifications/test', {
        method: 'POST',
        body: { channel: 'ntfy', targetId: 'ep-1' },
      });
      const res = await POST_TEST(req);
      expect(res.status).toBe(200);
      const payload = mocks.sendNtfyWithLogging.mock.calls[0][1];
      expect(payload.reminder.snoozeUrl).toBeUndefined();
      expect(payload.actions).toEqual([{ action: 'log', title: 'Log now' }]);
    });

    it('returns 503 for web push test when Web Push is globally disabled', async () => {
      mocks.isNotificationsEnabled.mockResolvedValue(false);
      mocks.prisma.pushSubscription.findUnique.mockResolvedValue({
        id: 'sub-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        endpoint: 'https://push.example.com/sub-1',
        p256dh: 'p256dh-key',
        auth: 'auth-key',
      });

      const req = makeRequest('http://localhost/api/notifications/test', {
        method: 'POST',
        body: { channel: 'web', targetId: 'sub-1' },
      });
      const res = await POST_TEST(req);
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body).toEqual({
        success: false,
        error: 'Push notifications are disabled',
      });
      expect(mocks.sendNotificationWithLogging).not.toHaveBeenCalled();
    });

    it('sends test reminder with plain-text body, valid icon/badge, and actions to owned web push subscription', async () => {
      mocks.isNotificationsEnabled.mockResolvedValue(true);
      mocks.prisma.pushSubscription.findUnique.mockResolvedValue({
        id: 'sub-1',
        familyId: 'fam-1',
        accountId: 'acct-1',
        caretakerId: 'care-1',
        endpoint: 'https://push.example.com/sub-1',
        p256dh: 'p256dh-key',
        auth: 'auth-key',
      });
      mocks.prisma.baby.findFirst.mockResolvedValue({
        id: 'baby-1',
        familyId: 'fam-1',
        firstName: 'Mia',
        deletedAt: null,
        family: { slug: 'smith-family' },
      });
      mocks.sendNotificationWithLogging.mockResolvedValue({
        success: false,
        httpStatus: 500,
        error: 'VAPID keys are not configured.',
      });

      const req = makeRequest('http://localhost/api/notifications/test', {
        method: 'POST',
        body: { channel: 'web', targetId: 'sub-1' },
      });
      const res = await POST_TEST(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        success: false,
        error: 'VAPID keys are not configured.',
        httpStatus: 500,
      });
      expect(mocks.sendNotificationWithLogging).toHaveBeenCalledTimes(1);
      const payload = mocks.sendNotificationWithLogging.mock.calls[0][2];
      expect(payload.icon).toBe('/sprout-128.png');
      expect(payload.badge).toBe('/sprout-128.png');
      expect(payload.renotify).toBe(true);
      expect(typeof payload.timestamp).toBe('number');
      expect(payload.body).not.toContain('**');
      expect(payload.body).not.toMatch(/[▓░]/);
      expect(payload.body).toContain('75%');
      expect(payload.actions).toEqual([
        { action: 'log', title: 'Log now' },
        { action: 'snooze', title: 'Snooze 15m' },
      ]);
    });
  });

  describe('cron & cron-enabled decoupling', () => {
    it('GET /api/notifications/cron-enabled uses isAnyReminderChannelEnabled', async () => {
      mocks.isNotificationsEnabled.mockResolvedValue(false);
      mocks.isAnyReminderChannelEnabled.mockResolvedValue(true);

      const res = await GET_CRON_ENABLED();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ enabled: true });
      expect(mocks.isAnyReminderChannelEnabled).toHaveBeenCalledTimes(1);
      expect(mocks.isNotificationsEnabled).not.toHaveBeenCalled();
    });

    it('POST /api/notifications/cron runs when isAnyReminderChannelEnabled is true even if Web Push is disabled', async () => {
      mocks.isNotificationsEnabled.mockResolvedValue(false);
      mocks.isAnyReminderChannelEnabled.mockResolvedValue(true);
      mocks.checkTimerExpirations.mockResolvedValue(2);
      mocks.runCleanup.mockResolvedValue({ subscriptionsCleaned: 0, logsCleaned: 1 });

      const req = makeRequest('http://localhost/api/notifications/cron', {
        method: 'POST',
        headers: { Authorization: 'Bearer test-cron-secret-value' },
      });
      const res = await POST_CRON(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        success: true,
        data: {
          notificationsSent: 2,
          subscriptionsCleaned: 0,
          logsCleaned: 1,
        },
      });
      expect(mocks.isAnyReminderChannelEnabled).toHaveBeenCalledTimes(1);
      expect(mocks.isNotificationsEnabled).not.toHaveBeenCalled();
    });
  });
});
