import { isFoodLogActivity } from '@/src/utils/foodLogUtils';
import type { FilterType } from './types';

export type TimelineFilterKey = Exclude<FilterType, null>;

export type DiaperFilterMode = 'all' | 'split';

export const PLAY_ACTIVITY_TYPES = [
  'TUMMY_TIME',
  'INDOOR_PLAY',
  'OUTDOOR_PLAY',
  'WALK',
  'CUSTOM',
] as const;

export function isPlayActivity(activity: unknown): boolean {
  if (!activity || typeof activity !== 'object') return false;
  const a = activity as Record<string, unknown>;
  return (
    'activities' in a &&
    'type' in a &&
    typeof a.type === 'string' &&
    (PLAY_ACTIVITY_TYPES as readonly string[]).includes(a.type)
  );
}

export function isBreastMilkAdjustmentActivity(activity: unknown): boolean {
  if (!activity || typeof activity !== 'object') return false;
  const a = activity as Record<string, unknown>;
  return 'reason' in a && 'amount' in a && !('type' in a) && !('leftAmount' in a);
}

export function toggleFilterSelection<T extends string>(
  current: readonly T[],
  key: T
): T[] {
  return current.includes(key)
    ? current.filter((item) => item !== key)
    : [...current, key];
}

export function matchesSingleFilter(
  activity: unknown,
  filter: TimelineFilterKey,
  options: { diaperMode?: DiaperFilterMode } = {}
): boolean {
  if (!activity || typeof activity !== 'object') return false;
  const a = activity as Record<string, unknown>;
  const diaperMode = options.diaperMode ?? 'all';

  switch (filter) {
    case 'sleep':
      // Pump and play logs also carry duration/startTime, so exclude them explicitly
      return (
        'duration' in a &&
        !('leftAmount' in a || 'rightAmount' in a) &&
        !isPlayActivity(a)
      );
    case 'feed':
      // Bottle/breast feeds only — exclude breast-milk adjustments (no `type`),
      // food logs, and any unconverted SOLIDS rows
      return (
        'amount' in a &&
        'type' in a &&
        !isFoodLogActivity(a) &&
        a.type !== 'SOLIDS'
      );
    case 'diaper':
      if (!('condition' in a)) return false;
      if (diaperMode === 'split') {
        return a.type === 'WET' || a.type === 'BOTH';
      }
      return true;
    case 'poop':
      return 'condition' in a && (a.type === 'DIRTY' || a.type === 'BOTH');
    case 'medicine':
      return 'doseAmount' in a && 'medicineId' in a;
    case 'note':
      return 'content' in a;
    case 'bath':
      return 'soapUsed' in a;
    case 'pump':
      return 'leftAmount' in a || 'rightAmount' in a;
    case 'breast-milk-adjustment':
      return isBreastMilkAdjustmentActivity(a);
    case 'milestone':
      return 'title' in a && 'category' in a;
    case 'measurement':
      return 'value' in a && 'unit' in a;
    case 'play':
      return isPlayActivity(a);
    case 'vaccine':
      return 'vaccineName' in a;
    case 'food':
      return isFoodLogActivity(a);
    case 'photo':
      return (
        'photoLogId' in a ||
        (Array.isArray(a.photos) && a.photos.length > 0)
      );
  }
}

export function matchesAnyFilter(
  activity: unknown,
  filters: readonly TimelineFilterKey[],
  options: { diaperMode?: DiaperFilterMode } = {}
): boolean {
  if (filters.length === 0) return true;
  return filters.some((filter) => matchesSingleFilter(activity, filter, options));
}

export function parseFilterParam(param: string | null | undefined): string[] {
  if (!param) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of param.split(',')) {
    const normalized = part.trim().toLowerCase();
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}
