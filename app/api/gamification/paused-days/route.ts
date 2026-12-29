import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../db';
import { ApiResponse } from '../../types';
import { AuthResult, withAuthContext } from '../../utils/auth';
import { isValidDateKey } from '@/src/lib/gamification/engine';
import type { PausedDayInfo } from '@/src/lib/gamification/types';

async function handlePost(
  req: NextRequest,
  authContext: AuthResult,
): Promise<NextResponse<ApiResponse<PausedDayInfo | null>>> {
  const { familyId, caretakerId } = authContext;
  if (!familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'User is not associated with a family.' },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json()) as { dateKey?: string; reason?: string | null };
    const dateKey = typeof body.dateKey === 'string' ? body.dateKey.trim() : '';
    if (!isValidDateKey(dateKey)) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'dateKey must be in YYYY-MM-DD format.' },
        { status: 400 },
      );
    }

    const reason =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 80)
        : null;

    const saved = await prisma.gamificationPausedDay.upsert({
      where: {
        familyId_dateKey: { familyId, dateKey },
      },
      create: {
        familyId,
        dateKey,
        reason,
        createdByCaretakerId: caretakerId ?? null,
      },
      update: {
        reason,
      },
    });

    return NextResponse.json<ApiResponse<PausedDayInfo>>({
      success: true,
      data: { dateKey: saved.dateKey, reason: saved.reason },
    });
  } catch (error) {
    console.error('Error pausing day:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to pause day.' },
      { status: 500 },
    );
  }
}

export const POST = withAuthContext(handlePost);
