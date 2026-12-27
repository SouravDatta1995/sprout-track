import React from 'react';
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

import { MedicationStrip } from '@/src/components/features/nursery-mode/TimerBlocks/MedicationStrip';
import type { ReminderItem } from '@/src/lib/reminders/status';

function makeMed(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    key: 'med:m1',
    kind: 'medicine',
    label: 'Vitamin D',
    medicineId: 'm1',
    babyId: 'baby-1',
    typicalDoseSize: 2.5,
    unitAbbr: 'ml',
    lastTime: '2026-12-25T10:00:00.000Z',
    targetMinutes: 1440,
    elapsedMinutes: 1450,
    remainingMinutes: -10,
    progress: 1,
    state: 'due',
    openUrl: '/fam/log-entry?open=medicine&medicineId=m1',
    snoozedUntil: null,
    ...overrides,
  };
}

describe('Nursery MedicationStrip dose safety', () => {
  it('renders one-tap Mark Given button only when typicalDoseSize > 0 and onMarkGiven is provided', () => {
    const html = renderToStaticMarkup(
      <MedicationStrip
        medications={[makeMed({ typicalDoseSize: 2.5 })]}
        show={true}
        onMarkGiven={async () => {}}
      />
    );
    expect(html).toContain('Mark Given');
  });

  it('omits Mark Given and falls back to safe form link when typicalDoseSize is null or 0', () => {
    const nullDose = renderToStaticMarkup(
      <MedicationStrip
        medications={[makeMed({ typicalDoseSize: null })]}
        show={true}
        onMarkGiven={async () => {}}
      />
    );
    expect(nullDose).not.toContain('Mark Given');
    expect(nullDose).toContain('href="/fam/log-entry?open=medicine&amp;medicineId=m1"');

    const zeroDose = renderToStaticMarkup(
      <MedicationStrip
        medications={[makeMed({ typicalDoseSize: 0 })]}
        show={true}
        onMarkGiven={async () => {}}
      />
    );
    expect(zeroDose).not.toContain('Mark Given');
  });
});
