'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import {
  formatMinutesRange,
  getAgeGuidance,
  type AgeGuidanceBracket,
} from '@/src/lib/age-guidance';
import { AgeGuidanceDrawer } from './AgeGuidanceDrawer';

export function getAgeDismissStorageKey(babyId: string, bracketId: string): string {
  return `sprout:dismissedAgeBracket:${babyId}:${bracketId}`;
}

export interface AgeGuidanceCardViewProps {
  bracket: AgeGuidanceBracket;
  isApplied: boolean;
  onApplyWakeWindow: () => void;
  onStartWakeWindow: () => void;
  onOpenDrawer: () => void;
  onDismiss: () => void;
}

export function AgeGuidanceCardView({
  bracket,
  isApplied,
  onApplyWakeWindow,
  onStartWakeWindow,
  onOpenDrawer,
  onDismiss,
}: AgeGuidanceCardViewProps): React.ReactElement {
  const { t } = useLocalization();
  const rangeLabel = formatMinutesRange(
    bracket.wakeWindowMinMinutes,
    bracket.wakeWindowMaxMinutes
  );

  return (
    <section
      aria-label={`${t('Suggested for')} ${t(bracket.label)}`}
      className="mx-4 rounded-[14px] border border-border bg-primary-soft p-3.5 text-text"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <div className="text-xs font-semibold text-primary">
            {t('Suggested for')} {t(bracket.label)}
          </div>
          <p className="text-xs leading-relaxed text-text">
            {t('Typical wake window')}{' '}
            <span className="font-semibold tabular-nums">{rangeLabel}</span> ·{' '}
            {bracket.typicalNapsPerDay} {t('naps/day')} ·{' '}
            <span className="tabular-nums">{bracket.typicalDailySleepHours}</span>{' '}
            {t('total sleep')}.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('Dismiss age suggestion')}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface hover:text-text"
        >
          <X size={15} />
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {isApplied ? (
          <button
            type="button"
            onClick={onStartWakeWindow}
            className="min-h-[36px] rounded-lg bg-primary px-3 text-xs font-medium text-primary-fg"
          >
            {t('Start wake window now')}
          </button>
        ) : (
          <button
            type="button"
            onClick={onApplyWakeWindow}
            className="min-h-[36px] rounded-lg bg-primary px-3 text-xs font-medium text-primary-fg"
          >
            {t('Apply wake window')} ({bracket.wakeWindowDefaultMinutes}m)
          </button>
        )}
        <button
          type="button"
          onClick={onOpenDrawer}
          className="min-h-[36px] rounded-lg px-2.5 text-xs font-medium text-primary hover:bg-surface/60"
        >
          {t('Milestones & solids')} →
        </button>
      </div>

      <p className="mt-2 text-xs text-text-muted">
        {t('A general reference only — every baby differs.')}
      </p>
    </section>
  );
}

export interface AgeGuidanceCardProps {
  babyId: string;
  birthDate: Date | string;
  currentWakeWindowMinutes?: number | null;
  onUpdateBaby: (patch: {
    wakeWindowMinutes?: number | null;
    feedWarningTime?: string;
    diaperWarningTime?: string;
  }) => Promise<void>;
  onStartWakeWindow: (goalMinutes: number) => Promise<void>;
  onLogMilestone: () => void;
  onLogFood: () => void;
}

export function AgeGuidanceCard({
  babyId,
  birthDate,
  currentWakeWindowMinutes,
  onUpdateBaby,
  onStartWakeWindow,
  onLogMilestone,
  onLogFood,
}: AgeGuidanceCardProps): React.ReactElement | null {
  const { t } = useLocalization();
  const { bracket } = getAgeGuidance(birthDate);
  const dismissKey = getAgeDismissStorageKey(babyId, bracket.id);
  const [dismissed, setDismissed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [applied, setApplied] = useState(
    currentWakeWindowMinutes === bracket.wakeWindowDefaultMinutes
  );
  const [undoPrevious, setUndoPrevious] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(dismissKey) === '1');
    } catch {
      setDismissed(false);
    }
  }, [dismissKey]);

  useEffect(() => {
    setApplied(currentWakeWindowMinutes === bracket.wakeWindowDefaultMinutes);
  }, [currentWakeWindowMinutes, bracket.wakeWindowDefaultMinutes]);

  if (dismissed) return null;

  return (
    <>
      <AgeGuidanceCardView
        bracket={bracket}
        isApplied={applied}
        onApplyWakeWindow={async () => {
          setUndoPrevious(currentWakeWindowMinutes ?? null);
          await onUpdateBaby({ wakeWindowMinutes: bracket.wakeWindowDefaultMinutes });
          setApplied(true);
        }}
        onStartWakeWindow={() => {
          void onStartWakeWindow(currentWakeWindowMinutes ?? bracket.wakeWindowDefaultMinutes);
        }}
        onOpenDrawer={() => setDrawerOpen(true)}
        onDismiss={() => {
          try {
            localStorage.setItem(dismissKey, '1');
          } catch {
            // ignore storage errors
          }
          setDismissed(true);
        }}
      />

      {undoPrevious !== undefined && (
        <div className="mx-4 mt-1 flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-muted">
          <span>{t('Wake window updated')}</span>
          <button
            type="button"
            className="font-medium text-primary"
            onClick={async () => {
              await onUpdateBaby({ wakeWindowMinutes: undoPrevious });
              setApplied(false);
              setUndoPrevious(undefined);
            }}
          >
            {t('Undo')}
          </button>
        </div>
      )}

      <AgeGuidanceDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        bracket={bracket}
        onApplyFeedInterval={async (feedWarningTime) => {
          await onUpdateBaby({ feedWarningTime });
          setDrawerOpen(false);
        }}
        onApplyDiaperInterval={async (diaperWarningTime) => {
          await onUpdateBaby({ diaperWarningTime });
          setDrawerOpen(false);
        }}
        onLogMilestone={() => onLogMilestone()}
        onLogFood={onLogFood}
      />
    </>
  );
}
