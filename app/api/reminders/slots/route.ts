import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/app/api/db';
import type { ApiResponse } from '@/app/api/types';
import { withAuthContext, type AuthResult } from '@/app/api/utils/auth';
import { toUTC } from '@/app/api/utils/timezone';
import { checkWritePermission } from '@/app/api/utils/writeProtection';
import { isValidSlotKey, slotKeyToUtcDate } from '@/src/lib/reminders/schedules';
import {
  notifyActivityCreated,
  resetTimerNotificationState,
} from '@/src/lib/notifications/activityHook';

type SlotAction = 'done' | 'skip' | 'clear';

interface SlotActionBody {
  babyId?: string;
  medicineId?: string;
  slotKey?: string;
  action?: SlotAction;
  time?: string | null;
  doseAmount?: number | null;
  unitAbbr?: string | null;
  notes?: string | null;
  timeZone?: string | null;
}

/**
 * POST /api/reminders/slots
 * OpenTodo-Habits-inspired per-slot task actions for scheduled medications:
 * - `done`: mark a past or active slot as given (idempotent per slotKey, supports backfill time)
 * - `skip`: mark a slot skipped (keeps streak chain intact without inflating kept count)
 * - `clear`: remove any skip or soft-delete any log explicitly bound to the slotKey
 */
async function handlePost(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) {
    return writeCheck.response!;
  }

  try {
    const { familyId, caretakerId, accountId } = authContext;
    if (!familyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 },
      );
    }

    const body = (await req.json().catch(() => null)) as SlotActionBody | null;
    const babyId = body?.babyId?.trim() || '';
    const medicineId = body?.medicineId?.trim() || '';
    const slotKey = body?.slotKey?.trim() || '';
    const action = body?.action;

    if (!babyId || !medicineId || !isValidSlotKey(slotKey)) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Valid babyId, medicineId, and slotKey (YYYY-MM-DDTHH:mm) are required.',
        },
        { status: 400 },
      );
    }

    if (action !== 'done' && action !== 'skip' && action !== 'clear') {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Action must be "done", "skip", or "clear".' },
        { status: 400 },
      );
    }

    const [baby, medicine] = await Promise.all([
      prisma.baby.findFirst({
        where: { id: babyId, familyId, deletedAt: null },
        select: { id: true },
      }),
      prisma.medicine.findFirst({
        where: {
          id: medicineId,
          familyId,
          deletedAt: null,
          OR: [{ babyId: null }, { babyId }],
        },
        select: {
          id: true,
          name: true,
          isSupplement: true,
          typicalDoseSize: true,
          unitAbbr: true,
        },
      }),
    ]);

    if (!baby || !medicine) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Baby or medicine not found in this family.' },
        { status: 404 },
      );
    }

    if (action === 'done') {
      const existing = await prisma.medicineLog.findFirst({
        where: {
          babyId,
          medicineId,
          familyId,
          scheduledFor: slotKey,
          deletedAt: null,
        },
        select: { id: true, time: true },
      });

      if (existing) {
        await prisma.medicineSlotSkip.deleteMany({
          where: { babyId, medicineId, slotKey },
        });
        return NextResponse.json({
          success: true,
          alreadyLogged: true,
          data: {
            id: existing.id,
            slotKey,
            action: 'done' as const,
            time: existing.time.toISOString(),
          },
        });
      }

      const rawDose =
        typeof body?.doseAmount === 'number'
          ? body.doseAmount
          : medicine.typicalDoseSize;
      if (typeof rawDose !== 'number' || !Number.isFinite(rawDose) || rawDose <= 0) {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'A positive doseAmount is required for this medication.',
          },
          { status: 400 },
        );
      }

      let timeUTC: Date;
      if (body?.time) {
        const parsed = toUTC(body.time);
        if (!Number.isFinite(parsed.getTime())) {
          return NextResponse.json<ApiResponse<null>>(
            { success: false, error: 'Invalid time timestamp.' },
            { status: 400 },
          );
        }
        timeUTC = parsed;
      } else {
        timeUTC = slotKeyToUtcDate(slotKey, body?.timeZone) ?? new Date();
      }

      await prisma.medicineSlotSkip.deleteMany({
        where: { babyId, medicineId, slotKey },
      });

      const created = await prisma.medicineLog.create({
        data: {
          familyId,
          babyId,
          medicineId,
          caretakerId: caretakerId ?? null,
          doseAmount: rawDose,
          unitAbbr: body?.unitAbbr ?? medicine.unitAbbr ?? null,
          scheduledFor: slotKey,
          time: timeUTC,
          notes: body?.notes ?? null,
        },
        select: { id: true, time: true },
      });

      // Only clear overdue notification state for recent slots so backfilling an
      // older missed day never silences today's active reminder alert.
      if (timeUTC.getTime() >= Date.now() - 24 * 60 * 60 * 1000) {
        await resetTimerNotificationState(babyId, 'medicine', { medicineId }).catch(
          console.error,
        );
      }

      const activityType = medicine.isSupplement ? 'supplement' : 'medicine';
      notifyActivityCreated(
        babyId,
        activityType,
        { accountId: accountId ?? null, caretakerId: caretakerId ?? null },
        { medicineId: medicine.id, medicineName: medicine.name },
      ).catch(console.error);

      return NextResponse.json({
        success: true,
        alreadyLogged: false,
        data: {
          id: created.id,
          slotKey,
          action: 'done' as const,
          time: created.time.toISOString(),
        },
      });
    }

    if (action === 'skip') {
      const existingLog = await prisma.medicineLog.findFirst({
        where: {
          babyId,
          medicineId,
          familyId,
          scheduledFor: slotKey,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (existingLog) {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'Clear the logged dose before skipping this slot.',
          },
          { status: 409 },
        );
      }

      const skipped = await prisma.medicineSlotSkip.upsert({
        where: {
          babyId_medicineId_slotKey: {
            babyId,
            medicineId,
            slotKey,
          },
        },
        create: {
          familyId,
          babyId,
          medicineId,
          slotKey,
          notes: body?.notes ?? null,
        },
        update: {
          notes: body?.notes ?? null,
        },
        select: { id: true, slotKey: true },
      });

      return NextResponse.json({
        success: true,
        data: {
          id: skipped.id,
          slotKey: skipped.slotKey,
          action: 'skip' as const,
        },
      });
    }

    // action === 'clear'
    await Promise.all([
      prisma.medicineSlotSkip.deleteMany({
        where: { babyId, medicineId, slotKey },
      }),
      prisma.medicineLog.updateMany({
        where: {
          babyId,
          medicineId,
          familyId,
          scheduledFor: slotKey,
          deletedAt: null,
        },
        data: { deletedAt: new Date() },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        slotKey,
        action: 'clear' as const,
      },
    });
  } catch (error) {
    console.error('Error updating reminder slot:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to update reminder slot' },
      { status: 500 },
    );
  }
}

export const POST = withAuthContext(handlePost);
