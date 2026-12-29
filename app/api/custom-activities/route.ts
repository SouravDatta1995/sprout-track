import { NextRequest, NextResponse } from 'next/server';
import type { PlayType } from '@prisma/client';
import prisma from '../db';
import type { ApiResponse, ChimeSound, CustomActivityCreate, CustomActivityResponse } from '../types';
import { withAuthContext, type AuthResult } from '../utils/auth';
import { formatForResponse } from '../utils/timezone';
import { checkWritePermission } from '../utils/writeProtection';
import {
  isValidPlayType,
  normalizeChimeIntervalSeconds,
  normalizeChimeSound,
  normalizeCountdownMinutes,
  normalizeCustomActivityName,
} from '@/src/lib/activities/custom';

function formatCustomActivity(record: {
  id: string;
  familyId: string;
  name: string;
  baseType: PlayType;
  defaultDurationMinutes: number | null;
  chimeIntervalSeconds?: number | null;
  chimeSound?: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}): CustomActivityResponse {
  return {
    id: record.id,
    familyId: record.familyId,
    name: record.name,
    baseType: record.baseType,
    defaultDurationMinutes: record.defaultDurationMinutes ?? null,
    chimeIntervalSeconds: record.chimeIntervalSeconds ?? null,
    chimeSound: (record.chimeSound as ChimeSound | null | undefined) ?? null,
    createdAt: formatForResponse(record.createdAt) || '',
    updatedAt: formatForResponse(record.updatedAt) || '',
    deletedAt: formatForResponse(record.deletedAt),
  };
}

/**
 * GET /api/custom-activities
 * List active family-scoped custom activities ordered alphabetically.
 */
async function handleGet(_req: NextRequest, authContext: AuthResult) {
  try {
    const { familyId } = authContext;
    if (!familyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 },
      );
    }

    const rows = await prisma.customActivity.findMany({
      where: { familyId, deletedAt: null },
      orderBy: { name: 'asc' },
    });

    return NextResponse.json<ApiResponse<CustomActivityResponse[]>>({
      success: true,
      data: rows.map(formatCustomActivity),
    });
  } catch (error) {
    console.error('Error fetching custom activities:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to fetch custom activities' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/custom-activities
 * Create or restore a family-reusable custom activity. If a row with the same
 * name (case-insensitive) already exists in the family, it is restored (if
 * soft-deleted) and its retained countdown duration is updated when provided.
 */
async function handlePost(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) {
    return writeCheck.response!;
  }

  try {
    const { familyId } = authContext;
    if (!familyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 },
      );
    }

    const body = (await req.json().catch(() => null)) as Partial<CustomActivityCreate> | null;
    const name = normalizeCustomActivityName(body?.name);
    if (!name) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'A valid activity name (1-80 characters) is required.' },
        { status: 400 },
      );
    }

    let baseType: PlayType = 'CUSTOM';
    if (body?.baseType !== undefined) {
      if (!isValidPlayType(body.baseType)) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: 'Invalid baseType.' },
          { status: 400 },
        );
      }
      baseType = body.baseType;
    }

    const hasDuration = body !== null && 'defaultDurationMinutes' in body;
    const duration = hasDuration
      ? normalizeCountdownMinutes(body?.defaultDurationMinutes)
      : null;
    if (duration === undefined) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'defaultDurationMinutes must be between 1 and 1440.' },
        { status: 400 },
      );
    }

    const hasChimeInterval = body !== null && 'chimeIntervalSeconds' in body;
    const chimeInterval = hasChimeInterval
      ? normalizeChimeIntervalSeconds(body?.chimeIntervalSeconds)
      : null;
    if (chimeInterval === undefined) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'chimeIntervalSeconds must be between 10 and 3600.' },
        { status: 400 },
      );
    }

    const hasChimeSound = body !== null && 'chimeSound' in body;
    const chimeSound = hasChimeSound ? normalizeChimeSound(body?.chimeSound) : null;
    if (chimeSound === undefined) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Invalid chimeSound.' },
        { status: 400 },
      );
    }

    const familyRows = await prisma.customActivity.findMany({
      where: { familyId },
      select: {
        id: true,
        name: true,
        baseType: true,
        defaultDurationMinutes: true,
        chimeIntervalSeconds: true,
        chimeSound: true,
        deletedAt: true,
      },
    });
    const lowerName = name.toLowerCase();
    const existing = familyRows.find((r) => r.name.toLowerCase() === lowerName);

    if (existing) {
      const updated = await prisma.customActivity.update({
        where: { id: existing.id },
        data: {
          name,
          baseType: body?.baseType !== undefined ? baseType : existing.baseType,
          defaultDurationMinutes: hasDuration
            ? duration
            : existing.defaultDurationMinutes,
          chimeIntervalSeconds: hasChimeInterval
            ? chimeInterval
            : existing.chimeIntervalSeconds ?? null,
          chimeSound: hasChimeSound ? chimeSound : existing.chimeSound ?? null,
          deletedAt: null,
        },
      });
      return NextResponse.json<ApiResponse<CustomActivityResponse>>({
        success: true,
        data: formatCustomActivity(updated),
      });
    }

    const created = await prisma.customActivity.create({
      data: {
        familyId,
        name,
        baseType,
        defaultDurationMinutes: duration,
        chimeIntervalSeconds: chimeInterval,
        chimeSound,
      },
    });

    return NextResponse.json<ApiResponse<CustomActivityResponse>>(
      { success: true, data: formatCustomActivity(created) },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error saving custom activity:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to save custom activity' },
      { status: 500 },
    );
  }
}

/**
 * PUT /api/custom-activities?id=<id>
 * Rename or update retained countdown minutes for a family custom activity.
 */
async function handlePut(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) {
    return writeCheck.response!;
  }

  try {
    const { familyId } = authContext;
    if (!familyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 },
      );
    }

    const id = new URL(req.url).searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Custom activity ID is required.' },
        { status: 400 },
      );
    }

    const existing = await prisma.customActivity.findFirst({
      where: { id, familyId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Custom activity not found.' },
        { status: 404 },
      );
    }

    const body = (await req.json().catch(() => null)) as Partial<CustomActivityCreate> | null;
    const data: {
      name?: string;
      baseType?: PlayType;
      defaultDurationMinutes?: number | null;
      chimeIntervalSeconds?: number | null;
      chimeSound?: string | null;
    } = {};

    if (body?.name !== undefined) {
      const normalized = normalizeCustomActivityName(body.name);
      if (!normalized) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: 'A valid activity name (1-80 characters) is required.' },
          { status: 400 },
        );
      }
      data.name = normalized;
    }

    if (body?.baseType !== undefined) {
      if (!isValidPlayType(body.baseType)) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: 'Invalid baseType.' },
          { status: 400 },
        );
      }
      data.baseType = body.baseType;
    }

    if (body && 'defaultDurationMinutes' in body) {
      const duration = normalizeCountdownMinutes(body.defaultDurationMinutes);
      if (duration === undefined) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: 'defaultDurationMinutes must be between 1 and 1440.' },
          { status: 400 },
        );
      }
      data.defaultDurationMinutes = duration;
    }

    if (body && 'chimeIntervalSeconds' in body) {
      const chimeInterval = normalizeChimeIntervalSeconds(body.chimeIntervalSeconds);
      if (chimeInterval === undefined) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: 'chimeIntervalSeconds must be between 10 and 3600.' },
          { status: 400 },
        );
      }
      data.chimeIntervalSeconds = chimeInterval;
    }

    if (body && 'chimeSound' in body) {
      const chimeSound = normalizeChimeSound(body.chimeSound);
      if (chimeSound === undefined) {
        return NextResponse.json<ApiResponse<null>>(
          { success: false, error: 'Invalid chimeSound.' },
          { status: 400 },
        );
      }
      data.chimeSound = chimeSound;
    }

    const updated = await prisma.customActivity.update({
      where: { id },
      data,
    });

    return NextResponse.json<ApiResponse<CustomActivityResponse>>({
      success: true,
      data: formatCustomActivity(updated),
    });
  } catch (error) {
    console.error('Error updating custom activity:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to update custom activity' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/custom-activities?id=<id>
 * Soft-delete a custom activity so existing historical PlayLogs remain intact.
 */
async function handleDelete(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) {
    return writeCheck.response!;
  }

  try {
    const { familyId } = authContext;
    if (!familyId) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'User is not associated with a family.' },
        { status: 403 },
      );
    }

    const id = new URL(req.url).searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Custom activity ID is required.' },
        { status: 400 },
      );
    }

    const existing = await prisma.customActivity.findFirst({
      where: { id, familyId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json<ApiResponse<null>>(
        { success: false, error: 'Custom activity not found.' },
        { status: 404 },
      );
    }

    await prisma.customActivity.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return NextResponse.json<ApiResponse<void>>({ success: true });
  } catch (error) {
    console.error('Error deleting custom activity:', error);
    return NextResponse.json<ApiResponse<null>>(
      { success: false, error: 'Failed to delete custom activity' },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet as any);
export const POST = withAuthContext(handlePost as any);
export const PUT = withAuthContext(handlePut as any);
export const DELETE = withAuthContext(handleDelete as any);
