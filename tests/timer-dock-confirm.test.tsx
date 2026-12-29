import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

import {
  formatClockDuration,
  TimerDockBar,
} from '@/src/components/TimerDock';
import { submitConfirmedTimerLog } from '@/src/components/TimerDock/TimerConfirmSheet';
import type { ActiveTimerResponse } from '@/app/api/types';

function makeTimer(overrides: Partial<ActiveTimerResponse> = {}): ActiveTimerResponse {
  const now = new Date('2026-12-26T10:00:00.000Z').toISOString();
  return {
    id: 't1',
    kind: 'PUMP',
    label: 'Pump',
    playType: null,
    activeSide: 'BOTH',
    leftDuration: 0,
    rightDuration: 0,
    subCategory: null,
    notes: null,
    isPaused: false,
    duration: 300,
    currentStartTime: now,
    sessionStartTime: now,
    goalSeconds: 600,
    goalVersion: 1,
    targetEndAt: null,
    chimeIntervalSeconds: null,
    chimeSound: null,
    createdAt: now,
    updatedAt: now,
    babyId: 'baby-1',
    familyId: 'fam-1',
    caretakerId: null,
    ...overrides,
  };
}

describe('TimerDock and confirm-sheet safety', () => {
  it('never formats negative durations and clamps overdue goal remaining to 00:00', () => {
    expect(formatClockDuration(-135)).toBe('00:00');
    expect(formatClockDuration(0)).toBe('00:00');
    expect(formatClockDuration(642)).toBe('10:42');
    expect(formatClockDuration(3725)).toBe('1:02:05');
  });

  it('renders nothing when no sessions are active, and shows overdue Goal reached badge without negative time', () => {
    const empty = renderToStaticMarkup(
      <TimerDockBar
        snapshot={{ breastFeed: null, sleep: null, timers: [] }}
        now={new Date('2026-12-26T10:00:00.000Z')}
        onOpen={() => {}}
      />
    );
    expect(empty).toBe('');

    const overdueHtml = renderToStaticMarkup(
      <TimerDockBar
        snapshot={{
          breastFeed: null,
          sleep: null,
          timers: [
            makeTimer({
              kind: 'WAKE_WINDOW',
              label: 'Wake Window',
              duration: 900,
              goalSeconds: 600,
              isPaused: true,
              currentStartTime: null,
            }),
          ],
        }}
        now={new Date('2026-12-26T10:00:00.000Z')}
        onOpen={() => {}}
      />
    );
    expect(overdueHtml).toContain('00:00');
    expect(overdueHtml).toContain('Goal reached');
    expect(overdueHtml).not.toMatch(/-\d{2}:\d{2}/);
  });

  it('never deletes ActiveTimer if saving the confirmed log fails, and deletes after save succeeds', async () => {
    const deleteAfterSave = vi.fn().mockResolvedValue(undefined);
    const failFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ success: false, error: 'DB error' }),
    }) as unknown as typeof fetch;

    const failed = await submitConfirmedTimerLog({
      timerId: 't1',
      endpoint: '/api/pump-log',
      payload: { babyId: 'baby-1' },
      authToken: 'tok',
      deleteAfterSave,
      fetchImpl: failFetch,
    });
    expect(failed.ok).toBe(false);
    expect(failed.error).toBe('DB error');
    expect(deleteAfterSave).not.toHaveBeenCalled();

    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { id: 'log-1' } }),
    }) as unknown as typeof fetch;

    const ok = await submitConfirmedTimerLog({
      timerId: 't1',
      endpoint: '/api/pump-log',
      payload: { babyId: 'baby-1' },
      authToken: 'tok',
      deleteAfterSave,
      fetchImpl: okFetch,
    });
    expect(ok.ok).toBe(true);
    expect(deleteAfterSave).toHaveBeenCalledWith('t1');
  });
});
