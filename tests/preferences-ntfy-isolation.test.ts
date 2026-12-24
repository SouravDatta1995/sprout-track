import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { NotificationEventType } from '@prisma/client';

const mocks = vi.hoisted(() => ({
  authContext: {
    authenticated: true,
    familyId: 'fam-1',
    accountId: 'acct-1',
    caretakerId: 'care-1',
  } as Record<string, unknown>,
  prisma: {
    notificationPreference: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    pushSubscription: {
      findUnique: vi.fn(),
    },
    ntfyEndpoint: {
      findUnique: vi.fn(),
    },
    baby: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(mocks.prisma)),
  },
  isNotificationsEnabled: vi.fn(),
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

vi.mock('@/src/lib/notifications/config', () => ({
  isNotificationsEnabled: mocks.isNotificationsEnabled,
}));

import {
  buildNativePreferenceFindWhere,
  buildPreferencesWhere,
  GET,
  PUT,
} from '@/app/api/notifications/preferences/route';

function makeRequest(url: string, init?: { method?: string; body?: unknown }) {
  const headers: Record<string, string> = {};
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

describe('preferences ntfy channel isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authContext = {
      authenticated: true,
      familyId: 'fam-1',
      accountId: 'acct-1',
      caretakerId: 'care-1',
    };
    mocks.isNotificationsEnabled.mockResolvedValue(false);
    mocks.prisma.baby.findUnique.mockResolvedValue({
      id: 'baby-1',
      familyId: 'fam-1',
    });
  });

  it('buildNativePreferenceFindWhere includes ntfyEndpointId: null so ntfy rows never collide with native rows', () => {
    const where = buildNativePreferenceFindWhere({
      familyId: 'fam-1',
      babyId: 'baby-1',
      eventType: NotificationEventType.FEED_TIMER_EXPIRED,
      caretakerId: 'care-1',
      accountId: null,
    });

    expect(where).toEqual({
      subscriptionId: null,
      ntfyEndpointId: null,
      familyId: 'fam-1',
      babyId: 'baby-1',
      eventType: NotificationEventType.FEED_TIMER_EXPIRED,
      caretakerId: 'care-1',
      accountId: null,
    });
  });

  it('buildPreferencesWhere includes an ntfyEndpoint ownership branch alongside direct columns and legacy subscription', () => {
    const where = buildPreferencesWhere({
      familyId: 'fam-1',
      accountId: 'acct-1',
      caretakerId: 'care-1',
    });

    expect(where).toEqual({
      OR: [
        { familyId: 'fam-1', OR: [{ accountId: 'acct-1' }, { caretakerId: 'care-1' }] },
        {
          familyId: null,
          subscription: {
            familyId: 'fam-1',
            OR: [{ accountId: 'acct-1' }, { caretakerId: 'care-1' }],
          },
        },
        {
          ntfyEndpoint: {
            familyId: 'fam-1',
            OR: [{ accountId: 'acct-1' }, { caretakerId: 'care-1' }],
          },
        },
      ],
    });
  });

  it('GET succeeds even when Web Push is disabled', async () => {
    mocks.prisma.notificationPreference.findMany.mockResolvedValue([]);

    const res = await GET(makeRequest('http://localhost/api/notifications/preferences'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ success: true, data: [] });
  });

  it('PUT with ntfyEndpointId creates a row with notifyApproaching even when isNotificationsEnabled() returns false', async () => {
    mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
      id: 'ep-1',
      familyId: 'fam-1',
      accountId: 'acct-1',
      caretakerId: 'care-1',
    });
    mocks.prisma.notificationPreference.findFirst.mockResolvedValue(null);
    mocks.prisma.notificationPreference.create.mockImplementation(async ({ data }) => ({
      id: 'pref-ntfy-1',
      ...data,
    }));

    const res = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          ntfyEndpointId: 'ep-1',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
          notifyApproaching: true,
          timerIntervalMinutes: 30,
          enabled: true,
        },
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.notifyApproaching).toBe(true);
    expect(body.data.ntfyEndpointId).toBe('ep-1');
    expect(body.data.subscriptionId).toBeNull();
    expect(mocks.prisma.notificationPreference.findFirst).toHaveBeenCalledWith({
      where: {
        ntfyEndpointId: 'ep-1',
        babyId: 'baby-1',
        eventType: NotificationEventType.FEED_TIMER_EXPIRED,
      },
    });
    expect(mocks.prisma.notificationPreference.create).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.notificationPreference.update).not.toHaveBeenCalled();
  });

  it('PUT with ntfyEndpointId updates existing row instead of duplicating and preserves omitted activityTypes', async () => {
    mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
      id: 'ep-1',
      familyId: 'fam-1',
      accountId: 'acct-1',
      caretakerId: 'care-1',
    });
    mocks.prisma.notificationPreference.findFirst.mockResolvedValue({
      id: 'pref-existing',
      ntfyEndpointId: 'ep-1',
      babyId: 'baby-1',
      eventType: NotificationEventType.FEED_TIMER_EXPIRED,
      activityTypes: '["feed"]',
      notifyApproaching: false,
    });
    mocks.prisma.notificationPreference.update.mockImplementation(async ({ where, data }) => ({
      id: where.id,
      ...data,
    }));

    const res = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          ntfyEndpointId: 'ep-1',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
          notifyApproaching: true,
        },
      }),
    );

    expect(res.status).toBe(200);
    expect(mocks.prisma.notificationPreference.create).not.toHaveBeenCalled();
    expect(mocks.prisma.notificationPreference.update).toHaveBeenCalledWith({
      where: { id: 'pref-existing' },
      data: expect.objectContaining({
        activityTypes: undefined,
        notifyApproaching: true,
        caretakerId: 'care-1',
        accountId: 'acct-1',
        familyId: 'fam-1',
      }),
    });
  });

  it('PUT with ntfyEndpointId rejects non-owner with 403', async () => {
    mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
      id: 'ep-other',
      familyId: 'fam-1',
      accountId: 'acct-other',
      caretakerId: 'care-other',
    });

    const res = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          ntfyEndpointId: 'ep-other',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        },
      }),
    );

    expect(res.status).toBe(403);
    expect(mocks.prisma.notificationPreference.create).not.toHaveBeenCalled();
    expect(mocks.prisma.notificationPreference.update).not.toHaveBeenCalled();
  });

  it('PUT rejects supplying both subscriptionId and ntfyEndpointId with 400', async () => {
    const res = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          subscriptionId: 'sub-1',
          ntfyEndpointId: 'ep-1',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        },
      }),
    );

    expect(res.status).toBe(400);
  });

  it('PUT rejects empty, whitespace, or non-string ntfyEndpointId with 400', async () => {
    for (const invalidId of ['', '   ', 123, { id: 'ep-1' }, true]) {
      const res = await PUT(
        makeRequest('http://localhost/api/notifications/preferences', {
          method: 'PUT',
          body: {
            ntfyEndpointId: invalidId,
            babyId: 'baby-1',
            eventType: NotificationEventType.FEED_TIMER_EXPIRED,
          },
        }),
      );

      expect(res.status).toBe(400);
    }

    expect(mocks.prisma.ntfyEndpoint.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.notificationPreference.create).not.toHaveBeenCalled();
    expect(mocks.prisma.notificationPreference.update).not.toHaveBeenCalled();
  });

  it('PUT with subscriptionId still returns 503 when Web Push is disabled', async () => {
    mocks.isNotificationsEnabled.mockResolvedValue(false);

    const res = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          subscriptionId: 'sub-1',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        },
      }),
    );

    expect(res.status).toBe(503);
  });

  it('PUT with subscriptionId rejects a same-family subscription owned by another user with 403', async () => {
    mocks.isNotificationsEnabled.mockResolvedValue(true);
    mocks.prisma.pushSubscription.findUnique.mockResolvedValue({
      id: 'sub-other',
      familyId: 'fam-1',
      accountId: 'acct-other',
      caretakerId: 'care-other',
    });

    const res = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          subscriptionId: 'sub-other',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        },
      }),
    );

    expect(res.status).toBe(403);
    expect(mocks.prisma.notificationPreference.upsert).not.toHaveBeenCalled();
  });

  it('PUT with subscriptionId allows an owned subscription and a legacy ownerless family subscription', async () => {
    mocks.isNotificationsEnabled.mockResolvedValue(true);
    mocks.prisma.notificationPreference.upsert.mockImplementation(async ({ create }) => ({
      id: 'pref-web-1',
      ...create,
    }));

    mocks.prisma.pushSubscription.findUnique.mockResolvedValueOnce({
      id: 'sub-owned',
      familyId: 'fam-1',
      accountId: 'acct-1',
      caretakerId: null,
    });
    const ownedRes = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          subscriptionId: 'sub-owned',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        },
      }),
    );
    expect(ownedRes.status).toBe(200);

    mocks.prisma.pushSubscription.findUnique.mockResolvedValueOnce({
      id: 'sub-legacy',
      familyId: 'fam-1',
      accountId: null,
      caretakerId: null,
    });
    const legacyRes = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          subscriptionId: 'sub-legacy',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        },
      }),
    );
    expect(legacyRes.status).toBe(200);
    expect(mocks.prisma.notificationPreference.upsert).toHaveBeenCalledTimes(2);
  });

  it('wraps ntfy preference check-and-write in prisma.$transaction', async () => {
    mocks.prisma.ntfyEndpoint.findUnique.mockResolvedValue({
      id: 'ep-tx',
      familyId: 'fam-1',
      accountId: 'acct-1',
      caretakerId: 'care-1',
    });
    mocks.prisma.notificationPreference.findFirst.mockResolvedValue(null);
    mocks.prisma.notificationPreference.create.mockImplementation(async ({ data }) => ({
      id: 'pref-tx-1',
      ...data,
    }));

    const res = await PUT(
      makeRequest('http://localhost/api/notifications/preferences', {
        method: 'PUT',
        body: {
          ntfyEndpointId: 'ep-tx',
          babyId: 'baby-1',
          eventType: NotificationEventType.FEED_TIMER_EXPIRED,
        },
      }),
    );

    expect(res.status).toBe(200);
    expect(mocks.prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
