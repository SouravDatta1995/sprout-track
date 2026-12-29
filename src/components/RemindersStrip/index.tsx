'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellOff, CheckCircle2, ChevronDown } from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';
import type { ReminderItem } from '@/src/lib/reminders/status';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import {
  ReminderProgressBar,
  formatReminderMeta,
  isReminderSnoozed,
  partitionReminders,
  sortRemindersByRemainingTime,
} from '@/src/components/ui/reminder-progress';
import { cn } from '@/src/lib/utils';
import type { ScheduledSlotItem } from '@/src/lib/reminders/schedules';
import { HabitHistorySheet } from './HabitHistorySheet';
import { DRIFT_TIME_OPTIONS, QuickDonePopover, minutesAgoIso } from './QuickDonePopover';
import './reminders-strip.css';

const POLL_INTERVAL_MS = 30_000;

export interface RemindersStripProps {
  /** Active baby ID to fetch reminder state for. */
  babyId: string;
  /** Incrementing value that triggers an immediate refetch (e.g., after logging). */
  refreshKey?: number;
  /** Called when the user taps **Log** on a reminder card or backfills a dose with custom entry. */
  onLogReminder: (item: ReminderItem, slot?: ScheduledSlotItem) => void;
  /** Called when a user picks a past timestamp chip for a form that needs details (e.g., feed). */
  onQuickPrefill?: (item: ReminderItem, isoTime: string) => void;
  /** Optional callback triggered after an inline quick-log POST succeeds (passes created log id). */
  onQuickLogged?: (createdId: string | null, item: ReminderItem) => void;
  /** Optional callback triggered after a slot is marked done/skipped/cleared in the history sheet. */
  onSlotChanged?: () => void;
}

export interface RemindersStripContentProps {
  babyId?: string;
  items: readonly ReminderItem[];
  showNonUrgent: boolean;
  onToggleNonUrgent: () => void;
  onLogReminder: (item: ReminderItem, slot?: ScheduledSlotItem) => void;
  onQuickPrefill?: (item: ReminderItem, isoTime: string) => void;
  onQuickLogged?: (createdId: string | null, item: ReminderItem) => void;
  onOpenHistory?: (item: ReminderItem) => void;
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

function formatCarryOverLabel(item: ReminderItem, t: (k: string) => string): string | null {
  if (item.scheduleMode === 'count_gap') return null;
  if (!item.carryOver || !item.activeSlotTime) return null;
  const days = item.habitDays ?? [];
  const yesterdayKey = days[days.length - 2]?.dateKey;
  if (!item.activeSlotDateKey || item.activeSlotDateKey === yesterdayKey) {
    return `${t('Yesterday')} ${item.activeSlotTime}`;
  }
  return `${item.activeSlotDateKey.slice(5)} ${item.activeSlotTime}`;
}

/**
 * Pure two-row compact card renderer:
 * - Row 1 (**Needs attention**): always visible small cards for overdue/due/approaching/active/urgent items.
 * - Row 2 (**Upcoming & on track**): collapsed by default and expandable on tap.
 */
export function RemindersStripContent({
  babyId,
  items,
  showNonUrgent,
  onToggleNonUrgent,
  onLogReminder,
  onQuickPrefill,
  onQuickLogged,
  onOpenHistory,
  nowMs = Date.now(),
}: RemindersStripContentProps) {
  const { t } = useLocalization();
  const [openDoneKey, setOpenDoneKey] = useState<string | null>(null);
  const [driftMinutes, setDriftMinutes] = useState<number | null>(null);
  const { urgent, nonUrgent } = partitionReminders(items, nowMs);
  const overdueItems = items.filter((item) => item.state === 'overdue' && !item.courseEnded);
  const primaryOverdue = overdueItems[0] ?? null;

  const getItemLabel = (item: ReminderItem) =>
    item.kind === 'feed'
      ? t('Feed')
      : item.kind === 'diaper'
        ? t('Diaper')
        : item.label;

  const renderCard = (item: ReminderItem) => {
    const displayLabel = getItemLabel(item);
    const metaText = formatReminderMeta(item, t, nowMs);
    const snoozed = isReminderSnoozed(item.snoozedUntil, nowMs);
    const carryOverLabel = formatCarryOverLabel(item, t);
    const habitDays = item.habitDays ?? [];
    const hasHabitThread = item.kind === 'medicine' && habitDays.length > 0;
    const missedCount = item.missedSlots?.length ?? 0;
    const isDoneOpen = openDoneKey === item.key;
    const canQuickDone = Boolean(babyId && !item.courseEnded && (onQuickPrefill || onQuickLogged));
    const subtitle =
      item.kind === 'medicine'
        ? [item.doseLabel, item.isSupplement ? t('Supplement') : null]
            .filter(Boolean)
            .join(' · ')
        : null;

    const identityInner = (
      <>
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
      </>
    );

    return (
      <article
        key={item.key}
        className={cn('reminder-card', `reminder-card--${item.state}`)}
      >
        <div className="reminder-card__header">
          {hasHabitThread && onOpenHistory ? (
            <button
              type="button"
              className="reminder-card__identity reminder-card__identity-btn"
              onClick={() => onOpenHistory(item)}
            >
              {identityInner}
            </button>
          ) : (
            <div className="reminder-card__identity">{identityInner}</div>
          )}
          {!item.courseEnded && (
            <div className="flex flex-shrink-0 items-center gap-1">
              {canQuickDone && (
                <button
                  type="button"
                  className="reminder-card__log-btn"
                  aria-expanded={isDoneOpen}
                  aria-label={`${t('Done')} ${displayLabel}`}
                  onClick={() => {
                    setDriftMinutes(null);
                    setOpenDoneKey(isDoneOpen ? null : item.key);
                  }}
                >
                  {t('Done')}
                </button>
              )}
              <button
                type="button"
                className="reminder-card__log-btn"
                aria-label={`${t('Log')} ${displayLabel}`}
                onClick={() => onLogReminder(item)}
              >
                {t('Log')}
              </button>
            </div>
          )}
        </div>

        <div className="reminder-card__meta">
          {snoozed && (
            <BellOff className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
          )}
          <span className="reminder-card__meta-text" title={metaText}>
            {metaText}
          </span>
          {carryOverLabel && (
            <span className="reminder-card__carryover" title={carryOverLabel}>
              {carryOverLabel}
            </span>
          )}
        </div>

        {hasHabitThread && (
          <div className="reminder-card__habit-row">
            {onOpenHistory ? (
              <button
                type="button"
                className="reminder-habit-thread"
                aria-label={`${displayLabel}: ${t('Past 7 days')}`}
                onClick={() => onOpenHistory(item)}
              >
                {habitDays.map((day, idx) => (
                  <span
                    key={day.dateKey}
                    className={cn(
                      'reminder-habit-dot',
                      `reminder-habit-dot--${day.status}`,
                      idx === habitDays.length - 1 && 'reminder-habit-dot--today-ring',
                    )}
                    title={`${day.dateKey}: ${day.kept}/${day.total}`}
                  />
                ))}
              </button>
            ) : (
              <div className="reminder-habit-thread" aria-label={t('Past 7 days')}>
                {habitDays.map((day, idx) => (
                  <span
                    key={day.dateKey}
                    className={cn(
                      'reminder-habit-dot',
                      `reminder-habit-dot--${day.status}`,
                      idx === habitDays.length - 1 && 'reminder-habit-dot--today-ring',
                    )}
                    title={`${day.dateKey}: ${day.kept}/${day.total}`}
                  />
                ))}
              </div>
            )}

            {missedCount > 0 && (
              onOpenHistory ? (
                <button
                  type="button"
                  className="reminder-card__missed-chip"
                  onClick={() => onOpenHistory(item)}
                >
                  {t('Missed · {count}').replace('{count}', String(missedCount))}
                </button>
              ) : (
                <span className="reminder-card__missed-chip">
                  {t('Missed · {count}').replace('{count}', String(missedCount))}
                </span>
              )
            )}
          </div>
        )}

        <ReminderProgressBar
          progress={item.progress}
          state={item.state}
          size="sm"
          variant="light"
          ariaLabel={`${displayLabel}: ${metaText}`}
        />

        {isDoneOpen && babyId && (
          <QuickDonePopover
            item={item}
            babyId={babyId}
            initialMinutesAgo={driftMinutes}
            onClose={() => {
              setOpenDoneKey(null);
              setDriftMinutes(null);
            }}
            onPrefill={(target, iso) => {
              if (onQuickPrefill) onQuickPrefill(target, iso);
              else onLogReminder(target);
            }}
            onCustom={(target) => onLogReminder(target)}
            onSaved={(createdId, target) => onQuickLogged?.(createdId, target)}
          />
        )}
      </article>
    );
  };

  return (
    <section className="reminders-strip" aria-label={t('Reminders')}>
      {primaryOverdue && babyId && (onQuickPrefill || onQuickLogged) && (
        <div
          className="mb-2 rounded-xl border border-border bg-warn-soft px-3 py-2 text-xs text-text"
          role="region"
          aria-label={t('Overdue check-in')}
        >
          <p className="font-medium text-text">
            {t('Already did {task}? Log when it happened so reminders stay accurate.').replace(
              '{task}',
              getItemLabel(primaryOverdue),
            )}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {DRIFT_TIME_OPTIONS.map((opt) => (
              <button
                key={opt.labelKey}
                type="button"
                onClick={() => {
                  if (primaryOverdue.kind === 'feed' && onQuickPrefill) {
                    onQuickPrefill(primaryOverdue, minutesAgoIso(opt.minutesAgo));
                  } else {
                    setDriftMinutes(opt.minutesAgo);
                    setOpenDoneKey(primaryOverdue.key);
                  }
                }}
                className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-text hover:bg-primary-soft"
              >
                {t(opt.labelKey)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onLogReminder(primaryOverdue)}
              className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-text-muted hover:text-text"
            >
              {t('Custom')}
            </button>
          </div>
        </div>
      )}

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
  onQuickPrefill,
  onQuickLogged,
  onSlotChanged,
}: RemindersStripProps) {
  const { t } = useLocalization();
  const { userTimezone } = useTimezone();
  const [items, setItems] = useState<ReminderItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showNonUrgent, setShowNonUrgent] = useState(false);
  const [historyKey, setHistoryKey] = useState<string | null>(null);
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
        const tzParam = userTimezone
          ? `&tz=${encodeURIComponent(userTimezone)}`
          : '';
        const response = await fetch(
          `/api/reminders?babyId=${encodeURIComponent(babyId)}${tzParam}`,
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
    [babyId, t, userTimezone],
  );

  // Reset loaded state when baby changes so stale cards from another baby don't flash.
  useEffect(() => {
    if (activeBabyIdRef.current !== babyId) {
      activeBabyIdRef.current = babyId;
      setItems([]);
      setError(null);
      setHasLoaded(false);
      setShowNonUrgent(false);
      setHistoryKey(null);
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

  const activeHistoryItem = historyKey
    ? items.find((i) => i.key === historyKey) ?? null
    : null;

  return (
    <>
      <RemindersStripContent
        babyId={babyId}
        items={items}
        showNonUrgent={showNonUrgent}
        onToggleNonUrgent={() => setShowNonUrgent((prev) => !prev)}
        onLogReminder={onLogReminder}
        onQuickPrefill={onQuickPrefill}
        onQuickLogged={(createdId, item) => {
          void fetchReminders(false);
          onSlotChanged?.();
          onQuickLogged?.(createdId, item);
        }}
        onOpenHistory={(item) => setHistoryKey(item.key)}
      />
      <HabitHistorySheet
        babyId={babyId}
        item={activeHistoryItem}
        onClose={() => setHistoryKey(null)}
        onChanged={() => {
          void fetchReminders(false);
          onSlotChanged?.();
        }}
        onLogSlot={(item, slot) => onLogReminder(item, slot)}
      />
    </>
  );
}

export default RemindersStrip;
