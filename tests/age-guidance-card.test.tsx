import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

import {
  AgeGuidanceCardView,
  getAgeDismissStorageKey,
} from '@/src/components/AgeGuidanceCard';
import { getAgeGuidance } from '@/src/lib/age-guidance';

describe('AgeGuidanceCardView', () => {
  it('renders wake window, general reference disclaimer, and manual apply/start actions', () => {
    const { bracket } = getAgeGuidance('2026-07-15T00:00:00.000Z', new Date('2026-12-26T00:00:00.000Z'));
    const html = renderToStaticMarkup(
      <AgeGuidanceCardView
        bracket={bracket}
        isApplied={false}
        onApplyWakeWindow={() => {}}
        onStartWakeWindow={() => {}}
        onOpenDrawer={() => {}}
        onDismiss={() => {}}
      />
    );
    expect(html).toContain('Suggested for');
    expect(html).toContain(bracket.label);
    expect(html).toContain('general reference');
    expect(html).toContain('Apply wake window');
    expect(html).toContain('Milestones &amp; solids');
    expect(getAgeDismissStorageKey('baby-1', bracket.id)).toBe('sprout:dismissedAgeBracket:baby-1:4-6m');
  });

  it('shows Start now button once wake window is applied (never auto-starts)', () => {
    const { bracket } = getAgeGuidance('2026-07-15T00:00:00.000Z', new Date('2026-12-26T00:00:00.000Z'));
    const html = renderToStaticMarkup(
      <AgeGuidanceCardView
        bracket={bracket}
        isApplied={true}
        onApplyWakeWindow={() => {}}
        onStartWakeWindow={() => {}}
        onOpenDrawer={() => {}}
        onDismiss={() => {}}
      />
    );
    expect(html).toContain('Start wake window now');
  });
});
