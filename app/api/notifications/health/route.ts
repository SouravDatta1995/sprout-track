import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../db';
import { ApiResponse } from '../../types';
import { withAuthContext, type AuthResult } from '../../utils/auth';
import {
  getNotificationHealth,
  type NotificationHealthStatus,
} from '@/src/lib/notifications/config';

/**
 * GET /api/notifications/health
 * Returns channel & cron health diagnostics for authenticated users.
 * Non-sysadmin callers receive caller-scoped ntfyEndpointCount and no raw lastCronError.
 */
async function handleGet(_req: NextRequest, authContext: AuthResult) {
  try {
    const health = await getNotificationHealth();

    if (!authContext.isSysAdmin) {
      let ntfyEndpointCount = 0;
      if (authContext.familyId && (authContext.accountId || authContext.caretakerId)) {
        const ownerOr: Array<{ accountId: string } | { caretakerId: string }> = [];
        if (authContext.accountId) ownerOr.push({ accountId: authContext.accountId });
        if (authContext.caretakerId) ownerOr.push({ caretakerId: authContext.caretakerId });

        ntfyEndpointCount = await prisma.ntfyEndpoint.count({
          where: {
            familyId: authContext.familyId,
            enabled: true,
            OR: ownerOr,
          },
        });
      }

      return NextResponse.json<ApiResponse<NotificationHealthStatus>>({
        success: true,
        data: {
          ...health,
          ntfyEndpointCount,
          lastCronError: null,
          hasCronError: Boolean(health.lastCronError),
        },
      });
    }

    return NextResponse.json<ApiResponse<NotificationHealthStatus>>({
      success: true,
      data: health,
    });
  } catch (error: unknown) {
    console.error('Error fetching notification health:', error);
    return NextResponse.json<ApiResponse<null>>(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch notification health',
      },
      { status: 500 },
    );
  }
}

export const GET = withAuthContext(handleGet);
