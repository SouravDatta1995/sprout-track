import { describe, expect, it, vi } from 'vitest';
import type { ActiveTimerResponse, CustomActivityResponse } from '@/app/api/types';
import { buildCustomTimerActivityView } from '@/src/components/features/nursery-mode/activities/useCustomTimerActions';

const t = (k: string) => k;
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
    id: 'custom-1',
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

describe('buildCustomTimerActivityView', () => {
  it('shows quick-start buttons for saved presets plus New Timer when idle', () => {
    const onStartPreset = vi.fn();
    const onOpenManage = vi.fn();
    const preset = makePreset();

    const view = buildCustomTimerActivityView({
      timers: [],
      presets: [preset],
      now: NOW,
      t,
      onStartPreset,
      onPause: vi.fn(),
      onResume: vi.fn(),
      onFullscreen: vi.fn(),
      onOpenManage,
      onStop: vi.fn(),
    });

    expect(view.id).toBe('timer');
    expect(view.icon).toBe('timer');
    expect(view.active).toBe(false);
    expect(view.buttons[0].label).toContain('Burping');
    expect(view.buttons[0].label).toContain('10m');
    expect(view.buttons[0].label).toContain('1m');
    view.buttons[0].onClick();
    expect(onStartPreset).toHaveBeenCalledWith(preset);

    const newBtn = view.buttons.find((b) => b.key === 'newTimer');
    expect(newBtn).toBeDefined();
    newBtn?.onClick();
    expect(onOpenManage).toHaveBeenCalledOnce();
  });

  it('shows active controls (Pause, Fullscreen, Manage, Stop) when one custom timer is running', () => {
    const onFullscreen = vi.fn();
    const onStop = vi.fn();
    const timer = makeTimer();

    const view = buildCustomTimerActivityView({
      timers: [timer],
      presets: [],
      now: NOW,
      t,
      onStartPreset: vi.fn(),
      onPause: vi.fn(),
      onResume: vi.fn(),
      onFullscreen,
      onOpenManage: vi.fn(),
      onStop,
    });

    expect(view.active).toBe(true);
    expect(view.label).toBe('Burping');
    expect(view.statusText).toBe('5:00 left');
    expect(view.buttons.map((b) => b.key)).toEqual([
      'pause',
      'fullscreen',
      'manage',
      'stop',
    ]);
    view.buttons.find((b) => b.key === 'fullscreen')?.onClick();
    expect(onFullscreen).toHaveBeenCalledWith(timer);
    view.buttons.find((b) => b.key === 'stop')?.onClick();
    expect(onStop).toHaveBeenCalledWith(timer);
  });

  it('shows +N suffix when multiple custom timers are running', () => {
    const view = buildCustomTimerActivityView({
      timers: [
        makeTimer({ id: 'c1', label: 'Burping' }),
        makeTimer({ id: 'c2', label: 'Bottle Warmer' }),
      ],
      presets: [],
      now: NOW,
      t,
      onStartPreset: vi.fn(),
      onPause: vi.fn(),
      onResume: vi.fn(),
      onFullscreen: vi.fn(),
      onOpenManage: vi.fn(),
      onStop: vi.fn(),
    });

    expect(view.label).toBe('Burping (+1)');
  });
});
