'use client';

import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { CARETAKER_BADGE_COLORS, getBadgeColorOption, getBadgeTextColor } from '@/src/constants/caretakerBadge';
import { useLocalization } from '@/src/context/localization';
import {
  ALLOWED_ACTIVITY_FILTERS,
  ALLOWED_BADGE_METRICS,
  ALLOWED_BADGE_OPERATORS,
  ALLOWED_BADGE_SCOPES,
} from '@/src/lib/gamification/constants';
import { GAMIFICATION_ICON_NAMES, getGamificationIcon } from '@/src/lib/gamification/icons';
import type {
  BadgeActivityFilter,
  BadgeEvaluationResult,
  BadgeMetric,
  BadgeOperator,
  BadgeScope,
  GamificationBadgeDefinition,
} from '@/src/lib/gamification/types';
import { Button } from '@/src/components/ui/button';

interface BadgeDraft {
  id?: string;
  name: string;
  description: string;
  icon: string;
  colorId: string;
  scope: BadgeScope;
  metric: BadgeMetric;
  activityFilter: BadgeActivityFilter | '';
  operator: BadgeOperator;
  threshold: string;
  minLogs: string;
  bonusPoints: string;
  rewardNote: string;
  active: boolean;
}

const EMPTY_DRAFT: BadgeDraft = {
  name: '',
  description: '',
  icon: 'Award',
  colorId: 'teal',
  scope: 'winner',
  metric: 'log_count',
  activityFilter: '',
  operator: 'highest',
  threshold: '',
  minLogs: '0',
  bonusPoints: '25',
  rewardNote: '',
  active: true,
};

export interface GamificationBadgesEditorProps {
  badges: GamificationBadgeDefinition[];
  liveResults: BadgeEvaluationResult[];
  authHeaders: () => Record<string, string>;
  onChanged: () => Promise<void>;
}

export function GamificationBadgesEditor({
  badges,
  liveResults,
  authHeaders,
  onChanged,
}: GamificationBadgesEditorProps): React.ReactElement {
  const { t } = useLocalization();
  const [draft, setDraft] = useState<BadgeDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const liveById = new Map(liveResults.map((r) => [r.badgeId, r]));

  const startEdit = (b: GamificationBadgeDefinition) => {
    setError(null);
    setDraft({
      id: b.id,
      name: b.name,
      description: b.description ?? '',
      icon: b.icon,
      colorId: b.colorId,
      scope: b.scope,
      metric: b.metric,
      activityFilter: b.activityFilter ?? '',
      operator: b.operator,
      threshold: b.threshold !== null ? String(b.threshold) : '',
      minLogs: String(b.minLogs),
      bonusPoints: String(b.bonusPoints),
      rewardNote: b.rewardNote ?? '',
      active: b.active,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: draft.name,
        description: draft.description || null,
        icon: draft.icon,
        colorId: draft.colorId,
        scope: draft.scope,
        metric: draft.metric,
        activityFilter: draft.metric === 'activity_type_count' ? draft.activityFilter || null : null,
        operator: draft.operator,
        threshold: draft.threshold.trim() === '' ? null : Number(draft.threshold),
        minLogs: Number(draft.minLogs || 0),
        bonusPoints: Number(draft.bonusPoints || 0),
        rewardNote: draft.rewardNote || null,
        active: draft.active,
      };
      const url = draft.id
        ? `/api/gamification/badges/${encodeURIComponent(draft.id)}`
        : '/api/gamification/badges';
      const res = await fetch(url, {
        method: draft.id ? 'PUT' : 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        setError(json.error || t('Failed to save badge'));
        return;
      }
      setDraft(null);
      await onChanged();
    } catch {
      setError(t('Failed to save badge'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/gamification/badges/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) await onChanged();
  };

  const handleToggleActive = async (b: GamificationBadgeDefinition) => {
    const res = await fetch(`/api/gamification/badges/${encodeURIComponent(b.id)}`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ active: !b.active }),
    });
    if (res.ok) await onChanged();
  };

  return (
    <section className="space-y-3 rounded-[14px] border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-text">{t('Weekly Custom Badges')}</h3>
          <p className="text-xs text-text-muted">
            {t('Built-in starter badges and your own custom weekly awards.')}
          </p>
        </div>
        <Button size="sm" onClick={() => { setError(null); setDraft({ ...EMPTY_DRAFT }); }}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          {t('New Badge')}
        </Button>
      </div>

      {draft && (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3 rounded-xl border border-border bg-canvas p-3 text-xs">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Name')}</span>
              <input
                required
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Description')}</span>
              <input
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Scope')}</span>
              <select
                value={draft.scope}
                onChange={(e) => setDraft({ ...draft, scope: e.target.value as BadgeScope })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              >
                {ALLOWED_BADGE_SCOPES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Metric')}</span>
              <select
                value={draft.metric}
                onChange={(e) => setDraft({ ...draft, metric: e.target.value as BadgeMetric })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              >
                {ALLOWED_BADGE_METRICS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>
            {draft.metric === 'activity_type_count' && (
              <label className="flex flex-col gap-1">
                <span className="text-text-muted">{t('Activity Filter')}</span>
                <select
                  required
                  value={draft.activityFilter}
                  onChange={(e) => setDraft({ ...draft, activityFilter: e.target.value as BadgeActivityFilter })}
                  className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
                >
                  <option value="">{t('Select activity')}</option>
                  {ALLOWED_ACTIVITY_FILTERS.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Rule Operator')}</span>
              <select
                value={draft.operator}
                onChange={(e) => setDraft({ ...draft, operator: e.target.value as BadgeOperator })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              >
                {ALLOWED_BADGE_OPERATORS.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Threshold (optional for highest)')}</span>
              <input
                type="number"
                value={draft.threshold}
                onChange={(e) => setDraft({ ...draft, threshold: e.target.value })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Min Logs')}</span>
              <input
                type="number"
                min={0}
                value={draft.minLogs}
                onChange={(e) => setDraft({ ...draft, minLogs: e.target.value })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Bonus Points (0–100)')}</span>
              <input
                type="number"
                min={0}
                max={100}
                value={draft.bonusPoints}
                onChange={(e) => setDraft({ ...draft, bonusPoints: e.target.value })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-muted">{t('Perk / Reward Note (optional)')}</span>
              <input
                value={draft.rewardNote}
                placeholder={t('Picks Saturday brunch')}
                onChange={(e) => setDraft({ ...draft, rewardNote: e.target.value })}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-text"
              />
            </label>
          </div>

          <div>
            <span className="mb-1 block text-text-muted">{t('Icon')}</span>
            <div className="flex flex-wrap gap-1.5">
              {GAMIFICATION_ICON_NAMES.map((iconName) => {
                const IconComp = getGamificationIcon(iconName);
                const selected = draft.icon === iconName;
                return (
                  <button
                    key={iconName}
                    type="button"
                    title={iconName}
                    aria-label={iconName}
                    onClick={() => setDraft({ ...draft, icon: iconName })}
                    className={
                      selected
                        ? 'rounded-lg border border-primary bg-primary-soft p-1.5 text-primary'
                        : 'rounded-lg border border-border bg-surface p-1.5 text-text-muted hover:text-text'
                    }
                  >
                    <IconComp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="mb-1 block text-text-muted">{t('Color')}</span>
            <div className="flex flex-wrap gap-1.5">
              {CARETAKER_BADGE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => setDraft({ ...draft, colorId: c.id })}
                  className={
                    draft.colorId === c.id
                      ? 'h-6 w-6 rounded-full ring-2 ring-primary ring-offset-1'
                      : 'h-6 w-6 rounded-full border border-border'
                  }
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </div>

          {error && <p className="text-danger" role="alert">{error}</p>}

          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? t('Saving...') : t('Save Badge')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)}>
              {t('Cancel')}
            </Button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        {badges.map((b) => {
          const IconComp = getGamificationIcon(b.icon);
          const swatch = getBadgeColorOption(b.colorId);
          const live = liveById.get(b.id);
          return (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2">
                <span
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg"
                  style={{
                    backgroundColor: swatch?.hex ?? '#14b8a6',
                    color: getBadgeTextColor(swatch?.hex ?? '#14b8a6'),
                  }}
                >
                  <IconComp className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-text">{b.name}</span>
                    {b.isBuiltIn && (
                      <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-text-muted">
                        {t('Built-in')}
                      </span>
                    )}
                    {!b.active && (
                      <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-text-muted">
                        {t('Paused')}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-text-muted">
                    {b.scope} · {b.metric}{b.activityFilter ? ` (${b.activityFilter})` : ''} · +{b.bonusPoints} {t('pts')}
                    {live?.earned && live.winnerNames.length > 0 && ` · ${t('Would currently go to')}: ${live.winnerNames.join(', ')}`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button variant="outline" size="sm" onClick={() => void handleToggleActive(b)}>
                  {b.active ? t('Pause') : t('Enable')}
                </Button>
                <Button variant="outline" size="sm" aria-label={`${t('Edit')} ${b.name}`} onClick={() => startEdit(b)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${b.isBuiltIn ? t('Disable') : t('Delete')} ${b.name}`}
                  onClick={() => void handleDelete(b.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
