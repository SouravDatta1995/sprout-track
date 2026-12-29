'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { ALL_TASK_KEYS, DEFAULT_ACTIVITY_META } from '@/src/lib/gamification/constants';
import type {
  BadgeEvaluationResult,
  GamificationBadgeDefinition,
  GamificationConfigData,
  GamificationPriority,
  TaskOverride,
  WeeklyGamificationSummary,
} from '@/src/lib/gamification/types';
import { Button } from '@/src/components/ui/button';
import { GamificationBadgesEditor } from './GamificationBadgesEditor';

const DAYS_OF_WEEK = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
];

export interface GamificationTabProps {
  activeBabyCount?: number;
}

export function GamificationTab({ activeBabyCount = 1 }: GamificationTabProps): React.ReactElement {
  const { t } = useLocalization();
  const { userTimezone } = useTimezone();
  const [config, setConfig] = useState<GamificationConfigData | null>(null);
  const [badges, setBadges] = useState<GamificationBadgeDefinition[]>([]);
  const [liveResults, setLiveResults] = useState<BadgeEvaluationResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newOverrideType, setNewOverrideType] = useState<TaskOverride['targetType']>('activity');
  const [newOverrideKey, setNewOverrideKey] = useState<string>('feed');
  const [newOverridePoints, setNewOverridePoints] = useState<string>('60');
  const [newOverrideCap, setNewOverrideCap] = useState<string>('');

  const authHeaders = useCallback((): Record<string, string> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const tzParam = userTimezone ? `?tz=${encodeURIComponent(userTimezone)}` : '';
      const [cfgRes, bRes, sumRes] = await Promise.all([
        fetch(`/api/gamification/config${tzParam}`, { cache: 'no-store', headers: authHeaders() }),
        fetch('/api/gamification/badges', { cache: 'no-store', headers: authHeaders() }),
        fetch(`/api/gamification/summary${tzParam}`, { cache: 'no-store', headers: authHeaders() }),
      ]);
      if (!cfgRes.ok) throw new Error('Failed to load settings');
      const cfgJson = (await cfgRes.json()) as { success: boolean; data?: GamificationConfigData };
      if (!cfgJson.success || !cfgJson.data) throw new Error('Failed to load settings');
      setConfig(cfgJson.data);

      if (bRes.ok) {
        const bJson = (await bRes.json()) as { success: boolean; data?: GamificationBadgeDefinition[] };
        if (bJson.success && bJson.data) setBadges(bJson.data);
      }
      if (sumRes.ok) {
        const sumJson = (await sumRes.json()) as { success: boolean; data?: WeeklyGamificationSummary };
        if (sumJson.success && sumJson.data) setLiveResults(sumJson.data.badges);
      }
    } catch {
      setError(t('Failed to load Care Team settings'));
    } finally {
      setLoading(false);
    }
  }, [authHeaders, t, userTimezone]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const payload = {
        ...config,
        timeZone: userTimezone || config.timeZone,
      };
      const res = await fetch('/api/gamification/config', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: GamificationConfigData;
        error?: string;
      };
      if (!res.ok || !json.success || !json.data) {
        setError(json.error || t('Failed to save Care Team settings'));
        return;
      }
      setConfig(json.data);
      setMessage(t('Care Team settings saved.'));
      await loadAll();
    } catch {
      setError(t('Failed to save Care Team settings'));
    } finally {
      setSaving(false);
    }
  };

  const addOverride = () => {
    if (!config) return;
    const key = newOverrideKey.trim();
    if (!key) return;
    const bp = Math.max(10, Math.min(100, Math.round(Number(newOverridePoints || 60))));
    const cap = newOverrideCap.trim() === '' ? null : Math.max(1, Math.min(100, Math.round(Number(newOverrideCap))));
    const filtered = config.taskOverrides.filter(
      (o) => !(o.targetType === newOverrideType && o.targetKey.toLowerCase() === key.toLowerCase()),
    );
    setConfig({
      ...config,
      taskOverrides: [
        ...filtered,
        {
          targetType: newOverrideType,
          targetKey: key,
          basePoints: bp,
          dailyCap: cap,
        },
      ],
    });
    setNewOverrideCap('');
  };

  if (loading && !config) {
    return <p className="p-4 text-sm text-text-muted">{t('Loading')}...</p>;
  }
  if (!config) {
    return (
      <div className="p-4 text-sm text-danger" role="alert">
        {error || t('Failed to load Care Team settings')}
      </div>
    );
  }

  return (
    <div className="space-y-4 p-1">
      {/* Enable toggle */}
      <section className="rounded-[14px] border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Trophy className="mt-0.5 h-5 w-5 text-primary" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-text">{t('Enable Care Team Points & Badges')}</h3>
              <p className="mt-0.5 text-xs text-text-muted">
                {t('No-Zero Calibration: turning this on immediately scores the current Sunday–Saturday week from existing logs.')}
              </p>
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
              className="h-4 w-4 accent-primary"
            />
            <span>{config.enabled ? t('On') : t('Off')}</span>
          </label>
        </div>
      </section>

      {/* Schedule, Backfill Penalties & Handoffs */}
      <section className="space-y-3 rounded-[14px] border border-border bg-surface p-4 text-xs">
        <h3 className="text-sm font-semibold text-text">{t('Schedule & Backfill Penalties')}</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Week starts on')}</span>
            <select
              value={config.weekStartsOn}
              onChange={(e) => setConfig({ ...config, weekStartsOn: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            >
              {DAYS_OF_WEEK.map((d) => (
                <option key={d.value} value={d.value}>{t(d.label)}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Timely window (minutes)')}</span>
            <input
              type="number"
              min={0}
              max={240}
              value={config.timelyWindowMinutes}
              onChange={(e) => setConfig({ ...config, timelyWindowMinutes: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Tier 1 backfill window (minutes)')}</span>
            <input
              type="number"
              min={15}
              max={720}
              value={config.tier1LateMinutes}
              onChange={(e) => setConfig({ ...config, tier1LateMinutes: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Tier 1 slight penalty (%)')}</span>
            <input
              type="number"
              min={0}
              max={50}
              value={config.tier1PenaltyPct}
              onChange={(e) => setConfig({ ...config, tier1PenaltyPct: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Tier 2 late penalty (%)')}</span>
            <input
              type="number"
              min={0}
              max={50}
              value={config.tier2PenaltyPct}
              onChange={(e) => setConfig({ ...config, tier2PenaltyPct: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Handoff bonus (pts, max 3/day default)')}</span>
            <input
              type="number"
              min={0}
              max={25}
              value={config.handoffBonusPoints}
              onChange={(e) => setConfig({ ...config, handoffBonusPoints: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Night shift start hour (0–23)')}</span>
            <input
              type="number"
              min={0}
              max={23}
              value={config.nightStartHour}
              onChange={(e) => setConfig({ ...config, nightStartHour: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Night shift end hour (0–23)')}</span>
            <input
              type="number"
              min={0}
              max={23}
              value={config.nightEndHour}
              onChange={(e) => setConfig({ ...config, nightEndHour: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex items-center gap-2 pt-5">
            <input
              type="checkbox"
              checked={config.weeklyDigestEnabled}
              onChange={(e) => setConfig({ ...config, weeklyDigestEnabled: e.target.checked })}
              className="h-4 w-4 accent-primary"
            />
            <span className="text-text">{t('Send weekly recap digest')}</span>
          </label>
        </div>
      </section>

      {/* Team Goals & Reward Perks */}
      <section className="space-y-3 rounded-[14px] border border-border bg-surface p-4 text-xs">
        <h3 className="text-sm font-semibold text-text">{t('Team Goals & Family Rewards')}</h3>
        <p className="text-text-muted">
          {t('Household weekly total across {count} active baby(ies).').replace('{count}', String(Math.max(1, activeBabyCount)))}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Weekly Team XP Goal')}</span>
            <input
              type="number"
              min={100}
              max={100000}
              value={config.teamXpGoal}
              onChange={(e) => setConfig({ ...config, teamXpGoal: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('On-Time Accuracy Target (%)')}</span>
            <input
              type="number"
              min={0}
              max={100}
              value={config.teamAccuracyGoal}
              onChange={(e) => setConfig({ ...config, teamAccuracyGoal: Number(e.target.value) })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Team Trophy reward note (optional)')}</span>
            <input
              value={config.teamRewardNote ?? ''}
              placeholder={t('Friday takeout')}
              onChange={(e) => setConfig({ ...config, teamRewardNote: e.target.value || null })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-muted">{t('Weekly Leader reward note (optional)')}</span>
            <input
              value={config.leaderRewardNote ?? ''}
              placeholder={t('Picks Saturday coffee')}
              onChange={(e) => setConfig({ ...config, leaderRewardNote: e.target.value || null })}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
          </label>
        </div>
      </section>

      {/* Priority Defaults (10-100) & Overrides */}
      <section className="space-y-3 rounded-[14px] border border-border bg-surface p-4 text-xs">
        <div>
          <h3 className="text-sm font-semibold text-text">{t('Priority Points (10–100)')}</h3>
          <p className="text-text-muted">
            {t('Base points below 14 may stay at the 10-point floor after a backfill penalty.')}
          </p>
        </div>
        <div className="space-y-2">
          {(['5', '4', '3', '2', '1'] as const).map((tier) => {
            const rule = config.priorityDefaults[tier];
            return (
              <div key={tier} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-canvas px-3 py-2">
                <span className="w-10 font-semibold text-text">P{tier}</span>
                <label className="flex items-center gap-1.5">
                  <span className="text-text-muted">{t('Base')}</span>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={rule.basePoints}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        priorityDefaults: {
                          ...config.priorityDefaults,
                          [tier]: { ...rule, basePoints: Number(e.target.value) },
                        },
                      })
                    }
                    className="w-16 rounded border border-border bg-surface px-1.5 py-1 text-text"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-text-muted">{t('On-track bonus')}</span>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    value={rule.onTrackBonus}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        priorityDefaults: {
                          ...config.priorityDefaults,
                          [tier]: { ...rule, onTrackBonus: Number(e.target.value) },
                        },
                      })
                    }
                    className="w-14 rounded border border-border bg-surface px-1.5 py-1 text-text"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={rule.backfillPenaltyEnabled}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        priorityDefaults: {
                          ...config.priorityDefaults,
                          [tier]: { ...rule, backfillPenaltyEnabled: e.target.checked },
                        },
                      })
                    }
                    className="accent-primary"
                  />
                  <span className="text-text-muted">{t('Backfill penalty')}</span>
                </label>
              </div>
            );
          })}
        </div>

        {/* Task / Medicine / Custom Activity overrides */}
        <div className="border-t border-border pt-3">
          <h4 className="mb-2 font-semibold text-text">{t('Custom Task Overrides')}</h4>
          {config.taskOverrides.length > 0 && (
            <div className="mb-2 space-y-1.5">
              {config.taskOverrides.map((ov, idx) => (
                <div key={`${ov.targetType}-${ov.targetKey}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-muted px-2.5 py-1.5">
                  <span className="text-text">
                    <strong>{ov.targetType}</strong>: {ov.targetKey} · {ov.basePoints ?? '—'} {t('pts')}
                    {ov.dailyCap !== undefined ? ` · cap ${ov.dailyCap ?? '∞'}` : ''}
                  </span>
                  <button
                    type="button"
                    className="text-danger hover:underline"
                    onClick={() =>
                      setConfig({
                        ...config,
                        taskOverrides: config.taskOverrides.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    {t('Remove')}
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <select
              value={newOverrideType}
              onChange={(e) => {
                const nextType = e.target.value as TaskOverride['targetType'];
                setNewOverrideType(nextType);
                if (nextType === 'activity') setNewOverrideKey('feed');
                else setNewOverrideKey('');
              }}
              className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            >
              <option value="activity">{t('Activity')}</option>
              <option value="medicine">{t('Medicine ID')}</option>
              <option value="custom_activity">{t('Custom Activity Name')}</option>
            </select>
            {newOverrideType === 'activity' ? (
              <select
                value={newOverrideKey}
                onChange={(e) => setNewOverrideKey(e.target.value)}
                className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
              >
                {ALL_TASK_KEYS.map((k) => (
                  <option key={k} value={k}>{DEFAULT_ACTIVITY_META[k].label}</option>
                ))}
              </select>
            ) : (
              <input
                value={newOverrideKey}
                placeholder={newOverrideType === 'medicine' ? t('Medicine ID') : t('Tummy Time')}
                onChange={(e) => setNewOverrideKey(e.target.value)}
                className="rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
              />
            )}
            <input
              type="number"
              min={10}
              max={100}
              value={newOverridePoints}
              onChange={(e) => setNewOverridePoints(e.target.value)}
              aria-label={t('Override points')}
              className="w-20 rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
            <input
              type="number"
              min={1}
              max={100}
              value={newOverrideCap}
              placeholder={t('Cap')}
              onChange={(e) => setNewOverrideCap(e.target.value)}
              aria-label={t('Daily cap')}
              className="w-20 rounded-lg border border-border bg-canvas px-2 py-1.5 text-text"
            />
            <Button type="button" variant="outline" size="sm" onClick={addOverride}>
              {t('Add override')}
            </Button>
          </div>
        </div>
      </section>

      {error && <p className="text-xs text-danger" role="alert">{error}</p>}
      {message && <p className="text-xs text-primary" role="status">{message}</p>}

      <div>
        <Button onClick={() => void handleSave()} disabled={saving}>
          {saving ? t('Saving...') : t('Save Care Team Settings')}
        </Button>
      </div>

      {/* Custom Weekly Badge Builder */}
      <GamificationBadgesEditor
        badges={badges}
        liveResults={liveResults}
        authHeaders={authHeaders}
        onChanged={loadAll}
      />
    </div>
  );
}

export default GamificationTab;
