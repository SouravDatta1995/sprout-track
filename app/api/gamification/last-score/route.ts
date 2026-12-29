import { NextRequest, NextResponse } from 'next/server';
import { ApiResponse } from '../../types';
import { AuthResult, withAuthContext } from '../../utils/auth';
import { getLastScoreForLog } from '@/src/lib/gamification/query';
import type { LastScoreResult } from '@/src/lib/gamification/types';

async function handleGet(
  req: NextRequest,
  authContext: AuthResult,
): Promise<NextResponse<ApiResponse<LastScoreResult | null>>> {
  const { familyId } = authContext;
  if (!familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'User is not associated with a family.' },
      { status: 403 },
    );
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id')?.trim();
  const tz = searchParams.get('tz')?.trim() || null;
  if (!id) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Missing required query parameter: id' },
      { status: 400 },
    );
  }

  try {
    const score = await getLastScoreForLog({
      familyId,
      logId: id,
      timeZoneOverride: tz,
    });
    return NextResponse.json<ApiResponse<LastScoreResult | null>>({
      success: true,
      data: score,
    });
  } catch (error) {
    console.error('Error computing score for log:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to compute log score.' },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
