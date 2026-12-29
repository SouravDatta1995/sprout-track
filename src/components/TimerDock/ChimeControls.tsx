'use client';

import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { ChimeSound } from '@/app/api/types';
import { useLocalization } from '@/src/context/localization';
import {
  CHIME_INTERVAL_PRESETS,
  CHIME_SOUND_OPTIONS,
  formatChimeInterval,
} from '@/src/lib/timers/sound';
import {
  MAX_CHIME_INTERVAL_SECONDS,
  MIN_CHIME_INTERVAL_SECONDS,
} from '@/src/lib/activities/custom';

export interface ChimeControlsProps {
  intervalSeconds: number | null;
  sound: ChimeSound;
  onChangeInterval: (seconds: number | null) => void;
  onChangeSound: (sound: ChimeSound) => void;
  onTestSound: (sound: ChimeSound) => void;
  compact?: boolean;
  darkSurface?: boolean;
  redShift?: boolean;
}

export function ChimeControls({
  intervalSeconds,
  sound,
  onChangeInterval,
  onChangeSound,
  onTestSound,
  compact = false,
  darkSurface = false,
  redShift = false,
}: ChimeControlsProps): React.ReactElement {
  const { t } = useLocalization();
  const isPreset =
    intervalSeconds === null ||
    CHIME_INTERVAL_PRESETS.includes(intervalSeconds);
  const [showCustom, setShowCustom] = useState(!isPreset);
  const [customValue, setCustomValue] = useState(() =>
    intervalSeconds && !isPreset ? String(intervalSeconds) : '90'
  );
  const [customUnit, setCustomUnit] = useState<'sec' | 'min'>('sec');

  useEffect(() => {
    if (intervalSeconds !== null && !CHIME_INTERVAL_PRESETS.includes(intervalSeconds)) {
      setShowCustom(true);
      if (intervalSeconds % 60 === 0 && intervalSeconds >= 60) {
        setCustomUnit('min');
        setCustomValue(String(intervalSeconds / 60));
      } else {
        setCustomUnit('sec');
        setCustomValue(String(intervalSeconds));
      }
    }
  }, [intervalSeconds]);

  const applyCustomInterval = () => {
    const parsed = Number.parseInt(customValue, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const rawSeconds = customUnit === 'min' ? parsed * 60 : parsed;
    const clamped = Math.min(
      MAX_CHIME_INTERVAL_SECONDS,
      Math.max(MIN_CHIME_INTERVAL_SECONDS, rawSeconds)
    );
    onChangeInterval(clamped);
  };

  const labelTone = redShift
    ? 'text-[#E3ABA3]/75'
    : darkSurface
      ? 'text-[#9CB0A8]'
      : 'text-text-muted';
  const inactiveChip = redShift
    ? 'border-[#E3ABA3]/20 bg-white/5 text-[#E3ABA3]/85 hover:bg-white/10'
    : darkSurface
      ? 'border-white/15 bg-white/5 text-[#D8E3DE] hover:bg-white/10'
      : 'border-border bg-surface text-text-muted hover:bg-surface-muted';
  const activeChip = redShift
    ? 'border-[#E3ABA3] bg-[#E3ABA3]/20 text-[#FFD9D3]'
    : darkSurface
      ? 'border-[#7BB59F] bg-[#7BB59F]/20 text-[#E5F2EC]'
      : 'border-primary bg-primary-soft text-primary';
  const controlBg = redShift
    ? 'border-[#E3ABA3]/25 bg-[#1B0D0C] text-[#F5D6D1]'
    : darkSurface
      ? 'border-white/15 bg-[#1B2521] text-[#EAF1EE]'
      : 'border-border bg-surface text-text';

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2.5'}>
      <div className="space-y-1.5">
        <div className={`flex items-center gap-1.5 text-[11px] font-medium ${labelTone}`}>
          {sound === 'none' ? (
            <VolumeX size={13} aria-hidden="true" />
          ) : (
            <Volume2 size={13} aria-hidden="true" />
          )}
          <span>{t('Chime interval')}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CHIME_INTERVAL_PRESETS.map((preset) => {
            const active = !showCustom && intervalSeconds === preset;
            const text = preset === null ? t('Off') : formatChimeInterval(preset);
            return (
              <button
                key={preset === null ? 'off' : String(preset)}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setShowCustom(false);
                  onChangeInterval(preset);
                }}
                className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  active ? activeChip : inactiveChip
                }`}
              >
                {text}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={showCustom}
            onClick={() => setShowCustom((v) => !v)}
            className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              showCustom || !isPreset ? activeChip : inactiveChip
            }`}
          >
            {!isPreset && intervalSeconds
              ? `${t('Custom')} (${formatChimeInterval(intervalSeconds)})`
              : t('Custom')}
          </button>
        </div>

        {showCustom && (
          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="number"
              min={customUnit === 'min' ? 1 : MIN_CHIME_INTERVAL_SECONDS}
              max={customUnit === 'min' ? 60 : MAX_CHIME_INTERVAL_SECONDS}
              value={customValue}
              onChange={(e) => setCustomValue(e.target.value)}
              aria-label={t('Custom chime interval')}
              className={`min-h-[36px] w-20 rounded-lg border px-2 text-xs tabular-nums ${controlBg}`}
            />
            <select
              value={customUnit}
              onChange={(e) => setCustomUnit(e.target.value as 'sec' | 'min')}
              aria-label={t('Interval unit')}
              className={`min-h-[36px] rounded-lg border px-2 text-xs ${controlBg}`}
            >
              <option value="sec">{t('sec')}</option>
              <option value="min">{t('min')}</option>
            </select>
            <button
              type="button"
              onClick={applyCustomInterval}
              className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium ${activeChip}`}
            >
              {t('Set')}
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <select
          value={sound}
          onChange={(e) => onChangeSound(e.target.value as ChimeSound)}
          aria-label={t('Chime sound')}
          className={`min-h-[36px] flex-1 rounded-lg border px-2.5 text-xs font-medium ${controlBg}`}
        >
          {CHIME_SOUND_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {t(opt.label)}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={sound === 'none'}
          onClick={() => onTestSound(sound)}
          className={`min-h-[36px] shrink-0 rounded-lg border px-3 text-xs font-medium disabled:opacity-45 ${inactiveChip}`}
        >
          {t('Test')}
        </button>
      </div>
    </div>
  );
}
