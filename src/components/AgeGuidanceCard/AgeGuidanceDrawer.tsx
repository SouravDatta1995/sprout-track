'use client';

import React from 'react';
import { X } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import {
  formatMinutesAsWarningTime,
  formatMinutesRange,
  type AgeGuidanceBracket,
} from '@/src/lib/age-guidance';

export interface AgeGuidanceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  bracket: AgeGuidanceBracket;
  onApplyFeedInterval: (warningTime: string) => Promise<void>;
  onApplyDiaperInterval: (warningTime: string) => Promise<void>;
  onLogMilestone: (title?: string) => void;
  onLogFood: () => void;
}

export function AgeGuidanceDrawer({
  isOpen,
  onClose,
  bracket,
  onApplyFeedInterval,
  onApplyDiaperInterval,
  onLogMilestone,
  onLogFood,
}: AgeGuidanceDrawerProps): React.ReactElement | null {
  const { t } = useLocalization();
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={t('Age guidance')}
    >
      <button
        type="button"
        aria-label={t('Close')}
        onClick={onClose}
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div className="relative z-10 max-h-[85vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 text-text sm:rounded-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">
              {t('Suggested for')} {t(bracket.label)}
            </h2>
            <p className="mt-0.5 text-xs text-text-muted">
              {t('General reference ranges — every baby develops at their own pace. Not medical advice.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-surface-muted hover:text-text"
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-canvas p-3 text-center">
          <div>
            <div className="text-xs text-text-muted">{t('Wake window')}</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums">
              {formatMinutesRange(bracket.wakeWindowMinMinutes, bracket.wakeWindowMaxMinutes)}
            </div>
          </div>
          <div>
            <div className="text-xs text-text-muted">{t('Daily sleep')}</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums">
              {bracket.typicalDailySleepHours}
            </div>
          </div>
          <div>
            <div className="text-xs text-text-muted">{t('Naps / day')}</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums">
              {bracket.typicalNapsPerDay}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            {t('Reminder intervals')}
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void onApplyFeedInterval(formatMinutesAsWarningTime(bracket.typicalFeedIntervalMinutes))}
              className="min-h-[44px] rounded-xl border border-border bg-canvas px-3 py-2 text-left text-xs font-medium hover:bg-primary-soft hover:text-primary"
            >
              <div className="text-text-muted">{t('Feed interval')}</div>
              <div className="font-semibold tabular-nums">
                {t('Apply')} {formatMinutesAsWarningTime(bracket.typicalFeedIntervalMinutes)}
              </div>
            </button>
            <button
              type="button"
              onClick={() => void onApplyDiaperInterval(formatMinutesAsWarningTime(bracket.typicalDiaperIntervalMinutes))}
              className="min-h-[44px] rounded-xl border border-border bg-canvas px-3 py-2 text-left text-xs font-medium hover:bg-primary-soft hover:text-primary"
            >
              <div className="text-text-muted">{t('Diaper interval')}</div>
              <div className="font-semibold tabular-nums">
                {t('Apply')} {formatMinutesAsWarningTime(bracket.typicalDiaperIntervalMinutes)}
              </div>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            {t('Solids & nutrition')}
          </h3>
          <div className="rounded-xl border border-border bg-canvas p-3 space-y-2">
            <p className="text-xs leading-relaxed text-text">{t(bracket.solidsNote)}</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogFood();
              }}
              className="min-h-[36px] rounded-lg border border-border bg-surface px-3 text-xs font-medium text-primary hover:bg-primary-soft"
            >
              {t('Log Food')} →
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            {t('Milestones to notice')}
          </h3>
          <ul className="space-y-2">
            {bracket.milestones.map((m) => (
              <li
                key={m}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-3 py-2.5"
              >
                <span className="text-xs text-text">{t(m)}</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLogMilestone(m);
                  }}
                  className="shrink-0 min-h-[34px] rounded-lg bg-primary-soft px-2.5 text-xs font-medium text-primary"
                >
                  {t('Log Milestone')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
