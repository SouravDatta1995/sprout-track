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
}

/**
 * Compact dark-room glass pill row beneath TimerBlocks for active,
 * previously logged medications (`lastTime !== null`). Hidden completely
 * when toggled off or when no medication has a logged dose yet.
 */
export function MedicationStrip({ medications, show, iconColor }: MedicationStripProps) {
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

        return (
          <Link
            key={item.key}
            href={item.openUrl}
            className={`nursery-med-pill nursery-med-pill--${item.state}`}
            aria-label={label}
            title={label}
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
        );
      })}
    </div>
  );
}
