import { describe, expect, it } from 'vitest';
import {
  evaluateTimerChimeTrigger,
  formatChimeInterval,
  hasActiveIntervalChime,
  resolveChimeSound,
  type TimerChimeInput,
} from '@/src/lib/timers/sound';

const START = new Date('2026-12-29T00:00:00.000Z');

function at(secondsFromStart: number): Date {
  return new Date(START.getTime() + secondsFromStart * 1000);
}

function makeInput(overrides: Partial<TimerChimeInput> = {}): TimerChimeInput {
  return {
    id: 'timer-1',
    isPaused: false,
    duration: 0,
    currentStartTime: START,
    goalSeconds: null,
    goalVersion: 1,
    chimeIntervalSeconds: 60,
    chimeSound: 'chime',
    ...overrides,
  };
}

describe('timer chime helpers', () => {
  it('resolves null/undefined sound to chime and formats intervals cleanly', () => {
    expect(resolveChimeSound(null)).toBe('chime');
    expect(resolveChimeSound(undefined)).toBe('chime');
    expect(resolveChimeSound('none')).toBe('none');
    expect(resolveChimeSound('bell')).toBe('bell');

    expect(formatChimeInterval(30)).toBe('30s');
    expect(formatChimeInterval(60)).toBe('1m');
    expect(formatChimeInterval(90)).toBe('1m 30s');
    expect(formatChimeInterval(300)).toBe('5m');
    expect(formatChimeInterval(null)).toBe('');
  });

  it('detects whether any running timer has an unmuted interval chime', () => {
    expect(
      hasActiveIntervalChime([
        { isPaused: false, chimeIntervalSeconds: null, chimeSound: null },
        { isPaused: false, chimeIntervalSeconds: 60, chimeSound: 'none' },
        { isPaused: true, chimeIntervalSeconds: 60, chimeSound: 'bell' },
      ])
    ).toBe(false);

    expect(
      hasActiveIntervalChime([
        { isPaused: false, chimeIntervalSeconds: 60, chimeSound: null },
      ])
    ).toBe(true);

    expect(
      hasActiveIntervalChime([
        { isPaused: false, chimeIntervalSeconds: 30, chimeSound: 'bell' },
      ])
    ).toBe(true);
  });
});

describe('evaluateTimerChimeTrigger', () => {
  it('seeds bucket on first observation without firing an immediate chime', () => {
    const timer = makeInput({ chimeIntervalSeconds: 60 });
    const first = evaluateTimerChimeTrigger(undefined, timer, at(185));
    expect(first.play).toBeNull();
    expect(first.nextState.initialized).toBe(true);
    expect(first.nextState.lastIntervalIndex).toBe(3);

    const beforeNext = evaluateTimerChimeTrigger(first.nextState, timer, at(239));
    expect(beforeNext.play).toBeNull();

    const onBoundary = evaluateTimerChimeTrigger(beforeNext.nextState, timer, at(240));
    expect(onBoundary.play).toBe('interval');
    expect(onBoundary.nextState.lastIntervalIndex).toBe(4);
  });

  it('re-seeds without firing immediately when chimeIntervalSeconds changes mid-run', () => {
    const timer120 = makeInput({ chimeIntervalSeconds: 120 });
    const s1 = evaluateTimerChimeTrigger(undefined, timer120, at(120)).nextState;
    expect(s1.lastIntervalIndex).toBe(1);

    const timer60 = makeInput({ chimeIntervalSeconds: 60 });
    const switched = evaluateTimerChimeTrigger(s1, timer60, at(185));
    expect(switched.play).toBeNull();
    expect(switched.nextState.lastIntervalIndex).toBe(3);
    expect(switched.nextState.chimeIntervalSeconds).toBe(60);

    const next = evaluateTimerChimeTrigger(switched.nextState, timer60, at(240));
    expect(next.play).toBe('interval');
  });

  it('fires once on a multi-bucket jump caused by tab throttling', () => {
    const timer = makeInput({ chimeIntervalSeconds: 60 });
    const s0 = evaluateTimerChimeTrigger(undefined, timer, at(55)).nextState;
    expect(s0.lastIntervalIndex).toBe(0);

    const jumped = evaluateTimerChimeTrigger(s0, timer, at(190));
    expect(jumped.play).toBe('interval');
    expect(jumped.nextState.lastIntervalIndex).toBe(3);

    const next = evaluateTimerChimeTrigger(jumped.nextState, timer, at(210));
    expect(next.play).toBeNull();
  });

  it('fires goal once per goalVersion and suppresses interval chimes after countdown completes', () => {
    const timer = makeInput({ goalSeconds: 300, goalVersion: 1, chimeIntervalSeconds: 60 });
    const s0 = evaluateTimerChimeTrigger(undefined, timer, at(295)).nextState;

    const done = evaluateTimerChimeTrigger(s0, timer, at(305));
    expect(done.play).toBe('goal');
    expect(done.nextState.lastGoalVersionFired).toBe(1);

    const overtime1 = evaluateTimerChimeTrigger(done.nextState, timer, at(360));
    expect(overtime1.play).toBeNull();
    const overtime2 = evaluateTimerChimeTrigger(overtime1.nextState, timer, at(420));
    expect(overtime2.play).toBeNull();

    // Raising goal and incrementing goalVersion re-arms the goal chime
    const extended = makeInput({ goalSeconds: 600, goalVersion: 2, chimeIntervalSeconds: 60 });
    const mid = evaluateTimerChimeTrigger(overtime2.nextState, extended, at(450));
    expect(mid.play).toBeNull();
    const doneAgain = evaluateTimerChimeTrigger(mid.nextState, extended, at(600));
    expect(doneAgain.play).toBe('goal');
    expect(doneAgain.nextState.lastGoalVersionFired).toBe(2);
  });

  it('keeps firing interval chimes on blank-duration count-up timers', () => {
    const timer = makeInput({ goalSeconds: null, chimeIntervalSeconds: 60 });
    let state = evaluateTimerChimeTrigger(undefined, timer, at(0)).nextState;

    const r60 = evaluateTimerChimeTrigger(state, timer, at(60));
    expect(r60.play).toBe('interval');
    state = r60.nextState;

    const r120 = evaluateTimerChimeTrigger(state, timer, at(120));
    expect(r120.play).toBe('interval');
    state = r120.nextState;

    const r180 = evaluateTimerChimeTrigger(state, timer, at(180));
    expect(r180.play).toBe('interval');
  });

  it('suppresses playback when chimeSound is none while advancing state', () => {
    const timer = makeInput({ goalSeconds: 120, chimeIntervalSeconds: 60, chimeSound: 'none' });
    const s0 = evaluateTimerChimeTrigger(undefined, timer, at(0)).nextState;

    const r60 = evaluateTimerChimeTrigger(s0, timer, at(60));
    expect(r60.play).toBeNull();
    expect(r60.nextState.lastIntervalIndex).toBe(1);

    const r120 = evaluateTimerChimeTrigger(r60.nextState, timer, at(120));
    expect(r120.play).toBeNull();
    expect(r120.nextState.lastGoalVersionFired).toBe(1);
  });

  it('never fires when paused or when first observed already at goal', () => {
    const paused = makeInput({ isPaused: true, chimeIntervalSeconds: 60 });
    const p0 = evaluateTimerChimeTrigger(undefined, paused, at(0)).nextState;
    expect(evaluateTimerChimeTrigger(p0, paused, at(120)).play).toBeNull();

    const finishedOnLoad = makeInput({ goalSeconds: 300, goalVersion: 2 });
    const loaded = evaluateTimerChimeTrigger(undefined, finishedOnLoad, at(350));
    expect(loaded.play).toBeNull();
    expect(loaded.nextState.lastGoalVersionFired).toBe(2);
  });
});
