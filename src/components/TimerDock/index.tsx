'use client';

import React, { useEffect, useState } from 'react';
import type { ActiveTimerResponse, ActiveTimerSnapshotResponse } from '@/app/api/types';
import { useLocalization } from '@/src/context/localization';
import { useActiveTimers } from '@/src/hooks/useActiveTimers';
import { useTimerChime } from '@/src/hooks/useTimerChime';
import { formatClockDuration } from '@/src/lib/timers/format';
import {
  computeElapsedSeconds,
  computeRemainingSeconds,
} from '@/src/lib/timers/lifecycle';
import { TimersSheet } from './TimersSheet';
import { TimerConfirmSheet } from './TimerConfirmSheet';
import { FullscreenTimerView } from './FullscreenTimerView';

export { formatClockDuration };

export interface TimerDockBarProps {
  snapshot: ActiveTimerSnapshotResponse | null;
  now: Date;
  onOpen: () => void;
}

export function TimerDockBar({
  snapshot,
  now,
  onOpen,
}: TimerDockBarProps): React.ReactElement | null {
  const { t } = useLocalization();
  if (!snapshot) return null;

  const hasBreast = Boolean(snapshot.breastFeed);
  const hasSleep = Boolean(snapshot.sleep);
  const timers = snapshot.timers ?? [];
  const totalCount = (hasBreast ? 1 : 0) + (hasSleep ? 1 : 0) + timers.length;
  if (totalCount === 0) return null;

  const primaryTimer = timers[0] ?? null;
  let primaryLabel = '';
  let primaryClock = '00:00';
  let goalReached = false;

  if (primaryTimer) {
    const fields = {
      isPaused: primaryTimer.isPaused,
      duration: primaryTimer.duration,
      currentStartTime: primaryTimer.currentStartTime ? new Date(primaryTimer.currentStartTime) : null,
      goalSeconds: primaryTimer.goalSeconds,
    };
    const rem = computeRemainingSeconds(fields, now);
    if (rem !== null) {
      goalReached = rem === 0;
      primaryClock = formatClockDuration(rem);
    } else {
      primaryClock = formatClockDuration(computeElapsedSeconds(fields, now));
    }
    primaryLabel = primaryTimer.label || t(primaryTimer.kind);
  } else if (hasSleep && snapshot.sleep) {
    primaryLabel = t('Sleeping');
    primaryClock = formatClockDuration(
      Math.max(0, Math.floor((now.getTime() - new Date(snapshot.sleep.startTime).getTime()) / 1000))
    );
  } else if (hasBreast && snapshot.breastFeed) {
    primaryLabel = t('Nursing');
    const sec =
      snapshot.breastFeed.leftDuration +
      snapshot.breastFeed.rightDuration +
      (!snapshot.breastFeed.isPaused && snapshot.breastFeed.currentSideStartTime
        ? Math.max(0, Math.floor((now.getTime() - new Date(snapshot.breastFeed.currentSideStartTime).getTime()) / 1000))
        : 0);
    primaryClock = formatClockDuration(sec);
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
        goalReached
          ? 'border-warn bg-warn-soft text-text'
          : 'border-primary bg-surface text-text'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${goalReached ? 'bg-warn' : 'bg-primary'}`}
        />
        <span className="truncate text-xs font-semibold">{primaryLabel}</span>
        <span className={`text-xs font-semibold tabular-nums ${goalReached ? 'text-warn' : 'text-primary'}`}>
          {primaryClock}
        </span>
        {goalReached && (
          <span className="shrink-0 rounded-md bg-surface px-1.5 py-0.5 text-xs font-medium text-warn">
            {t('Goal reached')}
          </span>
        )}
      </div>
      <span className="shrink-0 text-xs text-text-muted tabular-nums">
        {totalCount > 1 ? `+${totalCount - 1} ${t('more')} →` : `${t('Manage')} →`}
      </span>
    </button>
  );
}

export interface TimerDockProps {
  babyId: string | null | undefined;
  wakeWindowMinutes?: number | null;
  onLogSaved?: () => void;
}

export function TimerDock({
  babyId,
  wakeWindowMinutes,
  onLogSaved,
}: TimerDockProps): React.ReactElement | null {
  const timers = useActiveTimers(babyId);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [focusCustom, setFocusCustom] = useState(false);
  const [fullscreenTimerId, setFullscreenTimerId] = useState<string | null>(null);
  const [confirmTimer, setConfirmTimer] = useState<ActiveTimerResponse | null>(null);
  const [now, setNow] = useState(() => new Date());

  const activeList = timers.snapshot?.timers ?? [];
  const chime = useTimerChime(activeList, now);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onOpenSheet = (event: Event) => {
      const detail = (event as CustomEvent<{ focusCustom?: boolean }>).detail;
      setFocusCustom(Boolean(detail?.focusCustom));
      setSheetOpen(true);
    };
    window.addEventListener('openTimersSheet', onOpenSheet);
    return () => window.removeEventListener('openTimersSheet', onOpenSheet);
  }, []);

  useEffect(() => {
    if (fullscreenTimerId && !activeList.some((tm) => tm.id === fullscreenTimerId)) {
      setFullscreenTimerId(null);
    }
  }, [activeList, fullscreenTimerId]);

  if (!babyId) return null;

  const fullscreenTimer = fullscreenTimerId
    ? activeList.find((tm) => tm.id === fullscreenTimerId) ?? null
    : null;

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(62px+env(safe-area-inset-bottom))] z-30 px-3 md:inset-x-auto md:right-6 md:bottom-6 md:w-80 md:px-0">
        <div className="pointer-events-auto">
          <TimerDockBar
            snapshot={timers.snapshot}
            now={now}
            onOpen={() => {
              setFocusCustom(false);
              setSheetOpen(true);
            }}
          />
        </div>
      </div>

      <TimersSheet
        isOpen={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          setFocusCustom(false);
        }}
        babyId={babyId}
        wakeWindowMinutes={wakeWindowMinutes}
        snapshot={timers.snapshot}
        now={now}
        initialFocusCustom={focusCustom}
        audioUnlocked={chime.audioUnlocked}
        onUnlockAudio={chime.unlockAudio}
        onTestSound={(sound) => chime.testSound(sound)}
        onOpenFullscreen={(timerId) => {
          chime.unlockAudio();
          setSheetOpen(false);
          setFullscreenTimerId(timerId);
        }}
        onStart={async (input) => {
          chime.unlockAudio();
          return timers.startTimer(input);
        }}
        onPause={timers.pauseTimer}
        onResume={async (id) => {
          chime.unlockAudio();
          await timers.resumeTimer(id);
        }}
        onSwitchPumpSide={timers.switchPumpSide}
        onEdit={timers.editTimer}
        onCancel={timers.cancelTimer}
        onRequestConfirmStop={(timer) => {
          setSheetOpen(false);
          setFullscreenTimerId(null);
          setConfirmTimer(timer);
        }}
      />

      {fullscreenTimer && (
        <FullscreenTimerView
          timer={fullscreenTimer}
          timers={activeList}
          onSelectTimer={(id) => setFullscreenTimerId(id)}
          now={now}
          onClose={() => setFullscreenTimerId(null)}
          onPause={timers.pauseTimer}
          onResume={async (id) => {
            chime.unlockAudio();
            await timers.resumeTimer(id);
          }}
          onSwitchPumpSide={timers.switchPumpSide}
          onEdit={timers.editTimer}
          onCancel={timers.cancelTimer}
          onRequestConfirmStop={(timer) => {
            setFullscreenTimerId(null);
            setConfirmTimer(timer);
          }}
          audioUnlocked={chime.audioUnlocked}
          onUnlockAudio={chime.unlockAudio}
          onTestSound={(sound) => chime.testSound(sound)}
        />
      )}

      {confirmTimer && (
        <TimerConfirmSheet
          timer={confirmTimer}
          onClose={() => setConfirmTimer(null)}
          deleteAfterSave={timers.deleteAfterSave}
          onSaved={() => {
            setConfirmTimer(null);
            onLogSaved?.();
          }}
        />
      )}
    </>
  );
}
