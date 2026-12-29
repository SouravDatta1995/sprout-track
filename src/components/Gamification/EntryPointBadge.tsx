'use client';

import React from 'react';
import { useLocalization } from '@/src/context/localization';
import type { EntryScoreItem } from '@/src/lib/gamification/types';

export function formatEntryScoreTitle(
  score: EntryScoreItem,
  t: (k: string) => string,
): string {
  if (score.dailyCapped) return t('Logged · Daily cap reached');
  const parts = [`+${score.points} ${t('pts')}`];
  if (score.status === 'prompt' && score.onTrackBonus > 0) {
    parts.push(t('On time'));
  } else if (score.status === 'backfill_light' || score.status === 'backfill_late') {
    parts.push(`${t('Backfill')} (-${score.penaltyPct}%)`);
  }
  if (score.handoffBonus > 0) {
    parts.push(t('Smooth handoff'));
  }
  return parts.join(' · ');
}

export interface EntryPointBadgeProps {
  score?: EntryScoreItem | null;
}

/**
 * Compact per-entry points chip (e.g., `+68`, `+30`) rendered strictly on the
 * currently logged-in caretaker's own log rows in Timeline views.
 */
export function EntryPointBadge({ score }: EntryPointBadgeProps): React.ReactElement | null {
  const { t } = useLocalization();
  if (!score || score.status === 'excluded') return null;

  const title = formatEntryScoreTitle(score, t);

  if (score.dailyCapped) {
    return (
      <span
        className="inline-flex flex-shrink-0 items-center rounded-full bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-text-muted"
        title={title}
        aria-label={title}
      >
        {t('Cap')}
      </span>
    );
  }

  return (
    <span
      className="inline-flex flex-shrink-0 items-center rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary"
      title={title}
      aria-label={title}
    >
      {`+${score.points}`}
    </span>
  );
}
