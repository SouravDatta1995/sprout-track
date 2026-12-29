import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  authContext: {
    familyId: 'fam-1',
    accountId: 'acc-1',
    caretakerId: 'care-1',
    role: 'OWNER',
    isExpired: false,
  },
  writeAllowed: true,
  prisma: {
    customActivity: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    baby: { findFirst: vi.fn() },
    playLog: { create: vi.fn() },
    activeTimer: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
  notifyActivityCreated: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/app/api/db', () => ({ default: mocks.prisma }));
vi.mock('@/app/api/utils/auth', () => ({
  withAuthContext: (handler: Function) => (req: NextRequest) =>
    handler(req, mocks.authContext),
  getAuthenticatedUser: vi.fn().mockResolvedValue({
    authenticated: true,
    familyId: 'fam-1',
    accountId: 'acc-1',
    caretakerId: 'care-1',
    role: 'OWNER',
  }),
}));
vi.mock('@/app/api/utils/writeProtection', () => ({
  checkWritePermission: () =>
    mocks.writeAllowed
      ? { allowed: true }
      : {
          allowed: false,
          response: new Response(JSON.stringify({ success: false, error: 'Read-only' }), {
            status: 403,
          }),
        },
}));
vi.mock('@/src/lib/notifications/activityHook', () => ({
  notifyActivityCreated: mocks.notifyActivityCreated,
}));

import {
  normalizeChimeIntervalSeconds,
  normalizeChimeSound,
  normalizeCountdownMinutes,
  normalizeCustomActivityName,
  formatPlayActivityTitle,
} from '@/src/lib/activities/custom';
import { GET, POST, PUT, DELETE } from '@/app/api/custom-activities/route';
import { POST as PLAY_POST } from '@/app/api/play-log/route';
import { PATCH as TIMER_PATCH } from '@/app/api/active-timers/[id]/route';

const now = new Date('2026-12-27T10:00:00Z');

describe('custom activity helpers', () => {
  it('normalizes names and countdown minutes strictly', () => {
    expect(normalizeCustomActivityName('  Baby   Massage  ')).toBe('Baby Massage');
    expect(normalizeCustomActivityName('   ')).toBeNull();
    expect(normalizeCustomActivityName('x'.repeat(81))).toBeNull();
    expect(normalizeCountdownMinutes(15)).toBe(15);
    expect(normalizeCountdownMinutes('20')).toBe(20);
    expect(normalizeCountdownMinutes('')).toBeNull();
    expect(normalizeCountdownMinutes(null)).toBeNull();
    expect(normalizeCountdownMinutes(0)).toBeUndefined();
    expect(normalizeCountdownMinutes(1441)).toBeUndefined();
    expect(formatPlayActivityTitle('CUSTOM', 'Baby Massage', (k) => k)).toBe('Baby Massage');
    expect(formatPlayActivityTitle('CUSTOM', '', (k) => k)).toBe('Custom');
  });

  it('normalizes chimeIntervalSeconds and chimeSound strictly', () => {
    expect(normalizeChimeIntervalSeconds(null)).toBeNull();
    expect(normalizeChimeIntervalSeconds('')).toBeNull();
    expect(normalizeChimeIntervalSeconds(undefined)).toBeNull();
    expect(normalizeChimeIntervalSeconds(60)).toBe(60);
    expect(normalizeChimeIntervalSeconds('120')).toBe(120);
    expect(normalizeChimeIntervalSeconds(5)).toBeUndefined();
    expect(normalizeChimeIntervalSeconds(4000)).toBeUndefined();
    expect(normalizeChimeIntervalSeconds('abc')).toBeUndefined();

    expect(normalizeChimeSound(null)).toBeNull();
    expect(normalizeChimeSound('')).toBeNull();
    expect(normalizeChimeSound('doubleChime')).toBe('doubleChime');
    expect(normalizeChimeSound('none')).toBe('none');
    expect(normalizeChimeSound('bad')).toBeUndefined();
  });
});

describe('/api/custom-activities CRUD and countdown retention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.writeAllowed = true;
  });

  it('lists active family custom activities ordered alphabetically', async () => {
    mocks.prisma.customActivity.findMany.mockResolvedValue([
      {
        id: 'ca-1',
        familyId: 'fam-1',
        name: 'Baby Massage',
        baseType: 'CUSTOM',
        defaultDurationMinutes: 15,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ]);
    const res = await GET(new NextRequest('http://localhost/api/custom-activities'));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(json.data[0].defaultDurationMinutes).toBe(15);
  });

  it('creates a new custom activity with retained countdown duration', async () => {
    mocks.prisma.customActivity.findMany.mockResolvedValue([]);
    mocks.prisma.customActivity.create.mockResolvedValue({
      id: 'ca-1',
      familyId: 'fam-1',
      name: 'Baby Massage',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 15,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const res = await POST(
      new NextRequest('http://localhost/api/custom-activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '  Baby   Massage ', defaultDurationMinutes: 15 }),
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(201);
    expect(json.data.name).toBe('Baby Massage');
    expect(json.data.defaultDurationMinutes).toBe(15);
  });

  it('restores a soft-deleted activity case-insensitively and retains countdown', async () => {
    mocks.prisma.customActivity.findMany.mockResolvedValue([
      {
        id: 'ca-1',
        name: 'Baby Massage',
        baseType: 'CUSTOM',
        defaultDurationMinutes: 10,
        deletedAt: now,
      },
    ]);
    mocks.prisma.customActivity.update.mockResolvedValue({
      id: 'ca-1',
      familyId: 'fam-1',
      name: 'baby massage',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 10,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const res = await POST(
      new NextRequest('http://localhost/api/custom-activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'baby massage' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(mocks.prisma.customActivity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ca-1' },
        data: expect.objectContaining({
          defaultDurationMinutes: 10,
          deletedAt: null,
        }),
      }),
    );
  });

  it('updates retained countdown minutes and soft-deletes activities', async () => {
    mocks.prisma.customActivity.findFirst.mockResolvedValue({
      id: 'ca-1',
      familyId: 'fam-1',
      name: 'Baby Massage',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 10,
      deletedAt: null,
    });
    mocks.prisma.customActivity.update.mockResolvedValue({
      id: 'ca-1',
      familyId: 'fam-1',
      name: 'Baby Massage',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 20,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const putRes = await PUT(
      new NextRequest('http://localhost/api/custom-activities?id=ca-1', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultDurationMinutes: 20 }),
      }),
    );
    expect(putRes.status).toBe(200);
    expect((await putRes.json()).data.defaultDurationMinutes).toBe(20);

    const delRes = await DELETE(
      new NextRequest('http://localhost/api/custom-activities?id=ca-1', { method: 'DELETE' }),
    );
    expect(delRes.status).toBe(200);
    expect(mocks.prisma.customActivity.update).toHaveBeenLastCalledWith({
      where: { id: 'ca-1' },
      data: { deletedAt: expect.any(Date) },
    });
  });

  it('auto-saves a newly logged CUSTOM play activity into CustomActivity', async () => {
    mocks.prisma.baby.findFirst.mockResolvedValue({ id: 'baby-1' });
    mocks.prisma.playLog.create.mockResolvedValue({
      id: 'pl-1',
      babyId: 'baby-1',
      familyId: 'fam-1',
      startTime: now,
      endTime: new Date('2026-12-27T10:15:00Z'),
      duration: 15,
      type: 'CUSTOM',
      activities: 'Sensory Bottle',
      notes: null,
      caretakerId: 'care-1',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    mocks.prisma.customActivity.findMany.mockResolvedValue([]);
    mocks.prisma.customActivity.create.mockResolvedValue({ id: 'ca-2' });

    const res = await PLAY_POST(
      new NextRequest('http://localhost/api/play-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          babyId: 'baby-1',
          startTime: now.toISOString(),
          duration: 15,
          type: 'CUSTOM',
          activities: 'Sensory Bottle',
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(mocks.prisma.customActivity.create).toHaveBeenCalledWith({
      data: {
        familyId: 'fam-1',
        name: 'Sensory Bottle',
        baseType: 'CUSTOM',
        defaultDurationMinutes: 15,
      },
    });
  });

  it('retains edited goalSeconds on matching CustomActivity when editing a running CUSTOM timer', async () => {
    mocks.prisma.activeTimer.findFirst.mockResolvedValue({
      id: 't-1',
      babyId: 'baby-1',
      familyId: 'fam-1',
      kind: 'CUSTOM',
      label: 'Baby Massage',
      playType: 'CUSTOM',
      subCategory: 'Baby Massage',
      activeSide: null,
      leftDuration: 0,
      rightDuration: 0,
      notes: null,
      isPaused: false,
      duration: 0,
      currentStartTime: now,
      sessionStartTime: now,
      goalSeconds: 600,
      goalVersion: 1,
      targetEndAt: new Date(now.getTime() + 600_000),
      createdAt: now,
      updatedAt: now,
      caretakerId: 'care-1',
    });
    mocks.prisma.activeTimer.update.mockResolvedValue({
      id: 't-1',
      babyId: 'baby-1',
      familyId: 'fam-1',
      kind: 'CUSTOM',
      label: 'Baby Massage',
      playType: 'CUSTOM',
      subCategory: 'Baby Massage',
      activeSide: null,
      leftDuration: 0,
      rightDuration: 0,
      notes: null,
      isPaused: false,
      duration: 0,
      currentStartTime: now,
      sessionStartTime: now,
      goalSeconds: 1200,
      goalVersion: 2,
      targetEndAt: new Date(now.getTime() + 1_200_000),
      createdAt: now,
      updatedAt: now,
      caretakerId: 'care-1',
    });
    mocks.prisma.customActivity.findMany.mockResolvedValue([
      { id: 'ca-1', name: 'Baby Massage' },
    ]);
    mocks.prisma.customActivity.update.mockResolvedValue({ id: 'ca-1' });

    const res = await TIMER_PATCH(
      new NextRequest('http://localhost/api/active-timers/t-1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'edit', goalSeconds: 1200 }),
      }),
      { params: Promise.resolve({ id: 't-1' }) },
    );
    expect(res.status).toBe(200);
    expect(mocks.prisma.customActivity.update).toHaveBeenCalledWith({
      where: { id: 'ca-1' },
      data: { defaultDurationMinutes: 20 },
    });
  });

  it('preserves existing chime settings on POST upsert when omitted and updates them on PUT', async () => {
    mocks.prisma.customActivity.findMany.mockResolvedValueOnce([
      {
        id: 'ca-burp',
        name: 'Burping',
        baseType: 'CUSTOM',
        defaultDurationMinutes: 10,
        chimeIntervalSeconds: 60,
        chimeSound: 'bell',
        deletedAt: null,
      },
    ]);
    mocks.prisma.customActivity.update.mockResolvedValueOnce({
      id: 'ca-burp',
      familyId: 'fam-1',
      name: 'Burping',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 10,
      chimeIntervalSeconds: 60,
      chimeSound: 'bell',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const upsertRes = await POST(
      new NextRequest('http://localhost/api/custom-activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Burping', defaultDurationMinutes: 10 }),
      }),
    );
    expect(upsertRes.status).toBe(200);
    expect(mocks.prisma.customActivity.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ca-burp' },
        data: expect.objectContaining({
          chimeIntervalSeconds: 60,
          chimeSound: 'bell',
        }),
      }),
    );

    mocks.prisma.customActivity.findFirst.mockResolvedValueOnce({
      id: 'ca-burp',
      familyId: 'fam-1',
      name: 'Burping',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 10,
      chimeIntervalSeconds: 60,
      chimeSound: 'bell',
      deletedAt: null,
    });
    mocks.prisma.customActivity.update.mockResolvedValueOnce({
      id: 'ca-burp',
      familyId: 'fam-1',
      name: 'Burping',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 10,
      chimeIntervalSeconds: 120,
      chimeSound: 'softBeep',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const putRes = await PUT(
      new NextRequest('http://localhost/api/custom-activities?id=ca-burp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chimeIntervalSeconds: 120, chimeSound: 'softBeep' }),
      }),
    );
    expect(putRes.status).toBe(200);
    const json = await putRes.json();
    expect(json.data.chimeIntervalSeconds).toBe(120);
    expect(json.data.chimeSound).toBe('softBeep');
  });
});
