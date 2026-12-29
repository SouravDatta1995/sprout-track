'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Crown, PauseCircle, Trophy } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { cn } from '@/src/lib/utils';
import type { WeeklyGamificationSummary } from '@/src/lib/gamification/types';

export interface CarePulseCardProps {
  familySlug: string;
  refreshKey?: number;
  currentCaretakerId?: string | null;
}

/**
 * Compact Calm Sage summary card on Today showing the household's Team Rhythm
 * progress, weekly leader, and current user standing. Hidden completely when
 * gamification is disabled. Contains zero streak metrics.
 */
export function CarePulseCard({
  familySlug,
  refreshKey = 0,
  currentCaretakerId,
}: CarePulseCardProps): React.ReactElement | null {
  const { t } = useLocalization();
  const { userTimezone } = useTimezone();
  const [summary, setSummary] = useState<WeeklyGamificationSummary | null>(null);
  const [expanded, setExpanded] = useState(true);

  const loadSummary = useCallback(async () => {
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
      if (!token) return;
      const tzParam = userTimezone ? `?tz=${encodeURIComponent(userTimezone)}` : '';
      const res = await fetch(`/api/gamification/summary${tzParam}`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const json = (await res.json()) as { success: boolean; data?: WeeklyGamificationSummary };
      if (json.success && json.data) {
        setSummary(json.data);
      }
    } catch {
      // Quietly omit CarePulseCard on transient errors
    }
  }, [userTimezone]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshKey]);

  if (!summary || !summary.enabled) return null;

  const { teamStats, leaderboard, leaderCaretakerIds, badges, isTodayPaused, previousWeekAward } = summary;
  const leaders = leaderboard.filter((s) => leaderCaretakerIds.includes(s.caretakerId));
  const leaderText =
    leaders.length > 0
      ? leaders.map((l) => `${l.name} (${l.totalWithBadges})`).join(' & ')
      : t('No points yet');

  const resolvedId =
    currentCaretakerId ??
    (typeof window !== 'undefined' ? localStorage.getItem('caretakerId') : null);
  const myStanding = resolvedId
    ? leaderboard.find((s) => s.caretakerId === resolvedId) ?? null
    : null;

  const activeBadgesCount = badges.filter((b) => b.active).length;
  const teamHref = `/${encodeURIComponent(familySlug)}/reports?tab=team`;

  return (
    <section
      aria-label={t('Care Team Rhythm')}
      className="mx-4 mb-3 rounded-[14px] border border-border bg-surface px-3.5 py-2.5 text-text"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <Trophy className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate text-sm font-semibold text-text">
            {t('Care Team')}
          </span>
          {isTodayPaused && (
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-text-muted">
              <PauseCircle className="h-3 w-3" aria-hidden="true" />
              {t('Paused day')}
            </span>
          )}
          <ChevronDown
            className={cn(
              'h-4 w-4 flex-shrink-0 text-text-muted transition-transform duration-150',
              expanded && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </button>

        <Link
          href={teamHref}
          className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary hover:opacity-90"
        >
          <span>{t('Team')}</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {expanded && (
        <div className="mt-2.5 space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-text-muted">
              {t('Team Rhythm')}:{' '}
              <strong className="font-semibold text-text">
                {teamStats.totalTeamXp}/{teamStats.effectiveTeamXpGoal} {t('pts')}
              </strong>
            </span>
            <span className="font-medium text-text">
              {teamStats.teamOnTimeRate !== null
                ? `${teamStats.teamOnTimeRate}% ${t('on time')}`
                : t('No reminders due')}
            </span>
          </div>

          <div
            className="h-2 w-full overflow-hidden rounded-full bg-surface-muted"
            role="progressbar"
            aria-valuenow={teamStats.xpProgressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('Team Rhythm')}
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, teamStats.xpProgressPct))}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-text-muted">
            <span className="inline-flex items-center gap-1">
              <Crown className="h-3.5 w-3.5 text-warn" aria-hidden="true" />
              <span>{t('Leader')}:</span>
              <span className="font-medium text-text">{leaderText}</span>
            </span>
            {myStanding && (
              <span>
                {t('You')}: <strong className="font-medium text-text">#{myStanding.rank}</strong> ·{' '}
                {myStanding.totalWithBadges} {t('pts')}
              </span>
            )}
            <span>
              {activeBadgesCount} {t('weekly badges')}
            </span>
          </div>

          {previousWeekAward && (
            <Link
              href={teamHref}
              className="block rounded-lg bg-surface-muted px-2.5 py-1.5 text-xs text-text-muted hover:text-text"
            >
              {t('Last week\'s recap is ready')} —{' '}
              <span className="font-medium text-primary">
                {previousWeekAward.badgesCount} {t('badges awarded')}
              </span>
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

export default CarePulseCard;
