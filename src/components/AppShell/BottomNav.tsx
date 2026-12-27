'use client';

import React from 'react';
import Link from 'next/link';
import {
  Calendar,
  Home,
  LineChart,
  List,
  MoreHorizontal,
} from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import { cn } from '@/src/lib/utils';
import {
  getPrimaryNavItems,
  isNavItemActive,
  type PrimaryTabId,
} from './nav-items';

export interface BottomNavProps {
  slug: string;
  pathname: string;
  onOpenMore: () => void;
  className?: string;
}

function renderTabIcon(id: PrimaryTabId, active: boolean) {
  const props = {
    size: 20,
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
      return <MoreHorizontal {...props} />;
  }
}

export function BottomNav({
  slug,
  pathname,
  onOpenMore,
  className,
}: BottomNavProps): React.ReactElement {
  const { t } = useLocalization();
  const items = getPrimaryNavItems(slug);

  return (
    <nav
      aria-label={t('Primary navigation')}
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-surface/95 px-2 pt-1.5 backdrop-blur-sm md:hidden',
        'pb-[max(0.5rem,env(safe-area-inset-bottom))]',
        className
      )}
    >
      {items.map((item) => {
        const active = isNavItemActive(pathname, item.href);
        const itemClass = cn(
          'flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-xs font-medium transition-colors',
          active
            ? 'text-primary'
            : 'text-text-muted hover:text-text'
        );

        if (!item.href) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={onOpenMore}
              className={itemClass}
              aria-label={t(item.labelKey)}
            >
              {renderTabIcon(item.id, false)}
              <span className="truncate">{t(item.labelKey)}</span>
            </button>
          );
        }

        return (
          <Link
            key={item.id}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={itemClass}
          >
            {renderTabIcon(item.id, active)}
            <span className="truncate">{t(item.labelKey)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
