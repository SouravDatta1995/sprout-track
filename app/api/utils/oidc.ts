import crypto from 'crypto';
import { NextRequest } from 'next/server';

export interface OidcRuntimeConfig {
  enabled: boolean;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  displayName: string;
  scopes: string;
  autoProvision: boolean;
  defaultRole: 'ADMIN' | 'USER';
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

export interface OidcClaims {
  sub: string;
  email?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  preferred_username?: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  nonce?: string;
}

const DISCOVERY_CACHE_TTL_MS = 5 * 60 * 1000;
let discoveryCache: { issuerUrl: string; doc: OidcDiscoveryDocument; expiresAt: number } | null = null;

/**
 * Reads OIDC configuration from environment variables.
 * Enabled automatically when issuer, client ID, and client secret are set unless OIDC_ENABLED=false.
 */
export function getOidcConfig(): OidcRuntimeConfig {
  const issuerUrl = (process.env.OIDC_ISSUER_URL || '').trim().replace(/\/+$/, '');
  const clientId = (process.env.OIDC_CLIENT_ID || '').trim();
  const clientSecret = (process.env.OIDC_CLIENT_SECRET || '').trim();
  const explicitEnabled = (process.env.OIDC_ENABLED || '').trim().toLowerCase();

  const hasCredentials = Boolean(issuerUrl && clientId && clientSecret);
  const enabled =
    explicitEnabled === 'false'
      ? false
      : explicitEnabled === 'true'
        ? hasCredentials
        : hasCredentials;

  const defaultRoleRaw = (process.env.OIDC_DEFAULT_ROLE || 'USER').trim().toUpperCase();

  return {
    enabled,
    issuerUrl,
    clientId,
    clientSecret,
    displayName: (process.env.OIDC_DISPLAY_NAME || 'Pocket ID').trim() || 'Pocket ID',
    scopes: (process.env.OIDC_SCOPES || 'openid profile email').trim() || 'openid profile email',
    autoProvision: (process.env.OIDC_AUTO_PROVISION || 'true').trim().toLowerCase() !== 'false',
    defaultRole: defaultRoleRaw === 'ADMIN' ? 'ADMIN' : 'USER',
  };
}

/**
 * Resolves the external base URL of this application from OIDC_BASE_URL or forwarded request headers.
 */
export function getPublicBaseUrl(req: NextRequest): string {
  const configured = (process.env.OIDC_BASE_URL || process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }

  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.get('host')?.split(',')[0]?.trim();
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (host) {
    const proto = forwardedProto || (req.nextUrl.protocol === 'https:' ? 'https' : 'http');
    return `${proto}://${host}`;
  }

  return req.nextUrl.origin;
}

/**
 * Ensures post-login redirects stay on-origin as relative paths.
 */
export function sanitizeRedirectPath(raw: string | null | undefined, fallback = '/'): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}

export function generatePkceChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export async function getOidcDiscovery(issuerUrl: string): Promise<OidcDiscoveryDocument> {
  const normalized = issuerUrl.replace(/\/+$/, '');
  if (discoveryCache && discoveryCache.issuerUrl === normalized && discoveryCache.expiresAt > Date.now()) {
    return discoveryCache.doc;
  }

  const res = await fetch(`${normalized}/.well-known/openid-configuration`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`OIDC discovery failed with status ${res.status}`);
  }

  const doc = (await res.json()) as OidcDiscoveryDocument;
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new Error('OIDC discovery document missing required endpoints');
  }

  discoveryCache = {
    issuerUrl: normalized,
    doc,
    expiresAt: Date.now() + DISCOVERY_CACHE_TTL_MS,
  };
  return doc;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const raw = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(raw) as T;
}

interface JwkKey extends JsonWebKey {
  kid?: string;
  use?: string;
  alg?: string;
}

function mapJwtAlgToNodeDigest(alg: string): { digest: string | null; dsaEncoding?: 'ieee-p1363' } {
  switch (alg) {
    case 'RS256':
      return { digest: 'RSA-SHA256' };
    case 'RS384':
      return { digest: 'RSA-SHA384' };
    case 'RS512':
      return { digest: 'RSA-SHA512' };
    case 'ES256':
      return { digest: 'sha256', dsaEncoding: 'ieee-p1363' };
    case 'ES384':
      return { digest: 'sha384', dsaEncoding: 'ieee-p1363' };
    case 'ES512':
      return { digest: 'sha512', dsaEncoding: 'ieee-p1363' };
    case 'EdDSA':
      return { digest: null };
    default:
      throw new Error(`Unsupported ID token signing algorithm: ${alg}`);
  }
}

export async function verifyIdToken(
  idToken: string,
  expectedIssuer: string,
  expectedClientId: string,
  expectedNonce: string,
  jwksUri: string
): Promise<OidcClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed ID token');
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson<{ alg: string; kid?: string }>(headerSeg);
  const claims = decodeBase64UrlJson<OidcClaims>(payloadSeg);

  const jwksRes = await fetch(jwksUri, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!jwksRes.ok) {
    throw new Error(`Failed to fetch OIDC JWKS (${jwksRes.status})`);
  }
  const jwksData = (await jwksRes.json()) as { keys?: JwkKey[] };
  const keys = jwksData.keys || [];

  const candidateKeys = header.kid
    ? keys.filter((k) => k.kid === header.kid)
    : keys.filter((k) => !k.use || k.use === 'sig');

  if (candidateKeys.length === 0) {
    throw new Error('No matching JWKS key found for ID token');
  }

  const signingInput = Buffer.from(`${headerSeg}.${payloadSeg}`, 'utf8');
  const signature = Buffer.from(sigSeg, 'base64url');
  const { digest, dsaEncoding } = mapJwtAlgToNodeDigest(header.alg);

  let signatureValid = false;
  for (const jwk of candidateKeys) {
    try {
      const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
      const ok = crypto.verify(
        digest,
        signingInput,
        dsaEncoding ? { key: publicKey, dsaEncoding } : publicKey,
        signature
      );
      if (ok) {
        signatureValid = true;
        break;
      }
    } catch {
      // Try next candidate key if multiple keys share attributes
    }
  }

  if (!signatureValid) {
    throw new Error('Invalid ID token signature');
  }

  const normalizedExpectedIss = expectedIssuer.replace(/\/+$/, '');
  const normalizedActualIss = (claims.iss || '').replace(/\/+$/, '');
  if (normalizedActualIss !== normalizedExpectedIss) {
    throw new Error('ID token issuer mismatch');
  }

  const audiences = Array.isArray(claims.aud) ? claims.aud : claims.aud ? [claims.aud] : [];
  if (!audiences.includes(expectedClientId)) {
    throw new Error('ID token audience mismatch');
  }

  if (!claims.exp || claims.exp * 1000 < Date.now() - 30_000) {
    throw new Error('ID token expired');
  }

  if (!claims.nonce || claims.nonce !== expectedNonce) {
    throw new Error('ID token nonce mismatch');
  }

  if (!claims.sub) {
    throw new Error('ID token missing subject');
  }

  return claims;
}

export async function fetchUserInfo(
  userInfoEndpoint: string,
  accessToken: string
): Promise<Partial<OidcClaims>> {
  const res = await fetch(userInfoEndpoint, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    return {};
  }
  return (await res.json()) as Partial<OidcClaims>;
}
