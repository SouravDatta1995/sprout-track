import { NextResponse } from 'next/server';
import { isAnyReminderChannelEnabled } from '../../../../src/lib/notifications/config';

/**
 * GET handler for lightweight cron pre-check
 * Returns whether any reminder channel (Web Push or ntfy) is enabled so the
 * cron shell script can skip the main cron endpoint when all channels are disabled.
 * No auth required — only returns a boolean, no sensitive data.
 */
export async function GET() {
  try {
    const enabled = await isAnyReminderChannelEnabled();
    return NextResponse.json({ enabled });
  } catch {
    // If we can't determine, report disabled so cron exits silently
    return NextResponse.json({ enabled: false });
  }
}
