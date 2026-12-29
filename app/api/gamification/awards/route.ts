import { NextRequest, NextResponse } from 'next/server';
import { ApiResponse } from '../../types';
import { AuthResult, withAuthContext } from '../../utils/auth';
import { getHallOfFameAwards, type HallOfFameResponse } from '@/src/lib/gamification/query';

async function handleGet(
  req: NextRequest,
  authContext: AuthResult,
): Promise<NextResponse<ApiResponse<HallOfFameResponse | null>>> {
  const { familyId } = authContext;
  if (!familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'User is not associated with a family.' },
      { status: 403 },
    );
  }

  const limitParam = Number(new URL(req.url).searchParams.get('limit') ?? 12);
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(52, Math.round(limitParam))) : 12;

  try {
    const data = await getHallOfFameAwards(familyId, limit);
    return NextResponse.json<ApiResponse<HallOfFameResponse>>({
      success: true,
      data,
    });
  } catch (error) {
    console.error('Error loading hall of fame awards:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to load weekly awards.' },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
