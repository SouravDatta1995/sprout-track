'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActiveTimerResponse, ChimeSound } from '@/app/api/types';
import {
  evaluateTimerChimeTrigger,
  hasActiveIntervalChime,
  isTimerAudioUnlocked,
  playTimerChime,
  unlockTimerAudio,
  type TimerChimeState,
} from '@/src/lib/timers/sound';

export interface UseTimerChimeResult {
  audioUnlocked: boolean;
  unlockAudio: () => void;
  testSound: (sound: ChimeSound | null | undefined, kind?: 'interval' | 'goal') => void;
  needsIntervalUnlock: boolean;
}

/**
 * Mount exactly once per route shell (TimerDock in the main app,
 * NurseryModeContainer in Nursery Mode) so interval and goal-reached chimes
 * play reliably without double-firing.
 */
export function useTimerChime(
  timers: ActiveTimerResponse[],
  now: Date
): UseTimerChimeResult {
  const statesRef = useRef<Map<string, TimerChimeState>>(new Map());
  const [audioUnlocked, setAudioUnlocked] = useState(false);

  useEffect(() => {
    setAudioUnlocked(isTimerAudioUnlocked());
  }, []);

  useEffect(() => {
    const activeIds = new Set<string>();
    const map = statesRef.current;

    for (const tm of timers) {
      activeIds.add(tm.id);
      const prev = map.get(tm.id);
      const { nextState, play } = evaluateTimerChimeTrigger(
        prev,
        {
          id: tm.id,
          isPaused: tm.isPaused,
          duration: tm.duration,
          currentStartTime: tm.currentStartTime ? new Date(tm.currentStartTime) : null,
          goalSeconds: tm.goalSeconds,
          goalVersion: tm.goalVersion,
          chimeIntervalSeconds: tm.chimeIntervalSeconds ?? null,
          chimeSound: tm.chimeSound ?? null,
        },
        now
      );
      map.set(tm.id, nextState);
      if (play) {
        playTimerChime(play, tm.chimeSound ?? null);
      }
    }

    for (const existingId of map.keys()) {
      if (!activeIds.has(existingId)) {
        map.delete(existingId);
      }
    }
  }, [timers, now]);

  const unlockAudio = useCallback(() => {
    const ok = unlockTimerAudio();
    // AudioContext.resume() can transition asynchronously on Safari; re-check next tick too.
    setAudioUnlocked(ok || isTimerAudioUnlocked());
    if (!ok) {
      window.setTimeout(() => setAudioUnlocked(isTimerAudioUnlocked()), 50);
    }
  }, []);

  const testSound = useCallback(
    (sound: ChimeSound | null | undefined, kind: 'interval' | 'goal' = 'interval') => {
      const ok = unlockTimerAudio();
      if (ok || isTimerAudioUnlocked()) {
        setAudioUnlocked(true);
        playTimerChime(kind, sound);
      } else {
        window.setTimeout(() => {
          const unlocked = isTimerAudioUnlocked();
          setAudioUnlocked(unlocked);
          if (unlocked) {
            playTimerChime(kind, sound);
          }
        }, 60);
      }
    },
    []
  );

  const needsIntervalUnlock = !audioUnlocked && hasActiveIntervalChime(timers);

  return {
    audioUnlocked,
    unlockAudio,
    testSound,
    needsIntervalUnlock,
  };
}
