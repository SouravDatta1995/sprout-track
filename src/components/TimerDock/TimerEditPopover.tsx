'use client';

import React, { useState } from 'react';
import type { ActiveTimerResponse, ChimeSound } from '@/app/api/types';
import { useLocalization } from '@/src/context/localization';
import { resolveChimeSound } from '@/src/lib/timers/sound';
import type { TimerEditPatch } from '@/src/lib/timers/types';
import { ChimeControls } from './ChimeControls';

export interface TimerEditPopoverProps {
  timer: ActiveTimerResponse;
  onSave: (patch: TimerEditPatch) => Promise<void>;
  onCancel: () => void;
  onTestSound?: (sound: ChimeSound) => void;
}

function toLocalDateTimeValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TimerEditPopover({
  timer,
  onSave,
  onCancel,
  onTestSound,
}: TimerEditPopoverProps): React.ReactElement {
  const { t } = useLocalization();
  const [startLocal, setStartLocal] = useState(toLocalDateTimeValue(timer.sessionStartTime));
  const [goalMinutes, setGoalMinutes] = useState(
    timer.goalSeconds ? String(Math.round(timer.goalSeconds / 60)) : ''
  );
  const [label, setLabel] = useState(timer.label || '');
  const [chimeIntervalSeconds, setChimeIntervalSeconds] = useState<number | null>(
    timer.chimeIntervalSeconds ?? null
  );
  const [chimeSound, setChimeSound] = useState<ChimeSound>(
    resolveChimeSound(timer.chimeSound)
  );
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedGoal = goalMinutes.trim() ? Math.max(1, Number.parseInt(goalMinutes, 10)) : null;
      await onSave({
        label: label.trim() || null,
        sessionStartTime: startLocal ? new Date(startLocal).toISOString() : undefined,
        goalSeconds: parsedGoal ? parsedGoal * 60 : null,
        chimeIntervalSeconds,
        chimeSound,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="mt-2 space-y-2.5 rounded-xl border border-border bg-canvas p-3">
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs font-medium text-text-muted">
          <span>{t('Start time')}</span>
          <input
            type="datetime-local"
            value={startLocal}
            onChange={(e) => setStartLocal(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-border bg-surface px-2 text-xs text-text tabular-nums"
          />
        </label>
        <label className="space-y-1 text-xs font-medium text-text-muted">
          <span>{t('Goal (min)')}</span>
          <input
            type="number"
            min="1"
            placeholder={t('None')}
            value={goalMinutes}
            onChange={(e) => setGoalMinutes(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-border bg-surface px-2 text-xs text-text tabular-nums"
          />
        </label>
      </div>
      {timer.kind === 'CUSTOM' && (
        <label className="block space-y-1 text-xs font-medium text-text-muted">
          <span>{t('Label')}</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-border bg-surface px-2.5 text-xs text-text"
          />
        </label>
      )}
      <ChimeControls
        compact
        intervalSeconds={chimeIntervalSeconds}
        sound={chimeSound}
        onChangeInterval={setChimeIntervalSeconds}
        onChangeSound={setChimeSound}
        onTestSound={(sound) => onTestSound?.(sound)}
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[36px] rounded-lg border border-border bg-surface px-3 text-xs font-medium text-text-muted"
        >
          {t('Cancel')}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="min-h-[36px] rounded-lg bg-primary px-3 text-xs font-medium text-primary-fg disabled:opacity-60"
        >
          {saving ? t('Saving...') : t('Update')}
        </button>
      </div>
    </form>
  );
}
