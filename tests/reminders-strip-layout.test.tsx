import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

import {
  isUrgentReminder,
  partitionReminders,
} from '@/src/components/ui/reminder-progress';
import { RemindersStripContent } from '@/src/components/RemindersStrip';
import type { ReminderItem } from '@/src/lib/reminders/status';

function makeReminder(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    key: 'feed',
    kind: 'feed',
    label: 'Feed',
    lastTime: '2026-12-26T09:00:00.000Z',
    targetMinutes: 180,
    elapsedMinutes: 60,
    remainingMinutes: 120,
    progress: 0.33,
    state: 'ok',
    snoozedUntil: null,
    openUrl: '/fam/log-entry?open=feed',
    ...overrides,
  };
}

describe('Reminders partitioning (Needs attention vs Upcoming & on track)', () => {
  const nowMs = Date.parse('2026-12-26T10:00:00.000Z');

  it('classifies overdue, due, approaching, active, and unlogged urgent medicines as urgent', () => {
    expect(isUrgentReminder(makeReminder({ state: 'overdue' }), nowMs)).toBe(true);
    expect(isUrgentReminder(makeReminder({ state: 'due' }), nowMs)).toBe(true);
    expect(isUrgentReminder(makeReminder({ state: 'approaching' }), nowMs)).toBe(true);
    expect(isUrgentReminder(makeReminder({ state: 'active' }), nowMs)).toBe(true);
    expect(
      isUrgentReminder(
        makeReminder({ kind: 'medicine', alertPriority: 5, state: 'none' }),
        nowMs,
      ),
    ).toBe(true);
  });

  it('classifies ok, normal none, snoozed, ended courses, and ok urgent meds as non-urgent', () => {
    expect(isUrgentReminder(makeReminder({ state: 'ok' }), nowMs)).toBe(false);
    expect(isUrgentReminder(makeReminder({ state: 'none' }), nowMs)).toBe(false);
    expect(
      isUrgentReminder(
        makeReminder({ state: 'overdue', courseEnded: true }),
        nowMs,
      ),
    ).toBe(false);
    expect(
      isUrgentReminder(
        makeReminder({
          state: 'overdue',
          snoozedUntil: '2026-12-26T11:00:00.000Z',
        }),
        nowMs,
      ),
    ).toBe(false);
    expect(
      isUrgentReminder(
        makeReminder({ kind: 'medicine', alertPriority: 5, state: 'ok' }),
        nowMs,
      ),
    ).toBe(false);
  });

  it('partitions mixed reminders preserving order inside each group', () => {
    const items = [
      makeReminder({ key: 'diaper', kind: 'diaper', label: 'Diaper', state: 'overdue' }),
      makeReminder({ key: 'feed', kind: 'feed', label: 'Feed', state: 'ok' }),
      makeReminder({ key: 'med:1', kind: 'medicine', label: 'Vit D', state: 'due' }),
      makeReminder({ key: 'med:2', kind: 'medicine', label: 'Iron', state: 'none' }),
    ];
    const { urgent, nonUrgent } = partitionReminders(items, nowMs);
    expect(urgent.map((i) => i.key)).toEqual(['diaper', 'med:1']);
    expect(nonUrgent.map((i) => i.key)).toEqual(['feed', 'med:2']);
  });
});

describe('RemindersStripContent two-row compact UI and log-entry placement', () => {
  const nowMs = Date.parse('2026-12-26T10:00:00.000Z');
  const sampleItems = [
    makeReminder({
      key: 'diaper',
      kind: 'diaper',
      label: 'Diaper',
      state: 'overdue',
      remainingMinutes: -15,
      progress: 1.3,
    }),
    makeReminder({
      key: 'feed',
      kind: 'feed',
      label: 'Feed',
      state: 'ok',
      remainingMinutes: 120,
      progress: 0.3,
    }),
  ];

  it('shows Needs attention row and collapses Upcoming & on track by default', () => {
    const html = renderToStaticMarkup(
      <RemindersStripContent
        items={sampleItems}
        showNonUrgent={false}
        onToggleNonUrgent={() => {}}
        onLogReminder={() => {}}
        nowMs={nowMs}
      />,
    );
    expect(html).toContain('Needs attention');
    expect(html).toContain('Diaper');
    expect(html).toContain('Upcoming &amp; on track');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('>Feed<');
  });

  it('reveals Upcoming & on track small cards when expanded', () => {
    const html = renderToStaticMarkup(
      <RemindersStripContent
        items={sampleItems}
        showNonUrgent={true}
        onToggleNonUrgent={() => {}}
        onLogReminder={() => {}}
        nowMs={nowMs}
      />,
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('Diaper');
    expect(html).toContain('Feed');
  });

  it('shows All caught up beside expandable toggle when nothing is urgent', () => {
    const html = renderToStaticMarkup(
      <RemindersStripContent
        items={[sampleItems[1]]}
        showNonUrgent={false}
        onToggleNonUrgent={() => {}}
        onLogReminder={() => {}}
        nowMs={nowMs}
      />,
    );
    expect(html).toContain('All caught up');
    expect(html).toContain('Upcoming &amp; on track');
    expect(html).not.toContain('Needs attention');
  });

  it('places Quick Log (ActivityTileGroup) before RemindersStrip and uses compact 2-col card grid CSS', () => {
    const page = readFileSync(
      join(process.cwd(), 'app/(app)/[slug]/log-entry/page.tsx'),
      'utf8',
    );
    const tileIdx = page.indexOf('<ActivityTileGroup');
    const remIdx = page.indexOf('<RemindersStrip');
    expect(tileIdx).toBeGreaterThan(-1);
    expect(remIdx).toBeGreaterThan(-1);
    expect(tileIdx).toBeLessThan(remIdx);

    const css = readFileSync(
      join(process.cwd(), 'src/components/RemindersStrip/reminders-strip.css'),
      'utf8',
    );
    expect(css).toContain('repeat(2, minmax(0, 1fr))');
    expect(css).not.toContain('!important');
  });
});
