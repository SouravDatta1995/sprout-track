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
});
