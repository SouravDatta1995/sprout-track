'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, Flame, RotateCcw, SkipForward, X } from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import type { ReminderItem } from '@/src/lib/reminders/status';
import { formatGapDuration, type ScheduledSlotItem } from '@/src/lib/reminders/schedules';
import { cn } from '@/src/lib/utils';

export interface HabitHistorySheetProps {
  babyId: string;
  item: ReminderItem | null;
  onClose: () => void;
  onChanged: () => void;
  onLogSlot?: (item: ReminderItem, slot: ScheduledSlotItem) => void;
}

function isoToLocalInputValue(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? '00';
    const hour = get('hour') === '24' ? '00' : get('hour');
    return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
}

function formatDayHeading(
  dateKey: string,
  todayKey: string | undefined,
  yesterdayKey: string | undefined,
  t: (k: string) => string,
): string {
  if (todayKey && dateKey === todayKey) return t('Today');
  if (yesterdayKey && dateKey === yesterdayKey) return t('Yesterday');
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString(undefined, {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatSlotTimeLabel(iso: string | null, timeZone: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '';
  try {
    return dt.toLocaleTimeString([], {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
}

/**
 * OpenTodo-Habits-inspired history & backfill sheet for scheduled medications.
 * Parents can mark any missed/active slot Done (immediately or at a custom time),
 * Skip it (preserving the streak chain without inflating kept count), or Clear
 * a logged/skipped slot back to missed/pending.
 */
export function HabitHistorySheet({
  babyId,
  item,
  onClose,
  onChanged,
  onLogSlot,
}: HabitHistorySheetProps) {
  const { t } = useLocalization();
  const { userTimezone, toUTCString } = useTimezone();
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const [editingSlotKey, setEditingSlotKey] = useState<string | null>(null);
  const [customTimeValue, setCustomTimeValue] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setEditingSlotKey(null);
    setError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  const habitDays = useMemo(() => item?.habitDays ?? [], [item?.habitDays]);
  const todayKey = habitDays[habitDays.length - 1]?.dateKey;
  const yesterdayKey = habitDays[habitDays.length - 2]?.dateKey;
  const totalKept = useMemo(
    () => habitDays.reduce((sum, day) => sum + day.kept, 0),
    [habitDays],
  );
  const reversedDays = useMemo(() => [...habitDays].reverse(), [habitDays]);
  const missedSlots = item?.missedSlots ?? [];
  const hasDefaultDose =
    typeof item?.typicalDoseSize === 'number' &&
    Number.isFinite(item.typicalDoseSize) &&
    item.typicalDoseSize > 0;

  if (!item) return null;

  const submitSlotAction = async (
    slot: ScheduledSlotItem,
    action: 'done' | 'skip' | 'clear',
    customTimeIso?: string,
  ) => {
    if (!item.medicineId) return;
    setBusySlot(slot.slotKey);
    setError(null);

    try {
      const authToken =
        typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
      const res = await fetch('/api/reminders/slots', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          babyId,
          medicineId: item.medicineId,
          slotKey: slot.slotKey,
          action,
          timeZone: userTimezone,
          ...(action === 'done'
            ? {
                doseAmount: item.typicalDoseSize,
                unitAbbr: item.unitAbbr ?? null,
                ...(customTimeIso ? { time: customTimeIso } : {}),
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || t('Failed to update slot'));
      }
      setEditingSlotKey(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to update slot'));
    } finally {
      setBusySlot(null);
    }
  };

  const handleDoneClick = (slot: ScheduledSlotItem) => {
    if (!hasDefaultDose && onLogSlot) {
      onClose();
      onLogSlot(item, slot);
      return;
    }
    void submitSlotAction(slot, 'done');
  };

  const isCountGap = item.scheduleMode === 'count_gap';

  const handleOpenCustomTime = (slot: ScheduledSlotItem) => {
    if (!hasDefaultDose && onLogSlot) {
      onClose();
      onLogSlot(item, slot);
      return;
    }
    setEditingSlotKey(slot.slotKey);
    if (isCountGap) {
      const defaultIso =
        todayKey && slot.dateKey === todayKey
          ? new Date().toISOString()
          : `${slot.dateKey}T12:00:00Z`;
      setCustomTimeValue(
        todayKey && slot.dateKey === todayKey
          ? isoToLocalInputValue(defaultIso, userTimezone)
          : `${slot.dateKey}T12:00`,
      );
    } else {
      setCustomTimeValue(isoToLocalInputValue(slot.scheduledAt, userTimezone));
    }
    setError(null);
  };

  const handleSaveCustomTime = (slot: ScheduledSlotItem) => {
    if (!customTimeValue) return;
    const localDate = new Date(customTimeValue);
    if (!Number.isFinite(localDate.getTime())) {
      setError(t('Failed to update slot'));
      return;
    }
    const utcString = toUTCString(localDate) || localDate.toISOString();
    void submitSlotAction(slot, 'done', utcString);
  };

  const statusLabel = (slot: ScheduledSlotItem): string => {
    switch (slot.status) {
      case 'done': {
        if (isCountGap) {
          const loggedTime = formatSlotTimeLabel(slot.loggedAt, userTimezone);
          return loggedTime ? `${t('Done')} · ${loggedTime}` : t('Done');
        }
        return t('On time');
      }
      case 'done_late':
        return `${t('Late')}${slot.loggedAt ? ` · ${formatSlotTimeLabel(slot.loggedAt, userTimezone)}` : ''}`;
      case 'skipped':
        return t('Skipped');
      case 'missed':
        return t('Missed');
      case 'overdue':
      case 'due':
        return t('Due now');
      default:
        return t('Upcoming');
    }
  };

  const formatSlotLabel = (slot: ScheduledSlotItem): string => {
    if (slot.label) {
      const doseNum = /^Dose (\d+)$/.exec(slot.label)?.[1];
      if (doseNum) return t('Dose {n}').replace('{n}', doseNum);
      return slot.label;
    }
    return slot.time;
  };

  const renderSlotRow = (slot: ScheduledSlotItem, showDatePrefix: boolean) => {
    const isBusy = busySlot === slot.slotKey;
    const isEditing = editingSlotKey === slot.slotKey;
    const isCompleted = slot.status === 'done' || slot.status === 'done_late';
    const isSkipped = slot.status === 'skipped';
    const baseLabel = formatSlotLabel(slot);
    const slotHeading = showDatePrefix
      ? `${formatDayHeading(slot.dateKey, todayKey, yesterdayKey, t)} · ${baseLabel}`
      : baseLabel;

    return (
      <div
        key={`${showDatePrefix ? 'missed' : 'day'}-${slot.slotKey}`}
        className={cn('habit-slot', `habit-slot--${slot.status}`)}
      >
        <div className="habit-slot__top">
          <div className="habit-slot__info">
            <span
              className={cn('habit-slot__dot', `habit-slot__dot--${slot.status}`)}
              aria-hidden="true"
            />
            <span className="habit-slot__time">{slotHeading}</span>
            <span className="habit-slot__status">{statusLabel(slot)}</span>
          </div>

          <div className="habit-slot__actions">
            {isCompleted || isSkipped ? (
              <button
                type="button"
                className="habit-slot__btn"
                disabled={isBusy}
                onClick={() => void submitSlotAction(slot, 'clear')}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('Clear')}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="habit-slot__btn habit-slot__btn--primary"
                  disabled={isBusy}
                  onClick={() => handleDoneClick(slot)}
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{hasDefaultDose ? t('Done') : t('Log')}</span>
                </button>
                <button
                  type="button"
                  className="habit-slot__btn"
                  disabled={isBusy}
                  aria-label={`${t('Log time')} ${slotHeading}`}
                  onClick={() => handleOpenCustomTime(slot)}
                >
                  <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('Log time')}</span>
                </button>
                <button
                  type="button"
                  className="habit-slot__btn"
                  disabled={isBusy}
                  aria-label={`${t('Skip')} ${slotHeading}`}
                  onClick={() => void submitSlotAction(slot, 'skip')}
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('Skip')}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {isEditing && (
          <div className="habit-slot__editor">
            <input
              type="datetime-local"
              className="habit-slot__input"
              value={customTimeValue}
              onChange={(e) => setCustomTimeValue(e.target.value)}
            />
            <button
              type="button"
              className="habit-slot__btn habit-slot__btn--primary"
              disabled={isBusy || !customTimeValue}
              onClick={() => handleSaveCustomTime(slot)}
            >
              {t('Save')}
            </button>
            <button
              type="button"
              className="habit-slot__btn"
              disabled={isBusy}
              onClick={() => setEditingSlotKey(null)}
            >
              {t('Cancel')}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="habit-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="habit-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="habit-sheet-title"
      >
        <div className="habit-sheet__header">
          <div className="habit-sheet__identity">
            <span className="reminder-card__icon">
              <ActivityIcon
                type={item.isSupplement ? 'supplement' : 'medicine'}
                size="xs"
                container={false}
              />
            </span>
            <div className="habit-sheet__title-wrap">
              <h2 id="habit-sheet-title" className="habit-sheet__title">
                {item.label}
              </h2>
              <p className="habit-sheet__subtitle">
                {[
                  item.doseLabel,
                  item.scheduleMode === 'count_gap' &&
                  typeof item.dosesScheduledToday === 'number' &&
                  item.dosesScheduledToday > 0
                    ? [
                        t('{count}/day').replace(
                          '{count}',
                          String(item.dosesScheduledToday),
                        ),
                        item.gapMinutes
                          ? t('{gap} gap').replace(
                              '{gap}',
                              formatGapDuration(item.gapMinutes),
                            )
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : item.scheduleTimes && item.scheduleTimes.length > 0
                      ? `${t('Scheduled times')}: ${item.scheduleTimes.join(', ')}`
                      : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="habit-sheet__close"
            aria-label={t('Close')}
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="habit-sheet__stats">
          <div className="habit-stat">
            <Flame className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>
              {t('{count}-day streak').replace('{count}', String(item.streak ?? 0))}
            </span>
          </div>
          <div className="habit-stat">
            <span>{t('{count} kept').replace('{count}', String(totalKept))}</span>
          </div>
          <div className="habit-stat">
            <span>
              {missedSlots.length > 0
                ? t('Missed · {count}').replace('{count}', String(missedSlots.length))
                : t('No missed doses')}
            </span>
          </div>
        </div>

        {error && (
          <div className="habit-sheet__error" role="alert">
            {error}
          </div>
        )}

        <div className="habit-sheet__body">
          {missedSlots.length > 0 && (
            <section className="habit-section">
              <h3 className="habit-section__title">{t('Missed')}</h3>
              <div className="habit-section__list">
                {missedSlots.map((slot) => renderSlotRow(slot, true))}
              </div>
            </section>
          )}

          <section className="habit-section">
            <h3 className="habit-section__title">{t('Past 7 days')}</h3>
            <div className="habit-section__list">
              {reversedDays.map((day) => (
                <div key={day.dateKey} className="habit-day-group">
                  <div className="habit-day-group__head">
                    <span className="habit-day-group__label">
                      {formatDayHeading(day.dateKey, todayKey, yesterdayKey, t)}
                    </span>
                    <span className="habit-day-group__count">
                      {day.kept}/{day.total}
                    </span>
                  </div>
                  <div className="habit-day-group__slots">
                    {day.slots.map((slot) => renderSlotRow(slot, false))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
