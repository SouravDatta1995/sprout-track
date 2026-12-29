import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

import {
  buildCustomTimerSubmission,
  filterCustomPresets,
  TimersSheet,
} from '@/src/components/TimerDock/TimersSheet';
import type { ActiveTimerResponse, CustomActivityResponse } from '@/app/api/types';

const NOW = new Date('2026-12-29T00:05:00.000Z');
const START = '2026-12-29T00:00:00.000Z';

function makePreset(overrides: Partial<CustomActivityResponse> = {}): CustomActivityResponse {
  return {
    id: 'ca-1',
    familyId: 'fam-1',
    name: 'Burping',
    baseType: 'CUSTOM',
    defaultDurationMinutes: 10,
    chimeIntervalSeconds: 60,
    chimeSound: 'bell',
    createdAt: START,
    updatedAt: START,
    deletedAt: null,
    ...overrides,
  };
}

function makeTimer(overrides: Partial<ActiveTimerResponse> = {}): ActiveTimerResponse {
  return {
    id: 't-1',
    kind: 'CUSTOM',
    label: 'Burping',
    playType: 'CUSTOM',
    activeSide: null,
    leftDuration: 0,
    rightDuration: 0,
    subCategory: 'Burping',
    notes: null,
    isPaused: false,
    duration: 0,
    currentStartTime: START,
    sessionStartTime: START,
    goalSeconds: 600,
    goalVersion: 1,
    targetEndAt: '2026-12-29T00:10:00.000Z',
    chimeIntervalSeconds: 60,
    chimeSound: 'bell',
    createdAt: START,
    updatedAt: START,
    babyId: 'baby-1',
    familyId: 'fam-1',
    caretakerId: null,
    ...overrides,
  };
}

describe('TimersSheet custom preset helpers', () => {
  it('filters saved presets case-insensitively', () => {
    const presets = [
      makePreset({ id: '1', name: 'Burping' }),
      makePreset({ id: '2', name: 'Bottle Warmer' }),
      makePreset({ id: '3', name: 'Baby Massage' }),
    ];
    expect(filterCustomPresets(presets, 'burp').map((p) => p.name)).toEqual(['Burping']);
    expect(filterCustomPresets(presets, 'b').map((p) => p.name)).toEqual([
      'Burping',
      'Bottle Warmer',
      'Baby Massage',
    ]);
    expect(filterCustomPresets(presets, '').length).toBe(3);
  });

  it('saves preset when duration is provided and skips preset save when duration is blank', () => {
    const withDuration = buildCustomTimerSubmission({
      babyId: 'baby-1',
      rawLabel: 'Burping',
      rawMins: '10',
      chimeIntervalSeconds: 60,
      chimeSound: 'bell',
      fallbackLabel: 'Custom timer',
    });
    expect(withDuration.shouldSavePreset).toBe(true);
    expect(withDuration.presetPayload).toEqual({
      name: 'Burping',
      baseType: 'CUSTOM',
      defaultDurationMinutes: 10,
      chimeIntervalSeconds: 60,
      chimeSound: 'bell',
    });
    expect(withDuration.startInput).toEqual({
      babyId: 'baby-1',
      kind: 'CUSTOM',
      playType: 'CUSTOM',
      label: 'Burping',
      subCategory: 'Burping',
      goalSeconds: 600,
      chimeIntervalSeconds: 60,
      chimeSound: 'bell',
    });

    const blankDuration = buildCustomTimerSubmission({
      babyId: 'baby-1',
      rawLabel: 'Burping',
      rawMins: '   ',
      chimeIntervalSeconds: 60,
      chimeSound: 'bell',
      fallbackLabel: 'Custom timer',
    });
    expect(blankDuration.shouldSavePreset).toBe(false);
    expect(blankDuration.presetPayload).toBeNull();
    expect(blankDuration.startInput.goalSeconds).toBeNull();
    expect(blankDuration.startInput.chimeIntervalSeconds).toBe(60);
    expect(blankDuration.startInput.chimeSound).toBe('bell');
  });
});

describe('TimersSheet rendering', () => {
  const baseProps = {
    isOpen: true,
    onClose: () => {},
    babyId: 'baby-1',
    now: NOW,
    onStart: async () => makeTimer(),
    onPause: async () => {},
    onResume: async () => {},
    onSwitchPumpSide: async () => {},
    onEdit: async () => {},
    onCancel: async () => {},
    onRequestConfirmStop: () => {},
  };

  it('shows audio unlock banner only when locked and a running timer has an unmuted interval chime', () => {
    const withInterval = renderToStaticMarkup(
      <TimersSheet
        {...baseProps}
        snapshot={{ breastFeed: null, sleep: null, timers: [makeTimer({ chimeIntervalSeconds: 60, chimeSound: 'bell' })] }}
        audioUnlocked={false}
      />
    );
    expect(withInterval).toContain('Tap to enable sound');

    const noInterval = renderToStaticMarkup(
      <TimersSheet
        {...baseProps}
        snapshot={{ breastFeed: null, sleep: null, timers: [makeTimer({ chimeIntervalSeconds: null, chimeSound: 'bell' })] }}
        audioUnlocked={false}
      />
    );
    expect(noInterval).not.toContain('Tap to enable sound');

    const muted = renderToStaticMarkup(
      <TimersSheet
        {...baseProps}
        snapshot={{ breastFeed: null, sleep: null, timers: [makeTimer({ chimeIntervalSeconds: 60, chimeSound: 'none' })] }}
        audioUnlocked={false}
      />
    );
    expect(muted).not.toContain('Tap to enable sound');

    const unlocked = renderToStaticMarkup(
      <TimersSheet
        {...baseProps}
        snapshot={{ breastFeed: null, sleep: null, timers: [makeTimer({ chimeIntervalSeconds: 60, chimeSound: 'bell' })] }}
        audioUnlocked={true}
      />
    );
    expect(unlocked).not.toContain('Tap to enable sound');
  });

  it('renders Fullscreen button on active timer card and optional count-up form when initialFocusCustom is true', () => {
    const html = renderToStaticMarkup(
      <TimersSheet
        {...baseProps}
        initialFocusCustom={true}
        snapshot={{ breastFeed: null, sleep: null, timers: [makeTimer()] }}
        audioUnlocked={true}
        onOpenFullscreen={() => {}}
      />
    );
    expect(html).toContain('aria-label="Fullscreen"');
    expect(html).toContain('No goal (count up)');
    expect(html).toContain('Chime interval');
  });
});
