import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../db';
import { ApiResponse } from '../../../types';
import { withAuthContext, AuthResult } from '../../../utils/auth';
import { encrypt } from '../../../utils/encryption';
import {
  validateNtfyServerUrl,
  validateNtfyTopic,
} from '@/src/lib/notifications/ntfyValidation';

const MAX_LABEL_LENGTH = 100;

interface PublicNtfyEndpoint {
  id: string;
  familyId: string;
  accountId: string | null;
  caretakerId: string | null;
  label: string;
  serverUrl: string;
  topic: string;
  hasAuthToken: boolean;
  enabled: boolean;
  includeImage: boolean;
  failureCount: number;
  lastFailureAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toPublicNtfyEndpoint(endpoint: {
  id: string;
  familyId: string;
  accountId: string | null;
  caretakerId: string | null;
  label: string;
  serverUrl: string;
  topic: string;
  authToken: string | null;
  enabled: boolean;
  includeImage: boolean;
  failureCount: number;
  lastFailureAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}): PublicNtfyEndpoint {
  return {
    id: endpoint.id,
    familyId: endpoint.familyId,
    accountId: endpoint.accountId,
    caretakerId: endpoint.caretakerId,
    label: endpoint.label,
    serverUrl: endpoint.serverUrl,
    topic: endpoint.topic,
    hasAuthToken: Boolean(endpoint.authToken),
    enabled: endpoint.enabled,
    includeImage: endpoint.includeImage,
    failureCount: endpoint.failureCount,
    lastFailureAt: endpoint.lastFailureAt,
    lastSuccessAt: endpoint.lastSuccessAt,
    lastError: endpoint.lastError,
    createdAt: endpoint.createdAt,
    updatedAt: endpoint.updatedAt,
  };
}

function extractEndpointId(req: NextRequest): string {
  const pathParts = new URL(req.url).pathname.split('/').filter(Boolean);
  return decodeURIComponent(pathParts[pathParts.length - 1] ?? '');
}

function doesCallerOwnEndpoint(
  endpoint: { familyId: string; accountId: string | null; caretakerId: string | null },
  authContext: AuthResult,
): boolean {
  if (!authContext.familyId || endpoint.familyId !== authContext.familyId) {
    return false;
  }
  if (authContext.accountId && endpoint.accountId === authContext.accountId) {
    return true;
  }
  if (authContext.caretakerId && endpoint.caretakerId === authContext.caretakerId) {
    return true;
  }
  return false;
}

/**
 * PATCH /api/notifications/ntfy/[id]
 * Updates an owned ntfy endpoint. Never returns raw or encrypted auth tokens.
 */
async function handlePatch(req: NextRequest, authContext: AuthResult) {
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

    if (!accountId && !caretakerId) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'User is not associated with an account or caretaker.',
        },
        { status: 403 },
      );
    }

    const endpointId = extractEndpointId(req);
    const existing = await prisma.ntfyEndpoint.findUnique({
      where: { id: endpointId },
    });

    if (!existing) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'ntfy endpoint not found',
        },
        { status: 404 },
      );
    }

    if (!doesCallerOwnEndpoint(existing, authContext)) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Access denied',
        },
        { status: 403 },
      );
    }

    let body: Record<string, unknown> | null = null;
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = null;
    }

    if (!body) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Invalid JSON request body',
        },
        { status: 400 },
      );
    }

    const data: {
      label?: string;
      serverUrl?: string;
      topic?: string;
      authToken?: string | null;
      enabled?: boolean;
      includeImage?: boolean;
    } = {};

    if (body.label !== undefined) {
      const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
      if (!rawLabel || rawLabel.length > MAX_LABEL_LENGTH) {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: `Label must be between 1 and ${MAX_LABEL_LENGTH} characters`,
          },
          { status: 400 },
        );
      }
      data.label = rawLabel;
    }

    if (body.serverUrl !== undefined) {
      if (typeof body.serverUrl !== 'string') {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'Invalid server URL',
          },
          { status: 400 },
        );
      }
      const serverUrlResult = validateNtfyServerUrl(body.serverUrl);
      if (!serverUrlResult.ok) {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: serverUrlResult.error,
          },
          { status: 400 },
        );
      }
      data.serverUrl = serverUrlResult.url;
    }

    if (body.topic !== undefined) {
      if (typeof body.topic !== 'string') {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'Invalid topic',
          },
          { status: 400 },
        );
      }
      const topicResult = validateNtfyTopic(body.topic);
      if (!topicResult.ok) {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: topicResult.error,
          },
          { status: 400 },
        );
      }
      data.topic = topicResult.topic;
    }

    if (body.authToken !== undefined) {
      if (body.authToken === null || body.authToken === '') {
        data.authToken = null;
      } else if (typeof body.authToken === 'string') {
        const trimmedToken = body.authToken.trim();
        data.authToken = trimmedToken ? encrypt(trimmedToken) : null;
      } else {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'authToken must be a string or null',
          },
          { status: 400 },
        );
      }
    }

    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'enabled must be a boolean',
          },
          { status: 400 },
        );
      }
      data.enabled = body.enabled;
    }

    if (body.includeImage !== undefined) {
      if (typeof body.includeImage !== 'boolean') {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'includeImage must be a boolean',
          },
          { status: 400 },
        );
      }
      data.includeImage = body.includeImage;
    }

    const updated = await prisma.ntfyEndpoint.update({
      where: { id: endpointId },
      data,
    });

    return NextResponse.json<ApiResponse<PublicNtfyEndpoint>>({
      success: true,
      data: toPublicNtfyEndpoint(updated),
    });
  } catch (error: unknown) {
    console.error('Error updating ntfy endpoint:', error);
    return NextResponse.json<ApiResponse<null>>(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to update ntfy endpoint',
      },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/notifications/ntfy/[id]
 * Deletes an owned ntfy endpoint (cascades to preferences and logs).
 */
async function handleDelete(req: NextRequest, authContext: AuthResult) {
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

    if (!accountId && !caretakerId) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'User is not associated with an account or caretaker.',
        },
        { status: 403 },
      );
    }

    const endpointId = extractEndpointId(req);
    const existing = await prisma.ntfyEndpoint.findUnique({
      where: { id: endpointId },
    });

    if (!existing) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'ntfy endpoint not found',
        },
        { status: 404 },
      );
    }

    if (!doesCallerOwnEndpoint(existing, authContext)) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Access denied',
        },
        { status: 403 },
      );
    }

    await prisma.ntfyEndpoint.delete({
      where: { id: endpointId },
    });

    return NextResponse.json<ApiResponse<null>>({
      success: true,
      data: null,
    });
  } catch (error: unknown) {
    console.error('Error deleting ntfy endpoint:', error);
    return NextResponse.json<ApiResponse<null>>(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to delete ntfy endpoint',
      },
      { status: 500 },
    );
  }
}

export const PATCH = withAuthContext(handlePatch);
export const DELETE = withAuthContext(handleDelete);
