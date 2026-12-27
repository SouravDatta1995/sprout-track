'use client';

import React, { useState } from 'react';
import { Pause, Pencil, Play, Plus, Square, Trash2, X } from 'lucide-react';
import type { ActiveTimerResponse, ActiveTimerSnapshotResponse } from '@/app/api/types';
import { ActivityIcon, type ActivityIconKey } from '@/src/components/ui/activity-icon';
import { useLocalization } from '@/src/context/localization';
import {
  computeElapsedSeconds,
  computeRemainingSeconds,
} from '@/src/lib/timers/lifecycle';
import type { PumpSide, StartActiveTimerInput, TimerEditPatch } from '@/src/lib/timers/types';
import { TimerEditPopover } from './TimerEditPopover';
import { formatClockDuration } from './index';

function iconForKind(kind: ActiveTimerResponse['kind']): ActivityIconKey {
  switch (kind) {
    case 'PUMP':
      return 'pump';
    case 'BATH':
      return 'bath';
    case 'BOTTLE':
      return 'bottle';
    case 'PLAY':
    case 'WAKE_WINDOW':
    case 'CUSTOM':
      return 'play';
  }
}

export interface TimersSheetProps {
  isOpen: boolean;
  onClose: () => void;
  babyId: string;
  wakeWindowMinutes?: number | null;
  snapshot: ActiveTimerSnapshotResponse | null;
  now: Date;
  onStart: (input: StartActiveTimerInput) => Promise<ActiveTimerResponse>;
  onPause: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
  onSwitchPumpSide: (id: string, side: PumpSide) => Promise<void>;
  onEdit: (id: string, patch: TimerEditPatch) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
  onRequestConfirmStop: (timer: ActiveTimerResponse) => void;
}

export function TimersSheet({
  isOpen,
  onClose,
  babyId,
  wakeWindowMinutes,
  snapshot,
  now,
  onStart,
  onPause,
  onResume,
  onSwitchPumpSide,
  onEdit,
  onCancel,
  onRequestConfirmStop,
}: TimersSheetProps): React.ReactElement | null {
  const { t } = useLocalization();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [customLabel, setCustomLabel] = useState('');
  const [customMins, setCustomMins] = useState('10');
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const timers = snapshot?.timers ?? [];

  const handleQuickStart = async (input: StartActiveTimerInput) => {
    setError(null);
    try {
      await onStart(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Unable to start timer'));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={t('Timers & Goals')}
    >
      <button
        type="button"
        aria-label={t('Close')}
        onClick={onClose}
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div className="relative z-10 max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 text-text sm:rounded-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">{t('Timers & Goals')}</h2>
            <p className="text-xs text-text-muted">{t('Synced across devices')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted hover:bg-surface-muted hover:text-text"
          >
            <X size={18} />
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-danger bg-danger-soft px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}

        {/* Active sessions */}
        <div className="space-y-2.5">
          {snapshot?.sleep && (
            <div className="flex items-center justify-between rounded-[14px] border border-border bg-canvas p-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ActivityIcon type="sleep" size="sm" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{t('Sleeping')}</div>
                  <div className="text-xs text-text-muted truncate">
                    {snapshot.sleep.location || t('Open session')}
                  </div>
                </div>
              </div>
              <span className="text-base font-semibold tabular-nums text-primary">
                {formatClockDuration(
                  Math.max(0, Math.floor((now.getTime() - new Date(snapshot.sleep.startTime).getTime()) / 1000))
                )}
              </span>
            </div>
          )}

          {timers.map((timer) => {
            const fields = {
              isPaused: timer.isPaused,
              duration: timer.duration,
              currentStartTime: timer.currentStartTime ? new Date(timer.currentStartTime) : null,
              goalSeconds: timer.goalSeconds,
            };
            const elapsed = computeElapsedSeconds(fields, now);
            const remaining = computeRemainingSeconds(fields, now);
            const hasGoal = remaining !== null && timer.goalSeconds !== null;
            const goalReached = hasGoal && remaining === 0;
            const progressPct = hasGoal && timer.goalSeconds
              ? Math.min(100, Math.round((elapsed / timer.goalSeconds) * 100))
              : 0;
            const isLegacy = timer.id.startsWith('legacy:');

            return (
              <div
                key={timer.id}
                className={`rounded-[14px] border p-3.5 space-y-2.5 ${
                  goalReached ? 'border-warn bg-warn-soft' : 'border-border bg-canvas'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ActivityIcon type={iconForKind(timer.kind)} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">
                        {timer.label || t(timer.kind)}
                      </div>
                      <div className="text-xs text-text-muted">
                        {goalReached
                          ? t('Goal reached')
                          : timer.isPaused
                            ? t('Paused')
                            : hasGoal
                              ? t('Countdown running')
                              : t('Running')}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-lg font-semibold tabular-nums ${goalReached ? 'text-warn' : 'text-primary'}`}>
                      {hasGoal ? formatClockDuration(remaining!) : formatClockDuration(elapsed)}
                    </div>
                    {hasGoal && (
                      <div className="text-xs text-text-muted tabular-nums">
                        {formatClockDuration(elapsed)} / {formatClockDuration(timer.goalSeconds!)}
                      </div>
                    )}
                  </div>
                </div>

                {hasGoal && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className={`h-full rounded-full ${goalReached ? 'bg-warn' : 'bg-primary'}`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                )}

                {timer.kind === 'PUMP' && !isLegacy && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['LEFT', 'BOTH', 'RIGHT'] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => void onSwitchPumpSide(timer.id, side)}
                        className={`min-h-[36px] rounded-lg border text-xs font-medium ${
                          timer.activeSide === side
                            ? 'border-primary bg-primary-soft text-primary'
                            : 'border-border bg-surface text-text-muted'
                        }`}
                      >
                        {t(side)}
                      </button>
                    ))}
                  </div>
                )}

                {!isLegacy && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void (timer.isPaused ? onResume(timer.id) : onPause(timer.id))
                      }
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-text"
                    >
                      {timer.isPaused ? <Play size={14} /> : <Pause size={14} />}
                      {timer.isPaused ? t('Resume') : t('Pause')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingId((prev) => (prev === timer.id ? null : timer.id))
                      }
                      className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-border bg-surface px-3 text-xs font-medium text-text-muted"
                      aria-label={t('Edit time')}
                    >
                      <Pencil size={14} />
                    </button>
                    {timer.kind === 'WAKE_WINDOW' || timer.kind === 'CUSTOM' ? (
                      <button
                        type="button"
                        onClick={() => void onCancel(timer.id)}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-medium text-primary-fg"
                      >
                        <Square size={13} />
                        {t('Dismiss')}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void onCancel(timer.id)}
                          aria-label={t('Discard timer')}
                          className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-border bg-surface px-3 text-xs font-medium text-danger"
                        >
                          <Trash2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestConfirmStop(timer)}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-medium text-primary-fg"
                        >
                          <Square size={13} />
                          {t('Stop & Save')}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {editingId === timer.id && (
                  <TimerEditPopover
                    timer={timer}
                    onCancel={() => setEditingId(null)}
                    onSave={async (patch) => {
                      await onEdit(timer.id, patch);
                      setEditingId(null);
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* One-tap starters */}
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              {t('Start New Timer')}
            </h3>
            <button
              type="button"
              onClick={() => setShowCustomForm((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary"
            >
              <Plus size={14} />
              {t('Custom countdown')}
            </button>
          </div>

          {showCustomForm && (
            <form
              className="flex flex-wrap gap-2 rounded-xl border border-border bg-canvas p-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const mins = Math.max(1, Number.parseInt(customMins, 10) || 10);
                await handleQuickStart({
                  babyId,
                  kind: 'CUSTOM',
                  label: customLabel.trim() || t('Custom timer'),
                  goalSeconds: mins * 60,
                });
                setCustomLabel('');
                setShowCustomForm(false);
              }}
            >
              <input
                type="text"
                placeholder={t('Label (e.g. Bottle warmer)')}
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                className="min-h-[40px] min-w-[140px] flex-1 rounded-lg border border-border bg-surface px-2.5 text-xs text-text"
              />
              <input
                type="number"
                min="1"
                value={customMins}
                onChange={(e) => setCustomMins(e.target.value)}
                className="min-h-[40px] w-20 rounded-lg border border-border bg-surface px-2 text-xs text-text tabular-nums"
              />
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-primary px-3 text-xs font-medium text-primary-fg"
              >
                {t('Start')}
              </button>
            </form>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                void handleQuickStart({
                  babyId,
                  kind: 'WAKE_WINDOW',
                  label: t('Wake Window'),
                  goalSeconds: (wakeWindowMinutes ?? 120) * 60,
                })
              }
              className="flex min-h-[48px] items-center gap-2.5 rounded-[12px] border border-border bg-canvas px-3 text-left text-xs font-medium hover:bg-surface-muted"
            >
              <ActivityIcon type="sleep" size="sm" />
              <span className="truncate">{t('Wake Window')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void handleQuickStart({
                  babyId,
                  kind: 'PUMP',
                  label: t('Pump Session'),
                  activeSide: 'BOTH',
                  goalSeconds: 15 * 60,
                })
              }
              className="flex min-h-[48px] items-center gap-2.5 rounded-[12px] border border-border bg-canvas px-3 text-left text-xs font-medium hover:bg-surface-muted"
            >
              <ActivityIcon type="pump" size="sm" />
              <span className="truncate">{t('Pump')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void handleQuickStart({
                  babyId,
                  kind: 'PLAY',
                  playType: 'TUMMY_TIME',
                  label: t('Tummy Time'),
                  goalSeconds: 10 * 60,
                })
              }
              className="flex min-h-[48px] items-center gap-2.5 rounded-[12px] border border-border bg-canvas px-3 text-left text-xs font-medium hover:bg-surface-muted"
            >
              <ActivityIcon type="play" size="sm" />
              <span className="truncate">{t('Tummy Time')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void handleQuickStart({
                  babyId,
                  kind: 'BATH',
                  label: t('Bath Time'),
                })
              }
              className="flex min-h-[48px] items-center gap-2.5 rounded-[12px] border border-border bg-canvas px-3 text-left text-xs font-medium hover:bg-surface-muted"
            >
              <ActivityIcon type="bath" size="sm" />
              <span className="truncate">{t('Bath')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
