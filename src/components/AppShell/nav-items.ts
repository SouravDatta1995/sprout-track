export type PrimaryTabId = 'today' | 'timeline' | 'insights' | 'calendar' | 'more';

export interface PrimaryNavItem {
  id: PrimaryTabId;
  labelKey: string;
  href?: string;
}

export function getPrimaryNavItems(slug: string): PrimaryNavItem[] {
  const base = slug ? `/${slug}` : '';
  return [
    { id: 'today', labelKey: 'Today', href: `${base}/log-entry` },
    { id: 'timeline', labelKey: 'Timeline', href: `${base}/full-log` },
    { id: 'insights', labelKey: 'Insights', href: `${base}/reports` },
    { id: 'calendar', labelKey: 'Calendar', href: `${base}/calendar` },
    { id: 'more', labelKey: 'More' },
  ];
}

export function isNavItemActive(pathname: string, href?: string): boolean {
  if (!href) return false;
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}
