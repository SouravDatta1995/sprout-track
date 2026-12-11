import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../db';
import {
  ACCESS_TOKEN_LIFE,
  createRefreshToken,
  getJwtSecret,
  setRefreshTokenCookie,
} from '../../../utils/auth';
import { encrypt } from '../../../utils/encryption';
import { logApiCall, getClientInfo } from '../../../utils/api-logger';
import {
  fetchUserInfo,
  getOidcConfig,
  getOidcDiscovery,
  getPublicBaseUrl,
  sanitizeRedirectPath,
  verifyIdToken,
} from '../../../utils/oidc';

export const dynamic = 'force-dynamic';

interface OidcTxPayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  familySlug: string | null;
  redirectTo: string;
}

function errorRedirect(baseUrl: string, familySlug: string | null, message: string): NextResponse {
  const target = familySlug ? `/${encodeURIComponent(familySlug)}` : '/family-select';
  const url = new URL(target, baseUrl);
  url.searchParams.set('oidcError', message);
  const res = NextResponse.redirect(url.toString());
  res.cookies.set('oidc_tx', '', { path: '/', maxAge: 0 });
  return res;
}

async function allocateCaretakerLoginId(familyId: string): Promise<string> {
  const existing = await prisma.caretaker.findMany({
    where: { familyId, deletedAt: null },
    select: { loginId: true },
  });
  const used = new Set(existing.map((c) => c.loginId));
  for (let i = 1; i <= 99; i++) {
    const candidate = i.toString().padStart(2, '0');
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return crypto.randomInt(100, 999).toString();
}

export async function GET(req: NextRequest) {
  const startTime = Date.now();
  const { ip, userAgent } = getClientInfo(req);
  const baseUrl = getPublicBaseUrl(req);
  const cfg = getOidcConfig();

  if (!cfg.enabled) {
    return errorRedirect(baseUrl, null, 'OIDC authentication is not enabled');
  }

  const txCookie = req.cookies.get('oidc_tx')?.value;
  if (!txCookie) {
    return errorRedirect(baseUrl, null, 'SSO session expired. Please try again.');
  }

  let tx: OidcTxPayload;
  try {
    tx = jwt.verify(txCookie, getJwtSecret()) as OidcTxPayload;
  } catch {
    return errorRedirect(baseUrl, null, 'Invalid SSO state. Please try again.');
  }

  const oidcErr = req.nextUrl.searchParams.get('error');
  if (oidcErr) {
    const desc = req.nextUrl.searchParams.get('error_description') || oidcErr;
    return errorRedirect(baseUrl, tx.familySlug, desc);
  }

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  if (!code || !state || state !== tx.state) {
    return errorRedirect(baseUrl, tx.familySlug, 'Invalid OIDC callback parameters');
  }

  try {
    const discovery = await getOidcDiscovery(cfg.issuerUrl);
    const redirectUri = `${baseUrl}/api/auth/oidc/callback`;

    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code_verifier: tx.codeVerifier,
    });

    const tokenRes = await fetch(discovery.token_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: tokenBody.toString(),
      cache: 'no-store',
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text().catch(() => '');
      console.error('OIDC token exchange failed:', tokenRes.status, errText);
      return errorRedirect(baseUrl, tx.familySlug, 'Failed to exchange SSO authorization code');
    }

    const tokenData = (await tokenRes.json()) as {
      id_token?: string;
      access_token?: string;
    };

    if (!tokenData.id_token) {
      return errorRedirect(baseUrl, tx.familySlug, 'OIDC provider did not return an ID token');
    }

    const claims = await verifyIdToken(
      tokenData.id_token,
      discovery.issuer || cfg.issuerUrl,
      cfg.clientId,
      tx.nonce,
      discovery.jwks_uri
    );

    let email = claims.email?.trim().toLowerCase();
    let displayName =
      claims.name?.trim() ||
      [claims.given_name, claims.family_name].filter(Boolean).join(' ').trim() ||
      claims.preferred_username?.trim();

    if ((!email || !displayName) && tokenData.access_token && discovery.userinfo_endpoint) {
      const userInfo = await fetchUserInfo(discovery.userinfo_endpoint, tokenData.access_token);
      email = email || userInfo.email?.trim().toLowerCase();
      displayName =
        displayName ||
        userInfo.name?.trim() ||
        [userInfo.given_name, userInfo.family_name].filter(Boolean).join(' ').trim() ||
        userInfo.preferred_username?.trim();
    }

    const resolvedName = displayName || email?.split('@')[0] || 'Parent';

    // 1. Resolve target family
    let targetFamily = tx.familySlug
      ? await prisma.family.findUnique({ where: { slug: tx.familySlug } })
      : null;

    const matchedAccount = await prisma.account.findFirst({
      where: {
        closed: false,
        OR: [
          { provider: 'oidc', providerId: claims.sub },
          ...(email ? [{ email }] : []),
        ],
      },
      include: {
        family: true,
        caretaker: true,
      },
    });

    if (!targetFamily && matchedAccount?.family) {
      targetFamily = matchedAccount.family;
    }

    if (!targetFamily) {
      const families = await prisma.family.findMany({ take: 2 });
      if (families.length === 1) {
        targetFamily = families[0];
      } else if (families.length === 0) {
        // Fresh instance with no family yet -> provision Account and send to /setup
        if (!cfg.autoProvision || !email) {
          return errorRedirect(
            baseUrl,
            null,
            'No family exists yet. Please complete initial setup first.'
          );
        }

        const account =
          matchedAccount ||
          (await prisma.account.create({
            data: {
              email,
              password: `oidc:${crypto.randomBytes(32).toString('hex')}`,
              firstName: claims.given_name?.trim() || resolvedName,
              lastName: claims.family_name?.trim() || null,
              verified: true,
              provider: 'oidc',
              providerId: claims.sub,
            },
          }));

        const refreshToken = createRefreshToken({
          userId: account.id,
          authType: 'ACCOUNT',
          familyId: null,
          accountId: account.id,
        });

        const cbUrl = new URL('/auth/oidc-callback', baseUrl);
        cbUrl.searchParams.set('next', '/setup');

        const res = NextResponse.redirect(cbUrl.toString());
        res.cookies.set('oidc_tx', '', { path: '/', maxAge: 0 });
        setRefreshTokenCookie(res, refreshToken);
        return res;
      } else {
        return errorRedirect(baseUrl, null, 'Please select your family first before signing in with SSO.');
      }
    }

    // 2. Match or provision a Caretaker inside targetFamily
    const familyCaretakers = await prisma.caretaker.findMany({
      where: {
        familyId: targetFamily.id,
        deletedAt: null,
        inactive: false,
      },
      include: { account: true },
      orderBy: { createdAt: 'asc' },
    });

    let caretaker = familyCaretakers.find(
      (c) =>
        (c.account?.provider === 'oidc' && c.account?.providerId === claims.sub) ||
        (email && c.account?.email.toLowerCase() === email)
    );

    if (!caretaker) {
      const candidateNames = new Set(
        [resolvedName, claims.preferred_username?.trim(), email?.split('@')[0]]
          .filter((v): v is string => Boolean(v))
          .map((v) => v.toLowerCase())
      );
      caretaker = familyCaretakers.find(
        (c) => c.loginId !== '00' && candidateNames.has(c.name.toLowerCase())
      );
    }

    if (!caretaker) {
      if (!cfg.autoProvision) {
        return errorRedirect(
          baseUrl,
          targetFamily.slug,
          'No matching caretaker found for your SSO account.'
        );
      }

      const regularCaretakers = familyCaretakers.filter((c) => c.loginId !== '00');
      const loginId = await allocateCaretakerLoginId(targetFamily.id);
      const role = regularCaretakers.length === 0 ? 'ADMIN' : cfg.defaultRole;
      const randomPin = crypto.randomInt(100000, 999999).toString();

      caretaker = await prisma.caretaker.create({
        data: {
          loginId,
          name: resolvedName,
          type: 'parent',
          role,
          securityPin: encrypt(randomPin),
          familyId: targetFamily.id,
        },
        include: { account: true },
      });

      const settings = await prisma.settings.findFirst({ where: { familyId: targetFamily.id } });
      if (settings && !settings.authType) {
        await prisma.settings.update({
          where: { id: settings.id },
          data: { authType: 'CARETAKER' },
        });
      }
    }

    const refreshToken = createRefreshToken({
      userId: caretaker.id,
      authType: 'CARETAKER',
      familyId: targetFamily.id,
      accountId: null,
    });

    const nextPath = sanitizeRedirectPath(
      tx.redirectTo && tx.redirectTo !== '/' ? tx.redirectTo : `/${targetFamily.slug}/log-entry`,
      `/${targetFamily.slug}/log-entry`
    );

    const cbUrl = new URL('/auth/oidc-callback', baseUrl);
    cbUrl.searchParams.set('next', nextPath);

    const response = NextResponse.redirect(cbUrl.toString());
    response.cookies.set('oidc_tx', '', { path: '/', maxAge: 0 });
    response.cookies.set('caretakerId', caretaker.id, {
      httpOnly: true,
      secure: process.env.COOKIE_SECURE === 'true',
      sameSite: 'strict',
      maxAge: ACCESS_TOKEN_LIFE,
      path: '/',
    });
    setRefreshTokenCookie(response, refreshToken);

    logApiCall({
      method: req.method,
      path: '/api/auth/oidc/callback',
      status: 200,
      durationMs: Date.now() - startTime,
      ip,
      userAgent,
      caretakerId: caretaker.id,
      familyId: targetFamily.id,
      responseBody: { success: true, familySlug: targetFamily.slug },
    }).catch((err) => console.error('Failed to log OIDC API call:', err));

    return response;
  } catch (error) {
    console.error('OIDC callback error:', error);
    return errorRedirect(baseUrl, tx.familySlug, 'SSO authentication failed. Please try again.');
  }
}
