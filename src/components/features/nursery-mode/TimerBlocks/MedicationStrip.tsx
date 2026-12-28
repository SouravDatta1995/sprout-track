'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BellOff, ChevronDown } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import type { ReminderItem } from '@/src/lib/reminders/status';
import {
  ReminderProgressBar,
  formatReminderMeta,
  isReminderSnoozed,
} from '@/src/components/ui/reminder-progress';
import {
  formatMedicationPillStatus,
  partitionNurseryMedications,
} from '@/src/utils/nursery/timerBlocks';
import { Icon } from '../icons';
import './timer-blocks.css';

export interface MedicationStripProps {
  readonly medications: readonly ReminderItem[];
  readonly show: boolean;
  readonly iconColor?: string;
  readonly onMarkGiven?: (item: ReminderItem) => Promise<void>;
}

export interface MedicationStripContentProps {
  readonly medications: readonly ReminderItem[];
  readonly showUpcoming: boolean;
  readonly onToggleUpcoming: () => void;
  readonly iconColor?: string;
  readonly onMarkGiven?: (item: ReminderItem) => Promise<void>;
}

/**
 * Pure compact medication strip renderer for Nursery Mode:
 * - Overdue / due medications always appear first (never buried alphabetically).
 * - Upcoming / on-track medications collapse behind a single sleek toggle row
 *   so Feed, Diaper, Sleep, and Pump cards stay visible on mobile screens.
 * - **Mark Given** renders only when `typicalDoseSize > 0` (dose-safety rule).
 */
export function MedicationStripContent({
  medications,
  showUpcoming,
  onToggleUpcoming,
  iconColor,
  onMarkGiven,
}: MedicationStripContentProps) {
  const { t } = useLocalization();
  const { urgent, upcoming } = partitionNurseryMedications(medications);
  if (urgent.length === 0 && upcoming.length === 0) return null;

  const renderRow = (item: ReminderItem) => {
    const statusText = formatMedicationPillStatus(item, t);
    const fullMeta = formatReminderMeta(item, t);
    const snoozed = isReminderSnoozed(item.snoozedUntil);
    const label = fullMeta ? `${item.label}, ${fullMeta}` : item.label;
    const canQuickMark =
      Boolean(onMarkGiven) &&
      typeof item.typicalDoseSize === 'number' &&
      item.typicalDoseSize > 0;
    const countLabel =
      typeof item.dosesScheduledToday === 'number' && item.dosesScheduledToday > 0
        ? ` · ${item.dosesGivenToday ?? 0}/${item.dosesScheduledToday}`
        : '';
    const carryOverText =
      item.scheduleMode !== 'count_gap' && item.carryOver && item.activeSlotTime
        ? ` · ${
            !item.activeSlotDateKey ||
            item.activeSlotDateKey === item.habitDays?.[item.habitDays.length - 2]?.dateKey
              ? t('Yesterday')
              : item.activeSlotDateKey.slice(5)
          } ${item.activeSlotTime}`
        : '';

    return (
      <div
        key={item.key}
        className={`nursery-med-pill nursery-med-pill--${item.state}`}
      >
        <Link
          href={item.openUrl}
          aria-label={label}
          title={label}
          className="nursery-med-link"
        >
          <span
            className="nursery-med-icon"
            style={iconColor ? { color: iconColor } : undefined}
            aria-hidden="true"
          >
            <Icon n="pill" s={14} />
          </span>
          <span className="nursery-med-info">
            <span className="nursery-med-name">{item.label}</span>
            {statusText && (
              <span className="nursery-med-status">
                {statusText}
                {carryOverText}
                {countLabel}
              </span>
            )}
          </span>
          {snoozed && (
            <BellOff size={12} className="nursery-med-snooze" aria-hidden="true" />
          )}
        </Link>

        {canQuickMark && (
          <button
            type="button"
            className="nursery-med-mark-btn"
            onClick={(e) => {
              e.stopPropagation();
              void onMarkGiven?.(item);
            }}
          >
            {t('Mark Given')}
          </button>
        )}

        <div className="nursery-med-progress" aria-hidden="true">
          <ReminderProgressBar
            progress={item.progress}
            state={item.state}
            variant="nursery"
            size="sm"
          />
        </div>
      </div>
    );
  };

  const nextUpcoming = upcoming[0];
  const nextStatus = nextUpcoming ? formatMedicationPillStatus(nextUpcoming, t) : '';

  return (
    <div className="nursery-meds" role="region" aria-label={t('Medications')}>
      {urgent.length > 0 && (
        <div className="nursery-meds-list">{urgent.map(renderRow)}</div>
      )}

      {upcoming.length > 0 && (
        <>
          <button
            type="button"
            className="nursery-med-toggle"
            aria-expanded={showUpcoming}
            aria-controls="nursery-upcoming-meds"
            onClick={onToggleUpcoming}
          >
            <span className="nursery-med-toggle-label">
              <span>{t('Medications')}</span>
              <span className="nursery-med-toggle-count">{upcoming.length}</span>
              {nextUpcoming && !showUpcoming && (
                <span className="nursery-med-toggle-next">
                  · {nextUpcoming.label}
                  {nextStatus ? ` ${nextStatus}` : ''}
                </span>
              )}
            </span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={showUpcoming ? 'nursery-med-chevron open' : 'nursery-med-chevron'}
            />
          </button>

          {showUpcoming && (
            <div id="nursery-upcoming-meds" className="nursery-meds-list">
              {upcoming.map(renderRow)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Compact dark-room medication strip beneath TimerBlocks for active,
 * previously logged medications.
 */
export function MedicationStrip({
  medications,
  show,
  iconColor,
  onMarkGiven,
}: MedicationStripProps) {
  const [showUpcoming, setShowUpcoming] = useState(false);
  if (!show) return null;

  return (
    <MedicationStripContent
      medications={medications}
      showUpcoming={showUpcoming}
      onToggleUpcoming={() => setShowUpcoming((prev) => !prev)}
      iconColor={iconColor}
      onMarkGiven={onMarkGiven}
    />
  );
}
