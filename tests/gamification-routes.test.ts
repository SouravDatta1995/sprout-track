import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetAuthenticatedUser = vi.fn();
const mockPrisma = {
  caretaker: { findFirst: vi.fn() },
  gamificationConfig: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  gamificationBadge: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), upsert: vi.fn() },
  gamificationPausedDay: { upsert: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
};

vi.mock('../app/api/db', () => ({ default: mockPrisma }));
vi.mock('../app/api/utils/auth', () => ({
  getAuthenticatedUser: mockGetAuthenticatedUser,
  withAuthContext: (handler: any) => async (req: NextRequest) => {
    const auth = await mockGetAuthenticatedUser(req);
    if (!auth.authenticated) {
      return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), { status: 401 });
    }
    return handler(req, auth);
  },
}));

describe('gamification API routes authorization and validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.caretaker.findFirst.mockResolvedValue(null);
  });

  it('rejects non-admin PUT /api/gamification/config with 403', async () => {
    mockGetAuthenticatedUser.mockResolvedValue({
      authenticated: true,
      familyId: 'fam-1',
      caretakerId: 'ct-1',
      caretakerRole: 'USER',
      isSysAdmin: false,
      isAccountAuth: false,
    });

    const { PUT } = await import('../app/api/gamification/config/route');
    const req = new NextRequest('http://localhost/api/gamification/config', {
      method: 'PUT',
      body: JSON.stringify({ enabled: true }),
    });
    const res = await PUT(req);
    expect(res.status).toBe(403);
  });

  it('rejects out-of-range basePoints (<10 or >100) with 400 on admin PUT /api/gamification/config', async () => {
    mockGetAuthenticatedUser.mockResolvedValue({
      authenticated: true,
      familyId: 'fam-1',
      caretakerId: 'ct-admin',
      caretakerRole: 'ADMIN',
      isSysAdmin: false,
      isAccountAuth: false,
    });

    const { PUT } = await import('../app/api/gamification/config/route');
    const req = new NextRequest('http://localhost/api/gamification/config', {
      method: 'PUT',
      body: JSON.stringify({ priorityDefaults: { '1': { basePoints: 5 } } }),
    });
    const res = await PUT(req);
    expect(res.status).toBe(400);
  });

  it('returns 404 when updating or deleting another family badge via [id]', async () => {
    mockGetAuthenticatedUser.mockResolvedValue({
      authenticated: true,
      familyId: 'fam-1',
      caretakerId: 'ct-admin',
      caretakerRole: 'ADMIN',
      isSysAdmin: false,
      isAccountAuth: false,
    });
    mockPrisma.gamificationBadge.findUnique.mockResolvedValue({
      id: 'badge-other',
      familyId: 'fam-2',
      isBuiltIn: false,
    });

    const { PUT, DELETE } = await import('../app/api/gamification/badges/[id]/route');
    const putRes = await PUT(
      new NextRequest('http://localhost/api/gamification/badges/badge-other', {
        method: 'PUT',
        body: JSON.stringify({ name: 'Hijack' }),
      }),
      { params: Promise.resolve({ id: 'badge-other' }) },
    );
    expect(putRes.status).toBe(404);

    const delRes = await DELETE(
      new NextRequest('http://localhost/api/gamification/badges/badge-other', { method: 'DELETE' }),
      { params: Promise.resolve({ id: 'badge-other' }) },
    );
    expect(delRes.status).toBe(404);
  });

  it('validates dateKey on POST and DELETE paused-days', async () => {
    mockGetAuthenticatedUser.mockResolvedValue({
      authenticated: true,
      familyId: 'fam-1',
      caretakerId: 'ct-sys',
      caretakerRole: 'USER',
    });

    const { POST } = await import('../app/api/gamification/paused-days/route');
    const badPost = await POST(
      new NextRequest('http://localhost/api/gamification/paused-days', {
        method: 'POST',
        body: JSON.stringify({ dateKey: 'not-a-date' }),
      }),
    );
    expect(badPost.status).toBe(400);

    mockPrisma.gamificationPausedDay.upsert.mockResolvedValue({ dateKey: '2026-12-28', reason: 'Travel' });
    const okPost = await POST(
      new NextRequest('http://localhost/api/gamification/paused-days', {
        method: 'POST',
        body: JSON.stringify({ dateKey: '2026-12-28', reason: 'Travel' }),
      }),
    );
    expect(okPost.status).toBe(200);

    const { DELETE } = await import('../app/api/gamification/paused-days/[dateKey]/route');
    mockPrisma.gamificationPausedDay.findUnique.mockResolvedValue(null);
    const missingDel = await DELETE(
      new NextRequest('http://localhost/api/gamification/paused-days/2026-12-29', { method: 'DELETE' }),
      { params: Promise.resolve({ dateKey: '2026-12-29' }) },
    );
    expect(missingDel.status).toBe(404);
  });

  it('validates dates and scopes GET /api/gamification/entry-scores strictly to authContext.caretakerId', async () => {
    mockGetAuthenticatedUser.mockResolvedValue({
      authenticated: true,
      familyId: 'fam-1',
      caretakerId: 'ct-logged-in',
      caretakerRole: 'USER',
    });
    mockPrisma.gamificationConfig.findUnique.mockResolvedValue({
      enabled: false,
      weekStartsOn: 0,
      timeZone: 'UTC',
      nightStartHour: 22,
      nightEndHour: 5,
      timelyWindowMinutes: 30,
      tier1LateMinutes: 120,
      tier1PenaltyPct: 15,
      tier2PenaltyPct: 25,
      handoffBonusPoints: 5,
      handoffMaxPerDay: 3,
      teamXpGoal: 2000,
      teamAccuracyGoal: 85,
      teamRewardNote: null,
      leaderRewardNote: null,
      weeklyDigestEnabled: true,
      priorityDefaults: null,
      taskOverrides: null,
      badgesSeeded: false,
    });

    const { GET } = await import('../app/api/gamification/entry-scores/route');
    const badRes = await GET(
      new NextRequest('http://localhost/api/gamification/entry-scores?startDate=2026-12-30&endDate=2026-12-20'),
    );
    expect(badRes.status).toBe(400);

    // Even if client attempts to pass ?caretakerId=other, route uses authContext.caretakerId
    const okRes = await GET(
      new NextRequest('http://localhost/api/gamification/entry-scores?startDate=2026-12-27&endDate=2026-12-29&caretakerId=spoofed'),
    );
    expect(okRes.status).toBe(200);
    const json = await okRes.json();
    expect(json.success).toBe(true);
    expect(json.data.caretakerId).toBe('ct-logged-in');
    expect(json.data.scores).toEqual({});
  });
});
