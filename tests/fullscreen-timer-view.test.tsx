import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

import { formatClockDuration } from '@/src/lib/timers/format';
import { ChimeControls } from '@/src/components/TimerDock/ChimeControls';
import { FullscreenTimerOverlayContent } from '@/src/components/TimerDock/FullscreenTimerView';
import type { ActiveTimerResponse } from '@/app/api/types';

const NOW = new Date('2026-12-29T00:05:00.000Z');
const START = '2026-12-29T00:00:00.000Z';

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
    chimeSound: 'chime',
    createdAt: START,
    updatedAt: START,
    babyId: 'baby-1',
    familyId: 'fam-1',
    caretakerId: null,
    ...overrides,
  };
}

describe('formatClockDuration', () => {
  it('formats durations cleanly and clamps negative values', () => {
    expect(formatClockDuration(-10)).toBe('00:00');
    expect(formatClockDuration(0)).toBe('00:00');
    expect(formatClockDuration(300)).toBe('05:00');
    expect(formatClockDuration(3665)).toBe('1:01:05');
  });
});

describe('ChimeControls', () => {
  it('renders interval presets, sound options, and test button', () => {
    const html = renderToStaticMarkup(
      <ChimeControls
        intervalSeconds={60}
        sound="bell"
        onChangeInterval={() => {}}
        onChangeSound={() => {}}
        onTestSound={() => {}}
      />
    );
    for (const label of ['Off', '30s', '1m', '2m', '5m', 'Custom', 'Test']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('Bell');
  });
});

describe('FullscreenTimerOverlayContent', () => {
  const baseProps = {
    now: NOW,
    onClose: () => {},
    onPause: async () => {},
    onResume: async () => {},
    onSwitchPumpSide: async () => {},
    onEdit: async () => {},
    onCancel: async () => {},
    onRequestConfirmStop: () => {},
    onUnlockAudio: () => {},
    onTestSound: () => {},
    redShift: false,
    onToggleRedShift: () => {},
    showBrowserFullscreen: false,
    browserFullscreenActive: false,
    onToggleBrowserFullscreen: () => {},
  };

  it('renders giant countdown clock, label, Pause, Stop & Save, and audio unlock cue when locked', () => {
    const html = renderToStaticMarkup(
      <FullscreenTimerOverlayContent
        {...baseProps}
        timer={makeTimer()}
        timers={[makeTimer()]}
        audioUnlocked={false}
      />
    );
    expect(html).toContain('Burping');
    expect(html).toContain('05:00');
    expect(html).toContain('Pause');
    expect(html).toContain('Stop &amp; Save');
    expect(html).toContain('Tap to enable sound');
  });

  it('hides audio unlock cue when chimeSound is none or audioUnlocked is true', () => {
    const muted = renderToStaticMarkup(
      <FullscreenTimerOverlayContent
        {...baseProps}
        timer={makeTimer({ chimeSound: 'none' })}
        timers={[makeTimer({ chimeSound: 'none' })]}
        audioUnlocked={false}
      />
    );
    expect(muted).not.toContain('Tap to enable sound');

    const unlocked = renderToStaticMarkup(
      <FullscreenTimerOverlayContent
        {...baseProps}
        timer={makeTimer()}
        timers={[makeTimer()]}
        audioUnlocked={true}
      />
    );
    expect(unlocked).not.toContain('Tap to enable sound');
  });

  it('shows multi-timer switcher pills, Dismiss for WAKE_WINDOW, and Red-Shift palette', () => {
    const wake = makeTimer({ id: 'w-1', kind: 'WAKE_WINDOW', label: 'Wake Window', playType: null });
    const pump = makeTimer({ id: 'p-1', kind: 'PUMP', label: 'Pump', playType: null, activeSide: 'LEFT' });
    const html = renderToStaticMarkup(
      <FullscreenTimerOverlayContent
        {...baseProps}
        timer={wake}
        timers={[wake, pump]}
        audioUnlocked={true}
        redShift={true}
      />
    );
    expect(html).toContain('Dismiss');
    expect(html).toContain('Pump');
    expect(html).toContain('#090606');
  });

  it('renders count-up elapsed time for blank-duration timer and side switcher for PUMP', () => {
    const countUp = makeTimer({ goalSeconds: null, targetEndAt: null, duration: 125, currentStartTime: null, isPaused: true });
    const countUpHtml = renderToStaticMarkup(
      <FullscreenTimerOverlayContent
        {...baseProps}
        timer={countUp}
        timers={[countUp]}
        audioUnlocked={true}
      />
    );
    expect(countUpHtml).toContain('02:05');
    expect(countUpHtml).toContain('Resume');

    const pump = makeTimer({ kind: 'PUMP', label: 'Pump', playType: null, activeSide: 'BOTH' });
    const pumpHtml = renderToStaticMarkup(
      <FullscreenTimerOverlayContent
        {...baseProps}
        timer={pump}
        timers={[pump]}
        audioUnlocked={true}
      />
    );
    expect(pumpHtml).toContain('LEFT');
    expect(pumpHtml).toContain('BOTH');
    expect(pumpHtml).toContain('RIGHT');
  });
});
