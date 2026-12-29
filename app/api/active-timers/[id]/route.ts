import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../db';
import type { ActiveTimerResponse, ApiResponse } from '../../types';
import { getAuthenticatedUser } from '../../utils/auth';
import { formatForResponse, toUTC } from '../../utils/timezone';
import { checkWritePermission } from '../../utils/writeProtection';
import {
  applyEdit,
  applyPause,
  applyResume,
  applySwitchSide,
} from '@/src/lib/timers/lifecycle';
import type { TimerState } from '@/src/lib/timers/types';
import { patchTimerSchema } from '@/src/lib/timers/validation';

function formatActiveTimer(record: any): ActiveTimerResponse {
  return {
    id: record.id,
    kind: record.kind,
    label: record.label ?? null,
    playType: record.playType ?? null,
    activeSide: record.activeSide ?? null,
    leftDuration: record.leftDuration ?? 0,
    rightDuration: record.rightDuration ?? 0,
    subCategory: record.subCategory ?? null,
    notes: record.notes ?? null,
    isPaused: Boolean(record.isPaused),
    duration: record.duration ?? 0,
    currentStartTime: formatForResponse(record.currentStartTime) || null,
    sessionStartTime: formatForResponse(record.sessionStartTime) || '',
    goalSeconds: record.goalSeconds ?? null,
    goalVersion: record.goalVersion ?? 1,
    targetEndAt: formatForResponse(record.targetEndAt) || null,
    chimeIntervalSeconds: record.chimeIntervalSeconds ?? null,
    chimeSound: record.chimeSound ?? null,
    createdAt: formatForResponse(record.createdAt) || '',
    updatedAt: formatForResponse(record.updatedAt) || '',
    babyId: record.babyId,
    familyId: record.familyId ?? null,
    caretakerId: record.caretakerId ?? null,
  };
}

function toTimerState(row: any): TimerState {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label ?? null,
    playType: row.playType ?? null,
    activeSide: row.activeSide ?? null,
    leftDuration: row.leftDuration ?? 0,
    rightDuration: row.rightDuration ?? 0,
    subCategory: row.subCategory ?? null,
    notes: row.notes ?? null,
    isPaused: Boolean(row.isPaused),
    duration: row.duration ?? 0,
    currentStartTime: row.currentStartTime ? new Date(row.currentStartTime) : null,
    sessionStartTime: new Date(row.sessionStartTime),
    goalSeconds: row.goalSeconds ?? null,
    goalVersion: row.goalVersion ?? 1,
    targetEndAt: row.targetEndAt ? new Date(row.targetEndAt) : null,
    chimeIntervalSeconds: row.chimeIntervalSeconds ?? null,
    chimeSound: row.chimeSound ?? null,
  };
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<ActiveTimerResponse | null>>> {
  const authContext = await getAuthenticatedUser(req);
  if (!authContext.authenticated) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Authentication required' },
      { status: 401 }
    );
  }
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) {
    return writeCheck.response!;
  }

  try {
    const { familyId: userFamilyId } = authContext;
    if (!userFamilyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const existing = await prisma.activeTimer.findFirst({
      where: { id, familyId: userFamilyId },
    });
    if (!existing) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Timer not found or access denied' },
        { status: 404 }
      );
    }

    const rawBody = await req.json();
    const parsed = patchTimerSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid timer action' },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    if (payload.action === 'cancel') {
      await prisma.activeTimer.delete({ where: { id: existing.id } });
      return NextResponse.json<ApiResponse<null>>({ success: true, data: null });
    }

    const now = new Date();
    const current = toTimerState(existing);
    let next: TimerState;

    switch (payload.action) {
      case 'pause':
        next = applyPause(current, now);
        break;
      case 'resume':
        next = applyResume(current, now);
        break;
      case 'switchSide':
        next = applySwitchSide(current, payload.side, now);
        break;
      case 'edit':
        next = applyEdit(
          current,
          {
            ...payload,
            sessionStartTime: payload.sessionStartTime
              ? toUTC(payload.sessionStartTime)
              : undefined,
          },
          now
        );
        break;
    }

    const updated = await prisma.activeTimer.update({
      where: { id: existing.id },
      data: {
        label: next.label,
        playType: next.playType,
        activeSide: next.activeSide,
        leftDuration: next.leftDuration,
        rightDuration: next.rightDuration,
        subCategory: next.subCategory,
        notes: next.notes,
        isPaused: next.isPaused,
        duration: next.duration,
        currentStartTime: next.currentStartTime,
        sessionStartTime: next.sessionStartTime,
        goalSeconds: next.goalSeconds,
        goalVersion: next.goalVersion,
        targetEndAt: next.targetEndAt,
        chimeIntervalSeconds: next.chimeIntervalSeconds,
        chimeSound: next.chimeSound,
      },
    });

    if (
      payload.action === 'edit' &&
      (payload.goalSeconds !== undefined ||
        payload.chimeIntervalSeconds !== undefined ||
        payload.chimeSound !== undefined) &&
      updated.kind === 'CUSTOM' &&
      prisma.customActivity?.findMany
    ) {
      const targetName = (updated.subCategory || updated.label || '').trim().toLowerCase();
      if (targetName) {
        const rows = await prisma.customActivity.findMany({
          where: { familyId: userFamilyId, deletedAt: null },
          select: { id: true, name: true },
        });
        const match = rows.find((r) => r.name.toLowerCase() === targetName);
        if (match) {
          const mirrorData: {
            defaultDurationMinutes?: number | null;
            chimeIntervalSeconds?: number | null;
            chimeSound?: string | null;
          } = {};
          if (payload.goalSeconds !== undefined) {
            mirrorData.defaultDurationMinutes = updated.goalSeconds
              ? Math.max(1, Math.round(updated.goalSeconds / 60))
              : null;
          }
          if (payload.chimeIntervalSeconds !== undefined) {
            mirrorData.chimeIntervalSeconds = updated.chimeIntervalSeconds ?? null;
          }
          if (payload.chimeSound !== undefined) {
            mirrorData.chimeSound = updated.chimeSound ?? null;
          }
          await prisma.customActivity.update({
            where: { id: match.id },
            data: mirrorData,
          });
        }
      }
    }

    return NextResponse.json<ApiResponse<ActiveTimerResponse>>({
      success: true,
      data: formatActiveTimer(updated),
    });
  } catch (error) {
    console.error('Error updating active timer:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to update active timer' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<null>>> {
  const authContext = await getAuthenticatedUser(req);
  if (!authContext.authenticated) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Authentication required' },
      { status: 401 }
    );
  }
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) {
    return writeCheck.response!;
  }

  try {
    const { familyId: userFamilyId } = authContext;
    if (!userFamilyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const existing = await prisma.activeTimer.findFirst({
      where: { id, familyId: userFamilyId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Timer not found or access denied' },
        { status: 404 }
      );
    }

    await prisma.activeTimer.delete({ where: { id: existing.id } });
    return NextResponse.json<ApiResponse<null>>({ success: true, data: null });
  } catch (error) {
    console.error('Error deleting active timer:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to delete active timer' },
      { status: 500 }
    );
  }
}
