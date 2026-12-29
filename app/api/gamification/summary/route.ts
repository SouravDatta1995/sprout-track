import { NextRequest, NextResponse } from 'next/server';
import { ApiResponse } from '../../types';
import { AuthResult, withAuthContext } from '../../utils/auth';
import { getFamilyGamificationSummary } from '@/src/lib/gamification/query';
import type { WeeklyGamificationSummary } from '@/src/lib/gamification/types';

async function handleGet(
  req: NextRequest,
  authContext: AuthResult,
): Promise<NextResponse<ApiResponse<WeeklyGamificationSummary | null>>> {
  const { familyId } = authContext;
  if (!familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'User is not associated with a family.' },
      { status: 403 },
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const weekStart = searchParams.get('weekStart')?.trim() || null;
    const tz = searchParams.get('tz')?.trim() || null;

    const summary = await getFamilyGamificationSummary({
      familyId,
      weekStartKey: weekStart,
      timeZoneOverride: tz,
    });

    return NextResponse.json<ApiResponse<WeeklyGamificationSummary>>({
      success: true,
      data: summary,
    });
  } catch (error) {
    console.error('Error computing gamification summary:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to load care team summary.' },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
