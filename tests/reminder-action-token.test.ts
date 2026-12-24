import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  signActionToken,
  verifyActionToken,
  type CardTokenPayload,
  type SnoozeTokenPayload,
} from '@/src/lib/notifications/actionToken';

describe('actionToken', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.NOTIFICATION_ACTION_SECRET = 'test-action-secret-32-bytes-minimum!!';
    delete process.env.ENC_HASH;
    delete process.env.ENCRYPTION_KEY;
    delete process.env.JWT_SECRET;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.useRealTimers();
  });

  it('round-trips sign and verify for a card token', () => {
    const token = signActionToken({
      action: 'card',
      label: 'Feed',
      kind: 'feed',
      elapsedMinutes: 150,
      targetMinutes: 180,
      progress: 150 / 180,
      state: 'approaching',
      subtitle: '2h 30m since last feed',
    });

    const verified = verifyActionToken<CardTokenPayload>(token, 'card');
    expect(verified).not.toBeNull();
    expect(verified?.action).toBe('card');
    expect(verified?.label).toBe('Feed');
    expect(verified?.kind).toBe('feed');
    expect(verified?.elapsedMinutes).toBe(150);
    expect(verified?.targetMinutes).toBe(180);
    expect(verified?.state).toBe('approaching');
    expect(verified?.subtitle).toBe('2h 30m since last feed');
    expect(typeof verified?.exp).toBe('number');
  });

  it('round-trips sign and verify for a snooze token', () => {
    const token = signActionToken({
      action: 'snooze',
      familyId: 'fam-1',
      babyId: 'baby-1',
      targetKey: 'medicine:med-1',
      ownerKey: 'account:acct-1',
      accountId: 'acct-1',
      caretakerId: null,
      minutes: 30,
    });

    const verified = verifyActionToken<SnoozeTokenPayload>(token, 'snooze');
    expect(verified).not.toBeNull();
    expect(verified?.action).toBe('snooze');
    expect(verified?.familyId).toBe('fam-1');
    expect(verified?.babyId).toBe('baby-1');
    expect(verified?.targetKey).toBe('medicine:med-1');
    expect(verified?.ownerKey).toBe('account:acct-1');
    expect(verified?.accountId).toBe('acct-1');
    expect(verified?.caretakerId).toBeNull();
    expect(verified?.minutes).toBe(30);
    expect(typeof verified?.exp).toBe('number');
  });

  it('returns null when signature is tampered with', () => {
    const token = signActionToken({
      action: 'card',
      label: 'Diaper',
      kind: 'diaper',
      elapsedMinutes: 60,
      targetMinutes: 120,
      progress: 0.5,
      state: 'ok',
      subtitle: '1h ago',
    });

    const [payload, sig] = token.split('.');
    const tamperedSig = `${sig.slice(0, -1)}${sig.endsWith('a') ? 'b' : 'a'}`;
    expect(verifyActionToken(`${payload}.${tamperedSig}`, 'card')).toBeNull();
    expect(verifyActionToken('malformed-token', 'card')).toBeNull();
    expect(verifyActionToken(`${payload}.${sig}.extra`, 'card')).toBeNull();
  });

  it('returns null when payload is tampered with', () => {
    const token = signActionToken({
      action: 'snooze',
      familyId: 'fam-1',
      babyId: 'baby-1',
      targetKey: 'feed',
      ownerKey: 'caretaker:care-1',
      minutes: 15,
    });

    const [payload, sig] = token.split('.');
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    decoded.minutes = 120;
    const tamperedPayload = Buffer.from(JSON.stringify(decoded)).toString('base64url');
    expect(verifyActionToken(`${tamperedPayload}.${sig}`, 'snooze')).toBeNull();
  });

  it('returns null when token is expired', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T00:00:00.000Z'));

    const token = signActionToken(
      {
        action: 'snooze',
        familyId: 'fam-1',
        babyId: 'baby-1',
        targetKey: 'feed',
        ownerKey: 'account:acct-1',
        minutes: 15,
      },
      60,
    );

    expect(verifyActionToken<SnoozeTokenPayload>(token, 'snooze')).not.toBeNull();

    vi.advanceTimersByTime(61_000);
    expect(verifyActionToken<SnoozeTokenPayload>(token, 'snooze')).toBeNull();
  });

  it('returns null when expectedAction does not match token action', () => {
    const cardToken = signActionToken({
      action: 'card',
      label: 'Pump',
      kind: 'pump',
      elapsedMinutes: 90,
      targetMinutes: 180,
      progress: 0.5,
      state: 'ok',
      subtitle: '1h 30m ago',
    });

    expect(verifyActionToken<SnoozeTokenPayload>(cardToken, 'snooze')).toBeNull();
  });

  it('falls back to ENC_HASH before ENCRYPTION_KEY and JWT_SECRET when NOTIFICATION_ACTION_SECRET is unset', () => {
    delete process.env.NOTIFICATION_ACTION_SECRET;
    process.env.ENC_HASH = 'fallback-enc-hash';

    const token = signActionToken({
      action: 'card',
      label: 'Diaper',
      kind: 'diaper',
      elapsedMinutes: 60,
      targetMinutes: 120,
      progress: 0.5,
      state: 'ok',
      subtitle: '1h ago',
    });

    expect(verifyActionToken<CardTokenPayload>(token, 'card')?.label).toBe('Diaper');

    // Setting ENCRYPTION_KEY/JWT_SECRET does not override ENC_HASH.
    process.env.ENCRYPTION_KEY = 'other-encryption-key';
    process.env.JWT_SECRET = 'other-jwt-secret';
    expect(verifyActionToken<CardTokenPayload>(token, 'card')?.label).toBe('Diaper');
  });

  it('falls back to ENCRYPTION_KEY and JWT_SECRET when NOTIFICATION_ACTION_SECRET and ENC_HASH are unset', () => {
    delete process.env.NOTIFICATION_ACTION_SECRET;
    delete process.env.ENC_HASH;
    process.env.JWT_SECRET = 'fallback-jwt-secret';

    const token = signActionToken({
      action: 'card',
      label: 'Feed',
      kind: 'feed',
      elapsedMinutes: 30,
      targetMinutes: 180,
      progress: 30 / 180,
      state: 'ok',
      subtitle: '30m ago',
    });

    expect(verifyActionToken<CardTokenPayload>(token, 'card')?.label).toBe('Feed');
  });
});
