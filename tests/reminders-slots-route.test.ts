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
    baby: { findFirst: vi.fn() },
    medicine: { findFirst: vi.fn() },
    medicineLog: {
      findFirst: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    medicineSlotSkip: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
  notifyActivityCreated: vi.fn().mockResolvedValue(undefined),
  resetTimerNotificationState: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/app/api/db', () => ({ default: mocks.prisma }));
vi.mock('@/app/api/utils/auth', () => ({
  withAuthContext: (handler: Function) => (req: NextRequest) =>
    handler(req, mocks.authContext),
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
  resetTimerNotificationState: mocks.resetTimerNotificationState,
}));

import { POST } from '@/app/api/reminders/slots/route';

function postReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/reminders/slots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/reminders/slots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.writeAllowed = true;
    mocks.prisma.baby.findFirst.mockResolvedValue({ id: 'baby-1' });
    mocks.prisma.medicine.findFirst.mockResolvedValue({
      id: 'med-1',
      name: 'Toba',
      isSupplement: false,
      typicalDoseSize: 1,
      unitAbbr: 'drop',
    });
    mocks.prisma.medicineLog.findFirst.mockResolvedValue(null);
    mocks.prisma.medicineSlotSkip.deleteMany.mockResolvedValue({ count: 0 });
    mocks.prisma.medicineLog.updateMany.mockResolvedValue({ count: 1 });
  });

  it('rejects invalid slotKey or action with 400', async () => {
    const badSlot = await POST(
      postReq({ babyId: 'baby-1', medicineId: 'med-1', slotKey: 'bad', action: 'done' }),
    );
    expect(badSlot.status).toBe(400);

    const badAction = await POST(
      postReq({
        babyId: 'baby-1',
        medicineId: 'med-1',
        slotKey: '2026-12-26T23:30',
        action: 'noop',
      }),
    );
    expect(badAction.status).toBe(400);
  });

  it('marks a slot done with explicit scheduledFor, clears skip, and keeps timer alert for old backfills', async () => {
    const createdAt = new Date('2026-12-20T18:00:00Z');
    mocks.prisma.medicineLog.create.mockResolvedValue({ id: 'log-1', time: createdAt });

    const res = await POST(
      postReq({
        babyId: 'baby-1',
        medicineId: 'med-1',
        slotKey: '2026-12-20T23:30',
        action: 'done',
        timeZone: 'Asia/Kolkata',
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.alreadyLogged).toBe(false);
    expect(mocks.prisma.medicineSlotSkip.deleteMany).toHaveBeenCalledWith({
      where: { babyId: 'baby-1', medicineId: 'med-1', slotKey: '2026-12-20T23:30' },
    });
    expect(mocks.prisma.medicineLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scheduledFor: '2026-12-20T23:30',
          doseAmount: 1,
          unitAbbr: 'drop',
        }),
      }),
    );
    // Older than 24h backfill should not suppress today's overdue notification
    expect(mocks.resetTimerNotificationState).not.toHaveBeenCalled();
  });

  it('deduplicates repeated done requests for the same slotKey', async () => {
    mocks.prisma.medicineLog.findFirst.mockResolvedValue({
      id: 'existing-1',
      time: new Date('2026-12-26T18:00:00Z'),
    });

    const res = await POST(
      postReq({
        babyId: 'baby-1',
        medicineId: 'med-1',
        slotKey: '2026-12-26T23:30',
        action: 'done',
      }),
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.alreadyLogged).toBe(true);
    expect(mocks.prisma.medicineLog.create).not.toHaveBeenCalled();
  });

  it('upserts skip when no dose is logged, and returns 409 if slot already logged', async () => {
    mocks.prisma.medicineSlotSkip.upsert.mockResolvedValue({
      id: 'skip-1',
      slotKey: '2026-12-25T23:30',
    });

    const okSkip = await POST(
      postReq({
        babyId: 'baby-1',
        medicineId: 'med-1',
        slotKey: '2026-12-25T23:30',
        action: 'skip',
      }),
    );
    expect(okSkip.status).toBe(200);
    expect(mocks.prisma.medicineSlotSkip.upsert).toHaveBeenCalledTimes(1);

    mocks.prisma.medicineLog.findFirst.mockResolvedValue({ id: 'log-1' });
    const conflict = await POST(
      postReq({
        babyId: 'baby-1',
        medicineId: 'med-1',
        slotKey: '2026-12-25T23:30',
        action: 'skip',
      }),
    );
    expect(conflict.status).toBe(409);
  });

  it('clears both skip and explicitly attributed logs for a slotKey', async () => {
    const res = await POST(
      postReq({
        babyId: 'baby-1',
        medicineId: 'med-1',
        slotKey: '2026-12-25T23:30',
        action: 'clear',
      }),
    );
    expect(res.status).toBe(200);
    expect(mocks.prisma.medicineSlotSkip.deleteMany).toHaveBeenCalledWith({
      where: { babyId: 'baby-1', medicineId: 'med-1', slotKey: '2026-12-25T23:30' },
    });
    expect(mocks.prisma.medicineLog.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          babyId: 'baby-1',
          medicineId: 'med-1',
          familyId: 'fam-1',
          scheduledFor: '2026-12-25T23:30',
          deletedAt: null,
        },
      }),
    );
  });

  it('returns 400 on done when neither body.doseAmount nor typicalDoseSize is positive', async () => {
    mocks.prisma.medicine.findFirst.mockResolvedValue({
      id: 'med-1',
      name: 'Drops',
      isSupplement: false,
      typicalDoseSize: null,
      unitAbbr: 'ml',
    });

    const res = await POST(
      postReq({
        babyId: 'baby-1',
        medicineId: 'med-1',
        slotKey: '2026-12-26T23:30',
        action: 'done',
      }),
    );
    expect(res.status).toBe(400);
  });
});
