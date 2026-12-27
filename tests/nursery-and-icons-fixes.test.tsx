import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { partitionNurseryMedications } from '@/src/utils/nursery/timerBlocks';
import { MedicationStripContent } from '@/src/components/features/nursery-mode/TimerBlocks/MedicationStrip';
import type { ReminderItem } from '@/src/lib/reminders/status';

function makeMed(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    key: 'med:m1',
    kind: 'medicine',
    label: 'Atogla',
    medicineId: 'm1',
    babyId: 'baby-1',
    typicalDoseSize: 1,
    unitAbbr: 'ml',
    lastTime: '2026-12-26T08:00:00.000Z',
    targetMinutes: 720,
    elapsedMinutes: 640,
    remainingMinutes: 80,
    progress: 0.88,
    state: 'ok',
    openUrl: '/fam/log-entry?open=medicine&medicineId=m1',
    snoozedUntil: null,
    dosesGivenToday: 0,
    dosesScheduledToday: 2,
    ...overrides,
  };
}

describe('Nursery Mode medication sorting, collapsing, and dark-room button styling', () => {
  const meds: ReminderItem[] = [
    makeMed({ key: 'med:atogla', label: 'Atogla', state: 'approaching', remainingMinutes: 80 }),
    makeMed({ key: 'med:calcimax', label: 'Calcimax Plus', state: 'approaching', remainingMinutes: 20 }),
    makeMed({ key: 'med:toba', label: 'Toba', state: 'overdue', remainingMinutes: -30, progress: 1.3 }),
    makeMed({ key: 'med:zincovit', label: 'Zincovit', state: 'ok', remainingMinutes: 290, progress: 0.5 }),
  ];

  it('sorts overdue/due medications first and splits remaining upcoming meds', () => {
    const { urgent, upcoming } = partitionNurseryMedications(meds);
    expect(urgent.map((m) => m.label)).toEqual(['Toba']);
    expect(upcoming.map((m) => m.label)).toEqual(['Calcimax Plus', 'Atogla', 'Zincovit']);
  });

  it('renders urgent meds directly, collapses upcoming meds by default, and uses dedicated dark-room Mark Given button class', () => {
    const collapsed = renderToStaticMarkup(
      <MedicationStripContent
        medications={meds}
        showUpcoming={false}
        onToggleUpcoming={() => {}}
        onMarkGiven={async () => {}}
      />,
    );
    expect(collapsed).toContain('Toba');
    expect(collapsed).toContain('Overdue');
    expect(collapsed).toContain('nursery-med-mark-btn');
    expect(collapsed).not.toContain('bg-[var(--st-primary-soft)]');
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed).not.toContain('Zincovit');

    const expanded = renderToStaticMarkup(
      <MedicationStripContent
        medications={meds}
        showUpcoming={true}
        onToggleUpcoming={() => {}}
        onMarkGiven={async () => {}}
      />,
    );
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).toContain('Calcimax Plus');
    expect(expanded).toContain('Zincovit');
  });
});

describe('Photo icon, Timeline night-mode icons, and Nursery Mode viewport/wake-window fixes', () => {
  const root = process.cwd();

  it('replaces leftover /photo-192.png sticker in ActivityTileGroup with ActivityIcon photo', () => {
    const src = readFileSync(join(root, 'src/components/ActivityTileGroup/index.tsx'), 'utf8');
    expect(src).not.toContain('/photo-192.png');
    expect(src).toContain('ActivityIcon type="photo"');
  });

  it('removes legacy .event-icon svg !important overrides so Timeline ActivityIcon glyphs stay visible in night mode', () => {
    const css = readFileSync(join(root, 'src/components/Timeline/timeline-activity-list.css'), 'utf8');
    expect(css).not.toContain('stroke: #374151 !important');
    expect(css).not.toContain('stroke: #ffffff !important');
    expect(css).not.toContain('background: #bae6fd');
    expect(css).toContain('var(--st-surface)');
  });

  it('defines dark Calm Sage --st-* vars on .nursery-stage.nursery-sage, pins mobile viewport, and hides idle wake window while sleeping', () => {
    const nurseryCss = readFileSync(join(root, 'src/components/features/nursery-mode/nursery.css'), 'utf8');
    expect(nurseryCss).toContain('.nursery-stage.nursery-sage');
    expect(nurseryCss).toContain('--st-primary: #5EB2A7');
    expect(nurseryCss).not.toContain('.nursery-stage { height: auto;');

    const container = readFileSync(join(root, 'src/components/features/nursery-mode/NurseryModeContainer.tsx'), 'utf8');
    expect(container).toContain('isBabySleeping');
  });
});
