'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Moon,
  PauseCircle,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import { getBadgeColorOption, getBadgeTextColor } from '@/src/constants/caretakerBadge';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { shiftDateKey } from '@/src/lib/gamification/engine';
import { getGamificationIcon } from '@/src/lib/gamification/icons';
import type { HallOfFameResponse, WeeklyGamificationSummary } from '@/src/lib/gamification/types';
import { Button } from '@/src/components/ui/button';
import { cn } from '@/src/lib/utils';

type ViewMode = 'week' | 'all-time';

function CaretakerBadgePill({
  name,
  colorId,
}: {
  name: string;
  colorId: string | null;
}) {
  const opt = getBadgeColorOption(colorId);
  const bg = opt?.hex ?? '#e5e7eb';
  const fg = getBadgeTextColor(bg);
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ backgroundColor: bg, color: fg }}
    >
      {name}
    </span>
  );
}

export function TeamTab(): React.ReactElement {
  const { t } = useLocalization();
  const { userTimezone } = useTimezone();
  const [viewMode, setViewMode] = useState<ViewMode>('week');
  const [weekStartParam, setWeekStartParam] = useState<string | null>(null);
  const [summary, setSummary] = useState<WeeklyGamificationSummary | null>(null);
  const [awards, setAwards] = useState<HallOfFameResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pauseDate, setPauseDate] = useState('');
  const [pauseReason, setPauseReason] = useState('');
  const [pauseOpen, setPauseOpen] = useState(false);

  const authHeaders = useCallback((): Record<string, string> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (weekStartParam) params.set('weekStart', weekStartParam);
      if (userTimezone) params.set('tz', userTimezone);
      const qs = params.toString() ? `?${params.toString()}` : '';

      const [sumRes, awRes] = await Promise.all([
        fetch(`/api/gamification/summary${qs}`, { cache: 'no-store', headers: authHeaders() }),
        fetch('/api/gamification/awards?limit=12', { cache: 'no-store', headers: authHeaders() }),
      ]);

      if (!sumRes.ok) throw new Error('Failed to load');
      const sumJson = (await sumRes.json()) as { success: boolean; data?: WeeklyGamificationSummary };
      if (!sumJson.success || !sumJson.data) throw new Error('Failed to load');
      setSummary(sumJson.data);
      setPauseDate((prev) => prev || sumJson.data!.todayDateKey);

      if (awRes.ok) {
        const awJson = (await awRes.json()) as { success: boolean; data?: HallOfFameResponse };
        if (awJson.success && awJson.data) setAwards(awJson.data);
      }
    } catch {
      setError(t('Unable to load Care Team summary'));
    } finally {
      setLoading(false);
    }
  }, [authHeaders, t, userTimezone, weekStartParam]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddPausedDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pauseDate) return;
    const res = await fetch('/api/gamification/paused-days', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ dateKey: pauseDate, reason: pauseReason.trim() || null }),
    });
    if (res.ok) {
      setPauseReason('');
      setPauseOpen(false);
      await loadData();
    }
  };

  const handleRemovePausedDay = async (dateKey: string) => {
    const res = await fetch(`/api/gamification/paused-days/${encodeURIComponent(dateKey)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) await loadData();
  };

  if (loading && !summary) {
    return (
      <div className="rounded-[14px] border border-border bg-surface p-6 text-center text-sm text-text-muted">
        {t('Loading')}...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-[14px] border border-border bg-surface p-6 text-center text-sm text-danger" role="alert">
        <p className="mb-3">{error}</p>
        <Button variant="outline" onClick={() => void loadData()}>{t('Retry')}</Button>
      </div>
    );
  }

  if (!summary) return <></>;

  if (!summary.enabled) {
    return (
      <div className="rounded-[14px] border border-border bg-surface p-6 text-center">
        <Trophy className="mx-auto mb-2 h-8 w-8 text-text-muted" aria-hidden="true" />
        <h2 className="text-base font-semibold text-text">{t('Care Team is turned off')}</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-text-muted">
          {t('An admin can enable priority-weighted points, weekly badges, and team goals in Settings → Care Team.')}
        </p>
      </div>
    );
  }

  const { teamStats, leaderboard, badges, priorityTable, pausedDays, config } = summary;
  const dayNightTotal = Math.max(1, teamStats.dayLogs + teamStats.nightLogs);
  const nightPct = Math.round((teamStats.nightLogs / dayNightTotal) * 100);
  const dayPct = 100 - nightPct;

  return (
    <div className="space-y-4">
      {/* Header & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border bg-surface p-3">
        <div className="flex items-center gap-1.5">
          <Button
            variant={viewMode === 'week' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setViewMode('week')}
          >
            {t('This Week')}
          </Button>
          <Button
            variant={viewMode === 'all-time' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setViewMode('all-time')}
          >
            {t('All-Time')}
          </Button>
        </div>

        {viewMode === 'week' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-muted px-1 py-0.5 text-xs">
              <button
                type="button"
                aria-label={t('Previous week')}
                onClick={() => setWeekStartParam(shiftDateKey(summary.weekStartKey, -7))}
                className="rounded-full p-1 text-text-muted hover:text-text"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="px-1.5 font-medium text-text">
                {summary.weekStartKey} – {summary.weekEndKey}
              </span>
              <button
                type="button"
                aria-label={t('Next week')}
                disabled={summary.isCurrentWeek}
                onClick={() => setWeekStartParam(shiftDateKey(summary.weekStartKey, 7))}
                className="rounded-full p-1 text-text-muted hover:text-text disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {!summary.isLockedSnapshot && (
              <Button variant="outline" size="sm" onClick={() => setPauseOpen((p) => !p)}>
                <PauseCircle className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {t('Pause a day')}
              </Button>
            )}
          </div>
        )}
      </div>

      {pauseOpen && viewMode === 'week' && (
        <form
          onSubmit={(e) => void handleAddPausedDay(e)}
          className="flex flex-wrap items-end gap-2 rounded-[14px] border border-border bg-surface p-3 text-xs"
        >
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Date')}</span>
            <input
              type="date"
              value={pauseDate}
              min={summary.weekStartKey}
              max={summary.weekEndKey}
              onChange={(e) => setPauseDate(e.target.value)}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex min-w-[160px] flex-1 flex-col gap-1">
            <span className="text-text-muted">{t('Reason (optional)')}</span>
            <input
              type="text"
              value={pauseReason}
              placeholder={t('Travel or sick day')}
              onChange={(e) => setPauseReason(e.target.value)}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <Button type="submit" size="sm">{t('Save pause')}</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setPauseOpen(false)}>
            {t('Cancel')}
          </Button>
        </form>
      )}

      {viewMode === 'all-time' ? (
        <div className="space-y-4">
          <section className="rounded-[14px] border border-border bg-surface p-4">
            <h2 className="mb-3 text-sm font-semibold text-text">{t('All-Time Standings (Locked Weeks)')}</h2>
            {awards && awards.allTime.length > 0 ? (
              <div className="space-y-2">
                {awards.allTime.map((row, i) => (
                  <div
                    key={row.caretakerId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-3 py-2 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-6 text-xs font-semibold text-text-muted">#{i + 1}</span>
                      <CaretakerBadgePill name={row.name} colorId={row.badgeColor} />
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
                      <span><strong className="text-text">{row.totalXp}</strong> {t('pts')}</span>
                      <span>{row.weeksWon} {t('weeks led')}</span>
                      <span>{row.badgesWon} {t('badges')}</span>
                      <span>{row.totalLogs} {t('logs')}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-text-muted">{t('No closed weeks recorded yet.')}</p>
            )}
          </section>

          <section className="rounded-[14px] border border-border bg-surface p-4">
            <h2 className="mb-3 text-sm font-semibold text-text">{t('Hall of Fame')}</h2>
            {awards && awards.weeks.length > 0 ? (
              <div className="grid gap-3 md:grid-cols-2">
                {awards.weeks.map((wk) => {
                  const leaders = wk.leaderboard
                    .filter((s) => wk.leaderCaretakerIds.includes(s.caretakerId))
                    .map((s) => s.name);
                  const earned = wk.badges.filter((b) => b.earned);
                  return (
                    <article key={wk.weekStartKey} className="rounded-xl border border-border bg-canvas p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-text">
                          {wk.weekStartKey} – {wk.weekEndKey}
                        </span>
                        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">
                          {wk.teamStats.status === 'paused'
                            ? t('Paused week')
                            : wk.teamStats.trophyUnlocked
                              ? t('Trophy unlocked')
                              : t('In progress')}
                        </span>
                      </div>
                      <p className="mt-1.5 text-text-muted">
                        {t('Leader')}: <strong className="text-text">{leaders.join(' & ') || '—'}</strong> ·{' '}
                        {wk.teamStats.teamOnTimeRate !== null
                          ? `${wk.teamStats.teamOnTimeRate}% ${t('on time')}`
                          : t('No reminders due')}
                      </p>
                      {earned.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {earned.map((b) => (
                            <span
                              key={b.badgeId}
                              className="rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-text"
                            >
                              {b.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-text-muted">{t('Completed Sunday–Saturday weeks will appear here.')}</p>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Team Achievement Card */}
          <section className="rounded-[14px] border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="h-5 w-5 text-primary" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-text">{t('Team Achievement')}</h2>
              </div>
              <span
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-xs font-medium',
                  teamStats.trophyUnlocked
                    ? 'bg-primary-soft text-primary'
                    : 'bg-surface-muted text-text-muted',
                )}
              >
                {teamStats.status === 'paused'
                  ? t('Paused week')
                  : teamStats.trophyUnlocked
                    ? t('Team trophy unlocked')
                    : t('In progress')}
              </span>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-text-muted">
                  <span>{t('Household XP')}</span>
                  <strong className="text-text">
                    {teamStats.totalTeamXp} / {teamStats.effectiveTeamXpGoal} {t('pts')}
                  </strong>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${Math.min(100, teamStats.xpProgressPct)}%` }}
                  />
                </div>
                {teamStats.pausedDaysCount > 0 && (
                  <p className="mt-1 text-[11px] text-text-muted">
                    {t('Prorated for')} {teamStats.activeDaysInWeek}/7 {t('active days')}
                  </p>
                )}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-text-muted">
                  <span>{t('On-Time Accuracy')}</span>
                  <strong className="text-text">
                    {teamStats.teamOnTimeRate !== null
                      ? `${teamStats.teamOnTimeRate}% / ${teamStats.teamAccuracyGoal}%`
                      : t('No reminders due')}
                  </strong>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${Math.min(100, teamStats.teamOnTimeRate ?? 0)}%` }}
                  />
                </div>
                {(teamStats.missedMedicineSlots > 0 || teamStats.pendingOverdueCount > 0) && (
                  <p className="mt-1 text-[11px] text-warn">
                    {teamStats.missedMedicineSlots > 0 &&
                      `${teamStats.missedMedicineSlots} ${t('missed dose slots')}`}
                    {teamStats.missedMedicineSlots > 0 && teamStats.pendingOverdueCount > 0 && ' · '}
                    {teamStats.pendingOverdueCount > 0 &&
                      `${teamStats.pendingOverdueCount} ${t('overdue now')}`}
                  </p>
                )}
              </div>
            </div>

            {teamStats.teamRewardNote && (
              <p className="mt-3 rounded-lg bg-primary-soft px-3 py-1.5 text-xs font-medium text-primary">
                {t('Team perk')}: {teamStats.teamRewardNote}
              </p>
            )}

            {pausedDays.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {pausedDays.map((pd) => (
                  <span
                    key={pd.dateKey}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-muted px-2.5 py-0.5 text-[11px] text-text-muted"
                  >
                    <PauseCircle className="h-3 w-3" aria-hidden="true" />
                    <span>{pd.dateKey}{pd.reason ? ` · ${pd.reason}` : ''}</span>
                    {!summary.isLockedSnapshot && (
                      <button
                        type="button"
                        aria-label={`${t('Remove pause')} ${pd.dateKey}`}
                        onClick={() => void handleRemovePausedDay(pd.dateKey)}
                        className="ml-0.5 hover:text-text"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Weekly Leaderboard */}
          <section className="rounded-[14px] border border-border bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">{t('Weekly Leaderboard')}</h2>
              {teamStats.leaderRewardNote && (
                <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] text-text-muted">
                  {t('Leader perk')}: {teamStats.leaderRewardNote}
                </span>
              )}
            </div>

            {leaderboard.length === 0 ? (
              <p className="text-sm text-text-muted">
                {t('No individual caretakers configured yet. System PIN logs still count toward Team XP.')}
              </p>
            ) : (
              <div className="space-y-2">
                {leaderboard.map((s) => {
                  const isLeader = summary.leaderCaretakerIds.includes(s.caretakerId);
                  return (
                    <div
                      key={s.caretakerId}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5',
                        isLeader ? 'border-primary bg-primary-soft/40' : 'border-border bg-canvas',
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="inline-flex w-7 items-center justify-center text-xs font-semibold text-text-muted">
                          {isLeader ? (
                            <Crown className="h-4 w-4 text-warn" aria-hidden="true" />
                          ) : (
                            `#${s.rank}`
                          )}
                        </span>
                        <CaretakerBadgePill name={s.name} colorId={s.badgeColor} />
                        {s.isCoLeader && (
                          <span className="text-[11px] text-text-muted">{t('Co-leader')}</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
                        <span className="text-sm font-semibold text-text">
                          {s.totalWithBadges} {t('pts')}
                          {s.projectedBadgeBonus > 0 && (
                            <span className="ml-1 text-[11px] font-normal text-primary">
                              (+{s.projectedBadgeBonus})
                            </span>
                          )}
                        </span>
                        <span>
                          {t('On time')}:{' '}
                          <strong className="text-text">
                            {s.onTimeRate !== null ? `${s.onTimeRate}%` : '—'}
                          </strong>
                        </span>
                        <span>
                          {t('Prompt')}:{' '}
                          <strong className="text-text">
                            {s.promptRate !== null ? `${s.promptRate}%` : '—'}
                          </strong>
                        </span>
                        <span>
                          {t('Active')}: <strong className="text-text">{s.activeDays}/7</strong>
                        </span>
                        <span>
                          {t('Handoffs')}: <strong className="text-text">{s.handoffCount}</strong>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Fairness & Balance Meter */}
          <section className="rounded-[14px] border border-border bg-surface p-4">
            <h2 className="mb-3 text-sm font-semibold text-text">{t('Fairness & Balance')}</h2>
            <div className="mb-3">
              <div className="mb-1 flex items-center justify-between text-xs text-text-muted">
                <span className="inline-flex items-center gap-1">
                  <Sun className="h-3.5 w-3.5 text-warn" aria-hidden="true" />
                  {t('Day')} ({teamStats.dayLogs} · {dayPct}%)
                </span>
                <span className="inline-flex items-center gap-1">
                  <Moon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {t('Night')} ({teamStats.nightLogs} · {nightPct}%)
                </span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
                <div className="h-full bg-warn/70" style={{ width: `${dayPct}%` }} />
                <div className="h-full bg-primary" style={{ width: `${nightPct}%` }} />
              </div>
            </div>

            {leaderboard.length > 0 && (
              <div className="space-y-1.5 text-xs">
                {leaderboard.map((s) => {
                  const sharePct = Math.round((s.logCount / Math.max(1, teamStats.totalLogs)) * 100);
                  return (
                    <div key={s.caretakerId} className="flex items-center gap-2">
                      <span className="w-24 truncate font-medium text-text">{s.name}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${sharePct}%` }}
                        />
                      </div>
                      <span className="w-28 text-right text-text-muted">
                        {sharePct}% · {s.nightLogs} {t('night')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Weekly Badges Shelf */}
          <section className="rounded-[14px] border border-border bg-surface p-4">
            <h2 className="mb-3 text-sm font-semibold text-text">{t('Weekly Badges')}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {badges.map((badge) => {
                const IconComp = getGamificationIcon(badge.icon);
                const swatch = getBadgeColorOption(badge.colorId);
                return (
                  <article
                    key={badge.badgeId}
                    className={cn(
                      'rounded-xl border p-3 text-xs',
                      badge.earned ? 'border-primary bg-primary-soft/30' : 'border-border bg-canvas',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg"
                          style={{
                            backgroundColor: swatch?.hex ?? '#14b8a6',
                            color: getBadgeTextColor(swatch?.hex ?? '#14b8a6'),
                          }}
                        >
                          <IconComp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        <div>
                          <h3 className="font-semibold text-text">{badge.name}</h3>
                          <span className="text-[11px] uppercase tracking-wide text-text-muted">
                            {badge.scope === 'team' ? t('Team badge') : badge.scope === 'qualifier' ? t('Everyone qualifies') : t('Weekly winner')}
                          </span>
                        </div>
                      </div>
                      {badge.bonusPoints > 0 && (
                        <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-text">
                          +{badge.bonusPoints}
                        </span>
                      )}
                    </div>
                    {badge.description && (
                      <p className="mt-2 text-text-muted">{badge.description}</p>
                    )}
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.min(100, badge.progressPct)}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-text-muted">
                      {badge.earned
                        ? `${t('Held by')}: ${badge.winnerNames.join(', ') || t('Team')}`
                        : t('In progress')}
                      {badge.rewardNote ? ` · ${badge.rewardNote}` : ''}
                    </p>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Priority Points Table */}
          <section className="rounded-[14px] border border-border bg-surface p-4">
            <h2 className="mb-1 text-sm font-semibold text-text">{t('Priority Points Table')}</h2>
            <p className="mb-3 text-xs text-text-muted">
              {t('Prompt logging within {min}m earns full points. Backfills incur a slight penalty (-{t1}% up to {t1m}m, -{t2}% after) and never drop below 10 pts.')
                .replace('{min}', String(config.timelyWindowMinutes))
                .replace('{t1}', String(config.tier1PenaltyPct))
                .replace('{t1m}', String(config.tier1LateMinutes))
                .replace('{t2}', String(config.tier2PenaltyPct))}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-1.5 pr-3">{t('Task')}</th>
                    <th className="py-1.5 pr-3">{t('Priority')}</th>
                    <th className="py-1.5 pr-3">{t('Base Pts')}</th>
                    <th className="py-1.5 pr-3">{t('On-Track')}</th>
                    <th className="py-1.5 pr-3">{t('Backfill Penalty')}</th>
                    <th className="py-1.5">{t('Daily Cap')}</th>
                  </tr>
                </thead>
                <tbody>
                  {priorityTable.map((row) => (
                    <tr key={row.taskKey} className="border-b border-border/60 last:border-none">
                      <td className="py-1.5 pr-3 font-medium text-text">{t(row.label)}</td>
                      <td className="py-1.5 pr-3 text-text-muted">P{row.priority}</td>
                      <td className="py-1.5 pr-3 font-medium text-text">{row.basePoints}</td>
                      <td className="py-1.5 pr-3 text-text-muted">
                        {row.onTrackBonus > 0 ? `+${row.onTrackBonus}` : '—'}
                      </td>
                      <td className="py-1.5 pr-3 text-text-muted">
                        {row.backfillPenaltyEnabled ? t('Yes') : t('Exempt')}
                      </td>
                      <td className="py-1.5 text-text-muted">
                        {row.dailyCap !== null ? `${row.dailyCap}/${t('day')}` : t('Unlimited')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default TeamTab;
