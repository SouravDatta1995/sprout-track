'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  BarChart2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Home,
  Images,
  LineChart,
  List,
  LogOut,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import { cn } from '@/src/lib/utils';
import {
  getPrimaryNavItems,
  isNavItemActive,
  type PrimaryTabId,
} from './nav-items';

export interface DesktopRailProps {
  slug: string;
  familyName: string;
  pathname: string;
  photosEnabled: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenQuickStats: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

function renderRailIcon(id: PrimaryTabId, active: boolean) {
  const props = {
    size: 18,
    strokeWidth: active ? 2.1 : 1.75,
    'aria-hidden': true as const,
  };
  switch (id) {
    case 'today':
      return <Home {...props} />;
    case 'timeline':
      return <List {...props} />;
    case 'insights':
      return <LineChart {...props} />;
    case 'calendar':
      return <Calendar {...props} />;
    case 'more':
      return null;
  }
}

export function DesktopRail({
  slug,
  familyName,
  pathname,
  photosEnabled,
  isDark,
  onToggleTheme,
  onOpenQuickStats,
  onOpenSettings,
  onLogout,
}: DesktopRailProps): React.ReactElement {
  const { t } = useLocalization();
  const [collapsed, setCollapsed] = useState(false);
  const primaryItems = getPrimaryNavItems(slug).filter((i) => i.href);
  const photosHref = `/${slug}/photos`;
  const nurseryHref = `/${slug}/nursery-mode`;

  const rowClass = (active: boolean) =>
    cn(
      'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
      collapsed && 'justify-center px-0',
      active
        ? 'bg-primary-soft text-primary'
        : 'text-text-muted hover:bg-surface-muted hover:text-text'
    );

  return (
    <aside
      aria-label={t('Sidebar navigation')}
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 md:flex',
        collapsed ? 'w-[72px]' : 'w-56'
      )}
    >
      <div className="flex h-16 items-center justify-between border-b border-border px-3">
        {!collapsed && (
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/sprout-128.png"
              alt=""
              width={28}
              height={28}
              className="h-7 w-7 rounded-lg object-contain"
            />
            <span className="truncate text-sm font-semibold text-text">
              {familyName || 'Sprout Track'}
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-surface-muted hover:text-text"
        >
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {primaryItems.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          return (
            <Link
              key={item.id}
              href={item.href!}
              aria-current={active ? 'page' : undefined}
              title={collapsed ? t(item.labelKey) : undefined}
              className={rowClass(active)}
            >
              {renderRailIcon(item.id, active)}
              {!collapsed && <span className="truncate">{t(item.labelKey)}</span>}
            </Link>
          );
        })}

        <div className="my-2 border-t border-border" />

        {photosEnabled && (
          <Link
            href={photosHref}
            aria-current={isNavItemActive(pathname, photosHref) ? 'page' : undefined}
            title={collapsed ? t('Photos') : undefined}
            className={rowClass(isNavItemActive(pathname, photosHref))}
          >
            <Images size={18} strokeWidth={1.75} aria-hidden="true" />
            {!collapsed && <span className="truncate">{t('Photos')}</span>}
          </Link>
        )}

        <Link
          href={nurseryHref}
          aria-current={isNavItemActive(pathname, nurseryHref) ? 'page' : undefined}
          title={collapsed ? t('Nursery Mode') : undefined}
          className={rowClass(isNavItemActive(pathname, nurseryHref))}
        >
          <Moon size={18} strokeWidth={1.75} aria-hidden="true" />
          {!collapsed && <span className="truncate">{t('Nursery Mode')}</span>}
        </Link>

        <button
          type="button"
          onClick={onOpenQuickStats}
          title={collapsed ? t('Quick Stats') : undefined}
          className={rowClass(false)}
        >
          <BarChart2 size={18} strokeWidth={1.75} aria-hidden="true" />
          {!collapsed && <span className="truncate">{t('Quick Stats')}</span>}
        </button>
      </nav>

      <div className="space-y-1 border-t border-border p-3">
        <button
          type="button"
          onClick={onToggleTheme}
          title={collapsed ? (isDark ? t('Day Mode') : t('Night Mode')) : undefined}
          className={rowClass(false)}
        >
          {isDark ? (
            <Sun size={18} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Moon size={18} strokeWidth={1.75} aria-hidden="true" />
          )}
          {!collapsed && (
            <span className="truncate">{isDark ? t('Day Mode') : t('Night Mode')}</span>
          )}
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          title={collapsed ? t('Settings') : undefined}
          className={rowClass(false)}
        >
          <Settings size={18} strokeWidth={1.75} aria-hidden="true" />
          {!collapsed && <span className="truncate">{t('Settings')}</span>}
        </button>
        <button
          type="button"
          onClick={onLogout}
          title={collapsed ? t('Sign out') : undefined}
          className={rowClass(false)}
        >
          <LogOut size={18} strokeWidth={1.75} aria-hidden="true" />
          {!collapsed && <span className="truncate">{t('Sign out')}</span>}
        </button>
      </div>
    </aside>
  );
}
