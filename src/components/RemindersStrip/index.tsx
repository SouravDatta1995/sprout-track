'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellOff, CheckCircle2, ChevronDown } from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';
import type { ReminderItem } from '@/src/lib/reminders/status';
import { useLocalization } from '@/src/context/localization';
import {
  ReminderProgressBar,
  formatReminderMeta,
  isReminderSnoozed,
  partitionReminders,
  sortRemindersByRemainingTime,
} from '@/src/components/ui/reminder-progress';
import { cn } from '@/src/lib/utils';
import './reminders-strip.css';

const POLL_INTERVAL_MS = 30_000;

export interface RemindersStripProps {
  /** Active baby ID to fetch reminder state for. */
  babyId: string;
  /** Incrementing value that triggers an immediate refetch (e.g., after logging). */
  refreshKey?: number;
  /** Called when the user taps **Log** on a reminder card. */
  onLogReminder: (item: ReminderItem) => void;
}

export interface RemindersStripContentProps {
  items: readonly ReminderItem[];
  showNonUrgent: boolean;
  onToggleNonUrgent: () => void;
  onLogReminder: (item: ReminderItem) => void;
  nowMs?: number;
}

interface RemindersApiResponse {
  success: boolean;
  data?: {
    babyId: string;
    generatedAt: string;
    items: ReminderItem[];
    medications: ReminderItem[];
  };
  error?: string;
}

function renderReminderIcon(item: ReminderItem) {
  switch (item.kind) {
    case 'feed':
      return <ActivityIcon type="feed" size="xs" container={false} />;
    case 'diaper':
      return <ActivityIcon type="diaper" size="xs" container={false} />;
    case 'medicine':
      return (
        <ActivityIcon
          type={item.isSupplement ? 'supplement' : 'medicine'}
          size="xs"
          container={false}
        />
      );
    default:
      return null;
  }
}

/**
 * Pure two-row compact card renderer:
 * - Row 1 (**Needs attention**): always visible small cards for overdue/due/approaching/active/urgent items.
 * - Row 2 (**Upcoming & on track**): collapsed by default and expandable on tap.
 */
export function RemindersStripContent({
  items,
  showNonUrgent,
  onToggleNonUrgent,
  onLogReminder,
  nowMs = Date.now(),
}: RemindersStripContentProps) {
  const { t } = useLocalization();
  const { urgent, nonUrgent } = partitionReminders(items, nowMs);

  const renderCard = (item: ReminderItem) => {
    const displayLabel =
      item.kind === 'feed'
        ? t('Feed')
        : item.kind === 'diaper'
          ? t('Diaper')
          : item.label;
    const metaText = formatReminderMeta(item, t, nowMs);
    const snoozed = isReminderSnoozed(item.snoozedUntil, nowMs);
    const subtitle =
      item.kind === 'medicine'
        ? [item.doseLabel, item.isSupplement ? t('Supplement') : null]
            .filter(Boolean)
            .join(' · ')
        : null;

    return (
      <article
        key={item.key}
        className={cn('reminder-card', `reminder-card--${item.state}`)}
      >
        <div className="reminder-card__header">
          <div className="reminder-card__identity">
            <span className="reminder-card__icon">
              {renderReminderIcon(item)}
            </span>
            <div className="reminder-card__title-group">
              <span className="reminder-card__title" title={displayLabel}>
                {displayLabel}
              </span>
              {subtitle && (
                <span className="reminder-card__dose" title={subtitle}>
                  {subtitle}
                </span>
              )}
            </div>
          </div>
          {!item.courseEnded && (
            <button
              type="button"
              className="reminder-card__log-btn"
              aria-label={`${t('Log')} ${displayLabel}`}
              onClick={() => onLogReminder(item)}
            >
              {t('Log')}
            </button>
          )}
        </div>

        <div className="reminder-card__meta">
          {snoozed && (
            <BellOff className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
          )}
          <span className="reminder-card__meta-text" title={metaText}>
            {metaText}
          </span>
        </div>

        <ReminderProgressBar
          progress={item.progress}
          state={item.state}
          size="sm"
          variant="light"
          ariaLabel={`${displayLabel}: ${metaText}`}
        />
      </article>
    );
  };

  return (
    <section className="reminders-strip" aria-label={t('Reminders')}>
      {urgent.length > 0 && (
        <div className="reminders-strip__group">
          <div className="reminders-strip__row-head">
            <span className="reminders-strip__label reminders-strip__label--urgent">
              {t('Needs attention')}
            </span>
            <span className="reminders-strip__count reminders-strip__count--urgent">
              {urgent.length}
            </span>
          </div>
          <div className="reminders-strip__grid">{urgent.map(renderCard)}</div>
        </div>
      )}

      {nonUrgent.length > 0 && (
        <div className="reminders-strip__group">
          <button
            type="button"
            className="reminders-strip__toggle"
            aria-expanded={showNonUrgent}
            aria-controls="reminders-upcoming-grid"
            onClick={onToggleNonUrgent}
          >
            <span className="reminders-strip__toggle-left">
              {urgent.length === 0 && (
                <span className="reminders-strip__caught-up">
                  <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                  <span>{t('All caught up')}</span>
                  <span aria-hidden="true">·</span>
                </span>
              )}
              <span className="reminders-strip__label">
                {t('Upcoming & on track')}
              </span>
              <span className="reminders-strip__count">{nonUrgent.length}</span>
            </span>
            <ChevronDown
              className={cn(
                'h-4 w-4 flex-shrink-0 text-text-muted transition-transform duration-150',
                showNonUrgent && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>

          {showNonUrgent && (
            <div id="reminders-upcoming-grid" className="reminders-strip__grid">
              {nonUrgent.map(renderCard)}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Compact mobile-first reminders strip divided into two rows:
 * **Needs attention** (urgent/due/approaching/active) and an expandable
 * **Upcoming & on track** row (collapsed by default).
 */
export function RemindersStrip({
  babyId,
  refreshKey = 0,
  onLogReminder,
}: RemindersStripProps) {
  const { t } = useLocalization();
  const [items, setItems] = useState<ReminderItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNonUrgent, setShowNonUrgent] = useState(false);
  const hasLoadedRef = useRef(false);
  const activeBabyIdRef = useRef(babyId);
  const abortRef = useRef<AbortController | null>(null);

  const fetchReminders = useCallback(
    async (isBackground: boolean) => {
      if (!babyId) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const authToken =
          typeof window !== 'undefined'
            ? localStorage.getItem('authToken')
            : null;
        const response = await fetch(
          `/api/reminders?babyId=${encodeURIComponent(babyId)}`,
          {
            cache: 'no-store',
            signal: controller.signal,
            headers: {
              'Cache-Control': 'no-cache',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          },
        );

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const payload = (await response.json()) as RemindersApiResponse;
        if (!payload.success || !payload.data) {
          throw new Error(payload.error || 'Failed to load reminders');
        }

        if (activeBabyIdRef.current !== babyId) return;

        const visible = sortRemindersByRemainingTime(
          payload.data.items.filter(
            (item) =>
              item.kind === 'feed' ||
              item.kind === 'diaper' ||
              item.kind === 'medicine',
          ),
        );

        setItems(visible);
        setError(null);
        setHasLoaded(true);
        hasLoadedRef.current = true;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (activeBabyIdRef.current !== babyId) return;
        if (!isBackground || !hasLoadedRef.current) {
          setError(t('Unable to load reminders'));
          setHasLoaded(true);
          hasLoadedRef.current = true;
        }
      }
    },
    [babyId, t],
  );

  // Reset loaded state when baby changes so stale cards from another baby don't flash.
  useEffect(() => {
    if (activeBabyIdRef.current !== babyId) {
      activeBabyIdRef.current = babyId;
      setItems([]);
      setError(null);
      setHasLoaded(false);
      setShowNonUrgent(false);
      hasLoadedRef.current = false;
    }
  }, [babyId]);

  useEffect(() => {
    void fetchReminders(hasLoadedRef.current);
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchReminders, refreshKey]);

  useEffect(() => {
    if (!babyId) return;

    const intervalId = setInterval(() => {
      void fetchReminders(true);
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchReminders(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [babyId, fetchReminders]);

  if (!babyId) return null;

  if (!hasLoaded) {
    return (
      <section
        className="reminders-strip"
        aria-label={t('Reminders')}
        aria-busy="true"
      >
        <div className="reminders-strip__grid">
          <div className="reminder-card reminder-card--skeleton" />
          <div className="reminder-card reminder-card--skeleton" />
        </div>
      </section>
    );
  }

  if (error && items.length === 0) {
    return (
      <section className="reminders-strip" aria-label={t('Reminders')}>
        <div className="reminders-strip__error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="reminder-card__log-btn"
            onClick={() => void fetchReminders(false)}
          >
            {t('Retry')}
          </button>
        </div>
      </section>
    );
  }

  if (items.length === 0) return null;

  return (
    <RemindersStripContent
      items={items}
      showNonUrgent={showNonUrgent}
      onToggleNonUrgent={() => setShowNonUrgent((prev) => !prev)}
      onLogReminder={onLogReminder}
    />
  );
}

export default RemindersStrip;
