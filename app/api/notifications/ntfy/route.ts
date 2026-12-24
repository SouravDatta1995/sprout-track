import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../db';
import { ApiResponse } from '../../types';
import { withAuthContext, AuthResult } from '../../utils/auth';
import { encrypt } from '../../utils/encryption';
import {
  validateNtfyServerUrl,
  validateNtfyTopic,
} from '@/src/lib/notifications/ntfyValidation';

const DEFAULT_NTFY_SERVER_URL = 'https://ntfy.sh';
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

function buildOwnerOr(
  accountId?: string | null,
  caretakerId?: string | null,
): Array<{ accountId: string } | { caretakerId: string }> {
  const filter: Array<{ accountId: string } | { caretakerId: string }> = [];
  if (accountId) filter.push({ accountId });
  if (caretakerId) filter.push({ caretakerId });
  return filter;
}

/**
 * GET /api/notifications/ntfy
 * Lists ntfy endpoints owned by the authenticated user within their family.
 * Never returns raw or encrypted auth tokens.
 */
async function handleGet(_req: NextRequest, authContext: AuthResult) {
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

    const ownerFilter = buildOwnerOr(accountId, caretakerId);
    if (ownerFilter.length === 0) {
      return NextResponse.json<ApiResponse<PublicNtfyEndpoint[]>>({
        success: true,
        data: [],
      });
    }

    const endpoints = await prisma.ntfyEndpoint.findMany({
      where: {
        familyId,
        OR: ownerFilter,
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json<ApiResponse<PublicNtfyEndpoint[]>>({
      success: true,
      data: endpoints.map(toPublicNtfyEndpoint),
    });
  } catch (error: unknown) {
    console.error('Error fetching ntfy endpoints:', error);
    return NextResponse.json<ApiResponse<null>>(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch ntfy endpoints',
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/notifications/ntfy
 * Registers a new ntfy endpoint scoped to the authenticated family & owner.
 */
async function handlePost(req: NextRequest, authContext: AuthResult) {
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

    const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
    if (!rawLabel || rawLabel.length > MAX_LABEL_LENGTH) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: `Label is required and must be ${MAX_LABEL_LENGTH} characters or fewer`,
        },
        { status: 400 },
      );
    }

    const rawServerUrl =
      body.serverUrl === undefined || body.serverUrl === null || body.serverUrl === ''
        ? DEFAULT_NTFY_SERVER_URL
        : body.serverUrl;
    if (typeof rawServerUrl !== 'string') {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Invalid server URL',
        },
        { status: 400 },
      );
    }

    const serverUrlResult = validateNtfyServerUrl(rawServerUrl);
    if (!serverUrlResult.ok) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: serverUrlResult.error,
        },
        { status: 400 },
      );
    }

    if (typeof body.topic !== 'string') {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Topic is required',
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

    if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'enabled must be a boolean',
        },
        { status: 400 },
      );
    }

    if (body.includeImage !== undefined && typeof body.includeImage !== 'boolean') {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'includeImage must be a boolean',
        },
        { status: 400 },
      );
    }

    let encryptedToken: string | null = null;
    if (body.authToken !== undefined && body.authToken !== null && body.authToken !== '') {
      if (typeof body.authToken !== 'string') {
        return NextResponse.json<ApiResponse<null>>(
          {
            success: false,
            error: 'authToken must be a string',
          },
          { status: 400 },
        );
      }
      const trimmedToken = body.authToken.trim();
      if (trimmedToken) {
        encryptedToken = encrypt(trimmedToken);
      }
    }

    const created = await prisma.ntfyEndpoint.create({
      data: {
        familyId,
        accountId: accountId ?? null,
        caretakerId: caretakerId ?? null,
        label: rawLabel,
        serverUrl: serverUrlResult.url,
        topic: topicResult.topic,
        authToken: encryptedToken,
        enabled: body.enabled ?? true,
        includeImage: body.includeImage ?? true,
      },
    });

    return NextResponse.json<ApiResponse<PublicNtfyEndpoint>>(
      {
        success: true,
        data: toPublicNtfyEndpoint(created),
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error('Error creating ntfy endpoint:', error);
    return NextResponse.json<ApiResponse<null>>(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to create ntfy endpoint',
      },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
export const POST = withAuthContext(handlePost);
