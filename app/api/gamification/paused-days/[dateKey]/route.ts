import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../db';
import { ApiResponse } from '../../../types';
import { getAuthenticatedUser } from '../../../utils/auth';
import { isValidDateKey } from '@/src/lib/gamification/engine';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ dateKey: string }> },
): Promise<NextResponse<ApiResponse<{ dateKey: string } | null>>> {
  const auth = await getAuthenticatedUser(req);
  if (!auth.authenticated || !auth.familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: auth.error || 'Authentication required' },
      { status: 401 },
    );
  }

  const { dateKey } = await context.params;
  if (!isValidDateKey(dateKey)) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'dateKey must be in YYYY-MM-DD format.' },
      { status: 400 },
    );
  }

  try {
    const existing = await prisma.gamificationPausedDay.findUnique({
      where: {
        familyId_dateKey: { familyId: auth.familyId, dateKey },
      },
    });
    if (!existing) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Paused day not found.' },
        { status: 404 },
      );
    }

    await prisma.gamificationPausedDay.delete({ where: { id: existing.id } });
    return NextResponse.json<ApiResponse<{ dateKey: string }>>({
      success: true,
      data: { dateKey },
    });
  } catch (error) {
    console.error('Error removing paused day:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to remove paused day.' },
      { status: 500 },
    );
  }
}
