'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ActiveTimerResponse, CustomActivityResponse } from '@/app/api/types';
import { computeElapsedSeconds, computeRemainingSeconds } from '@/src/lib/timers/lifecycle';
import { formatChimeInterval, resolveChimeSound } from '@/src/lib/timers/sound';
import { type ActionButton, type ActivityView, formatMMSS } from './types';

export interface BuildCustomTimerViewParams {
  timers: ActiveTimerResponse[];
  presets: CustomActivityResponse[];
  now: Date;
  t: (k: string) => string;
  onStartPreset: (preset: CustomActivityResponse) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onFullscreen: (timer: ActiveTimerResponse) => void;
  onOpenManage: () => void;
  onStop: (timer: ActiveTimerResponse) => void;
}

export function buildCustomTimerActivityView(
  params: BuildCustomTimerViewParams
): ActivityView {
  const { timers, presets, now, t } = params;

  if (timers.length === 0) {
    const presetButtons: ActionButton[] = presets.slice(0, 6).map((preset) => {
      const parts: string[] = [preset.name];
      if (preset.defaultDurationMinutes) {
        parts.push(`${preset.defaultDurationMinutes}m`);
      }
      if (preset.chimeIntervalSeconds && resolveChimeSound(preset.chimeSound) !== 'none') {
        parts.push(`${formatChimeInterval(preset.chimeIntervalSeconds)}`);
      }
      return {
        key: `preset:${preset.id}`,
        label: parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(' · ')})` : parts[0],
        onClick: () => params.onStartPreset(preset),
      };
    });

    return {
      id: 'timer',
      icon: 'timer',
      label: t('Custom Timer'),
      statusText: null,
      active: false,
      question: false,
      buttonsWrap: presetButtons.length > 1,
      buttons: [
        ...presetButtons,
        {
          key: 'newTimer',
          label: t('New Timer'),
          onClick: params.onOpenManage,
          emphasized: true,
        },
      ],
    };
  }

  const primary = timers[0];
  const extraCount = timers.length - 1;
  const fields = {
    isPaused: primary.isPaused,
    duration: primary.duration,
    currentStartTime: primary.currentStartTime ? new Date(primary.currentStartTime) : null,
    goalSeconds: primary.goalSeconds,
  };
  const elapsed = computeElapsedSeconds(fields, now);
  const remaining = computeRemainingSeconds(fields, now);
  const clock =
    remaining !== null && remaining > 0
      ? `${formatMMSS(remaining)} ${t('left')}`
      : remaining === 0
        ? `${formatMMSS(elapsed)} · ${t('Goal met')}`
        : formatMMSS(elapsed);
  const statusText = primary.isPaused ? `${t('Paused')} · ${clock}` : clock;
  const baseLabel = primary.label || t('Custom Timer');

  return {
    id: 'timer',
    icon: 'timer',
    label: extraCount > 0 ? `${baseLabel} (+${extraCount})` : baseLabel,
    statusText,
    active: true,
    question: false,
    buttonsWrap: true,
    buttons: [
      {
        key: primary.isPaused ? 'resume' : 'pause',
        label: primary.isPaused ? t('Resume') : t('Pause'),
        onClick: () =>
          primary.isPaused ? params.onResume(primary.id) : params.onPause(primary.id),
      },
      {
        key: 'fullscreen',
        label: t('Fullscreen'),
        onClick: () => params.onFullscreen(primary),
      },
      {
        key: 'manage',
        label: t('Manage'),
        onClick: params.onOpenManage,
      },
      {
        key: 'stop',
        label: t('Stop'),
        onClick: () => params.onStop(primary),
        emphasized: true,
      },
    ],
  };
}

export function useCustomTimerPresets(enabled: boolean): CustomActivityResponse[] {
  const [presets, setPresets] = useState<CustomActivityResponse[]>([]);

  const load = useCallback(async () => {
    try {
      const authToken =
        typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
      const res = await fetch('/api/custom-activities', {
        cache: 'no-store',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setPresets(json.data);
      }
    } catch {
      // Keep last known presets on transient failure.
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const onFocus = () => void load();
    const onTimersChanged = () => void load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('activeTimersChanged', onTimersChanged);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('activeTimersChanged', onTimersChanged);
    };
  }, [enabled, load]);

  return presets;
}
