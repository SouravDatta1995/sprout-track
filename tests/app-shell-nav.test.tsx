import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/context/localization', () => ({
  useLocalization: () => ({ t: (k: string) => k }),
}));

import {
  getPrimaryNavItems,
  isNavItemActive,
} from '@/src/components/AppShell/nav-items';
import { BottomNav } from '@/src/components/AppShell/BottomNav';
import { MoreSheet } from '@/src/components/AppShell/MoreSheet';

describe('AppShell navigation', () => {
  it('returns the 5 primary tabs in exact order for a family slug', () => {
    const items = getPrimaryNavItems('family-a');
    expect(items.map((i) => i.labelKey)).toEqual([
      'Today',
      'Timeline',
      'Insights',
      'Calendar',
      'More',
    ]);
    expect(items[0].href).toBe('/family-a/log-entry');
    expect(items[1].href).toBe('/family-a/full-log');
    expect(items[2].href).toBe('/family-a/reports');
    expect(items[3].href).toBe('/family-a/calendar');
    expect(items[4].href).toBeUndefined();
  });

  it('matches active route accurately for exact and nested paths', () => {
    expect(isNavItemActive('/family-a/log-entry', '/family-a/log-entry')).toBe(true);
    expect(isNavItemActive('/family-a/reports/growth', '/family-a/reports')).toBe(true);
    expect(isNavItemActive('/family-a/full-log', '/family-a/log-entry')).toBe(false);
    expect(isNavItemActive('/family-a/reports', '/')).toBe(false);
  });

  it('renders BottomNav with 44px touch targets and safe-area bottom padding', () => {
    const html = renderToStaticMarkup(
      <BottomNav
        slug="family-a"
        pathname="/family-a/log-entry"
        onOpenMore={() => {}}
      />
    );
    expect(html).toContain('min-h-[44px]');
    expect(html).toContain('safe-area-inset-bottom');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('Today');
    expect(html).toContain('Calendar');
  });

  it('renders MoreSheet with Photos, Nursery Mode, Quick Stats, Settings, Theme, Language, and Sign out', () => {
    const html = renderToStaticMarkup(
      <MoreSheet
        isOpen={true}
        onClose={() => {}}
        slug="family-a"
        photosEnabled={true}
        onNavigate={() => {}}
        onOpenQuickStats={() => {}}
        onOpenSettings={() => {}}
        onToggleTheme={() => {}}
        isDark={false}
        onOpenLanguage={() => {}}
        onLogout={() => {}}
      />
    );
    for (const label of [
      'Photos',
      'Nursery Mode',
      'Quick Stats',
      'Settings',
      'Language',
      'Sign out',
    ]) {
      expect(html).toContain(label);
    }
  });
});
