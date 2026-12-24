import { describe, expect, it } from 'vitest';
import type { ReminderItem } from '@/src/lib/reminders/status';
import {
  formatReminderMeta,
  isReminderSnoozed,
  sortRemindersByRemainingTime,
} from '@/src/components/ui/reminder-progress';
import { statusBubbleStyles } from '@/src/components/ui/status-bubble/status-bubble.styles';

const identityT = (key: string) => key;

function makeItem(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    key: 'feed',
    kind: 'feed',
    label: 'Feed',
    lastTime: '2026-12-24T04:00:00.000Z',
    targetMinutes: 180,
    elapsedMinutes: 138,
    remainingMinutes: 42,
    progress: 138 / 180,
    state: 'ok',
    snoozedUntil: null,
    openUrl: '/my-family/log-entry?babyId=baby-1&open=feed',
    ...overrides,
  };
}

describe('formatReminderMeta', () => {
  const fixedNow = Date.parse('2026-12-24T06:00:00.000Z');

  it('returns "In progress" for active state', () => {
    const item = makeItem({
      state: 'active',
      remainingMinutes: null,
      elapsedMinutes: null,
      progress: 0,
    });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('In progress');
  });

  it('returns "No doses yet" for medicine with state "none"', () => {
    const item = makeItem({
      key: 'medicine:med-1',
      kind: 'medicine',
      label: 'Vitamin D',
      medicineId: 'med-1',
      isSupplement: true,
      lastTime: null,
      elapsedMinutes: null,
      remainingMinutes: null,
      progress: 0,
      state: 'none',
    });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('No doses yet');
  });

  it('returns "No entries yet" for non-medicine with state "none"', () => {
    const item = makeItem({
      kind: 'diaper',
      label: 'Diaper',
      lastTime: null,
      elapsedMinutes: null,
      remainingMinutes: null,
      progress: 0,
      state: 'none',
    });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('No entries yet');
  });

  it('formats remainingMinutes < 60 as "Due in Xm"', () => {
    const item = makeItem({ remainingMinutes: 42, state: 'ok' });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('Due in 42m');
  });

  it('formats remainingMinutes >= 60 with hours and minutes as "Due in Xh Ym"', () => {
    const item = makeItem({ remainingMinutes: 125, state: 'ok' });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('Due in 2h 5m');
  });

  it('formats exact hours cleanly without trailing 0m', () => {
    const item = makeItem({ remainingMinutes: 120, state: 'ok' });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('Due in 2h');
  });

  it('returns "Due now" when remainingMinutes is 0', () => {
    const item = makeItem({ remainingMinutes: 0, state: 'due', progress: 1 });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('Due now');
  });

  it('formats negative remainingMinutes as "Overdue by Xm"', () => {
    const item = makeItem({ remainingMinutes: -18, state: 'due', progress: 1.1 });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('Overdue by 18m');
  });

  it('formats negative remainingMinutes >= 60 with hours and minutes', () => {
    const item = makeItem({ remainingMinutes: -75, state: 'overdue', progress: 1.4 });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('Overdue by 1h 15m');
  });

  it('includes snooze indicator helper string when snoozedUntil is in the future', () => {
    const futureIso = '2026-12-24T06:30:00.000Z';
    const item = makeItem({
      remainingMinutes: 42,
      snoozedUntil: futureIso,
    });
    expect(isReminderSnoozed(futureIso, fixedNow)).toBe(true);
    const meta = formatReminderMeta(item, identityT, fixedNow);
    expect(meta).toContain('Due in 42m');
    expect(meta).toContain('Snoozed until');
  });

  it('omits snooze indicator when snoozedUntil is in the past or invalid', () => {
    const pastIso = '2026-12-24T05:00:00.000Z';
    const item = makeItem({
      remainingMinutes: 42,
      snoozedUntil: pastIso,
    });
    expect(isReminderSnoozed(pastIso, fixedNow)).toBe(false);
    expect(isReminderSnoozed('not-a-date', fixedNow)).toBe(false);
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('Due in 42m');
  });

  it('returns "No interval set" when targetMinutes is null and state is ok', () => {
    const item = makeItem({
      targetMinutes: null,
      remainingMinutes: null,
      elapsedMinutes: 45,
      progress: 0,
      state: 'ok',
    });
    expect(formatReminderMeta(item, identityT, fixedNow)).toBe('No interval set');
  });
});

describe('sortRemindersByRemainingTime', () => {
  it('orders overdue, due, and upcoming items by remainingMinutes ascending', () => {
    const items = [
      makeItem({ key: 'feed', remainingMinutes: 90, state: 'ok' }),
      makeItem({ key: 'medicine:1', kind: 'medicine', remainingMinutes: -30, state: 'overdue' }),
      makeItem({ key: 'diaper', kind: 'diaper', remainingMinutes: 15, state: 'approaching' }),
      makeItem({ key: 'medicine:2', kind: 'medicine', remainingMinutes: 0, state: 'due' }),
      makeItem({ key: 'medicine:3', kind: 'medicine', remainingMinutes: -5, state: 'due' }),
    ];

    const sorted = sortRemindersByRemainingTime(items);
    expect(sorted.map((item) => item.key)).toEqual([
      'medicine:1',
      'medicine:3',
      'medicine:2',
      'diaper',
      'feed',
    ]);
  });

  it('places untimed items after timed items in order: active, ok, none, courseEnded', () => {
    const items = [
      makeItem({ key: 'ended', kind: 'medicine', remainingMinutes: 5, courseEnded: true, state: 'none' }),
      makeItem({ key: 'none-med', kind: 'medicine', remainingMinutes: null, state: 'none' }),
      makeItem({ key: 'no-interval', kind: 'diaper', remainingMinutes: null, targetMinutes: null, state: 'ok' }),
      makeItem({ key: 'active-feed', kind: 'feed', remainingMinutes: null, state: 'active' }),
      makeItem({ key: 'timed', kind: 'medicine', remainingMinutes: 120, state: 'ok' }),
    ];

    const sorted = sortRemindersByRemainingTime(items);
    expect(sorted.map((item) => item.key)).toEqual([
      'timed',
      'active-feed',
      'no-interval',
      'none-med',
      'ended',
    ]);
  });

  it('preserves input array order without mutating and keeps ties stable', () => {
    const items = [
      makeItem({ key: 'first', remainingMinutes: 30, state: 'ok' }),
      makeItem({ key: 'second', remainingMinutes: 30, state: 'ok' }),
      makeItem({ key: 'sooner', remainingMinutes: 10, state: 'approaching' }),
    ];
    const originalKeys = items.map((item) => item.key);

    const sorted = sortRemindersByRemainingTime(items);
    expect(sorted.map((item) => item.key)).toEqual(['sooner', 'first', 'second']);
    expect(items.map((item) => item.key)).toEqual(originalKeys);
  });
});

describe('statusBubbleStyles.progressFill', () => {
  it('uses block display so width and height apply to the span fill', () => {
    const classes = statusBubbleStyles.progressFill.split(/\s+/);
    expect(classes).toContain('block');
    expect(classes).toContain('h-full');
    expect(classes).toContain('motion-reduce:transition-none');
  });
});
