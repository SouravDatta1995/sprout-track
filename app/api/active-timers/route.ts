import { NextRequest, NextResponse } from 'next/server';
import prisma from '../db';
import type {
  ActiveBreastFeedResponse,
  ActiveTimerResponse,
  ActiveTimerSnapshotResponse,
  ApiResponse,
} from '../types';
import { withAuthContext, type AuthResult } from '../utils/auth';
import { formatForResponse, toUTC } from '../utils/timezone';
import { checkWritePermission } from '../utils/writeProtection';
import { computeTargetEndAt, isSingletonKind } from '@/src/lib/timers/lifecycle';
import { startTimerSchema } from '@/src/lib/timers/validation';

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

function formatBreastFeed(record: any): ActiveBreastFeedResponse {
  return {
    ...record,
    currentSideStartTime: formatForResponse(record.currentSideStartTime) || null,
    sessionStartTime: formatForResponse(record.sessionStartTime) || '',
    createdAt: formatForResponse(record.createdAt) || '',
    updatedAt: formatForResponse(record.updatedAt) || '',
  };
}

async function handleGet(
  req: NextRequest,
  authContext: AuthResult
): Promise<NextResponse<ApiResponse<ActiveTimerSnapshotResponse | null>>> {
  try {
    const { familyId: userFamilyId } = authContext;
    if (!userFamilyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const babyId = searchParams.get('babyId');
    if (!babyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'babyId is required' },
        { status: 400 }
      );
    }

    const baby = await prisma.baby.findFirst({
      where: { id: babyId, familyId: userFamilyId },
      select: { id: true },
    });
    if (!baby) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Baby not found in this family.' },
        { status: 404 }
      );
    }

    const [breastFeed, openSleep, timers, legacyActivity] = await Promise.all([
      prisma.activeBreastFeed.findUnique({ where: { babyId } }),
      prisma.sleepLog.findFirst({
        where: { babyId, familyId: userFamilyId, endTime: null, deletedAt: null },
        orderBy: { startTime: 'desc' },
        select: { id: true, startTime: true, type: true, location: true },
      }),
      prisma.activeTimer.findMany({
        where: { babyId, familyId: userFamilyId },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.activeActivity.findUnique({ where: { babyId } }),
    ]);

    const formattedTimers = timers.map(formatActiveTimer);
    // Compatibility fallback: surface legacy in-flight ActiveActivity row if no PLAY ActiveTimer exists
    if (
      legacyActivity &&
      legacyActivity.familyId === userFamilyId &&
      !formattedTimers.some((t) => t.kind === 'PLAY')
    ) {
      formattedTimers.push({
        id: `legacy:${legacyActivity.id}`,
        kind: 'PLAY',
        label: legacyActivity.playType,
        playType: legacyActivity.playType,
        activeSide: null,
        leftDuration: 0,
        rightDuration: 0,
        subCategory: legacyActivity.subCategory ?? null,
        notes: legacyActivity.notes ?? null,
        isPaused: Boolean(legacyActivity.isPaused),
        duration: legacyActivity.duration ?? 0,
        currentStartTime: formatForResponse(legacyActivity.currentStartTime) || null,
        sessionStartTime: formatForResponse(legacyActivity.sessionStartTime) || '',
        goalSeconds: null,
        goalVersion: 1,
        targetEndAt: null,
        chimeIntervalSeconds: null,
        chimeSound: null,
        createdAt: formatForResponse(legacyActivity.createdAt) || '',
        updatedAt: formatForResponse(legacyActivity.updatedAt) || '',
        babyId: legacyActivity.babyId,
        familyId: legacyActivity.familyId ?? null,
        caretakerId: legacyActivity.caretakerId ?? null,
      });
    }

    return NextResponse.json<ApiResponse<ActiveTimerSnapshotResponse>>({
      success: true,
      data: {
        breastFeed:
          breastFeed && breastFeed.familyId === userFamilyId
            ? formatBreastFeed(breastFeed)
            : null,
        sleep: openSleep
          ? {
              id: openSleep.id,
              startTime: formatForResponse(openSleep.startTime) || '',
              type: openSleep.type,
              location: openSleep.location ?? null,
            }
          : null,
        timers: formattedTimers,
      },
    });
  } catch (error) {
    console.error('Error fetching active timers:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to fetch active timers' },
      { status: 500 }
    );
  }
}

async function handlePost(
  req: NextRequest,
  authContext: AuthResult
): Promise<NextResponse<ApiResponse<ActiveTimerResponse | null>>> {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) {
    return writeCheck.response!;
  }

  try {
    const { familyId: userFamilyId, caretakerId } = authContext;
    if (!userFamilyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 }
      );
    }

    const rawBody = await req.json();
    const parsed = startTimerSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid timer payload' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const baby = await prisma.baby.findFirst({
      where: { id: input.babyId, familyId: userFamilyId },
      select: { id: true },
    });
    if (!baby) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Baby not found in this family.' },
        { status: 404 }
      );
    }

    if (isSingletonKind(input.kind)) {
      const existing = await prisma.activeTimer.findFirst({
        where: { babyId: input.babyId, familyId: userFamilyId, kind: input.kind },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: `An active ${input.kind} timer is already running for this baby.` },
          { status: 409 }
        );
      }
    }

    const now = new Date();
    const sessionStartTime = input.sessionStartTime ? toUTC(input.sessionStartTime) : now;
    const elapsedAtStart = Math.max(
      0,
      Math.floor((now.getTime() - sessionStartTime.getTime()) / 1000)
    );
    const goalSeconds = input.goalSeconds ?? null;
    const targetEndAt = computeTargetEndAt({
      isPaused: false,
      duration: elapsedAtStart,
      goalSeconds,
      currentStartTime: now,
    });

    const created = await prisma.activeTimer.create({
      data: {
        babyId: input.babyId,
        familyId: userFamilyId,
        caretakerId: caretakerId ?? null,
        kind: input.kind,
        label: input.label ?? null,
        playType: input.playType ?? null,
        activeSide: input.kind === 'PUMP' ? input.activeSide ?? 'BOTH' : null,
        leftDuration: 0,
        rightDuration: 0,
        subCategory: input.subCategory ?? null,
        notes: input.notes ?? null,
        isPaused: false,
        duration: elapsedAtStart,
        currentStartTime: now,
        sessionStartTime,
        goalSeconds,
        goalVersion: 1,
        targetEndAt,
        chimeIntervalSeconds: input.chimeIntervalSeconds ?? null,
        chimeSound: input.chimeSound ?? null,
      },
    });

    return NextResponse.json<ApiResponse<ActiveTimerResponse>>(
      { success: true, data: formatActiveTimer(created) },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error starting active timer:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to start active timer' },
      { status: 500 }
    );
  }
}

export const GET = withAuthContext(handleGet as any);
export const POST = withAuthContext(handlePost as any);
