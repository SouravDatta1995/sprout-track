import { describe, expect, it } from 'vitest';
import {
  applyEdit,
  applyPause,
  applyResume,
  applySwitchSide,
  computeElapsedSeconds,
  computeRemainingSeconds,
  computeTargetEndAt,
  isSingletonKind,
} from '@/src/lib/timers/lifecycle';
import type { TimerState } from '@/src/lib/timers/types';

const BASE_TIME = new Date('2026-12-26T10:00:00.000Z');

function makeTimer(overrides: Partial<TimerState> = {}): TimerState {
  return {
    id: 't1',
    kind: 'PUMP',
    label: 'Pump',
    playType: null,
    activeSide: 'LEFT',
    leftDuration: 0,
    rightDuration: 0,
    subCategory: null,
    notes: null,
    isPaused: false,
    duration: 0,
    currentStartTime: BASE_TIME,
    sessionStartTime: BASE_TIME,
    goalSeconds: 600,
    goalVersion: 1,
    targetEndAt: new Date('2026-12-26T10:10:00.000Z'),
    chimeIntervalSeconds: null,
    chimeSound: null,
    ...overrides,
  };
}

describe('ActiveTimer lifecycle helpers', () => {
  it('enforces singleton only for non-CUSTOM timer kinds', () => {
    expect(isSingletonKind('PUMP')).toBe(true);
    expect(isSingletonKind('BATH')).toBe(true);
    expect(isSingletonKind('BOTTLE')).toBe(true);
    expect(isSingletonKind('PLAY')).toBe(true);
    expect(isSingletonKind('WAKE_WINDOW')).toBe(true);
    expect(isSingletonKind('CUSTOM')).toBe(false);
  });

  it('clamps remaining seconds at 0 when elapsed exceeds goal or start is backdated past goal', () => {
    const overdue = makeTimer({
      duration: 720,
      goalSeconds: 600,
      currentStartTime: new Date('2026-12-26T10:00:00.000Z'),
    });
    const now = new Date('2026-12-26T10:01:00.000Z');
    expect(computeElapsedSeconds(overdue, now)).toBe(780);
    expect(computeRemainingSeconds(overdue, now)).toBe(0);
    expect(computeTargetEndAt({ isPaused: false, duration: 720, goalSeconds: 600, currentStartTime: BASE_TIME })).toEqual(BASE_TIME);
  });

  it('accumulates per-side durations cleanly across LEFT -> RIGHT -> BOTH switches', () => {
    const start = makeTimer({ activeSide: 'LEFT' });
    const afterLeft = applySwitchSide(start, 'RIGHT', new Date('2026-12-26T10:04:00.000Z'));
    expect(afterLeft.leftDuration).toBe(240);
    expect(afterLeft.rightDuration).toBe(0);
    expect(afterLeft.duration).toBe(240);
    expect(afterLeft.activeSide).toBe('RIGHT');

    const afterRight = applySwitchSide(afterLeft, 'BOTH', new Date('2026-12-26T10:07:00.000Z'));
    expect(afterRight.leftDuration).toBe(240);
    expect(afterRight.rightDuration).toBe(180);
    expect(afterRight.duration).toBe(420);
    expect(afterRight.activeSide).toBe('BOTH');

    const paused = applyPause(afterRight, new Date('2026-12-26T10:09:00.000Z'));
    expect(paused.isPaused).toBe(true);
    expect(paused.currentStartTime).toBeNull();
    expect(paused.targetEndAt).toBeNull();
    expect(paused.leftDuration).toBe(360);
    expect(paused.rightDuration).toBe(300);
    expect(paused.duration).toBe(540);
  });

  it('recomputes targetEndAt and increments goalVersion when goal or backdated start changes', () => {
    const t = makeTimer({ goalVersion: 1, goalSeconds: 600 });
    const now = new Date('2026-12-26T10:05:00.000Z');

    const metaOnly = applyEdit(t, { label: 'Warm bottle', notes: 'check temp' }, now);
    expect(metaOnly.goalVersion).toBe(1);
    expect(metaOnly.label).toBe('Warm bottle');

    const goalEdited = applyEdit(t, { goalSeconds: 900 }, now);
    expect(goalEdited.goalVersion).toBe(2);
    expect(goalEdited.targetEndAt).toEqual(new Date('2026-12-26T10:15:00.000Z'));

    const backdated = applyEdit(
      t,
      { sessionStartTime: new Date('2026-12-26T09:50:00.000Z') },
      now
    );
    expect(backdated.goalVersion).toBe(2);
    expect(backdated.sessionStartTime).toEqual(new Date('2026-12-26T09:50:00.000Z'));
    expect(backdated.targetEndAt).toEqual(new Date('2026-12-26T10:05:00.000Z'));
  });

  it('updates chimeIntervalSeconds and chimeSound without changing goalVersion or targetEndAt', () => {
    const targetEndAt = new Date('2026-12-26T10:10:00.000Z');
    const t = makeTimer({ goalVersion: 3, goalSeconds: 600, targetEndAt });
    const now = new Date('2026-12-26T10:05:00.000Z');

    const chimeEdited = applyEdit(
      t,
      { chimeIntervalSeconds: 60, chimeSound: 'bell' },
      now
    );
    expect(chimeEdited.chimeIntervalSeconds).toBe(60);
    expect(chimeEdited.chimeSound).toBe('bell');
    expect(chimeEdited.goalVersion).toBe(3);
    expect(chimeEdited.targetEndAt).toEqual(targetEndAt);
  });

  it('resumes a paused timer with a recomputed targetEndAt', () => {
    const paused = makeTimer({
      isPaused: true,
      duration: 300,
      goalSeconds: 600,
      currentStartTime: null,
      targetEndAt: null,
    });
    const resumeAt = new Date('2026-12-26T10:12:00.000Z');
    const resumed = applyResume(paused, resumeAt);
    expect(resumed.isPaused).toBe(false);
    expect(resumed.currentStartTime).toEqual(resumeAt);
    expect(resumed.targetEndAt).toEqual(new Date('2026-12-26T10:17:00.000Z'));
  });
});
