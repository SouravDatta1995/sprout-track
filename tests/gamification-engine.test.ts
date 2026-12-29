import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_BADGES,
  DEFAULT_GAMIFICATION_CONFIG,
  validateBadgeInput,
  validateConfigPatch,
} from '../src/lib/gamification/constants';
import {
  computeWeeklyGamification,
  getWeekBounds,
  resolveTaskRule,
} from '../src/lib/gamification/engine';
import type {
  GamificationBabyInfo,
  GamificationBadgeDefinition,
  GamificationCaretakerInfo,
  GamificationConfigData,
  GamificationMedicineInfo,
  RawGamificationEvent,
} from '../src/lib/gamification/types';

const CARETAKERS: GamificationCaretakerInfo[] = [
  { id: 'ct-a', name: 'Priya', loginId: '01', badgeColor: 'teal', type: 'parent' },
  { id: 'ct-b', name: 'Arjun', loginId: '02', badgeColor: 'indigo', type: 'parent' },
  { id: 'ct-sys', name: 'System', loginId: '00', badgeColor: null, type: 'system' },
];

const BABIES: GamificationBabyInfo[] = [
  {
    id: 'baby-1',
    firstName: 'Aarav',
    feedWarningTime: '03:00',
    diaperWarningTime: '03:00',
    pumpWarningTime: null,
    feedTimerTypes: null,
  },
];

const ENABLED_CONFIG: GamificationConfigData = {
  ...DEFAULT_GAMIFICATION_CONFIG,
  enabled: true,
  weekStartsOn: 0, // Sunday
  timeZone: 'Asia/Kolkata',
  badgesSeeded: true,
};

const BUILT_IN_DEFS: GamificationBadgeDefinition[] = BUILT_IN_BADGES.map((b, idx) => ({
  ...b,
  id: `badge-${idx}`,
}));

function makeEvent(overrides: Partial<RawGamificationEvent>): RawGamificationEvent {
  const eventTime = overrides.eventTime ?? new Date('2026-12-27T06:00:00.000Z'); // Sunday 11:30 IST
  return {
    id: 'ev-1',
    sourceTable: 'FeedLog',
    taskKey: 'feed',
    babyId: 'baby-1',
    caretakerId: 'ct-a',
    eventTime,
    createdAt: overrides.createdAt ?? eventTime,
    ...overrides,
  };
}

describe('gamification week boundaries', () => {
  it('starts weeks on Sunday by default in Asia/Kolkata timezone', () => {
    // Tuesday Dec 29, 2026 01:00 UTC = Tuesday Dec 29 06:30 IST -> Sunday Dec 27 .. Saturday Jan 2
    const bounds = getWeekBounds({
      referenceDate: new Date('2026-12-29T01:00:00.000Z'),
      weekStartsOn: 0,
      timeZone: 'Asia/Kolkata',
    });
    expect(bounds.weekStartKey).toBe('2026-12-27');
    expect(bounds.weekEndKey).toBe('2027-01-02');
    expect(bounds.dayKeys).toHaveLength(7);
  });

  it('handles UTC midnight edge crossing in IST (+05:30)', () => {
    // Saturday Dec 26, 2026 19:00 UTC = Sunday Dec 27, 2026 00:30 IST
    const bounds = getWeekBounds({
      referenceDate: new Date('2026-12-26T19:00:00.000Z'),
      weekStartsOn: 0,
      timeZone: 'Asia/Kolkata',
    });
    expect(bounds.weekStartKey).toBe('2026-12-27');
  });
});

describe('validation and bounds (10-100 points, zero streaks)', () => {
  it('rejects priority basePoints outside 10..100', () => {
    expect(
      validateConfigPatch({ priorityDefaults: { '1': { basePoints: 9 } } }).ok,
    ).toBe(false);
    expect(
      validateConfigPatch({ priorityDefaults: { '5': { basePoints: 101 } } }).ok,
    ).toBe(false);
    expect(
      validateConfigPatch({ priorityDefaults: { '4': { basePoints: 60 } } }).ok,
    ).toBe(true);
  });

  it('contains zero streak badges or streak metrics in built-in starter pack', () => {
    for (const badge of BUILT_IN_BADGES) {
      expect(badge.slug).not.toContain('streak');
      expect(badge.slug).not.toBe('anchor');
      expect(badge.metric).not.toContain('streak');
    }
    expect(BUILT_IN_BADGES.some((b) => b.slug === 'steady-hand')).toBe(true);
  });

  it('validates custom badge inputs strictly', () => {
    expect(
      validateBadgeInput({
        name: 'Bath Champ',
        icon: 'Sparkles',
        colorId: 'sky',
        scope: 'winner',
        metric: 'activity_type_count',
        activityFilter: 'bath',
        operator: 'highest',
        bonusPoints: 30,
      }).ok,
    ).toBe(true);

    expect(
      validateBadgeInput({
        name: 'Bad Icon',
        icon: 'NotARealIcon',
        colorId: 'sky',
        scope: 'winner',
        metric: 'log_count',
        operator: 'highest',
      }).ok,
    ).toBe(false);

    expect(
      validateBadgeInput({
        name: 'Missing Filter',
        icon: 'Award',
        colorId: 'teal',
        scope: 'winner',
        metric: 'activity_type_count',
        operator: 'highest',
      }).ok,
    ).toBe(false);
  });
});

describe('priority resolution and overrides', () => {
  it('promotes high alertPriority medicines to P5 and supports CustomActivity overrides', () => {
    const config: GamificationConfigData = {
      ...ENABLED_CONFIG,
      taskOverrides: [
        { targetType: 'custom_activity', targetKey: 'Tummy Time', priority: 4, basePoints: 55 },
        { targetType: 'medicine', targetKey: 'med-1', basePoints: 95, onTrackBonus: 5 },
      ],
    };
    const urgentMed = resolveTaskRule('medicine', config, { medicineAlertPriority: 5 });
    expect(urgentMed.priority).toBe(5);
    expect(urgentMed.basePoints).toBe(90);

    const specificMed = resolveTaskRule('medicine', config, { medicineId: 'med-1', medicineAlertPriority: 4 });
    expect(specificMed.basePoints).toBe(95);
    expect(specificMed.onTrackBonus).toBe(5);

    const customAct = resolveTaskRule('play', config, { customActivityName: 'tummy time' });
    expect(customAct.priority).toBe(4);
    expect(customAct.basePoints).toBe(55);
  });
});

describe('scoring, backfill penalties, deduplication, and handoff bonuses', () => {
  it('applies tiered slight backfill penalties (-15%, -25%) and exempts P1 memories', () => {
    const base = new Date('2026-12-27T06:00:00.000Z');
    const bounds = getWeekBounds({ referenceDate: base, timeZone: 'Asia/Kolkata' });

    const { scoredEvents } = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now: new Date('2026-12-27T12:00:00.000Z'),
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [],
      badges: [],
      pausedDays: [],
      events: [
        // Prompt feed: 60 base + 8 on-track = 68
        makeEvent({ id: 'f1', eventTime: base, createdAt: new Date(base.getTime() + 10 * 60_000) }),
        // Tier 1 backfill (60 min late): 60 * 0.85 = 51, no on-track bonus
        makeEvent({
          id: 'f2',
          eventTime: new Date(base.getTime() + 2 * 60 * 60_000),
          createdAt: new Date(base.getTime() + 3 * 60 * 60_000),
        }),
        // Tier 2 backfill (3 hours late): 60 * 0.75 = 45
        makeEvent({
          id: 'f3',
          eventTime: new Date(base.getTime() + 4 * 60 * 60_000),
          createdAt: new Date(base.getTime() + 7 * 60 * 60_000),
        }),
        // P1 note 5 hours late: exempt from backfill penalty -> 15
        makeEvent({
          id: 'n1',
          sourceTable: 'Note',
          taskKey: 'note',
          eventTime: base,
          createdAt: new Date(base.getTime() + 5 * 60 * 60_000),
        }),
      ],
    });

    const byId = new Map(scoredEvents.map((e) => [e.id, e]));
    expect(byId.get('f1')?.totalPoints).toBe(68);
    expect(byId.get('f1')?.status).toBe('prompt');
    expect(byId.get('f2')?.totalPoints).toBe(51);
    expect(byId.get('f2')?.status).toBe('backfill_light');
    expect(byId.get('f3')?.totalPoints).toBe(45);
    expect(byId.get('f3')?.status).toBe('backfill_late');
    expect(byId.get('n1')?.totalPoints).toBe(15);
    expect(byId.get('n1')?.status).toBe('prompt');
  });

  it('deduplicates auto-created Pump->Feed logs, linked FoodLogs, and shared breastfeeding sessionIds', () => {
    const base = new Date('2026-12-27T06:00:00.000Z');
    const bounds = getWeekBounds({ referenceDate: base, timeZone: 'Asia/Kolkata' });

    const { scoredEvents } = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now: new Date('2026-12-27T10:00:00.000Z'),
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [],
      badges: [],
      pausedDays: [],
      events: [
        makeEvent({ id: 'p1', sourceTable: 'PumpLog', taskKey: 'pump', eventTime: base, createdAt: base }),
        makeEvent({ id: 'auto-feed', sourceTable: 'FeedLog', taskKey: 'feed', isAutoFromPump: true, eventTime: base, createdAt: base }),
        makeEvent({ id: 'solid-1', sourceTable: 'FeedLog', taskKey: 'food', eventTime: new Date(base.getTime() + 60_000), createdAt: new Date(base.getTime() + 60_000) }),
        makeEvent({ id: 'food-linked', sourceTable: 'FoodLog', taskKey: 'food', linkedFeedLogId: 'solid-1', eventTime: new Date(base.getTime() + 60_000), createdAt: new Date(base.getTime() + 60_000) }),
        makeEvent({ id: 'bf-l', sourceTable: 'FeedLog', taskKey: 'feed', sessionId: 'sess-1', eventTime: new Date(base.getTime() + 120_000), createdAt: new Date(base.getTime() + 120_000) }),
        makeEvent({ id: 'bf-r', sourceTable: 'FeedLog', taskKey: 'feed', sessionId: 'sess-1', eventTime: new Date(base.getTime() + 600_000), createdAt: new Date(base.getTime() + 600_000) }),
      ],
    });

    expect(scoredEvents.map((e) => e.id).sort()).toEqual(['bf-r', 'p1', 'solid-1']);
  });

  it('caps daily XP per baby so twin families keep earning points for both babies', () => {
    const base = new Date('2026-12-27T06:00:00.000Z');
    const bounds = getWeekBounds({ referenceDate: base, timeZone: 'Asia/Kolkata' });
    const twins: GamificationBabyInfo[] = [
      ...BABIES,
      { id: 'baby-2', firstName: 'Diya', feedWarningTime: null, diaperWarningTime: null, pumpWarningTime: null, feedTimerTypes: null },
    ];
    const events: RawGamificationEvent[] = [];
    for (let i = 0; i < 4; i++) {
      events.push(makeEvent({ id: `b1-n${i}`, sourceTable: 'Note', taskKey: 'note', babyId: 'baby-1', eventTime: new Date(base.getTime() + i * 60_000) }));
      events.push(makeEvent({ id: `b2-n${i}`, sourceTable: 'Note', taskKey: 'note', babyId: 'baby-2', eventTime: new Date(base.getTime() + i * 60_000) }));
    }

    const { scoredEvents } = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now: base,
      babies: twins,
      caretakers: CARETAKERS,
      medicines: [],
      badges: [],
      pausedDays: [],
      events,
    });

    // Note cap = 3 per baby -> 3 scored + 1 capped per baby = 6 scored total
    expect(scoredEvents.filter((e) => e.status !== 'capped')).toHaveLength(6);
    expect(scoredEvents.filter((e) => e.status === 'capped')).toHaveLength(2);
  });

  it('awards smooth handoff bonus (+5) up to 3/day and clamps single-log awards at 100', () => {
    const base = new Date('2026-12-27T06:00:00.000Z');
    const bounds = getWeekBounds({ referenceDate: base, timeZone: 'Asia/Kolkata' });

    const events: RawGamificationEvent[] = [
      makeEvent({ id: 'a0', caretakerId: 'ct-a', eventTime: base }),
      // Vaccine (90 base + 5 handoff = 95)
      makeEvent({ id: 'b1', caretakerId: 'ct-b', sourceTable: 'VaccineLog', taskKey: 'vaccine', eventTime: new Date(base.getTime() + 10 * 60_000) }),
      makeEvent({ id: 'a1', caretakerId: 'ct-a', taskKey: 'diaper', sourceTable: 'DiaperLog', eventTime: new Date(base.getTime() + 20 * 60_000) }),
      makeEvent({ id: 'b2', caretakerId: 'ct-b', taskKey: 'diaper', sourceTable: 'DiaperLog', eventTime: new Date(base.getTime() + 30 * 60_000) }),
      makeEvent({ id: 'a2', caretakerId: 'ct-a', taskKey: 'play', sourceTable: 'PlayLog', eventTime: new Date(base.getTime() + 40 * 60_000) }),
      makeEvent({ id: 'b3', caretakerId: 'ct-b', taskKey: 'play', sourceTable: 'PlayLog', eventTime: new Date(base.getTime() + 50 * 60_000) }),
      makeEvent({ id: 'a3', caretakerId: 'ct-a', taskKey: 'bath', sourceTable: 'BathLog', eventTime: new Date(base.getTime() + 60 * 60_000) }),
      // 4th handoff for ct-b on same day -> no handoff bonus
      makeEvent({ id: 'b4', caretakerId: 'ct-b', taskKey: 'bath', sourceTable: 'BathLog', eventTime: new Date(base.getTime() + 70 * 60_000) }),
    ];

    const { scoredEvents, summary } = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now: new Date(base.getTime() + 2 * 60 * 60_000),
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [],
      badges: [],
      pausedDays: [],
      events,
    });

    const byId = new Map(scoredEvents.map((e) => [e.id, e]));
    expect(byId.get('b1')?.handoffBonus).toBe(5);
    expect(byId.get('b2')?.handoffBonus).toBe(5);
    expect(byId.get('b3')?.handoffBonus).toBe(5);
    expect(byId.get('b4')?.handoffBonus).toBe(0);
    const ctB = summary.leaderboard.find((s) => s.caretakerId === 'ct-b');
    expect(ctB?.handoffCount).toBe(3);
  });

  it('credits system caretaker ("00") logs to Team XP while omitting from individual leaderboard', () => {
    const base = new Date('2026-12-27T06:00:00.000Z');
    const bounds = getWeekBounds({ referenceDate: base, timeZone: 'Asia/Kolkata' });

    const { summary } = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now: base,
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [],
      badges: [],
      pausedDays: [],
      events: [
        makeEvent({ id: 'sys-1', caretakerId: 'ct-sys', eventTime: base }),
        makeEvent({ id: 'null-1', caretakerId: null, taskKey: 'diaper', sourceTable: 'DiaperLog', eventTime: new Date(base.getTime() + 60_000) }),
      ],
    });

    expect(summary.leaderboard.find((s) => s.caretakerId === 'ct-sys')).toBeUndefined();
    expect(summary.teamStats.baseTeamXp).toBe(136); // 68 + 68
    expect(summary.teamStats.totalLogs).toBe(2);
  });
});

describe('reminder accuracy, missed medicine slots, paused days, and badges', () => {
  it('counts unlogged missed medicine doses against onTimeRate and blocks Medicine Guardian while excluding skipped slots', () => {
    const weekStart = new Date('2026-12-27T00:00:00.000Z');
    const now = new Date('2026-12-29T12:00:00.000Z'); // Tuesday -> Sun & Mon fully passed
    const bounds = getWeekBounds({ referenceDate: weekStart, timeZone: 'UTC' });

    const med: GamificationMedicineInfo = {
      id: 'med-vd',
      name: 'Vitamin D',
      babyId: 'baby-1',
      alertPriority: 4,
      doseMinTime: '24:00',
      dosesPerDay: 1,
      scheduleTimes: null,
      courseEndDate: null,
      active: true,
      isSupplement: true,
      recentDoseLogs: [
        // Logged Sunday only; Monday missed!
        { id: 'ml-1', time: new Date('2026-12-27T09:00:00.000Z'), scheduledFor: '2026-12-27T00:01', caretakerId: 'ct-a' },
      ],
      skippedSlotKeys: [],
    };

    const { summary } = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now,
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [med],
      badges: BUILT_IN_DEFS,
      pausedDays: [],
      events: [
        makeEvent({
          id: 'ml-1',
          sourceTable: 'MedicineLog',
          taskKey: 'medicine',
          medicineId: 'med-vd',
          medicineAlertPriority: 4,
          eventTime: new Date('2026-12-27T09:00:00.000Z'),
        }),
      ],
    });

    const guardian = summary.badges.find((b) => b.slug === 'medicine-guardian');
    expect(summary.teamStats.missedMedicineSlots).toBeGreaterThanOrEqual(1);
    expect(guardian?.earned).toBe(false);

    // Now skip Monday's slot -> should unlock Medicine Guardian!
    const skippedRes = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now,
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [{ ...med, skippedSlotKeys: ['2026-12-28T00:01'] }],
      badges: BUILT_IN_DEFS,
      pausedDays: [],
      events: [
        makeEvent({
          id: 'ml-1',
          sourceTable: 'MedicineLog',
          taskKey: 'medicine',
          medicineId: 'med-vd',
          medicineAlertPriority: 4,
          eventTime: new Date('2026-12-27T09:00:00.000Z'),
        }),
      ],
    });
    expect(skippedRes.summary.teamStats.missedMedicineSlots).toBe(0);
    expect(skippedRes.summary.badges.find((b) => b.slug === 'medicine-guardian')?.earned).toBe(true);
  });

  it('prorates weekly team XP goal on paused days and marks fully paused week as paused', () => {
    const base = new Date('2026-12-27T06:00:00.000Z');
    const bounds = getWeekBounds({ referenceDate: base, timeZone: 'UTC' });

    const partial = computeWeeklyGamification({
      config: { ...ENABLED_CONFIG, teamXpGoal: 2100 },
      bounds,
      now: base,
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [],
      badges: [],
      pausedDays: [
        { dateKey: '2026-12-28', reason: 'Travel' },
        { dateKey: '2026-12-29', reason: 'Sick day' },
      ],
      events: [],
    });
    expect(partial.summary.teamStats.activeDaysInWeek).toBe(5);
    expect(partial.summary.teamStats.effectiveTeamXpGoal).toBe(1500);

    const fullPause = computeWeeklyGamification({
      config: ENABLED_CONFIG,
      bounds,
      now: base,
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [],
      badges: [],
      pausedDays: bounds.dayKeys.map((dateKey) => ({ dateKey, reason: 'Vacation' })),
      events: [],
    });
    expect(fullPause.summary.teamStats.status).toBe('paused');
    expect(fullPause.summary.teamStats.trophyUnlocked).toBe(false);
  });

  it('awards tie-friendly co-winners on weekly winner badges and co-leaders', () => {
    const bounds = getWeekBounds({ referenceDate: new Date('2026-12-27T12:00:00.000Z'), timeZone: 'UTC' });
    const events: RawGamificationEvent[] = [];
    // Both Priya and Arjun log 3 night notes (01:00 UTC, 02:00 UTC, 03:00 UTC)
    for (let i = 0; i < 3; i++) {
      events.push(
        makeEvent({
          id: `a-n${i}`,
          caretakerId: 'ct-a',
          sourceTable: 'Note',
          taskKey: 'note',
          eventTime: new Date(`2026-12-27T0${i + 1}:00:00.000Z`),
        }),
      );
      events.push(
        makeEvent({
          id: `b-n${i}`,
          caretakerId: 'ct-b',
          sourceTable: 'Note',
          taskKey: 'note',
          eventTime: new Date(`2026-12-28T0${i + 1}:00:00.000Z`),
        }),
      );
    }

    const { summary } = computeWeeklyGamification({
      config: { ...ENABLED_CONFIG, timeZone: 'UTC' },
      bounds,
      now: new Date('2026-12-29T12:00:00.000Z'),
      babies: BABIES,
      caretakers: CARETAKERS,
      medicines: [],
      badges: BUILT_IN_DEFS.filter((b) => b.slug === 'night-watch'),
      pausedDays: [],
      events,
    });

    const nightWatch = summary.badges.find((b) => b.slug === 'night-watch');
    expect(nightWatch?.earned).toBe(true);
    expect(nightWatch?.winnerCaretakerIds.sort()).toEqual(['ct-a', 'ct-b']);
    expect(summary.leaderCaretakerIds.sort()).toEqual(['ct-a', 'ct-b']);
    expect(summary.leaderboard.every((s) => s.isCoLeader)).toBe(true);
  });
});
