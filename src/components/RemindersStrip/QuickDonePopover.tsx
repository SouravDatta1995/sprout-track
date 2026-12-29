'use client';

import React, { useState } from 'react';
import { Clock } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import type { ReminderItem } from '@/src/lib/reminders/status';

export const QUICK_TIME_OPTIONS = [
  { labelKey: 'Now', minutesAgo: 0 },
  { labelKey: '15m ago', minutesAgo: 15 },
  { labelKey: '30m ago', minutesAgo: 30 },
  { labelKey: '1h ago', minutesAgo: 60 },
] as const;

export const DRIFT_TIME_OPTIONS = [
  { labelKey: '15m ago', minutesAgo: 15 },
  { labelKey: '30m ago', minutesAgo: 30 },
  { labelKey: '1h ago', minutesAgo: 60 },
  { labelKey: '2h ago', minutesAgo: 120 },
] as const;

type DiaperChoice = 'WET' | 'DIRTY' | 'BOTH';

export function minutesAgoIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

export interface QuickDonePopoverProps {
  item: ReminderItem;
  babyId: string;
  initialMinutesAgo?: number | null;
  onClose: () => void;
  onPrefill: (item: ReminderItem, isoTime: string) => void;
  onCustom: (item: ReminderItem) => void;
  onSaved: (createdId: string | null, item: ReminderItem) => void;
}

/**
 * Compact inline quick-log chips for RemindersStrip (`Done ▾` and Overdue Drift Guard):
 * - Feed: opens FeedForm prefilled with the selected past timestamp (protects volume & milk balance).
 * - Diaper: pick Wet / Dirty / Both + timestamp to POST directly to /api/diaper-log.
 * - Medicine: if typicalDoseSize & unitAbbr exist, POST directly to /api/medicine-log;
 *   otherwise open MedicineForm prefilled with the selected past timestamp.
 */
export function QuickDonePopover({
  item,
  babyId,
  initialMinutesAgo = null,
  onClose,
  onPrefill,
  onCustom,
  onSaved,
}: QuickDonePopoverProps): React.ReactElement {
  const { t } = useLocalization();
  const [diaperType, setDiaperType] = useState<DiaperChoice>('WET');
  const [selectedMinutes, setSelectedMinutes] = useState<number | null>(initialMinutesAgo);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canInstantMed =
    item.kind === 'medicine' &&
    Boolean(item.medicineId) &&
    typeof item.typicalDoseSize === 'number' &&
    item.typicalDoseSize > 0;

  const submitQuickTime = async (minutesAgo: number) => {
    const iso = minutesAgoIso(minutesAgo);
    if (item.kind === 'feed') {
      onPrefill(item, iso);
      onClose();
      return;
    }

    if (item.kind === 'medicine' && !canInstantMed) {
      onPrefill(item, iso);
      onClose();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      const url = item.kind === 'diaper' ? '/api/diaper-log' : '/api/medicine-log';
      const body =
        item.kind === 'diaper'
          ? { babyId, time: iso, type: diaperType }
          : {
              babyId,
              medicineId: item.medicineId,
              time: iso,
              doseAmount: item.typicalDoseSize,
              unitAbbr: item.unitAbbr ?? undefined,
              scheduledFor: item.activeSlotKey ?? undefined,
            };

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: { id?: string };
        error?: string;
      };
      if (!res.ok || !json.success) {
        setError(json.error || t('Could not save log'));
        setSubmitting(false);
        return;
      }
      onSaved(json.data?.id ?? null, item);
      onClose();
    } catch {
      setError(t('Could not save log'));
      setSubmitting(false);
    }
  };

  return (
    <div
      className="mt-2 rounded-lg border border-border bg-surface-muted p-2 text-xs"
      role="group"
      aria-label={t('When did this happen?')}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-text-muted">
        <span className="inline-flex items-center gap-1 font-medium text-text">
          <Clock className="h-3 w-3" aria-hidden="true" />
          {item.kind === 'feed'
            ? t('Prefill feed time')
            : item.kind === 'medicine' && canInstantMed
              ? `${t('Log')} ${item.doseLabel ?? item.typicalDoseSize}`
              : t('When did it happen?')}
        </span>
        <button
          type="button"
          className="text-[11px] text-text-muted hover:text-text"
          onClick={onClose}
        >
          {t('Cancel')}
        </button>
      </div>

      {item.kind === 'diaper' && (
        <div className="mb-1.5 flex flex-wrap gap-1">
          {(['WET', 'DIRTY', 'BOTH'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              onClick={() => setDiaperType(choice)}
              className={
                diaperType === choice
                  ? 'rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-fg'
                  : 'rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-text'
              }
            >
              {choice === 'WET' ? t('Wet') : choice === 'DIRTY' ? t('Dirty') : t('Both')}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1">
        {QUICK_TIME_OPTIONS.map((opt) => (
          <button
            key={opt.labelKey}
            type="button"
            disabled={submitting}
            onClick={() => {
              setSelectedMinutes(opt.minutesAgo);
              void submitQuickTime(opt.minutesAgo);
            }}
            className={
              selectedMinutes === opt.minutesAgo
                ? 'rounded-full bg-primary-soft px-2 py-1 text-[11px] font-medium text-primary'
                : 'rounded-full border border-border bg-surface px-2 py-1 text-[11px] font-medium text-text hover:bg-primary-soft'
            }
          >
            {t(opt.labelKey)}
          </button>
        ))}
        <button
          type="button"
          disabled={submitting}
          onClick={() => {
            onCustom(item);
            onClose();
          }}
          className="rounded-full border border-border bg-surface px-2 py-1 text-[11px] font-medium text-text-muted hover:text-text"
        >
          {t('Custom')}
        </button>
      </div>

      {error && (
        <p className="mt-1 text-[11px] text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
