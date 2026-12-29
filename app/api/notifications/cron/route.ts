import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { ApiResponse } from '../../types';
import { checkTimerExpirations } from '../../../../src/lib/notifications/timerCheck';
import { runCleanup } from '../../../../src/lib/notifications/cleanup';
import { isAnyReminderChannelEnabled } from '../../../../src/lib/notifications/config';
import {
  finalizeClosedWeeksForAllFamilies,
  sendPendingWeeklyDigests,
} from '../../../../src/lib/gamification/finalizeAndDigest';

/**
 * POST handler for cron-triggered notification checks
 * Protected by NOTIFICATION_CRON_SECRET header (stays in env var)
 * This endpoint will be called by system cron to check for timer expirations
 */
export async function POST(req: NextRequest) {
  try {
    // Verify secret header first so week finalization runs even if Web Push/ntfy are off
    const authHeader = req.headers.get('Authorization');
    const expectedSecret = process.env.NOTIFICATION_CRON_SECRET;

    if (!expectedSecret) {
      console.error('NOTIFICATION_CRON_SECRET is not configured');
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Cron secret not configured',
        },
        { status: 500 }
      );
    }

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Unauthorized: Missing or invalid Authorization header',
        },
        { status: 401 }
      );
    }

    const providedSecret = authHeader.substring(7); // Remove 'Bearer ' prefix

    // Use timing-safe comparison to prevent timing attacks
    const expectedBuffer = Buffer.from(expectedSecret, 'utf8');
    const providedBuffer = Buffer.from(providedSecret, 'utf8');
    const isValidSecret =
      expectedBuffer.length === providedBuffer.length &&
      crypto.timingSafeEqual(expectedBuffer, providedBuffer);

    if (!isValidSecret) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Unauthorized: Invalid secret',
        },
        { status: 401 }
      );
    }

    let weeksFinalized = 0;
    try {
      weeksFinalized = await finalizeClosedWeeksForAllFamilies();
    } catch (error) {
      console.error('Error finalizing gamification weeks:', error);
    }

    let digestsSent = 0;
    try {
      digestsSent = await sendPendingWeeklyDigests();
    } catch (error) {
      console.error('Error sending weekly care digests:', error);
    }

    // Check if any reminder channel (Web Push or ntfy) is enabled
    if (!(await isAnyReminderChannelEnabled())) {
      return NextResponse.json<ApiResponse<null>>(
        {
          success: false,
          error: 'Notification reminder channels are disabled',
        },
        { status: 503 }
      );
    }

    // Run timer check to detect expired timers and send notifications
    let notificationsSent = 0;
    try {
      notificationsSent = await checkTimerExpirations();
    } catch (error) {
      console.error('Error in timer check:', error);
      // Continue with cleanup even if timer check fails
    }

    // Run cleanup to remove failed subscriptions and old logs
    let subscriptionsCleaned = 0;
    let logsCleaned = 0;
    try {
      const cleanupResult = await runCleanup();
      subscriptionsCleaned = cleanupResult.subscriptionsCleaned;
      logsCleaned = cleanupResult.logsCleaned;
    } catch (error) {
      console.error('Error in cleanup:', error);
      // Don't fail the entire request if cleanup fails
    }

    const result = {
      notificationsSent,
      subscriptionsCleaned,
      logsCleaned,
      weeksFinalized,
      digestsSent,
    };

    return NextResponse.json<ApiResponse<typeof result>>({
      success: true,
      data: result,
    });
  } catch (error: any) {
    console.error('Error in notification cron endpoint:', error);
    return NextResponse.json<ApiResponse<null>>(
      {
        success: false,
        error: error.message || 'Failed to process cron request',
      },
      { status: 500 }
    );
  }
}
