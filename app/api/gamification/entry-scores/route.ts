import { NextRequest, NextResponse } from 'next/server';
import { ApiResponse } from '../../types';
import { AuthResult, withAuthContext } from '../../utils/auth';
import { getCaretakerEntryScores } from '@/src/lib/gamification/query';
import type { EntryScoresResponse } from '@/src/lib/gamification/types';

async function handleGet(
  req: NextRequest,
  authContext: AuthResult,
): Promise<NextResponse<ApiResponse<EntryScoresResponse | null>>> {
  const { familyId, caretakerId } = authContext;
  if (!familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'User is not associated with a family.' },
      { status: 403 },
    );
  }

  const { searchParams } = new URL(req.url);
  const startParam = searchParams.get('startDate');
  const endParam = searchParams.get('endDate');
  const tz = searchParams.get('tz')?.trim() || null;

  const endDate = endParam ? new Date(endParam) : new Date();
  const startDate = startParam ? new Date(startParam) : new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000);

  if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || startDate > endDate) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Invalid startDate or endDate query parameter.' },
      { status: 400 },
    );
  }

  try {
    // Always scoped strictly to the authenticated user's own caretakerId
    const data = await getCaretakerEntryScores({
      familyId,
      caretakerId: caretakerId ?? null,
      startDate,
      endDate,
      timeZoneOverride: tz,
    });
    return NextResponse.json<ApiResponse<EntryScoresResponse>>({
      success: true,
      data,
    });
  } catch (error) {
    console.error('Error loading entry scores:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to load entry points.' },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
