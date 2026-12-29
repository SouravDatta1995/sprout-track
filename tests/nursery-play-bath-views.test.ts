import { describe, expect, it, vi } from 'vitest';
import type { ActiveTimerResponse } from '@/app/api/types';
import { buildPlayActivityView } from '@/src/components/features/nursery-mode/activities/usePlayActions';
import { buildBathActivityView } from '@/src/components/features/nursery-mode/activities/useBathActions';

const t = (k: string) => k;

function makeTimer(overrides: Partial<ActiveTimerResponse> = {}): ActiveTimerResponse {
  return {
    id: 'timer-1',
    babyId: 'baby-1',
    familyId: 'fam-1',
    caretakerId: null,
    kind: 'PLAY',
    label: 'Tummy Time',
    playType: 'TUMMY_TIME',
    activeSide: null,
    leftDuration: 0,
    rightDuration: 0,
    subCategory: null,
    notes: null,
    sessionStartTime: '2026-12-26T10:00:00.000Z',
    currentStartTime: '2026-12-26T10:00:00.000Z',
    isPaused: false,
    duration: 0,
    goalSeconds: 600,
    goalVersion: 1,
    targetEndAt: '2026-12-26T10:10:00.000Z',
    chimeIntervalSeconds: null,
    chimeSound: null,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:00:00.000Z',
    ...overrides,
  };
}

describe('Nursery play and bath activity views', () => {
  it('builds idle and active play views matching ActivityView contract', () => {
    const onStart = vi.fn();
    const idle = buildPlayActivityView({
      timer: null,
      now: new Date('2026-12-26T10:02:00.000Z'),
      t,
      onStart,
      onPause: vi.fn(),
      onResume: vi.fn(),
      onStop: vi.fn(),
    });
    expect(idle.id).toBe('play');
    expect(idle.active).toBe(false);
    expect(idle.question).toBe(false);
    expect(idle.buttons[0].key).toBe('startPlay');
    idle.buttons[0].onClick();
    expect(onStart).toHaveBeenCalledOnce();

    const active = buildPlayActivityView({
      timer: makeTimer(),
      now: new Date('2026-12-26T10:02:00.000Z'),
      t,
      onStart,
      onPause: vi.fn(),
      onResume: vi.fn(),
      onStop: vi.fn(),
    });
    expect(active.active).toBe(true);
    expect(active.statusText).toBe('8:00 left');
    expect(active.buttons.map(b => b.key)).toEqual(['pause', 'stop']);
  });

  it('builds paused bath view with elapsed clock', () => {
    const onResume = vi.fn();
    const active = buildBathActivityView({
      timer: makeTimer({ kind: 'BATH', label: 'Bath', playType: null, goalSeconds: null, isPaused: true, currentStartTime: null, duration: 185 }),
      now: new Date('2026-12-26T10:05:00.000Z'),
      t,
      onStart: vi.fn(),
      onPause: vi.fn(),
      onResume,
      onStop: vi.fn(),
    });
    expect(active.id).toBe('bath');
    expect(active.statusText).toBe('Paused · 3:05');
    expect(active.buttons.map(b => b.key)).toEqual(['resume', 'stop']);
    active.buttons[0].onClick();
    expect(onResume).toHaveBeenCalledWith('timer-1');
  });

  it('includes a fullscreen action button on active play and bath views when onFullscreen is supplied', () => {
    const onFullscreen = vi.fn();
    const playActive = buildPlayActivityView({
      timer: makeTimer(),
      now: new Date('2026-12-26T10:02:00.000Z'),
      t,
      onStart: vi.fn(),
      onPause: vi.fn(),
      onResume: vi.fn(),
      onStop: vi.fn(),
      onFullscreen,
    });
    const playFs = playActive.buttons.find((b) => b.key === 'fullscreen');
    expect(playFs).toBeDefined();
    playFs?.onClick();
    expect(onFullscreen).toHaveBeenCalledWith(expect.objectContaining({ id: 'timer-1' }));

    const bathActive = buildBathActivityView({
      timer: makeTimer({ id: 'bath-1', kind: 'BATH', label: 'Bath', playType: null, goalSeconds: null }),
      now: new Date('2026-12-26T10:02:00.000Z'),
      t,
      onStart: vi.fn(),
      onPause: vi.fn(),
      onResume: vi.fn(),
      onStop: vi.fn(),
      onFullscreen,
    });
    expect(bathActive.buttons.some((b) => b.key === 'fullscreen')).toBe(true);
  });
});
