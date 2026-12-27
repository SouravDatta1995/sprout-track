import crypto from 'crypto';
import type { ReminderKind, ReminderState } from '@/src/lib/reminders/status';

export interface CardTokenPayload {
  action: 'card';
  label: string;
  kind: ReminderKind;
  elapsedMinutes: number;
  targetMinutes: number;
  progress: number;
  state: ReminderState;
  subtitle: string;
  exp: number;
}

export interface SnoozeTokenPayload {
  action: 'snooze';
  familyId: string;
  babyId: string;
  targetKey: string;
  ownerKey: string;
  accountId?: string | null;
  caretakerId?: string | null;
  minutes: number;
  exp: number;
}

export interface MarkGivenTokenPayload {
  action: 'mark_given';
  familyId: string;
  babyId: string;
  medicineId: string;
  doseAmount: number;
  unitAbbr?: string | null;
  scheduledFor?: string | null;
  ownerKey: string;
  accountId?: string | null;
  caretakerId?: string | null;
  exp: number;
}

export type ActionTokenPayload =
  | CardTokenPayload
  | SnoozeTokenPayload
  | MarkGivenTokenPayload;

const DEFAULT_TTL_SECONDS = {
  card: 86400,
  snooze: 7200,
  mark_given: 7200,
} as const;

function getActionSecret(): string | null {
  return (
    process.env.NOTIFICATION_ACTION_SECRET ||
    process.env.ENC_HASH ||
    process.env.ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    null
  );
}

export function signActionToken(
  payload:
    | Omit<CardTokenPayload, 'exp'>
    | Omit<SnoozeTokenPayload, 'exp'>
    | Omit<MarkGivenTokenPayload, 'exp'>,
  ttlSeconds?: number,
): string {
  const secret = getActionSecret();
  if (!secret) {
    throw new Error(
      'Missing action token secret: set NOTIFICATION_ACTION_SECRET, ENC_HASH, ENCRYPTION_KEY, or JWT_SECRET',
    );
  }

  const ttl =
    typeof ttlSeconds === 'number' && Number.isFinite(ttlSeconds)
      ? ttlSeconds
      : DEFAULT_TTL_SECONDS[payload.action];

  const exp = Math.floor(Date.now() / 1000) + ttl;
  const fullPayload = { ...payload, exp };

  const encodedPayload = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString(
    'base64url',
  );
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  return `${encodedPayload}.${signature}`;
}

export function verifyActionToken<T extends ActionTokenPayload>(
  token: string,
  expectedAction: T['action'],
): T | null {
  if (!token || typeof token !== 'string') {
    return null;
  }

  const secret = getActionSecret();
  if (!secret) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    );
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  const candidate = parsed as Partial<T>;
  if (candidate.action !== expectedAction) {
    return null;
  }

  if (typeof candidate.exp !== 'number' || !Number.isFinite(candidate.exp)) {
    return null;
  }

  if (Math.floor(Date.now() / 1000) >= candidate.exp) {
    return null;
  }

  return candidate as T;
}
