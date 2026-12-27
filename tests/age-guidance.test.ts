import { describe, expect, it } from 'vitest';
import {
  AGE_GUIDANCE_BRACKETS,
  computeBabyAgeDays,
  formatMinutesAsWarningTime,
  getAgeGuidance,
} from '@/src/lib/age-guidance';

describe('age-guidance engine', () => {
  it('ships all 12 age brackets covering newborn through 24m+', () => {
    expect(AGE_GUIDANCE_BRACKETS.map((b) => b.id)).toEqual([
      '0-1m',
      '1-2m',
      '2-3m',
      '3-4m',
      '4-6m',
      '6-8m',
      '8-10m',
      '10-12m',
      '12-15m',
      '15-18m',
      '18-24m',
      '24m+',
    ]);
  });

  it('resolves exact boundary transitions cleanly', () => {
    const birth = new Date('2026-01-01T00:00:00.000Z');
    const at = (days: number) => new Date(birth.getTime() + days * 86_400_000);
    expect(getAgeGuidance(birth, at(0)).bracket.id).toBe('0-1m');
    expect(getAgeGuidance(birth, at(30)).bracket.id).toBe('1-2m');
    expect(getAgeGuidance(birth, at(60)).bracket.id).toBe('2-3m');
    expect(getAgeGuidance(birth, at(90)).bracket.id).toBe('3-4m');
    expect(getAgeGuidance(birth, at(120)).bracket.id).toBe('4-6m');
    expect(getAgeGuidance(birth, at(180)).bracket.id).toBe('6-8m');
    expect(getAgeGuidance(birth, at(365)).bracket.id).toBe('12-15m');
    expect(getAgeGuidance(birth, at(730)).bracket.id).toBe('24m+');
  });

  it('handles leap-day births, future/clock-skew birthdates, and invalid input without NaN', () => {
    const leapBirth = new Date('2024-02-29T00:00:00.000Z');
    const resBefore = getAgeGuidance(leapBirth, new Date('2025-02-28T00:00:00.000Z'));
    const resAfter = getAgeGuidance(leapBirth, new Date('2025-03-01T00:00:00.000Z'));
    expect(Number.isFinite(resBefore.ageDays)).toBe(true);
    expect(resAfter.ageDays).toBe(resBefore.ageDays + 1);
    expect(resAfter.bracket.id).toBe('12-15m');

    const future = getAgeGuidance('2027-01-01T00:00:00.000Z', new Date('2026-12-26T00:00:00.000Z'));
    expect(future.ageDays).toBe(0);
    expect(future.bracket.id).toBe('0-1m');

    const invalid = getAgeGuidance('not-a-date', new Date('2026-12-26T00:00:00.000Z'));
    expect(invalid.ageDays).toBe(0);
    expect(invalid.bracket.id).toBe('0-1m');
  });

  it('uses optional adjustedBirthDate when provided', () => {
    const now = new Date('2026-07-01T00:00:00.000Z');
    expect(computeBabyAgeDays('2026-01-01T00:00:00.000Z', now, '2026-03-01T00:00:00.000Z')).toBe(122);
    expect(getAgeGuidance('2026-01-01T00:00:00.000Z', now, '2026-03-01T00:00:00.000Z').bracket.id).toBe('4-6m');
  });

  it('formats minutes as HH:MM warning time string', () => {
    expect(formatMinutesAsWarningTime(135)).toBe('02:15');
    expect(formatMinutesAsWarningTime(180)).toBe('03:00');
    expect(formatMinutesAsWarningTime(45)).toBe('00:45');
  });
});
