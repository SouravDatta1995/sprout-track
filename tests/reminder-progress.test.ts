import { describe, expect, it } from 'vitest';
import type { ReminderItem } from '@/src/lib/reminders/status';
import {
  formatReminderMeta,
  isReminderSnoozed,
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

describe('statusBubbleStyles.progressFill', () => {
  it('uses block display so width and height apply to the span fill', () => {
    const classes = statusBubbleStyles.progressFill.split(/\s+/);
    expect(classes).toContain('block');
    expect(classes).toContain('h-full');
    expect(classes).toContain('motion-reduce:transition-none');
  });
});
