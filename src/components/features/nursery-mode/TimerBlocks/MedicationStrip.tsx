'use client';

import Link from 'next/link';
import { BellOff } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import type { ReminderItem } from '@/src/lib/reminders/status';
import {
  ReminderProgressBar,
  formatReminderMeta,
  isReminderSnoozed,
} from '@/src/components/ui/reminder-progress';
import { filterLoggedMedications, formatMedicationPillStatus } from '@/src/utils/nursery/timerBlocks';
import { Icon } from '../icons';
import './timer-blocks.css';

export interface MedicationStripProps {
  readonly medications: readonly ReminderItem[];
  readonly show: boolean;
  readonly iconColor?: string;
  readonly onMarkGiven?: (item: ReminderItem) => Promise<void>;
}

/**
 * Compact dark-room glass pill row beneath TimerBlocks for active,
 * previously logged medications (`lastTime !== null`).
 * Shows a one-tap **Mark Given** button ONLY when `typicalDoseSize > 0`
 * (matching notification dose-safety rules in timerCheck.ts).
 */
export function MedicationStrip({
  medications,
  show,
  iconColor,
  onMarkGiven,
}: MedicationStripProps) {
  const { t } = useLocalization();
  if (!show) return null;

  const logged = filterLoggedMedications(medications);
  if (logged.length === 0) return null;

  return (
    <div className="nursery-meds" role="region" aria-label={t('Medications')}>
      {logged.map((item) => {
        const statusText = formatMedicationPillStatus(item, t);
        const fullMeta = formatReminderMeta(item, t);
        const snoozed = isReminderSnoozed(item.snoozedUntil);
        const label = fullMeta ? `${item.label}, ${fullMeta}` : item.label;
        const canQuickMark =
          Boolean(onMarkGiven) &&
          typeof item.typicalDoseSize === 'number' &&
          item.typicalDoseSize > 0;

        return (
          <div
            key={item.key}
            className={`nursery-med-pill nursery-med-pill--${item.state}`}
          >
            <Link
              href={item.openUrl}
              aria-label={label}
              title={label}
              className="flex min-w-0 flex-1 items-center gap-2"
            >
              <span
                className="nursery-med-icon"
                style={iconColor ? { color: iconColor } : undefined}
                aria-hidden="true"
              >
                <Icon n="pill" s={14} />
              </span>
              <span className="nursery-med-name truncate">{item.label}</span>
              <span className="nursery-med-bar" aria-hidden="true">
                <ReminderProgressBar
                  progress={item.progress}
                  state={item.state}
                  variant="nursery"
                  size="sm"
                />
              </span>
              {statusText && (
                <span className="nursery-med-status">
                  {statusText}
                  {typeof item.dosesScheduledToday === 'number' && item.dosesScheduledToday > 0
                    ? ` · ${item.dosesGivenToday ?? 0}/${item.dosesScheduledToday}`
                    : ''}
                </span>
              )}
              {snoozed && (
                <BellOff size={11} className="nursery-med-snooze" aria-hidden="true" />
              )}
            </Link>

            {canQuickMark && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onMarkGiven?.(item);
                }}
                className="ml-1 shrink-0 rounded-md border border-[var(--st-border)] bg-[var(--st-primary-soft)] px-2 py-1 text-xs font-medium text-[var(--st-primary)] hover:bg-[var(--st-primary)] hover:text-[var(--st-primary-fg)]"
                style={{ minHeight: 32 }}
              >
                {t('Mark Given')}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
