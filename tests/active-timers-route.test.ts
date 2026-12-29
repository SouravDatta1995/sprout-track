import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  babyFindFirst: vi.fn(),
  babyUpdate: vi.fn(),
  activeTimerFindMany: vi.fn(),
  activeTimerFindFirst: vi.fn(),
  activeTimerCreate: vi.fn(),
  activeTimerUpdate: vi.fn(),
  activeTimerDelete: vi.fn(),
  activeTimerDeleteMany: vi.fn(),
  activeBreastFeedFindUnique: vi.fn(),
  activeActivityFindUnique: vi.fn(),
  sleepLogFindFirst: vi.fn(),
  sleepLogCreate: vi.fn(),
  bathLogCreate: vi.fn(),
  customActivityFindMany: vi.fn(),
  customActivityUpdate: vi.fn(),
}));

vi.mock('@/app/api/db', () => ({
  default: {
    baby: { findFirst: mocks.babyFindFirst, update: mocks.babyUpdate },
    activeTimer: {
      findMany: mocks.activeTimerFindMany,
      findFirst: mocks.activeTimerFindFirst,
      create: mocks.activeTimerCreate,
      update: mocks.activeTimerUpdate,
      delete: mocks.activeTimerDelete,
      deleteMany: mocks.activeTimerDeleteMany,
    },
    activeBreastFeed: { findUnique: mocks.activeBreastFeedFindUnique },
    activeActivity: { findUnique: mocks.activeActivityFindUnique },
    sleepLog: { findFirst: mocks.sleepLogFindFirst, create: mocks.sleepLogCreate },
    bathLog: { create: mocks.bathLogCreate },
    customActivity: {
      findMany: mocks.customActivityFindMany,
      update: mocks.customActivityUpdate,
    },
  },
}));

vi.mock('@/app/api/utils/auth', () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
  withAuthContext: (handler: any) => async (req: NextRequest) => {
    const auth = await mocks.getAuthenticatedUser(req);
    if (!auth?.authenticated) {
      return new Response(JSON.stringify({ success: false, error: 'Authentication required' }), { status: 401 });
    }
    return handler(req, auth);
  },
}));

vi.mock('@/app/api/utils/writeProtection', () => ({
  checkWritePermission: () => ({ allowed: true }),
}));

vi.mock('@/src/lib/notifications/activityHook', () => ({
  notifyActivityCreated: vi.fn().mockResolvedValue(undefined),
}));

import { GET, POST } from '@/app/api/active-timers/route';
import { PATCH, DELETE } from '@/app/api/active-timers/[id]/route';
import { POST as createSleepLog } from '@/app/api/sleep-log/route';
import { POST as createBathLog } from '@/app/api/bath-log/route';

const AUTH_OK = {
  authenticated: true,
  familyId: 'fam-1',
  caretakerId: 'care-1',
  accountId: 'acc-1',
  isSysAdmin: false,
};

function makeTimerRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-12-26T10:00:00.000Z');
  return {
    id: 'timer-1',
    kind: 'PUMP',
    label: 'Pump',
    playType: null,
    activeSide: 'LEFT',
    leftDuration: 0,
    rightDuration: 0,
    subCategory: null,
    notes: null,
    isPaused: false,
    duration: 0,
    currentStartTime: now,
    sessionStartTime: now,
    goalSeconds: 900,
    goalVersion: 1,
    targetEndAt: new Date('2026-12-26T10:15:00.000Z'),
    createdAt: now,
    updatedAt: now,
    babyId: 'baby-1',
    familyId: 'fam-1',
    caretakerId: 'care-1',
    ...overrides,
  };
}

describe('/api/active-timers routes and sleep/bath hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAuthenticatedUser.mockResolvedValue(AUTH_OK);
    mocks.babyFindFirst.mockResolvedValue({ id: 'baby-1', familyId: 'fam-1' });
  });

  it('GET returns unified snapshot including active breastfeed, sleep, and timers', async () => {
    mocks.activeBreastFeedFindUnique.mockResolvedValue(null);
    mocks.activeActivityFindUnique.mockResolvedValue(null);
    mocks.sleepLogFindFirst.mockResolvedValue({
      id: 'sleep-1',
      startTime: new Date('2026-12-26T09:30:00.000Z'),
      type: 'NAP',
      location: 'Crib',
    });
    mocks.activeTimerFindMany.mockResolvedValue([makeTimerRow()]);

    const req = new NextRequest('http://localhost/api/active-timers?babyId=baby-1');
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.sleep.id).toBe('sleep-1');
    expect(json.data.timers).toHaveLength(1);
    expect(json.data.timers[0].id).toBe('timer-1');
  });

  it('POST returns 409 for duplicate singleton kind (PUMP) and 201 for second CUSTOM countdown', async () => {
    mocks.activeTimerFindFirst.mockResolvedValueOnce(makeTimerRow({ kind: 'PUMP' }));
    const dupRes = await POST(
      new NextRequest('http://localhost/api/active-timers', {
        method: 'POST',
        body: JSON.stringify({ babyId: 'baby-1', kind: 'PUMP' }),
      })
    );
    expect(dupRes.status).toBe(409);

    mocks.activeTimerCreate.mockResolvedValueOnce(makeTimerRow({ id: 'custom-2', kind: 'CUSTOM', label: 'Bottle warmer' }));
    const customRes = await POST(
      new NextRequest('http://localhost/api/active-timers', {
        method: 'POST',
        body: JSON.stringify({ babyId: 'baby-1', kind: 'CUSTOM', label: 'Bottle warmer', goalSeconds: 180 }),
      })
    );
    expect(customRes.status).toBe(201);
    const json = await customRes.json();
    expect(json.data.id).toBe('custom-2');
  });

  it('PATCH rejects timer belonging to another family with 404', async () => {
    mocks.activeTimerFindFirst.mockResolvedValue(null);
    const res = await PATCH(
      new NextRequest('http://localhost/api/active-timers/other-1', {
        method: 'PATCH',
        body: JSON.stringify({ action: 'pause' }),
      }),
      { params: Promise.resolve({ id: 'other-1' }) }
    );
    expect(res.status).toBe(404);
  });

  it('DELETE removes timer scoped to authenticated family', async () => {
    mocks.activeTimerFindFirst.mockResolvedValue(makeTimerRow());
    mocks.activeTimerDelete.mockResolvedValue(makeTimerRow());
    const res = await DELETE(
      new NextRequest('http://localhost/api/active-timers/timer-1', { method: 'DELETE' }),
      { params: Promise.resolve({ id: 'timer-1' }) }
    );
    expect(res.status).toBe(200);
    expect(mocks.activeTimerDelete).toHaveBeenCalledWith({ where: { id: 'timer-1' } });
  });

  it('POST /api/sleep-log without endTime cancels active WAKE_WINDOW timer for the baby', async () => {
    mocks.sleepLogCreate.mockResolvedValue({
      id: 'sleep-new',
      babyId: 'baby-1',
      familyId: 'fam-1',
      startTime: new Date('2026-12-26T10:00:00.000Z'),
      endTime: null,
      duration: null,
      type: 'NAP',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });
    mocks.activeTimerDeleteMany.mockResolvedValue({ count: 1 });

    const res = await createSleepLog(
      new NextRequest('http://localhost/api/sleep-log', {
        method: 'POST',
        body: JSON.stringify({ babyId: 'baby-1', startTime: '2026-12-26T10:00:00.000Z', type: 'NAP' }),
      })
    );
    expect(res.status).toBe(200);
    expect(mocks.activeTimerDeleteMany).toHaveBeenCalledWith({
      where: { babyId: 'baby-1', familyId: 'fam-1', kind: 'WAKE_WINDOW' },
    });
  });

  it('POST /api/bath-log persists optional duration minutes', async () => {
    mocks.bathLogCreate.mockResolvedValue({
      id: 'bath-1',
      babyId: 'baby-1',
      familyId: 'fam-1',
      time: new Date('2026-12-26T10:00:00.000Z'),
      duration: 12,
      soapUsed: true,
      shampooUsed: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });
    const res = await createBathLog(
      new NextRequest('http://localhost/api/bath-log', {
        method: 'POST',
        body: JSON.stringify({ babyId: 'baby-1', time: '2026-12-26T10:00:00.000Z', duration: 12, soapUsed: true, shampooUsed: false }),
      })
    );
    expect(res.status).toBe(200);
    expect(mocks.bathLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ duration: 12 }),
      })
    );
  });

  it('POST persists chimeIntervalSeconds and chimeSound and returns them', async () => {
    mocks.activeTimerCreate.mockResolvedValueOnce(
      makeTimerRow({
        id: 'custom-chime',
        kind: 'CUSTOM',
        label: 'Burping',
        chimeIntervalSeconds: 60,
        chimeSound: 'bell',
      })
    );
    const res = await POST(
      new NextRequest('http://localhost/api/active-timers', {
        method: 'POST',
        body: JSON.stringify({
          babyId: 'baby-1',
          kind: 'CUSTOM',
          label: 'Burping',
          goalSeconds: 600,
          chimeIntervalSeconds: 60,
          chimeSound: 'bell',
        }),
      })
    );
    expect(res.status).toBe(201);
    expect(mocks.activeTimerCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          chimeIntervalSeconds: 60,
          chimeSound: 'bell',
        }),
      })
    );
    const json = await res.json();
    expect(json.data.chimeIntervalSeconds).toBe(60);
    expect(json.data.chimeSound).toBe('bell');
  });

  it('PATCH edit on CUSTOM timer mirrors chime settings without overwriting defaultDurationMinutes', async () => {
    mocks.activeTimerFindFirst.mockResolvedValueOnce(
      makeTimerRow({
        id: 'custom-1',
        kind: 'CUSTOM',
        label: 'Burping',
        subCategory: 'Burping',
        playType: 'CUSTOM',
        goalSeconds: 600,
        chimeIntervalSeconds: null,
        chimeSound: null,
      })
    );
    mocks.activeTimerUpdate.mockResolvedValueOnce(
      makeTimerRow({
        id: 'custom-1',
        kind: 'CUSTOM',
        label: 'Burping',
        subCategory: 'Burping',
        playType: 'CUSTOM',
        goalSeconds: 600,
        chimeIntervalSeconds: 60,
        chimeSound: 'doubleChime',
      })
    );
    mocks.customActivityFindMany.mockResolvedValueOnce([
      { id: 'ca-burp', name: 'Burping' },
    ]);
    mocks.customActivityUpdate.mockResolvedValueOnce({ id: 'ca-burp' });

    const res = await PATCH(
      new NextRequest('http://localhost/api/active-timers/custom-1', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'edit',
          chimeIntervalSeconds: 60,
          chimeSound: 'doubleChime',
        }),
      }),
      { params: Promise.resolve({ id: 'custom-1' }) }
    );
    expect(res.status).toBe(200);
    expect(mocks.customActivityUpdate).toHaveBeenCalledWith({
      where: { id: 'ca-burp' },
      data: {
        chimeIntervalSeconds: 60,
        chimeSound: 'doubleChime',
      },
    });
  });
});
