import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActivityIcon, ACTIVITY_ICON_KEYS } from '@/src/components/ui/activity-icon';

describe('ActivityIcon', () => {
  it('renders a uniform 1.75px stroke inline SVG (never an img) for every key', () => {
    for (const key of ACTIVITY_ICON_KEYS) {
      const html = renderToStaticMarkup(<ActivityIcon type={key} />);
      expect(html, `icon ${key}`).toContain('<svg');
      expect(html, `icon ${key}`).not.toContain('<img');
      expect(html, `icon ${key}`).toContain('viewBox="0 0 24 24"');
      expect(html, `icon ${key}`).toContain('stroke-width="1.75"');
    }
  });

  it('wraps icons in a Soft Tint rounded-[10px] squircle container by default with aria-hidden', () => {
    const html = renderToStaticMarkup(<ActivityIcon type="sleep" />);
    expect(html).toContain('rounded-[10px]');
    expect(html).toContain('bg-surface-muted');
    expect(html).toContain('aria-hidden="true"');
  });

  it('omits the container when container is false and exposes aria-label when provided', () => {
    const html = renderToStaticMarkup(
      <ActivityIcon type="pump" container={false} aria-label="Breast pump" />
    );
    expect(html.startsWith('<svg')).toBe(true);
    expect(html).not.toContain('rounded-[10px]');
    expect(html).toContain('aria-label="Breast pump"');
    expect(html).not.toContain('aria-hidden="true"');
  });

  it('includes and renders the timer icon key', () => {
    expect(ACTIVITY_ICON_KEYS).toContain('timer');
    const html = renderToStaticMarkup(<ActivityIcon type={'timer' as never} />);
    expect(html).toContain('<svg');
    expect(html).toContain('stroke-width="1.75"');
  });
});
