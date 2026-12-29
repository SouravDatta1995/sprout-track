import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../db';
import { ApiResponse } from '../../types';
import { withAuthContext, AuthResult } from '../../utils/auth';
import { requireGamificationAdmin } from '../auth-helper';
import { validateBadgeInput } from '@/src/lib/gamification/constants';
import { ensureStarterBadgesSeeded, listFamilyBadges } from '@/src/lib/gamification/query';
import type { GamificationBadgeDefinition } from '@/src/lib/gamification/types';

async function handleGet(
  _req: NextRequest,
  authContext: AuthResult,
): Promise<NextResponse<ApiResponse<GamificationBadgeDefinition[] | null>>> {
  const { familyId } = authContext;
  if (!familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'User is not associated with a family.' },
      { status: 403 },
    );
  }

  try {
    await ensureStarterBadgesSeeded(familyId);
    const badges = await listFamilyBadges(familyId);
    return NextResponse.json<ApiResponse<GamificationBadgeDefinition[]>>({
      success: true,
      data: badges,
    });
  } catch (error) {
    console.error('Error listing badges:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to load badges.' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest): Promise<NextResponse<ApiResponse<GamificationBadgeDefinition | null>>> {
  const adminCheck = await requireGamificationAdmin(req);
  if (!adminCheck.ok) return adminCheck.response;
  const auth = adminCheck.auth;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const validation = validateBadgeInput(body, false);
    if (!validation.ok) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: validation.error },
        { status: 400 },
      );
    }

    const v = validation.value;
    const created = await prisma.gamificationBadge.create({
      data: {
        familyId: auth.familyId,
        slug: null,
        name: v.name!,
        description: v.description ?? null,
        icon: v.icon ?? 'Award',
        colorId: v.colorId ?? 'teal',
        scope: v.scope!,
        metric: v.metric!,
        activityFilter: v.activityFilter ?? null,
        operator: v.operator ?? 'highest',
        threshold: v.threshold ?? null,
        minLogs: v.minLogs ?? 0,
        bonusPoints: v.bonusPoints ?? 0,
        rewardNote: v.rewardNote ?? null,
        isBuiltIn: false,
        active: v.active ?? true,
        sortOrder: v.sortOrder ?? 100,
      },
    });

    return NextResponse.json<ApiResponse<GamificationBadgeDefinition>>(
      {
        success: true,
        data: {
          id: created.id,
          slug: created.slug,
          name: created.name,
          description: created.description,
          icon: created.icon,
          colorId: created.colorId,
          scope: created.scope as GamificationBadgeDefinition['scope'],
          metric: created.metric as GamificationBadgeDefinition['metric'],
          activityFilter: (created.activityFilter as GamificationBadgeDefinition['activityFilter']) ?? null,
          operator: created.operator as GamificationBadgeDefinition['operator'],
          threshold: created.threshold,
          minLogs: created.minLogs,
          bonusPoints: created.bonusPoints,
          rewardNote: created.rewardNote,
          isBuiltIn: created.isBuiltIn,
          active: created.active,
          sortOrder: created.sortOrder,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error creating badge:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to create badge.' },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
