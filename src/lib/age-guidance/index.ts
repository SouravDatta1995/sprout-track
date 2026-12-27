import { AGE_GUIDANCE_BRACKETS } from './brackets';
import type { AgeGuidanceBracket } from './types';

export { AGE_GUIDANCE_BRACKETS };
export type { AgeGuidanceBracket };

const MS_PER_DAY = 86_400_000;

export function computeBabyAgeDays(
  birthDate: Date | string,
  now: Date = new Date(),
  adjustedBirthDate?: Date | string | null
): number {
  const source = adjustedBirthDate ?? birthDate;
  const parsed = source instanceof Date ? source : new Date(source);
  if (Number.isNaN(parsed.getTime()) || Number.isNaN(now.getTime())) {
    return 0;
  }
  const utcBirth = Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
  const utcNow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diffDays = Math.floor((utcNow - utcBirth) / MS_PER_DAY);
  return Math.max(0, diffDays);
}

export function getAgeGuidance(
  birthDate: Date | string,
  now: Date = new Date(),
  adjustedBirthDate?: Date | string | null
): { ageDays: number; bracket: AgeGuidanceBracket } {
  const ageDays = computeBabyAgeDays(birthDate, now, adjustedBirthDate);
  const bracket =
    AGE_GUIDANCE_BRACKETS.find(
      (b) => ageDays >= b.minDays && (b.maxDays === null || ageDays < b.maxDays)
    ) ?? AGE_GUIDANCE_BRACKETS[0];
  return { ageDays, bracket };
}

export function formatMinutesAsWarningTime(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatMinutesRange(minMinutes: number, maxMinutes: number): string {
  const fmt = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  };
  return `${fmt(minMinutes)}–${fmt(maxMinutes)}`;
}
