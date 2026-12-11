import { NextResponse } from 'next/server';
import { getOidcConfig } from '../../../utils/oidc';

export const dynamic = 'force-dynamic';

export async function GET() {
  const cfg = getOidcConfig();
  return NextResponse.json({
    success: true,
    data: {
      enabled: cfg.enabled,
      displayName: cfg.displayName,
    },
  });
}
