import { NextRequest, NextResponse } from 'next/server';
import prisma from '../db';
import { ApiResponse } from '../types';
import { withAuthContext, AuthResult } from '../utils/auth';
import { canonicalOwnerKey } from '@/src/lib/notifications/preferenceOwner';
import { getBabyReminders } from '@/src/lib/reminders/query';

/**
 * GET /api/reminders?babyId=<id>
 * Returns unified reminder state (feed, diaper, pump, medications) with active
 * per-owner snoozes attached.
 */
async function handleGet(req: NextRequest, authContext: AuthResult) {
  try {
    const { familyId, accountId, caretakerId } = authContext;

    if (!familyId) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'User is not associated with a family.',
        },
        { status: 403 },
      );
    }

    const babyId = new URL(req.url).searchParams.get('babyId')?.trim();
    if (!babyId) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Missing required query parameter: babyId',
        },
        { status: 400 },
      );
    }

    const baby = await prisma.baby.findUnique({
      where: { id: babyId },
      select: {
        id: true,
        familyId: true,
        deletedAt: true,
      },
    });

    if (!baby || baby.deletedAt) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Baby not found',
        },
        { status: 404 },
      );
    }

    if (baby.familyId !== familyId) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Access denied',
        },
        { status: 403 },
      );
    }

    const ownerKey = canonicalOwnerKey({
      accountId: accountId ?? null,
      caretakerId: caretakerId ?? null,
      familyId,
    });

    const searchParams = new URL(req.url).searchParams;
    const tz = searchParams.get('tz')?.trim() || null;

    const reminders = tz
      ? await getBabyReminders(babyId, familyId, ownerKey, undefined, tz)
      : await getBabyReminders(babyId, familyId, ownerKey);
    if (!reminders) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Baby not found',
        },
        { status: 404 },
      );
    }

    return NextResponse.json<ApiResponse<typeof reminders>>({
      success: true,
      data: reminders,
    });
  } catch (error: unknown) {
    console.error('Error fetching baby reminders:', error);
    return NextResponse.json<ApiResponse<null>>(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch reminders',
      },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
