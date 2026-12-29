'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  Square,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import type { ActiveTimerResponse, ChimeSound } from '@/app/api/types';
import { useLocalization } from '@/src/context/localization';
import { useFullscreen } from '@/src/hooks/useFullscreen';
import { useWakeLock } from '@/src/hooks/useWakeLock';
import { formatClockDuration } from '@/src/lib/timers/format';
import {
  computeElapsedSeconds,
  computeRemainingSeconds,
} from '@/src/lib/timers/lifecycle';
import {
  formatChimeInterval,
  resolveChimeSound,
} from '@/src/lib/timers/sound';
import type { PumpSide, TimerEditPatch } from '@/src/lib/timers/types';
import { isNativeApp } from '@/src/utils/native-app';
import { nurseryDisplayControls } from '@/src/utils/shell-chrome';
import { ChimeControls } from './ChimeControls';

export interface FullscreenTimerOverlayContentProps {
  timer: ActiveTimerResponse;
  timers?: ActiveTimerResponse[];
  onSelectTimer?: (id: string) => void;
  now: Date;
  onClose: () => void;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onSwitchPumpSide: (id: string, side: PumpSide) => Promise<void>;
  onEdit: (id: string, patch: TimerEditPatch) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onRequestConfirmStop: (timer: ActiveTimerResponse) => void;
  audioUnlocked: boolean;
  onUnlockAudio: () => void;
  onTestSound: (sound: ChimeSound) => void;
  redShift: boolean;
  onToggleRedShift: () => void;
  showBrowserFullscreen: boolean;
  browserFullscreenActive: boolean;
  onToggleBrowserFullscreen: () => void;
}

export function FullscreenTimerOverlayContent({
  timer,
  timers = [],
  onSelectTimer,
  now,
  onClose,
  onPause,
  onResume,
  onSwitchPumpSide,
  onEdit,
  onCancel,
  onRequestConfirmStop,
  audioUnlocked,
  onUnlockAudio,
  onTestSound,
  redShift,
  onToggleRedShift,
  showBrowserFullscreen,
  browserFullscreenActive,
  onToggleBrowserFullscreen,
}: FullscreenTimerOverlayContentProps): React.ReactElement {
  const { t } = useLocalization();
  const fields = {
    isPaused: timer.isPaused,
    duration: timer.duration,
    currentStartTime: timer.currentStartTime ? new Date(timer.currentStartTime) : null,
    goalSeconds: timer.goalSeconds,
  };
  const elapsed = computeElapsedSeconds(fields, now);
  const remaining = computeRemainingSeconds(fields, now);
  const hasGoal = remaining !== null && timer.goalSeconds !== null && timer.goalSeconds > 0;
  const goalReached = hasGoal && remaining === 0;
  const progressPct =
    hasGoal && timer.goalSeconds
      ? Math.min(100, Math.round((elapsed / timer.goalSeconds) * 100))
      : 0;
  const isDismissOnly =
    timer.kind === 'WAKE_WINDOW' || (timer.kind === 'CUSTOM' && !timer.playType);
  const resolvedSound = resolveChimeSound(timer.chimeSound);
  const showUnlockPrompt = !audioUnlocked && resolvedSound !== 'none';
  const primaryClock = hasGoal ? formatClockDuration(remaining!) : formatClockDuration(elapsed);

  const bgColor = redShift ? '#090606' : '#111715';
  const accentText = redShift ? 'text-[#E3ABA3]' : 'text-[#8BC6B0]';
  const primaryText = redShift ? 'text-[#F6DBD7]' : 'text-[#F2F7F4]';
  const mutedText = redShift ? 'text-[#E3ABA3]/70' : 'text-[#9CB0A8]';
  const chipClass = redShift
    ? 'border-[#E3ABA3]/25 bg-white/5 text-[#F2CFC9] hover:bg-white/10'
    : 'border-white/15 bg-white/5 text-[#DCE7E2] hover:bg-white/10';
  const primaryBtnClass = redShift
    ? 'bg-[#C96F66] text-[#1A0807] hover:bg-[#D67D74]'
    : 'bg-[#6DAE95] text-[#0B1713] hover:bg-[#7CC0A6]';
  const progressFill = redShift ? 'bg-[#D97A70]' : goalReached ? 'bg-[#E3B25C]' : 'bg-[#7BB59F]';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={timer.label || t(timer.kind)}
      className="fixed inset-0 z-[9999] flex flex-col justify-between overflow-y-auto px-5 py-5 sm:px-8 sm:py-6"
      style={{
        backgroundColor: bgColor,
        backgroundImage: redShift
          ? 'radial-gradient(ellipse at 50% 20%, #240D0C 0%, #090606 72%)'
          : 'radial-gradient(ellipse at 50% 20%, #1C2B26 0%, #111715 72%)',
        paddingTop: 'max(1.25rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Top bar */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleRedShift}
            aria-pressed={redShift}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors ${chipClass}`}
          >
            {redShift ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
            <span>{redShift ? t('Sage Night') : t('Red-Shift')}</span>
          </button>
          {showBrowserFullscreen && (
            <button
              type="button"
              onClick={onToggleBrowserFullscreen}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors ${chipClass}`}
            >
              {browserFullscreenActive ? (
                <Minimize2 size={14} aria-hidden="true" />
              ) : (
                <Maximize2 size={14} aria-hidden="true" />
              )}
              <span>{browserFullscreenActive ? t('Exit Fullscreen') : t('Fullscreen')}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t('Close')}
          className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors ${chipClass}`}
        >
          <X size={20} />
        </button>
      </div>

      {/* Multi-timer switcher pills */}
      {timers.length > 1 && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {timers.map((item) => {
            const selected = item.id === timer.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelectTimer?.(item.id)}
                className={`min-h-[36px] max-w-[180px] truncate rounded-full border px-3.5 text-xs font-medium transition-colors ${
                  selected
                    ? redShift
                      ? 'border-[#E3ABA3] bg-[#E3ABA3]/20 text-[#FFD9D3]'
                      : 'border-[#7BB59F] bg-[#7BB59F]/20 text-[#EAF6F0]'
                    : chipClass
                }`}
              >
                {item.label || t(item.kind)}
              </button>
            );
          })}
        </div>
      )}

      {/* Center clock display */}
      <div className="my-auto flex flex-col items-center justify-center py-6 text-center">
        <div className={`text-sm font-semibold uppercase tracking-[0.18em] ${accentText}`}>
          {timer.label || t(timer.kind)}
        </div>
        <div
          className={`mt-3 font-semibold leading-none tracking-tight tabular-nums ${
            goalReached ? (redShift ? 'text-[#FF9E94]' : 'text-[#F1C56F]') : primaryText
          }`}
          style={{ fontSize: 'clamp(4.5rem, 20vw, 12rem)' }}
        >
          {primaryClock}
        </div>
        <div className={`mt-4 flex flex-wrap items-center justify-center gap-2 text-sm ${mutedText}`}>
          <span>
            {goalReached
              ? t('Goal reached')
              : timer.isPaused
                ? t('Paused')
                : hasGoal
                  ? t('Countdown running')
                  : t('Running')}
          </span>
          {hasGoal && (
            <span className="tabular-nums">
              · {formatClockDuration(elapsed)} / {formatClockDuration(timer.goalSeconds!)}
            </span>
          )}
          {timer.chimeIntervalSeconds && resolvedSound !== 'none' && (
            <span className="tabular-nums">
              · {t('Every')} {formatChimeInterval(timer.chimeIntervalSeconds)}
            </span>
          )}
        </div>

        {hasGoal && (
          <div className="mt-6 h-2 w-full max-w-md overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 ${progressFill}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {showUnlockPrompt && (
          <button
            type="button"
            onClick={onUnlockAudio}
            className={`mt-5 inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-xs font-medium transition-colors ${
              redShift
                ? 'border-[#E3ABA3]/45 bg-[#E3ABA3]/15 text-[#FFD9D3]'
                : 'border-[#7BB59F]/45 bg-[#7BB59F]/15 text-[#EAF6F0]'
            }`}
          >
            <Volume2 size={14} aria-hidden="true" />
            <span>{t('Tap to enable sound')}</span>
          </button>
        )}

        {timer.kind === 'PUMP' && !timer.id.startsWith('legacy:') && (
          <div className="mt-6 grid w-full max-w-sm grid-cols-3 gap-2">
            {(['LEFT', 'BOTH', 'RIGHT'] as const).map((side) => (
              <button
                key={side}
                type="button"
                aria-pressed={timer.activeSide === side}
                onClick={() => {
                  onUnlockAudio();
                  void onSwitchPumpSide(timer.id, side);
                }}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                  timer.activeSide === side
                    ? redShift
                      ? 'border-[#E3ABA3] bg-[#E3ABA3]/20 text-[#FFD9D3]'
                      : 'border-[#7BB59F] bg-[#7BB59F]/20 text-[#EAF6F0]'
                    : chipClass
                }`}
              >
                {t(side)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom controls & chime strip */}
      <div className="mx-auto w-full max-w-lg space-y-4">
        <div
          className={`rounded-2xl border p-3.5 ${
            redShift ? 'border-[#E3ABA3]/15 bg-white/[0.03]' : 'border-white/10 bg-white/[0.04]'
          }`}
        >
          <ChimeControls
            compact
            darkSurface={!redShift}
            redShift={redShift}
            intervalSeconds={timer.chimeIntervalSeconds ?? null}
            sound={resolvedSound}
            onChangeInterval={(next) => {
              onUnlockAudio();
              void onEdit(timer.id, { chimeIntervalSeconds: next });
            }}
            onChangeSound={(next) => {
              onUnlockAudio();
              void onEdit(timer.id, { chimeSound: next });
            }}
            onTestSound={onTestSound}
          />
        </div>

        {!timer.id.startsWith('legacy:') && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                onUnlockAudio();
                void (timer.isPaused ? onResume(timer.id) : onPause(timer.id));
              }}
              className={`inline-flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-2xl border px-4 text-base font-semibold transition-colors ${chipClass}`}
            >
              {timer.isPaused ? <Play size={18} /> : <Pause size={18} />}
              <span>{timer.isPaused ? t('Resume') : t('Pause')}</span>
            </button>
            {isDismissOnly ? (
              <button
                type="button"
                onClick={() => void onCancel(timer.id)}
                className={`inline-flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-2xl px-4 text-base font-semibold transition-colors ${primaryBtnClass}`}
              >
                <Square size={16} />
                <span>{t('Dismiss')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onRequestConfirmStop(timer)}
                className={`inline-flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-2xl px-4 text-base font-semibold transition-colors ${primaryBtnClass}`}
              >
                <Square size={16} />
                <span>{t('Stop & Save')}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export interface FullscreenTimerViewProps {
  timer: ActiveTimerResponse;
  timers?: ActiveTimerResponse[];
  onSelectTimer?: (id: string) => void;
  now: Date;
  onClose: () => void;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onSwitchPumpSide: (id: string, side: PumpSide) => Promise<void>;
  onEdit: (id: string, patch: TimerEditPatch) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onRequestConfirmStop: (timer: ActiveTimerResponse) => void;
  audioUnlocked: boolean;
  onUnlockAudio: () => void;
  onTestSound: (sound: ChimeSound) => void;
  initialRedShift?: boolean;
  manageWakeLock?: boolean;
}

export function FullscreenTimerView({
  initialRedShift = false,
  manageWakeLock = true,
  onClose,
  ...rest
}: FullscreenTimerViewProps): React.ReactElement | null {
  const [redShift, setRedShift] = useState(initialRedShift);
  const [mounted, setMounted] = useState(false);
  const [inShell, setInShell] = useState(false);
  const wakeLock = useWakeLock();
  const fullscreen = useFullscreen();

  useEffect(() => {
    setMounted(true);
    setInShell(isNativeApp());
  }, []);

  useEffect(() => {
    if (!manageWakeLock) return;
    void wakeLock.request();
    return () => {
      void wakeLock.release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manageWakeLock]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !fullscreen.isFullscreen) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, fullscreen.isFullscreen]);

  if (!mounted || typeof document === 'undefined') return null;

  const displayControls = nurseryDisplayControls(inShell);
  const showBrowserFullscreen = displayControls.showFullscreen && fullscreen.isSupported;

  return createPortal(
    <FullscreenTimerOverlayContent
      {...rest}
      onClose={() => {
        if (fullscreen.isFullscreen) {
          void fullscreen.exit();
        }
        onClose();
      }}
      redShift={redShift}
      onToggleRedShift={() => setRedShift((v) => !v)}
      showBrowserFullscreen={showBrowserFullscreen}
      browserFullscreenActive={fullscreen.isFullscreen}
      onToggleBrowserFullscreen={() => void fullscreen.toggle()}
    />,
    document.body
  );
}
