import type { PlayType } from '@prisma/client';
import type { ChimeSound } from '@/app/api/types';

export const ALLOWED_PLAY_TYPES: readonly PlayType[] = [
  'TUMMY_TIME',
  'INDOOR_PLAY',
  'OUTDOOR_PLAY',
  'WALK',
  'CUSTOM',
];

export const ALLOWED_CHIME_SOUNDS: readonly ChimeSound[] = [
  'chime',
  'bell',
  'softBeep',
  'doubleChime',
  'none',
];

export const MAX_CUSTOM_ACTIVITY_NAME_LENGTH = 80;
export const MAX_CUSTOM_DURATION_MINUTES = 24 * 60;
export const MIN_CHIME_INTERVAL_SECONDS = 10;
export const MAX_CHIME_INTERVAL_SECONDS = 3600;

/**
 * Normalize a custom activity label (collapse internal whitespace, trim, cap length).
 * Returns `null` when empty.
 */
export function normalizeCustomActivityName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length > MAX_CUSTOM_ACTIVITY_NAME_LENGTH) {
    return null;
  }
  return normalized;
}

/**
 * Parse an optional countdown duration in minutes (`1..1440`), or `null` when unset/cleared.
 * Returns `undefined` when invalid (e.g. negative, non-numeric, or > 24h).
 */
export function normalizeCountdownMinutes(raw: unknown): number | null | undefined {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return undefined;
  const rounded = Math.round(num);
  if (rounded < 1 || rounded > MAX_CUSTOM_DURATION_MINUTES) return undefined;
  return rounded;
}

/**
 * Parse an optional chime interval in seconds (`10..3600`), or `null` when unset/cleared.
 * Returns `undefined` when invalid.
 */
export function normalizeChimeIntervalSeconds(raw: unknown): number | null | undefined {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return undefined;
  const rounded = Math.round(num);
  if (rounded < MIN_CHIME_INTERVAL_SECONDS || rounded > MAX_CHIME_INTERVAL_SECONDS) {
    return undefined;
  }
  return rounded;
}

/**
 * Parse an optional chime sound preset name, or `null` when unset/cleared.
 * Returns `undefined` when invalid.
 */
export function normalizeChimeSound(raw: unknown): ChimeSound | null | undefined {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') return undefined;
  return ALLOWED_CHIME_SOUNDS.includes(raw as ChimeSound) ? (raw as ChimeSound) : undefined;
}

export function isValidPlayType(raw: unknown): raw is PlayType {
  return typeof raw === 'string' && ALLOWED_PLAY_TYPES.includes(raw as PlayType);
}

/**
 * Format a PlayLog display title so `CUSTOM` logs show their custom activity name
 * instead of the raw `"CUSTOM"` enum value.
 */
export function formatPlayActivityTitle(
  type: string,
  activities: string | null | undefined,
  t: (key: string) => string,
): string {
  switch (type) {
    case 'TUMMY_TIME':
      return t('Tummy Time');
    case 'INDOOR_PLAY':
      return t('Indoor Play');
    case 'OUTDOOR_PLAY':
      return t('Outdoor Play');
    case 'WALK':
      return t('Walk');
    case 'CUSTOM': {
      const customName = typeof activities === 'string' ? activities.trim() : '';
      return customName || t('Custom');
    }
    default:
      return type;
  }
}
