import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/app/api/db';
import {
  verifyActionToken,
  type SnoozeTokenPayload,
} from '@/src/lib/notifications/actionToken';

const MIN_SNOOZE_MINUTES = 5;
const MAX_SNOOZE_MINUTES = 120;
const DEFAULT_SNOOZE_MINUTES = 15;

export async function POST(req: NextRequest) {
  let token = new URL(req.url).searchParams.get('token');

  if (!token) {
    const body = await req.json().catch(() => null);
    if (body && typeof body === 'object' && typeof (body as { token?: unknown }).token === 'string') {
      token = (body as { token: string }).token;
    }
  }

  if (!token) {
    return NextResponse.json(
      { success: false, error: 'Missing snooze token' },
      { status: 401 },
    );
  }

  const payload = verifyActionToken<SnoozeTokenPayload>(token, 'snooze');
  if (!payload) {
    return NextResponse.json(
      { success: false, error: 'Invalid or expired snooze token' },
      { status: 401 },
    );
  }

  const rawMinutes =
    typeof payload.minutes === 'number' && Number.isFinite(payload.minutes)
      ? payload.minutes
      : DEFAULT_SNOOZE_MINUTES;
  const clampedMinutes = Math.min(
    MAX_SNOOZE_MINUTES,
    Math.max(MIN_SNOOZE_MINUTES, Math.round(rawMinutes)),
  );

  const snoozedUntil = new Date(Date.now() + clampedMinutes * 60_000);

  await prisma.reminderSnooze.upsert({
    where: {
      ownerKey_babyId_targetKey: {
        ownerKey: payload.ownerKey,
        babyId: payload.babyId,
        targetKey: payload.targetKey,
      },
    },
    create: {
      familyId: payload.familyId,
      babyId: payload.babyId,
      targetKey: payload.targetKey,
      ownerKey: payload.ownerKey,
      accountId: payload.accountId ?? null,
      caretakerId: payload.caretakerId ?? null,
      snoozedUntil,
    },
    update: {
      snoozedUntil,
    },
  });

  return NextResponse.json({
    success: true,
    snoozedUntil: snoozedUntil.toISOString(),
  });
}
