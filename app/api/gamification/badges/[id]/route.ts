import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../db';
import { ApiResponse } from '../../../types';
import { requireGamificationAdmin } from '../../auth-helper';
import { validateBadgeInput } from '@/src/lib/gamification/constants';
import type { GamificationBadgeDefinition } from '@/src/lib/gamification/types';

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse<ApiResponse<GamificationBadgeDefinition | null>>> {
  const adminCheck = await requireGamificationAdmin(req);
  if (!adminCheck.ok) return adminCheck.response;
  const auth = adminCheck.auth;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json<ApiResponse<null>>({ success: false, error: 'Missing badge ID.' }, { status: 400 });
  }

  try {
    const existing = await prisma.gamificationBadge.findUnique({ where: { id } });
    if (!existing || existing.familyId !== auth.familyId) {
      return NextResponse.json<ApiResponse<null>>({ success: false, error: 'Badge not found.' }, { status: 404 });
    }

    const body = (await req.json()) as Record<string, unknown>;
    const validation = validateBadgeInput(body, true);
    if (!validation.ok) {
      return NextResponse.json<ApiResponse<null>>({ success: false, error: validation.error }, { status: 400 });
    }

    const v = validation.value;
    const updated = await prisma.gamificationBadge.update({
      where: { id: existing.id },
      data: {
        ...(v.name !== undefined ? { name: v.name } : {}),
        ...(v.description !== undefined ? { description: v.description } : {}),
        ...(v.icon !== undefined ? { icon: v.icon } : {}),
        ...(v.colorId !== undefined ? { colorId: v.colorId } : {}),
        ...(v.scope !== undefined ? { scope: v.scope } : {}),
        ...(v.metric !== undefined ? { metric: v.metric } : {}),
        ...(v.activityFilter !== undefined ? { activityFilter: v.activityFilter } : {}),
        ...(v.operator !== undefined ? { operator: v.operator } : {}),
        ...(v.threshold !== undefined ? { threshold: v.threshold } : {}),
        ...(v.minLogs !== undefined ? { minLogs: v.minLogs } : {}),
        ...(v.bonusPoints !== undefined ? { bonusPoints: v.bonusPoints } : {}),
        ...(v.rewardNote !== undefined ? { rewardNote: v.rewardNote } : {}),
        ...(v.active !== undefined ? { active: v.active } : {}),
        ...(v.sortOrder !== undefined ? { sortOrder: v.sortOrder } : {}),
      },
    });

    return NextResponse.json<ApiResponse<GamificationBadgeDefinition>>({
      success: true,
      data: {
        id: updated.id,
        slug: updated.slug,
        name: updated.name,
        description: updated.description,
        icon: updated.icon,
        colorId: updated.colorId,
        scope: updated.scope as GamificationBadgeDefinition['scope'],
        metric: updated.metric as GamificationBadgeDefinition['metric'],
        activityFilter: (updated.activityFilter as GamificationBadgeDefinition['activityFilter']) ?? null,
        operator: updated.operator as GamificationBadgeDefinition['operator'],
        threshold: updated.threshold,
        minLogs: updated.minLogs,
        bonusPoints: updated.bonusPoints,
        rewardNote: updated.rewardNote,
        isBuiltIn: updated.isBuiltIn,
        active: updated.active,
        sortOrder: updated.sortOrder,
      },
    });
  } catch (error) {
    console.error('Error updating badge:', error);
    return NextResponse.json<ApiResponse<null>>({ success: false, error: 'Failed to update badge.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse<ApiResponse<{ id: string; deactivated?: boolean } | null>>> {
  const adminCheck = await requireGamificationAdmin(req);
  if (!adminCheck.ok) return adminCheck.response;
  const auth = adminCheck.auth;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json<ApiResponse<null>>({ success: false, error: 'Missing badge ID.' }, { status: 400 });
  }

  try {
    const existing = await prisma.gamificationBadge.findUnique({ where: { id } });
    if (!existing || existing.familyId !== auth.familyId) {
      return NextResponse.json<ApiResponse<null>>({ success: false, error: 'Badge not found.' }, { status: 404 });
    }

    if (existing.isBuiltIn) {
      await prisma.gamificationBadge.update({
        where: { id: existing.id },
        data: { active: false },
      });
      return NextResponse.json<ApiResponse<{ id: string; deactivated: boolean }>>({
        success: true,
        data: { id: existing.id, deactivated: true },
      });
    }

    await prisma.gamificationBadge.delete({ where: { id: existing.id } });
    return NextResponse.json<ApiResponse<{ id: string }>>({
      success: true,
      data: { id: existing.id },
    });
  } catch (error) {
    console.error('Error deleting badge:', error);
    return NextResponse.json<ApiResponse<null>>({ success: false, error: 'Failed to delete badge.' }, { status: 500 });
  }
}
