import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/app/api/db';
import {
  verifyActionToken,
  type MarkGivenTokenPayload,
} from '@/src/lib/notifications/actionToken';
import {
  notifyActivityCreated,
  resetTimerNotificationState,
} from '@/src/lib/notifications/activityHook';
import { isValidSlotKey } from '@/src/lib/reminders/schedules';

const IDEMPOTENCY_WINDOW_MS = 2 * 60_000;

export async function POST(req: NextRequest) {
  let token = new URL(req.url).searchParams.get('token');

  if (!token) {
    const body = await req.json().catch(() => null);
    if (
      body &&
      typeof body === 'object' &&
      typeof (body as { token?: unknown }).token === 'string'
    ) {
      token = (body as { token: string }).token;
    }
  }

  if (!token) {
    return NextResponse.json(
      { success: false, error: 'Missing mark_given token' },
      { status: 401 },
    );
  }

  const payload = verifyActionToken<MarkGivenTokenPayload>(token, 'mark_given');
  if (!payload) {
    return NextResponse.json(
      { success: false, error: 'Invalid or expired mark_given token' },
      { status: 401 },
    );
  }

  if (
    !payload.familyId ||
    !payload.babyId ||
    !payload.medicineId ||
    typeof payload.doseAmount !== 'number' ||
    !Number.isFinite(payload.doseAmount) ||
    payload.doseAmount <= 0
  ) {
    return NextResponse.json(
      { success: false, error: 'Invalid mark_given payload' },
      { status: 400 },
    );
  }

  const [baby, medicine] = await Promise.all([
    prisma.baby.findFirst({
      where: { id: payload.babyId, familyId: payload.familyId, deletedAt: null },
      select: { id: true },
    }),
    prisma.medicine.findFirst({
      where: {
        id: payload.medicineId,
        familyId: payload.familyId,
        deletedAt: null,
        OR: [{ babyId: null }, { babyId: payload.babyId }],
      },
      select: { id: true, name: true, isSupplement: true, unitAbbr: true },
    }),
  ]);

  if (!baby || !medicine) {
    return NextResponse.json(
      { success: false, error: 'Baby or medicine not found' },
      { status: 404 },
    );
  }

  const scheduledFor = isValidSlotKey(payload.scheduledFor)
    ? payload.scheduledFor.trim()
    : null;

  // Idempotency guard: prevent accidental double-dosing from rapid repeat taps.
  const recentCutoff = new Date(Date.now() - IDEMPOTENCY_WINDOW_MS);
  const existingRecent = await prisma.medicineLog.findFirst({
    where: {
      babyId: payload.babyId,
      medicineId: payload.medicineId,
      deletedAt: null,
      createdAt: { gte: recentCutoff },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, time: true },
  });

  if (existingRecent) {
    return NextResponse.json({
      success: true,
      alreadyLogged: true,
      id: existingRecent.id,
      time: existingRecent.time.toISOString(),
    });
  }

  if (scheduledFor) {
    await prisma.medicineSlotSkip.deleteMany({
      where: {
        babyId: payload.babyId,
        medicineId: payload.medicineId,
        slotKey: scheduledFor,
      },
    });
  }

  const now = new Date();
  const created = await prisma.medicineLog.create({
    data: {
      familyId: payload.familyId,
      babyId: payload.babyId,
      medicineId: payload.medicineId,
      caretakerId: payload.caretakerId ?? null,
      doseAmount: payload.doseAmount,
      unitAbbr: payload.unitAbbr ?? medicine.unitAbbr ?? null,
      scheduledFor,
      time: now,
      notes: 'Quick-logged from notification',
    },
    select: { id: true, time: true },
  });

  await resetTimerNotificationState(payload.babyId, 'medicine', {
    medicineId: payload.medicineId,
  }).catch(console.error);

  const activityType = medicine.isSupplement ? 'supplement' : 'medicine';
  notifyActivityCreated(
    payload.babyId,
    activityType,
    {
      accountId: payload.accountId ?? null,
      caretakerId: payload.caretakerId ?? null,
    },
    { medicineId: medicine.id, medicineName: medicine.name },
  ).catch(console.error);

  return NextResponse.json({
    success: true,
    alreadyLogged: false,
    id: created.id,
    time: created.time.toISOString(),
  });
}
