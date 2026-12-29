'use client';

import React from 'react';
import {
  BarChart2,
  Globe,
  Images,
  LogOut,
  Moon,
  Settings,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import { useLocalization } from '@/src/context/localization';
import { cn } from '@/src/lib/utils';

export interface MoreSheetProps {
  isOpen: boolean;
  onClose: () => void;
  slug: string;
  photosEnabled: boolean;
  isDark: boolean;
  onNavigate: (path: string) => void;
  onOpenQuickStats: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onOpenLanguage: () => void;
  onLogout: () => void;
}

export function MoreSheet({
  isOpen,
  onClose,
  slug,
  photosEnabled,
  isDark,
  onNavigate,
  onOpenQuickStats,
  onOpenSettings,
  onToggleTheme,
  onOpenLanguage,
  onLogout,
}: MoreSheetProps): React.ReactElement | null {
  const { t } = useLocalization();
  if (!isOpen) return null;

  const itemClass =
    'flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-text hover:bg-surface-muted transition-colors';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={t('More options')}
    >
      <button
        type="button"
        aria-label={t('Close')}
        onClick={onClose}
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <div
        className={cn(
          'relative z-10 w-full max-w-lg rounded-t-2xl border-t border-border bg-surface p-4 shadow-lg',
          'pb-[max(1.25rem,env(safe-area-inset-bottom))]'
        )}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-text">{t('More')}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted hover:bg-surface-muted hover:text-text"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-1">
          {photosEnabled && (
            <button
              type="button"
              className={itemClass}
              onClick={() => {
                onNavigate(`/${slug}/photos`);
                onClose();
              }}
            >
              <Images size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
              <span>{t('Photos')}</span>
            </button>
          )}
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onNavigate(`/${slug}/nursery-mode`);
              onClose();
            }}
          >
            <Moon size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <span>{t('Nursery Mode')}</span>
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onOpenQuickStats();
              onClose();
            }}
          >
            <BarChart2 size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <span>{t('Quick Stats')}</span>
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onNavigate(`/${slug}/reports?tab=team`);
              onClose();
            }}
          >
            <Trophy size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <span>{t('Care Team')}</span>
          </button>

          <div className="my-2 border-t border-border" />

          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onOpenSettings();
              onClose();
            }}
          >
            <Settings size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <span>{t('Settings')}</span>
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={onToggleTheme}
          >
            {isDark ? (
              <Sun size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            ) : (
              <Moon size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            )}
            <span>{isDark ? t('Day Mode') : t('Night Mode')}</span>
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onOpenLanguage();
              onClose();
            }}
          >
            <Globe size={18} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <span>{t('Language')}</span>
          </button>

          <div className="my-2 border-t border-border" />

          <button
            type="button"
            className={cn(itemClass, 'text-danger hover:bg-danger-soft')}
            onClick={() => {
              onLogout();
              onClose();
            }}
          >
            <LogOut size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('Sign out')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
