'use client';

import React, { useEffect, useState } from 'react';
import type { ActiveTimerResponse, ActiveTimerSnapshotResponse } from '@/app/api/types';
import { useLocalization } from '@/src/context/localization';
import { useActiveTimers } from '@/src/hooks/useActiveTimers';
import {
  computeElapsedSeconds,
  computeRemainingSeconds,
} from '@/src/lib/timers/lifecycle';
import { TimersSheet } from './TimersSheet';
import { TimerConfirmSheet } from './TimerConfirmSheet';

export function formatClockDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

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
  const [confirmTimer, setConfirmTimer] = useState<ActiveTimerResponse | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onOpenSheet = () => setSheetOpen(true);
    window.addEventListener('openTimersSheet', onOpenSheet);
    return () => window.removeEventListener('openTimersSheet', onOpenSheet);
  }, []);

  if (!babyId) return null;

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(62px+env(safe-area-inset-bottom))] z-30 px-3 md:inset-x-auto md:right-6 md:bottom-6 md:w-80 md:px-0">
        <div className="pointer-events-auto">
          <TimerDockBar
            snapshot={timers.snapshot}
            now={now}
            onOpen={() => setSheetOpen(true)}
          />
        </div>
      </div>

      <TimersSheet
        isOpen={sheetOpen}
        onClose={() => setSheetOpen(false)}
        babyId={babyId}
        wakeWindowMinutes={wakeWindowMinutes}
        snapshot={timers.snapshot}
        now={now}
        onStart={timers.startTimer}
        onPause={timers.pauseTimer}
        onResume={timers.resumeTimer}
        onSwitchPumpSide={timers.switchPumpSide}
        onEdit={timers.editTimer}
        onCancel={timers.cancelTimer}
        onRequestConfirmStop={(timer) => {
          setSheetOpen(false);
          setConfirmTimer(timer);
        }}
      />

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
