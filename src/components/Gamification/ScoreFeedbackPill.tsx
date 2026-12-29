'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import type { LastScoreResult } from '@/src/lib/gamification/types';

export async function fetchLastScore(
  logId: string,
  timeZone?: string | null,
): Promise<LastScoreResult | null> {
  try {
    const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
    if (!token || !logId) return null;
    const tzParam = timeZone ? `&tz=${encodeURIComponent(timeZone)}` : '';
    const res = await fetch(
      `/api/gamification/last-score?id=${encodeURIComponent(logId)}${tzParam}`,
      {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { success: boolean; data?: LastScoreResult | null };
    return json.success ? json.data ?? null : null;
  } catch {
    return null;
  }
}

export function formatScoreFeedback(
  score: LastScoreResult,
  t: (k: string) => string,
): string {
  if (score.dailyCapped) {
    return t('Logged · Daily cap reached');
  }
  const parts: string[] = [`+${score.points} ${t('pts')}`];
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

export interface ScoreFeedbackPillProps {
  score: LastScoreResult | null;
  variant?: 'default' | 'nursery';
}

export function ScoreFeedbackPill({
  score,
  variant = 'default',
}: ScoreFeedbackPillProps): React.ReactElement | null {
  const { t } = useLocalization();
  if (!score || score.status === 'excluded') return null;

  const text = formatScoreFeedback(score, t);

  if (variant === 'nursery') {
    return (
      <span className="nursery-med-status" role="status" aria-live="polite">
        {`+${score.points} ${t('pts')}`}
      </span>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-4 mt-2 inline-flex items-center gap-1.5 rounded-full border border-border bg-primary-soft px-3 py-1 text-xs font-medium text-primary"
    >
      <Check className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}
