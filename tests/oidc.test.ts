import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generatePkceChallenge,
  getOidcConfig,
  getPublicBaseUrl,
  sanitizeRedirectPath,
  verifyIdToken,
} from '@/app/api/utils/oidc';

describe('OIDC utilities', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('auto-enables OIDC when issuer, clientId, and clientSecret are configured', () => {
    process.env.OIDC_ISSUER_URL = 'https://auth.example.com/';
    process.env.OIDC_CLIENT_ID = 'sprout-track';
    process.env.OIDC_CLIENT_SECRET = 'secret-123';
    delete process.env.OIDC_ENABLED;

    const cfg = getOidcConfig();
    expect(cfg.enabled).toBe(true);
    expect(cfg.issuerUrl).toBe('https://auth.example.com');
    expect(cfg.displayName).toBe('Pocket ID');
    expect(cfg.autoProvision).toBe(true);
    expect(cfg.defaultRole).toBe('USER');
  });

  it('respects explicit OIDC_ENABLED=false even when credentials exist', () => {
    process.env.OIDC_ISSUER_URL = 'https://auth.example.com';
    process.env.OIDC_CLIENT_ID = 'sprout-track';
    process.env.OIDC_CLIENT_SECRET = 'secret-123';
    process.env.OIDC_ENABLED = 'false';

    expect(getOidcConfig().enabled).toBe(false);
  });

  it('computes RFC 7636 S256 PKCE code challenge', () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
    expect(generatePkceChallenge(verifier)).toBe(expected);
  });

  it('sanitizes redirect paths to prevent open redirects', () => {
    expect(sanitizeRedirectPath('/my-family/log-entry')).toBe('/my-family/log-entry');
    expect(sanitizeRedirectPath('https://evil.example/phish', '/fallback')).toBe('/fallback');
    expect(sanitizeRedirectPath('//evil.example/phish', '/fallback')).toBe('/fallback');
    expect(sanitizeRedirectPath('/\\evil', '/fallback')).toBe('/fallback');
    expect(sanitizeRedirectPath(null, '/fallback')).toBe('/fallback');
  });

  it('resolves public base URL from forwarded headers or OIDC_BASE_URL', () => {
    const req = new NextRequest('http://localhost:3000/api/auth/oidc/login', {
      headers: {
        'x-forwarded-host': 'baby.spoileraiostream.duckdns.org',
        'x-forwarded-proto': 'https',
      },
    });
    expect(getPublicBaseUrl(req)).toBe('https://baby.spoileraiostream.duckdns.org');

    process.env.OIDC_BASE_URL = 'https://custom.example.com/';
    expect(getPublicBaseUrl(req)).toBe('https://custom.example.com');
  });

  it('verifies a signed RS256 ID token against JWKS', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    const jwk = publicKey.export({ format: 'jwk' }) as JsonWebKey & { kid?: string };
    jwk.kid = 'test-key-1';

    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key-1' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        sub: 'user-123',
        email: 'parent@example.com',
        name: 'Parent One',
        iss: 'https://auth.example.com',
        aud: 'sprout-track',
        nonce: 'nonce-abc',
        exp: Math.floor(Date.now() / 1000) + 300,
      })
    ).toString('base64url');

    const signature = crypto
      .sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey)
      .toString('base64url');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ keys: [jwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const claims = await verifyIdToken(
      `${header}.${payload}.${signature}`,
      'https://auth.example.com',
      'sprout-track',
      'nonce-abc',
      'https://auth.example.com/.well-known/jwks.json'
    );

    expect(claims.sub).toBe('user-123');
    expect(claims.email).toBe('parent@example.com');
  });
});
