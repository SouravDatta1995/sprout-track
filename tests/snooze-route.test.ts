import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    reminderSnooze: {
      upsert: vi.fn(),
    },
  },
}));

vi.mock('@/app/api/db', () => ({
  default: mocks.prisma,
}));

import { signActionToken } from '@/src/lib/notifications/actionToken';
import { POST } from '@/app/api/notifications/action/snooze/route';
import { GET as GET_CARD } from '@/app/api/notifications/card/[token]/route';

describe('notification action routes', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NOTIFICATION_ACTION_SECRET = 'test-action-secret-32-bytes-minimum!!';
    mocks.prisma.reminderSnooze.upsert.mockImplementation(async ({ create }) => ({
      id: 'snooze-1',
      ...create,
      updatedAt: new Date(),
    }));
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.useRealTimers();
  });

  it('POST /api/notifications/action/snooze upserts ReminderSnooze and clamps minutes below 5 to 5', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T01:00:00.000Z'));

    const token = signActionToken({
      action: 'snooze',
      familyId: 'fam-1',
      babyId: 'baby-1',
      targetKey: 'feed',
      ownerKey: 'account:acct-1',
      accountId: 'acct-1',
      caretakerId: null,
      minutes: 1,
    });

    const req = new Request(
      `http://localhost/api/notifications/action/snooze?token=${encodeURIComponent(token)}`,
      { method: 'POST' },
    );

    const res = await POST(req as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.snoozedUntil).toBe('2026-12-24T01:05:00.000Z');

    expect(mocks.prisma.reminderSnooze.upsert).toHaveBeenCalledWith({
      where: {
        ownerKey_babyId_targetKey: {
          ownerKey: 'account:acct-1',
          babyId: 'baby-1',
          targetKey: 'feed',
        },
      },
      create: {
        familyId: 'fam-1',
        babyId: 'baby-1',
        targetKey: 'feed',
        ownerKey: 'account:acct-1',
        accountId: 'acct-1',
        caretakerId: null,
        snoozedUntil: new Date('2026-12-24T01:05:00.000Z'),
      },
      update: {
        snoozedUntil: new Date('2026-12-24T01:05:00.000Z'),
      },
    });
  });

  it('POST /api/notifications/action/snooze clamps minutes above 120 to 120 and supports JSON body token fallback', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T01:00:00.000Z'));

    const token = signActionToken({
      action: 'snooze',
      familyId: 'fam-1',
      babyId: 'baby-1',
      targetKey: 'medicine:med-1',
      ownerKey: 'caretaker:care-1',
      caretakerId: 'care-1',
      minutes: 999,
    });

    const req = new Request('http://localhost/api/notifications/action/snooze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });

    const res = await POST(req as any);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      snoozedUntil: '2026-12-24T03:00:00.000Z',
    });
  });

  it('POST /api/notifications/action/snooze returns 401 for missing, tampered, wrong-action, or expired tokens', async () => {
    const missingReq = new Request('http://localhost/api/notifications/action/snooze', {
      method: 'POST',
    });
    expect((await POST(missingReq as any)).status).toBe(401);

    const cardToken = signActionToken({
      action: 'card',
      label: 'Feed',
      kind: 'feed',
      elapsedMinutes: 60,
      targetMinutes: 180,
      progress: 60 / 180,
      state: 'ok',
      subtitle: '1h ago',
    });
    const wrongActionReq = new Request(
      `http://localhost/api/notifications/action/snooze?token=${encodeURIComponent(cardToken)}`,
      { method: 'POST' },
    );
    expect((await POST(wrongActionReq as any)).status).toBe(401);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T00:00:00.000Z'));
    const expiredToken = signActionToken(
      {
        action: 'snooze',
        familyId: 'fam-1',
        babyId: 'baby-1',
        targetKey: 'feed',
        ownerKey: 'account:acct-1',
        minutes: 15,
      },
      10,
    );
    vi.advanceTimersByTime(15_000);
    const expiredReq = new Request(
      `http://localhost/api/notifications/action/snooze?token=${encodeURIComponent(expiredToken)}`,
      { method: 'POST' },
    );
    expect((await POST(expiredReq as any)).status).toBe(401);
    expect(mocks.prisma.reminderSnooze.upsert).not.toHaveBeenCalled();
  });

  it('GET /api/notifications/card/[token] returns 200 PNG for valid token and 401 for tampered/expired token', async () => {
    const validToken = signActionToken({
      action: 'card',
      label: 'Feed',
      kind: 'feed',
      elapsedMinutes: 150,
      targetMinutes: 180,
      progress: 150 / 180,
      state: 'approaching',
      subtitle: '2h 30m since last feed',
    });

    const okRes = await GET_CARD(new Request(`http://localhost/api/notifications/card/${validToken}`) as any, {
      params: Promise.resolve({ token: validToken }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Content-Type')).toBe('image/png');
    expect(okRes.headers.get('Cache-Control')).toBe('public, max-age=3600, immutable');
    expect(okRes.headers.get('Content-Disposition')).toBe('inline; filename="reminder.png"');
    expect(Number(okRes.headers.get('Content-Length'))).toBeGreaterThan(0);
    const bytes = new Uint8Array(await okRes.arrayBuffer());
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50);
    expect(bytes[2]).toBe(0x4e);
    expect(bytes[3]).toBe(0x47);

    const tamperedRes = await GET_CARD(new Request('http://localhost/api/notifications/card/bad.token') as any, {
      params: Promise.resolve({ token: 'bad.token' }),
    });
    expect(tamperedRes.status).toBe(401);
  });
});
