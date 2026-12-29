import type { ChimeSound } from '@/app/api/types';
import { computeElapsedSeconds, computeRemainingSeconds } from './lifecycle';

export const CHIME_INTERVAL_PRESETS: readonly (number | null)[] = [null, 30, 60, 120, 300];

export const CHIME_SOUND_OPTIONS: readonly { value: ChimeSound; label: string }[] = [
  { value: 'chime', label: 'Chime' },
  { value: 'bell', label: 'Bell' },
  { value: 'softBeep', label: 'Soft Beep' },
  { value: 'doubleChime', label: 'Double Chime' },
  { value: 'none', label: 'Mute' },
];

export interface TimerChimeState {
  initialized: boolean;
  lastIntervalIndex: number;
  lastGoalVersionFired: number | null;
  chimeIntervalSeconds: number | null;
}

export interface TimerChimeInput {
  id: string;
  isPaused: boolean;
  duration: number;
  currentStartTime: Date | null;
  goalSeconds: number | null;
  goalVersion: number;
  chimeIntervalSeconds: number | null;
  chimeSound: ChimeSound | null;
}

export function resolveChimeSound(sound: ChimeSound | null | undefined): ChimeSound {
  return sound ?? 'chime';
}

export function formatChimeInterval(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  if (secs === 0) return `${mins}m`;
  return `${mins}m ${secs}s`;
}

export function hasActiveIntervalChime(
  timers: ReadonlyArray<{
    isPaused: boolean;
    chimeIntervalSeconds?: number | null;
    chimeSound?: ChimeSound | null;
  }>
): boolean {
  return timers.some(
    (tm) =>
      !tm.isPaused &&
      typeof tm.chimeIntervalSeconds === 'number' &&
      tm.chimeIntervalSeconds >= 10 &&
      resolveChimeSound(tm.chimeSound) !== 'none'
  );
}

/**
 * Pure bucket evaluator for timer interval and goal-reached chimes.
 * Seeds state on first observation and when `chimeIntervalSeconds` changes
 * so reloading or adjusting intervals mid-run never triggers a stale burst.
 */
export function evaluateTimerChimeTrigger(
  prev: TimerChimeState | undefined,
  timer: TimerChimeInput,
  now: Date
): { nextState: TimerChimeState; play: 'interval' | 'goal' | null } {
  const elapsed = computeElapsedSeconds(timer, now);
  const remaining = computeRemainingSeconds(timer, now);
  const interval =
    typeof timer.chimeIntervalSeconds === 'number' && timer.chimeIntervalSeconds >= 10
      ? Math.round(timer.chimeIntervalSeconds)
      : null;
  const currentBucket = interval !== null ? Math.floor(elapsed / interval) : 0;
  const hasGoal = remaining !== null && timer.goalSeconds !== null && timer.goalSeconds > 0;
  const goalReached = hasGoal && remaining === 0;
  const soundMuted = resolveChimeSound(timer.chimeSound) === 'none';

  // First time seeing this timer: seed indices without firing.
  if (!prev || !prev.initialized) {
    return {
      nextState: {
        initialized: true,
        lastIntervalIndex: currentBucket,
        lastGoalVersionFired: goalReached ? timer.goalVersion : null,
        chimeIntervalSeconds: interval,
      },
      play: null,
    };
  }

  let nextGoalVersionFired = prev.lastGoalVersionFired;
  let nextIntervalIndex = prev.lastIntervalIndex;

  // Interval changed mid-run: re-seed bucket without firing immediately.
  if (prev.chimeIntervalSeconds !== interval) {
    nextIntervalIndex = currentBucket;
  }

  if (timer.isPaused) {
    return {
      nextState: {
        initialized: true,
        lastIntervalIndex: Math.max(nextIntervalIndex, currentBucket),
        lastGoalVersionFired: nextGoalVersionFired,
        chimeIntervalSeconds: interval,
      },
      play: null,
    };
  }

  // Countdown reached goal: fire goal chime once per goalVersion and suppress intervals.
  if (goalReached) {
    const shouldFireGoal = nextGoalVersionFired !== timer.goalVersion;
    nextGoalVersionFired = timer.goalVersion;
    nextIntervalIndex = Math.max(nextIntervalIndex, currentBucket);
    return {
      nextState: {
        initialized: true,
        lastIntervalIndex: nextIntervalIndex,
        lastGoalVersionFired: nextGoalVersionFired,
        chimeIntervalSeconds: interval,
      },
      play: shouldFireGoal && !soundMuted ? 'goal' : null,
    };
  }

  // If the interval setting changed on this tick, stay silent until the next boundary.
  if (prev.chimeIntervalSeconds !== interval) {
    return {
      nextState: {
        initialized: true,
        lastIntervalIndex: currentBucket,
        lastGoalVersionFired: nextGoalVersionFired,
        chimeIntervalSeconds: interval,
      },
      play: null,
    };
  }

  // Open-ended count-up timer or countdown still running with remaining > 0.
  if (interval !== null && currentBucket > nextIntervalIndex) {
    nextIntervalIndex = currentBucket;
    return {
      nextState: {
        initialized: true,
        lastIntervalIndex: nextIntervalIndex,
        lastGoalVersionFired: nextGoalVersionFired,
        chimeIntervalSeconds: interval,
      },
      play: soundMuted ? null : 'interval',
    };
  }

  return {
    nextState: {
      initialized: true,
      lastIntervalIndex: nextIntervalIndex,
      lastGoalVersionFired: nextGoalVersionFired,
      chimeIntervalSeconds: interval,
    },
    play: null,
  };
}

/* ---- Web Audio API synthesis (lazy singleton, zero external assets) ---- */

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function isTimerAudioUnlocked(): boolean {
  if (typeof window === 'undefined' || !sharedAudioCtx) return false;
  return sharedAudioCtx.state === 'running';
}

export function unlockTimerAudio(): boolean {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'running') return true;
  try {
    const result = ctx.resume();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        // Autoplay restriction still active until next user gesture.
      });
    }
    return (ctx.state as AudioContextState) === 'running';
  } catch {
    return false;
  }
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine'
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffsetSec;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peakGain, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + durationSec + 0.02);
}

function triggerVibration(kind: 'interval' | 'goal'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(kind === 'goal' ? [120, 80, 120] : [80]);
  } catch {
    // Ignore vibration denial/unsupported errors.
  }
}

export function playTimerChime(
  kind: 'interval' | 'goal',
  sound: ChimeSound | null | undefined
): boolean {
  const resolved = resolveChimeSound(sound);
  if (resolved === 'none') return false;

  triggerVibration(kind);

  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return false;

  try {
    if (kind === 'goal') {
      // Gentle ascending 3-note nursery arpeggio (C5 -> E5 -> G5)
      scheduleTone(ctx, 523.25, 0, 0.45, 0.12, 'sine');
      scheduleTone(ctx, 659.25, 0.18, 0.5, 0.12, 'sine');
      scheduleTone(ctx, 783.99, 0.36, 0.85, 0.14, 'sine');
      return true;
    }

    switch (resolved) {
      case 'chime':
        // Warm dual-harmonic ding (G5 + soft octave overtone)
        scheduleTone(ctx, 783.99, 0, 0.75, 0.11, 'sine');
        scheduleTone(ctx, 1567.98, 0, 0.4, 0.03, 'sine');
        break;
      case 'bell':
        // Brighter gentle triangle bell (A5 + soft fifth)
        scheduleTone(ctx, 880, 0, 0.7, 0.09, 'triangle');
        scheduleTone(ctx, 1318.5, 0.01, 0.45, 0.03, 'sine');
        break;
      case 'softBeep':
        // Subtle muted pulse
        scheduleTone(ctx, 587.33, 0, 0.22, 0.1, 'sine');
        break;
      case 'doubleChime':
        // Two gentle ascending notes (E5 -> A5)
        scheduleTone(ctx, 659.25, 0, 0.32, 0.1, 'sine');
        scheduleTone(ctx, 880, 0.18, 0.55, 0.11, 'sine');
        break;
    }
    return true;
  } catch {
    return false;
  }
}
