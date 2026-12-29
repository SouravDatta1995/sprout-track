import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../db';
import { ApiResponse } from '../../types';
import { AuthResult, withAuthContext } from '../../utils/auth';
import { requireGamificationAdmin } from '../auth-helper';
import { hydrateConfig, validateConfigPatch } from '@/src/lib/gamification/constants';
import {
  ensureStarterBadgesSeeded,
  getOrCreateGamificationConfig,
} from '@/src/lib/gamification/query';
import type { GamificationConfigData } from '@/src/lib/gamification/types';

async function handleGet(
  req: NextRequest,
  authContext: AuthResult,
): Promise<NextResponse<ApiResponse<GamificationConfigData | null>>> {
  const { familyId } = authContext;
  if (!familyId) {
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'User is not associated with a family.' },
      { status: 403 },
    );
  }

  try {
    const tz = new URL(req.url).searchParams.get('tz')?.trim() || null;
    const config = await getOrCreateGamificationConfig(familyId, tz);
    return NextResponse.json<ApiResponse<GamificationConfigData>>({
      success: true,
      data: config,
    });
  } catch (error) {
    console.error('Error loading gamification config:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to load gamification settings.' },
      { status: 500 },
    );
  }
}

export async function PUT(
  req: NextRequest,
): Promise<NextResponse<ApiResponse<GamificationConfigData | null>>> {
  const adminCheck = await requireGamificationAdmin(req);
  if (!adminCheck.ok) return adminCheck.response;
  const { familyId } = adminCheck.auth;

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const validation = validateConfigPatch(body);
    if (!validation.ok) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: validation.error },
        { status: 400 },
      );
    }

    await getOrCreateGamificationConfig(familyId, validation.value.timeZone);

    const data: Record<string, unknown> = {};
    const p = validation.value;
    if (p.enabled !== undefined) data.enabled = p.enabled;
    if (p.weekStartsOn !== undefined) data.weekStartsOn = p.weekStartsOn;
    if (p.timeZone !== undefined) data.timeZone = p.timeZone;
    if (p.nightStartHour !== undefined) data.nightStartHour = p.nightStartHour;
    if (p.nightEndHour !== undefined) data.nightEndHour = p.nightEndHour;
    if (p.timelyWindowMinutes !== undefined) data.timelyWindowMinutes = p.timelyWindowMinutes;
    if (p.tier1LateMinutes !== undefined) data.tier1LateMinutes = p.tier1LateMinutes;
    if (p.tier1PenaltyPct !== undefined) data.tier1PenaltyPct = p.tier1PenaltyPct;
    if (p.tier2PenaltyPct !== undefined) data.tier2PenaltyPct = p.tier2PenaltyPct;
    if (p.handoffBonusPoints !== undefined) data.handoffBonusPoints = p.handoffBonusPoints;
    if (p.handoffMaxPerDay !== undefined) data.handoffMaxPerDay = p.handoffMaxPerDay;
    if (p.teamXpGoal !== undefined) data.teamXpGoal = p.teamXpGoal;
    if (p.teamAccuracyGoal !== undefined) data.teamAccuracyGoal = p.teamAccuracyGoal;
    if (p.teamRewardNote !== undefined) data.teamRewardNote = p.teamRewardNote;
    if (p.leaderRewardNote !== undefined) data.leaderRewardNote = p.leaderRewardNote;
    if (p.weeklyDigestEnabled !== undefined) data.weeklyDigestEnabled = p.weeklyDigestEnabled;
    if (p.priorityDefaults !== undefined) data.priorityDefaults = JSON.stringify(p.priorityDefaults);
    if (p.taskOverrides !== undefined) data.taskOverrides = JSON.stringify(p.taskOverrides);

    let updated = await prisma.gamificationConfig.update({
      where: { familyId },
      data,
    });

    if (updated.enabled && !updated.badgesSeeded) {
      await ensureStarterBadgesSeeded(familyId);
      updated = (await prisma.gamificationConfig.findUnique({ where: { familyId } })) ?? updated;
    }

    return NextResponse.json<ApiResponse<GamificationConfigData>>({
      success: true,
      data: hydrateConfig(updated),
    });
  } catch (error) {
    console.error('Error updating gamification config:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to save gamification settings.' },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
