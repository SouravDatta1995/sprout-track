import type { ActiveTimerKindValue } from '@/app/api/types';
import type { PumpSide, TimerEditPatch, TimerState, TimerTimingFields } from './types';

export function isSingletonKind(kind: ActiveTimerKindValue): boolean {
  return kind !== 'CUSTOM';
}

export function segmentElapsedSeconds(
  currentStartTime: Date | null,
  isPaused: boolean,
  now: Date
): number {
  if (isPaused || !currentStartTime) return 0;
  return Math.max(0, Math.floor((now.getTime() - currentStartTime.getTime()) / 1000));
}

export function computeTargetEndAt(params: {
  isPaused: boolean;
  duration: number;
  goalSeconds: number | null;
  currentStartTime: Date | null;
}): Date | null {
  if (params.isPaused || !params.currentStartTime || params.goalSeconds === null || params.goalSeconds <= 0) {
    return null;
  }
  const remainingMs = Math.max(0, (params.goalSeconds - params.duration) * 1000);
  return new Date(params.currentStartTime.getTime() + remainingMs);
}

export function computeElapsedSeconds(timer: TimerTimingFields, now: Date): number {
  return Math.max(0, timer.duration + segmentElapsedSeconds(timer.currentStartTime, timer.isPaused, now));
}

export function computeRemainingSeconds(timer: TimerTimingFields, now: Date): number | null {
  if (timer.goalSeconds === null || timer.goalSeconds <= 0) return null;
  const remaining = timer.goalSeconds - computeElapsedSeconds(timer, now);
  return Math.max(0, remaining);
}

function accumulateSideDelta(
  activeSide: string | null,
  leftDuration: number,
  rightDuration: number,
  delta: number
): { leftDuration: number; rightDuration: number } {
  if (delta <= 0) return { leftDuration, rightDuration };
  if (activeSide === 'LEFT') return { leftDuration: leftDuration + delta, rightDuration };
  if (activeSide === 'RIGHT') return { leftDuration, rightDuration: rightDuration + delta };
  if (activeSide === 'BOTH') return { leftDuration: leftDuration + delta, rightDuration: rightDuration + delta };
  return { leftDuration, rightDuration };
}

export function applyPause(timer: TimerState, now: Date): TimerState {
  if (timer.isPaused) return timer;
  const delta = segmentElapsedSeconds(timer.currentStartTime, timer.isPaused, now);
  const sides = accumulateSideDelta(timer.activeSide, timer.leftDuration, timer.rightDuration, delta);
  return {
    ...timer,
    isPaused: true,
    duration: timer.duration + delta,
    leftDuration: sides.leftDuration,
    rightDuration: sides.rightDuration,
    currentStartTime: null,
    targetEndAt: null,
  };
}

export function applyResume(timer: TimerState, now: Date): TimerState {
  if (!timer.isPaused) return timer;
  const targetEndAt = computeTargetEndAt({
    isPaused: false,
    duration: timer.duration,
    goalSeconds: timer.goalSeconds,
    currentStartTime: now,
  });
  return {
    ...timer,
    isPaused: false,
    currentStartTime: now,
    targetEndAt,
  };
}

export function applySwitchSide(timer: TimerState, nextSide: PumpSide, now: Date): TimerState {
  const delta = segmentElapsedSeconds(timer.currentStartTime, timer.isPaused, now);
  const sides = accumulateSideDelta(timer.activeSide, timer.leftDuration, timer.rightDuration, delta);
  const duration = timer.duration + delta;
  const currentStartTime = timer.isPaused ? null : now;
  return {
    ...timer,
    activeSide: nextSide,
    duration,
    leftDuration: sides.leftDuration,
    rightDuration: sides.rightDuration,
    currentStartTime,
    targetEndAt: computeTargetEndAt({
      isPaused: timer.isPaused,
      duration,
      goalSeconds: timer.goalSeconds,
      currentStartTime,
    }),
  };
}

export function applyEdit(timer: TimerState, patch: TimerEditPatch, now: Date): TimerState {
  let next: TimerState = { ...timer };
  let targetShifted = false;
  const elapsedDelta = segmentElapsedSeconds(timer.currentStartTime, timer.isPaused, now);

  if (patch.label !== undefined) next.label = patch.label;
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.subCategory !== undefined) next.subCategory = patch.subCategory;
  if (patch.playType !== undefined) next.playType = patch.playType;
  if (patch.chimeIntervalSeconds !== undefined) {
    next.chimeIntervalSeconds =
      patch.chimeIntervalSeconds === null ? null : Math.round(patch.chimeIntervalSeconds);
  }
  if (patch.chimeSound !== undefined) {
    next.chimeSound = patch.chimeSound;
  }

  if (patch.leftDuration !== undefined) next.leftDuration = Math.max(0, Math.round(patch.leftDuration));
  if (patch.rightDuration !== undefined) next.rightDuration = Math.max(0, Math.round(patch.rightDuration));

  if (patch.duration !== undefined) {
    next.duration = Math.max(0, Math.round(patch.duration));
    targetShifted = true;
  }

  if (patch.sessionStartTime !== undefined) {
    const parsed =
      patch.sessionStartTime instanceof Date
        ? patch.sessionStartTime
        : new Date(patch.sessionStartTime);
    if (!Number.isNaN(parsed.getTime())) {
      const oldStartMs = timer.sessionStartTime.getTime();
      const shiftSeconds = Math.floor((oldStartMs - parsed.getTime()) / 1000);
      next.sessionStartTime = parsed;
      if (shiftSeconds !== 0 && patch.duration === undefined) {
        next.duration = Math.max(0, timer.duration + elapsedDelta + shiftSeconds);
        targetShifted = true;
      }
    }
  }

  if (patch.goalSeconds !== undefined) {
    next.goalSeconds =
      patch.goalSeconds === null || patch.goalSeconds <= 0
        ? null
        : Math.round(patch.goalSeconds);
    if (next.goalSeconds !== timer.goalSeconds) {
      if (patch.duration === undefined && patch.sessionStartTime === undefined) {
        next.duration = timer.duration + elapsedDelta;
      }
      targetShifted = true;
    }
  }

  if (targetShifted) {
    next.goalVersion = timer.goalVersion + 1;
    next.targetEndAt = computeTargetEndAt({
      isPaused: next.isPaused,
      duration: next.duration,
      goalSeconds: next.goalSeconds,
      currentStartTime: next.isPaused ? null : now,
    });
    if (!next.isPaused) {
      next.currentStartTime = now;
    }
  }

  return next;
}
