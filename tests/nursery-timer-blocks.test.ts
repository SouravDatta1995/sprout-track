import { describe, it, expect } from 'vitest';
import type { ReminderItem } from '@/src/lib/reminders/status';
import {
  diaperTimer,
  feedTimer,
  filterLoggedMedications,
  formatMedicationPillStatus,
  splitDuration,
  timerProgress,
  wakeTimer,
} from '@/src/utils/nursery/timerBlocks';

const now = new Date('2026-10-12T12:00:00Z');
const ago = (min: number) => new Date(now.getTime() - min * 60000);

describe('wakeTimer', () => {
  it('is empty with no sleep data (new baby)', () => {
    expect(wakeTimer({}, now)).toEqual({ kind: 'none' });
  });

  it('counts awake time since the last sleep ended', () => {
    expect(wakeTimer({ lastSleepEndTime: ago(83) }, now)).toEqual({ kind: 'awake', minutes: 83 });
  });

  it('shows the sleeping duration during an ongoing sleep, ignoring older wakes', () => {
    const status = { ongoingSleep: { startTime: ago(45).toISOString() } as any, lastSleepEndTime: ago(120) };
    expect(wakeTimer(status, now)).toEqual({ kind: 'sleeping', minutes: 45 });
  });

  it('is empty when the last wake or ongoing sleep is 24 h old or more', () => {
    expect(wakeTimer({ lastSleepEndTime: ago(1440) }, now)).toEqual({ kind: 'none' });
    expect(wakeTimer({ ongoingSleep: { startTime: ago(1500).toISOString() } as any }, now)).toEqual({ kind: 'none' });
  });
});

describe('feedTimer', () => {
  const baby = { feedTimerFrom: 'start', feedWarningTime: '03:00' };

  it('is empty with no feed', () => {
    expect(feedTimer({}, baby, now)).toEqual({ kind: 'none' });
  });

  it('shows "feeding" while a breastfeed is in progress', () => {
    expect(feedTimer({ lastFeedTime: ago(30) }, baby, now, true)).toEqual({ kind: 'feeding' });
  });

  it('counts from the feed start by default', () => {
    const status = { lastFeedTime: ago(100), lastFeedEndTime: ago(80) };
    expect(feedTimer(status, baby, now)).toEqual({ kind: 'since', minutes: 100, warning: false });
  });

  it('counts from the feed end when feedTimerFrom is "end"', () => {
    const status = { lastFeedTime: ago(100), lastFeedEndTime: ago(80) };
    expect(feedTimer(status, { ...baby, feedTimerFrom: 'end' }, now)).toEqual({ kind: 'since', minutes: 80, warning: false });
  });

  it('turns to warning at the feedWarningTime threshold', () => {
    expect(feedTimer({ lastFeedTime: ago(179) }, baby, now)).toMatchObject({ warning: false });
    expect(feedTimer({ lastFeedTime: ago(180) }, baby, now)).toMatchObject({ warning: true });
  });

  it('never warns without a warning time', () => {
    expect(feedTimer({ lastFeedTime: ago(600) }, { feedTimerFrom: 'start' }, now)).toMatchObject({ warning: false });
  });

  it('clamps a future-dated feed to zero minutes', () => {
    expect(feedTimer({ lastFeedTime: ago(-10) }, baby, now)).toEqual({ kind: 'since', minutes: 0, warning: false });
  });

  it('is empty when the last feed is 24 h old or more', () => {
    expect(feedTimer({ lastFeedTime: ago(1440) }, baby, now)).toEqual({ kind: 'none' });
  });
});

describe('diaperTimer', () => {
  const baby = { diaperWarningTime: '02:00' };

  it('is empty with no diaper change', () => {
    expect(diaperTimer({}, baby, now)).toEqual({ kind: 'none' });
  });

  it('counts time since the last diaper change, independent of sleep state', () => {
    const status = { lastDiaperTime: ago(95), ongoingSleep: { startTime: ago(20).toISOString() } as any, lastSleepEndTime: ago(300) };
    expect(diaperTimer(status, baby, now)).toEqual({ kind: 'since', minutes: 95, warning: false });
  });

  it('turns to warning at the diaperWarningTime threshold', () => {
    expect(diaperTimer({ lastDiaperTime: ago(119) }, baby, now)).toMatchObject({ warning: false });
    expect(diaperTimer({ lastDiaperTime: ago(120) }, baby, now)).toMatchObject({ warning: true });
  });

  it('never warns without a warning time', () => {
    expect(diaperTimer({ lastDiaperTime: ago(600) }, {}, now)).toMatchObject({ warning: false });
  });

  it('clamps a future-dated change to zero minutes', () => {
    expect(diaperTimer({ lastDiaperTime: ago(-10) }, baby, now)).toEqual({ kind: 'since', minutes: 0, warning: false });
  });

  it('is empty when the last change is 24 h old or more', () => {
    expect(diaperTimer({ lastDiaperTime: ago(1439) }, baby, now)).toMatchObject({ kind: 'since', minutes: 1439 });
    expect(diaperTimer({ lastDiaperTime: ago(1440) }, baby, now)).toEqual({ kind: 'none' });
  });
});

describe('splitDuration', () => {
  it('splits minutes into hours and minutes', () => {
    expect(splitDuration(83)).toEqual({ hours: 1, minutes: 23 });
    expect(splitDuration(59)).toEqual({ hours: 0, minutes: 59 });
    expect(splitDuration(0)).toEqual({ hours: 0, minutes: 0 });
  });
  it('clamps negative (future-dated) durations to zero', () => {
    expect(splitDuration(-5)).toEqual({ hours: 0, minutes: 0 });
  });
});

function makeMed(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    key: 'medicine:med-1',
    kind: 'medicine',
    label: 'Vitamin D',
    isSupplement: true,
    medicineId: 'med-1',
    lastTime: '2026-10-12T10:00:00.000Z',
    targetMinutes: 240,
    elapsedMinutes: 205,
    remainingMinutes: 35,
    progress: 205 / 240,
    state: 'approaching',
    snoozedUntil: null,
    openUrl: '/my-family/log-entry?babyId=baby-1&open=medicine&medicineId=med-1',
    ...overrides,
  };
}

describe('timerProgress', () => {
  it('returns null when warningTime is missing, empty, or invalid', () => {
    expect(timerProgress(60, null)).toBeNull();
    expect(timerProgress(60, undefined)).toBeNull();
    expect(timerProgress(60, '')).toBeNull();
    expect(timerProgress(60, '00:00')).toBeNull();
    expect(timerProgress(60, 'bad')).toBeNull();
  });

  it('computes unclamped progress (0..1+) and classifies reminder state', () => {
    expect(timerProgress(90, '03:00')).toEqual({ progress: 0.5, state: 'ok' });
    expect(timerProgress(144, '03:00')).toEqual({ progress: 0.8, state: 'approaching' });
    expect(timerProgress(180, '03:00')).toEqual({ progress: 1, state: 'due' });
    expect(timerProgress(270, '03:00')).toEqual({ progress: 1.5, state: 'overdue' });
  });

  it('supports DD:HH:MM warning intervals and clamps negative minutes to 0', () => {
    expect(timerProgress(720, '01:00:00')).toEqual({ progress: 0.5, state: 'ok' });
    expect(timerProgress(-15, '03:00')).toEqual({ progress: 0, state: 'ok' });
  });
});

describe('filterLoggedMedications', () => {
  it('keeps only medications with a logged dose (lastTime !== null)', () => {
    const logged = makeMed({ key: 'medicine:a', medicineId: 'a', label: 'Tylenol', lastTime: '2026-10-12T08:00:00.000Z' });
    const neverLogged = makeMed({ key: 'medicine:b', medicineId: 'b', label: 'Amoxicillin', lastTime: null, state: 'none', progress: 0 });
    expect(filterLoggedMedications([logged, neverLogged])).toEqual([logged]);
  });

  it('returns empty array when no medications have been logged', () => {
    const neverLogged = makeMed({ lastTime: null, state: 'none', progress: 0 });
    expect(filterLoggedMedications([neverLogged])).toEqual([]);
  });
});

describe('formatMedicationPillStatus', () => {
  const identityT = (key: string) => key;

  it('formats remaining time concisely', () => {
    expect(formatMedicationPillStatus(makeMed({ state: 'ok', remainingMinutes: 35 }), identityT)).toBe('in 35m');
    expect(formatMedicationPillStatus(makeMed({ state: 'ok', remainingMinutes: 125 }), identityT)).toBe('in 2h 5m');
  });

  it('returns Ready when due or rounded remaining minutes <= 0 and not overdue', () => {
    expect(formatMedicationPillStatus(makeMed({ state: 'due', remainingMinutes: 0 }), identityT)).toBe('Ready');
    expect(formatMedicationPillStatus(makeMed({ state: 'due', remainingMinutes: -12 }), identityT)).toBe('Ready');
    expect(formatMedicationPillStatus(makeMed({ state: 'approaching', remainingMinutes: 0.2 }), identityT)).toBe('Ready');
  });

  it('returns Overdue when state is overdue', () => {
    expect(formatMedicationPillStatus(makeMed({ state: 'overdue', remainingMinutes: -90 }), identityT)).toBe('Overdue');
  });
});
