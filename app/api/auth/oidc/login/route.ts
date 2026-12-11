import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';
import { getJwtSecret } from '../../../utils/auth';
import {
  generatePkceChallenge,
  getOidcConfig,
  getOidcDiscovery,
  getPublicBaseUrl,
  sanitizeRedirectPath,
} from '../../../utils/oidc';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cfg = getOidcConfig();
  if (!cfg.enabled) {
    return NextResponse.json(
      { success: false, error: 'OIDC authentication is not configured' },
      { status: 404 }
    );
  }

  try {
    const discovery = await getOidcDiscovery(cfg.issuerUrl);
    const baseUrl = getPublicBaseUrl(req);
    const redirectUri = `${baseUrl}/api/auth/oidc/callback`;

    const familySlug = req.nextUrl.searchParams.get('familySlug')?.trim() || null;
    const redirectTo = sanitizeRedirectPath(
      req.nextUrl.searchParams.get('redirectTo'),
      familySlug ? `/${familySlug}/log-entry` : '/'
    );

    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = generatePkceChallenge(codeVerifier);

    const txToken = jwt.sign(
      {
        state,
        nonce,
        codeVerifier,
        familySlug,
        redirectTo,
      },
      getJwtSecret(),
      { expiresIn: '10m' }
    );

    const authUrl = new URL(discovery.authorization_endpoint);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', cfg.clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('scope', cfg.scopes);
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('nonce', nonce);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');

    const response = NextResponse.redirect(authUrl.toString());
    response.cookies.set('oidc_tx', txToken, {
      httpOnly: true,
      secure: process.env.COOKIE_SECURE === 'true',
      sameSite: 'lax',
      maxAge: 600,
      path: '/',
    });
    return response;
  } catch (error) {
    console.error('OIDC login initiation error:', error);
    return NextResponse.redirect(
      new URL('/login?oidcError=Failed+to+start+SSO+login', getPublicBaseUrl(req))
    );
  }
}
