import { NextRequest, NextResponse } from 'next/server';
import { ApiResponse } from '../../types';
import { withAuthContext } from '../../utils/auth';
import {
  getNotificationHealth,
  type NotificationHealthStatus,
} from '@/src/lib/notifications/config';

/**
 * GET /api/notifications/health
 * Returns channel & cron health diagnostics for authenticated users.
 */
async function handleGet(_req: NextRequest) {
  try {
    const health = await getNotificationHealth();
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
