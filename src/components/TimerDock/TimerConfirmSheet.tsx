'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { ActiveTimerResponse } from '@/app/api/types';
import { useLocalization } from '@/src/context/localization';
import { computeElapsedSeconds } from '@/src/lib/timers/lifecycle';
import { readCachedDefaultBottleUnit } from '@/src/utils/defaultBottleUnit';

export async function submitConfirmedTimerLog(params: {
  timerId: string;
  endpoint: string;
  payload: Record<string, unknown>;
  authToken: string | null;
  deleteAfterSave: (id: string) => Promise<void>;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const f = params.fetchImpl ?? fetch;
  try {
    const res = await f(params.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.authToken ? { Authorization: `Bearer ${params.authToken}` } : {}),
      },
      body: JSON.stringify(params.payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Failed to save log (HTTP ${res.status})` };
    }
    await params.deleteAfterSave(params.timerId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export interface TimerConfirmSheetProps {
  timer: ActiveTimerResponse;
  onClose: () => void;
  onSaved: () => void;
  deleteAfterSave: (id: string) => Promise<void>;
}

function toLocalDateTimeValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TimerConfirmSheet({
  timer,
  onClose,
  onSaved,
  deleteAfterSave,
}: TimerConfirmSheetProps): React.ReactElement {
  const { t } = useLocalization();
  const now = new Date();
  const elapsedSec = computeElapsedSeconds(
    {
      isPaused: timer.isPaused,
      duration: timer.duration,
      currentStartTime: timer.currentStartTime ? new Date(timer.currentStartTime) : null,
      goalSeconds: timer.goalSeconds,
    },
    now
  );
  const defaultMinutes = Math.max(1, Math.round(elapsedSec / 60));

  const [startLocal, setStartLocal] = useState(toLocalDateTimeValue(timer.sessionStartTime));
  const [durationMinutes, setDurationMinutes] = useState(String(defaultMinutes));
  const [notes, setNotes] = useState(timer.notes || '');
  const [pumpAction, setPumpAction] = useState<'STORED' | 'FED' | 'DISCARDED'>('STORED');
  const [leftAmount, setLeftAmount] = useState('');
  const [rightAmount, setRightAmount] = useState('');
  const [bottleType, setBottleType] = useState('Formula');
  const [bottleAmount, setBottleAmount] = useState('');
  const [soapUsed, setSoapUsed] = useState(true);
  const [shampooUsed, setShampooUsed] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const startIso = startLocal ? new Date(startLocal).toISOString() : timer.sessionStartTime;
    const parsedMins = Number.parseInt(durationMinutes, 10);
    const mins = Number.isFinite(parsedMins) ? Math.max(0, parsedMins) : 0;
    const endIso = new Date(new Date(startIso).getTime() + mins * 60_000).toISOString();
    const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
    const defaultUnit = readCachedDefaultBottleUnit();
    const parseAmount = (raw: string): number | null => {
      if (!raw.trim()) return null;
      const num = Number.parseFloat(raw);
      return Number.isFinite(num) && num >= 0 ? num : null;
    };

    let endpoint = '/api/play-log';
    let payload: Record<string, unknown> = { babyId: timer.babyId };

    if (timer.kind === 'PUMP') {
      endpoint = '/api/pump-log';
      const l = parseAmount(leftAmount);
      const r = parseAmount(rightAmount);
      const total = (l ?? 0) + (r ?? 0);
      payload = {
        babyId: timer.babyId,
        startTime: startIso,
        endTime: endIso,
        duration: mins,
        pumpAction,
        leftAmount: l,
        rightAmount: r,
        totalAmount: total > 0 ? total : null,
        unitAbbr: l !== null || r !== null ? defaultUnit : null,
        notes: notes || null,
      };
    } else if (timer.kind === 'BOTTLE') {
      endpoint = '/api/feed-log';
      const amt = parseAmount(bottleAmount);
      payload = {
        babyId: timer.babyId,
        time: startIso,
        type: 'BOTTLE',
        bottleType,
        amount: amt,
        unitAbbr: amt !== null ? defaultUnit : null,
        duration: mins,
        notes: notes || null,
      };
    } else if (timer.kind === 'BATH') {
      endpoint = '/api/bath-log';
      payload = {
        babyId: timer.babyId,
        time: startIso,
        duration: mins,
        soapUsed,
        shampooUsed,
        notes: notes || null,
      };
    } else {
      endpoint = '/api/play-log';
      payload = {
        babyId: timer.babyId,
        startTime: startIso,
        endTime: endIso,
        duration: mins,
        type: timer.playType || 'TUMMY_TIME',
        activities: timer.subCategory || timer.label || null,
        notes: notes || null,
      };
    }

    const result = await submitConfirmedTimerLog({
      timerId: timer.id,
      endpoint,
      payload,
      authToken: token,
      deleteAfterSave,
    });
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error || t('Failed to save log'));
      return;
    }
    onSaved();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={t('Save timer entry')}
    >
      <button
        type="button"
        aria-label={t('Close')}
        onClick={onClose}
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <form
        onSubmit={handleConfirm}
        className="relative z-10 w-full max-w-md space-y-4 rounded-t-2xl border border-border bg-surface p-5 text-text sm:rounded-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">
              {t('Confirm')} {timer.label || t(timer.kind)}
            </h2>
            <p className="text-xs text-text-muted">
              {t('Edit times or details before saving')}
            </p>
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

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-xs font-medium text-text-muted">
            <span>{t('Start time')}</span>
            <input
              type="datetime-local"
              value={startLocal}
              onChange={(e) => setStartLocal(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-xs text-text tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-text-muted">
            <span>{t('Duration (min)')}</span>
            <input
              type="number"
              min="0"
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-sm text-text tabular-nums"
            />
          </label>
        </div>

        {timer.kind === 'PUMP' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(['STORED', 'FED', 'DISCARDED'] as const).map((act) => (
                <button
                  key={act}
                  type="button"
                  onClick={() => setPumpAction(act)}
                  className={`min-h-[44px] rounded-xl border text-xs font-medium transition-colors ${
                    pumpAction === act
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border bg-canvas text-text-muted'
                  }`}
                >
                  {t(act)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-medium text-text-muted">
                <span>{t('Left amount')}</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={leftAmount}
                  onChange={(e) => setLeftAmount(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-sm text-text tabular-nums"
                />
              </label>
              <label className="space-y-1 text-xs font-medium text-text-muted">
                <span>{t('Right amount')}</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={rightAmount}
                  onChange={(e) => setRightAmount(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-sm text-text tabular-nums"
                />
              </label>
            </div>
          </div>
        )}

        {timer.kind === 'BOTTLE' && (
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium text-text-muted">
              <span>{t('Bottle type')}</span>
              <select
                value={bottleType}
                onChange={(e) => setBottleType(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-sm text-text"
              >
                <option value="Formula">{t('Formula')}</option>
                <option value="Breast Milk">{t('Breast Milk')}</option>
                <option value="Formula/Breast">{t('Formula/Breast')}</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-text-muted">
              <span>{t('Amount')}</span>
              <input
                type="number"
                step="any"
                min="0"
                value={bottleAmount}
                onChange={(e) => setBottleAmount(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-sm text-text tabular-nums"
              />
            </label>
          </div>
        )}

        {timer.kind === 'BATH' && (
          <div className="flex gap-3">
            <label className="flex min-h-[44px] flex-1 items-center gap-2 rounded-xl border border-border bg-canvas px-3 text-xs font-medium text-text">
              <input
                type="checkbox"
                checked={soapUsed}
                onChange={(e) => setSoapUsed(e.target.checked)}
                className="accent-[var(--st-primary)]"
              />
              {t('Soap used')}
            </label>
            <label className="flex min-h-[44px] flex-1 items-center gap-2 rounded-xl border border-border bg-canvas px-3 text-xs font-medium text-text">
              <input
                type="checkbox"
                checked={shampooUsed}
                onChange={(e) => setShampooUsed(e.target.checked)}
                className="accent-[var(--st-primary)]"
              />
              {t('Shampoo used')}
            </label>
          </div>
        )}

        <label className="block space-y-1 text-xs font-medium text-text-muted">
          <span>{t('Notes')}</span>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('Optional notes')}
            className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-sm text-text"
          />
        </label>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-border bg-surface-muted px-4 text-sm font-medium text-text"
          >
            {t('Keep running')}
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] flex-1 rounded-xl bg-primary px-4 text-sm font-medium text-primary-fg disabled:opacity-60"
          >
            {submitting ? t('Saving...') : t('Save entry')}
          </button>
        </div>
      </form>
    </div>
  );
}
