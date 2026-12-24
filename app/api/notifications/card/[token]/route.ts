import { NextRequest, NextResponse } from 'next/server';
import {
  verifyActionToken,
  type CardTokenPayload,
} from '@/src/lib/notifications/actionToken';
import { renderProgressCardPng } from '@/src/lib/notifications/progressCard';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token: rawToken } = await params;
  // Support optional `.png` extension so iOS ntfy / UNNotificationAttachment
  // recognizes the attachment MIME type cleanly from the URL.
  const token = rawToken.endsWith('.png') ? rawToken.slice(0, -4) : rawToken;
  const payload = verifyActionToken<CardTokenPayload>(token, 'card');

  if (!payload) {
    return NextResponse.json(
      { success: false, error: 'Invalid or expired card token' },
      { status: 401 },
    );
  }

  const buf = await renderProgressCardPng({
    label: payload.label,
    kind: payload.kind,
    elapsedMinutes: payload.elapsedMinutes,
    targetMinutes: payload.targetMinutes,
    progress: payload.progress,
    state: payload.state,
    subtitle: payload.subtitle,
  });

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(buf.length),
      'Content-Disposition': 'inline; filename="reminder.png"',
      'Cache-Control': 'public, max-age=3600, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
