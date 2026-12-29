import { isValidBadgeColorId } from '@/src/constants/caretakerBadge';
import { resolveReminderTimeZone } from '@/src/lib/reminders/schedules';
import { isValidGamificationIcon } from './icons';
import type {
  BadgeActivityFilter,
  BadgeMetric,
  BadgeOperator,
  BadgeScope,
  GamificationBadgeDefinition,
  GamificationConfigData,
  GamificationPriority,
  GamificationTaskKey,
  PriorityDefaultsMap,
  PriorityRule,
  TaskOverride,
} from './types';

export const MIN_TASK_POINTS = 10;
export const MAX_TASK_POINTS = 100;
export const MAX_ON_TRACK_BONUS = 25;
export const MAX_PENALTY_PCT = 50;
export const MAX_BADGE_BONUS_POINTS = 100;
export const MAX_HANDOFF_BONUS = 25;
export const MAX_HANDOFF_PER_DAY = 20;

export const ALL_TASK_KEYS: readonly GamificationTaskKey[] = [
  'feed',
  'diaper',
  'sleep',
  'pump',
  'play',
  'bath',
  'mood',
  'food',
  'medicine',
  'vaccine',
  'measurement',
  'note',
  'milestone',
  'photo',
] as const;

export const ALLOWED_BADGE_SCOPES: readonly BadgeScope[] = [
  'winner',
  'qualifier',
  'team',
] as const;

export const ALLOWED_BADGE_OPERATORS: readonly BadgeOperator[] = [
  'highest',
  'gte',
  'lte',
] as const;

export const ALLOWED_BADGE_METRICS: readonly BadgeMetric[] = [
  'total_points',
  'log_count',
  'activity_type_count',
  'night_logs',
  'on_time_rate',
  'medicine_on_time_rate',
  'prompt_log_rate',
  'active_days',
  'handoff_count',
  'distinct_caretakers',
  'multi_caretaker_days',
] as const;

export const ALLOWED_ACTIVITY_FILTERS: readonly BadgeActivityFilter[] = [
  ...ALL_TASK_KEYS,
  'memory_logs',
] as const;

export const DEFAULT_PRIORITY_RULES: PriorityDefaultsMap = {
  '1': { basePoints: 15, onTrackBonus: 0, backfillPenaltyEnabled: false },
  '2': { basePoints: 25, onTrackBonus: 0, backfillPenaltyEnabled: true },
  '3': { basePoints: 40, onTrackBonus: 5, backfillPenaltyEnabled: true },
  '4': { basePoints: 60, onTrackBonus: 8, backfillPenaltyEnabled: true },
  '5': { basePoints: 90, onTrackBonus: 10, backfillPenaltyEnabled: true },
};

export interface ActivityDefaultMeta {
  label: string;
  priority: GamificationPriority;
  dailyCap: number | null;
  backfillPenaltyEnabled: boolean;
}

export const DEFAULT_ACTIVITY_META: Readonly<Record<GamificationTaskKey, ActivityDefaultMeta>> = {
  vaccine: { label: 'Vaccine', priority: 5, dailyCap: null, backfillPenaltyEnabled: true },
  feed: { label: 'Feed', priority: 4, dailyCap: 14, backfillPenaltyEnabled: true },
  medicine: { label: 'Medicine', priority: 4, dailyCap: null, backfillPenaltyEnabled: true },
  diaper: { label: 'Diaper', priority: 4, dailyCap: 14, backfillPenaltyEnabled: true },
  measurement: { label: 'Measurement', priority: 4, dailyCap: null, backfillPenaltyEnabled: true },
  sleep: { label: 'Sleep', priority: 3, dailyCap: 10, backfillPenaltyEnabled: true },
  pump: { label: 'Pump', priority: 3, dailyCap: 10, backfillPenaltyEnabled: true },
  food: { label: 'Solids / Food', priority: 3, dailyCap: 8, backfillPenaltyEnabled: true },
  play: { label: 'Play', priority: 2, dailyCap: 8, backfillPenaltyEnabled: true },
  bath: { label: 'Bath', priority: 2, dailyCap: 4, backfillPenaltyEnabled: true },
  mood: { label: 'Mood', priority: 2, dailyCap: 8, backfillPenaltyEnabled: true },
  note: { label: 'Note', priority: 1, dailyCap: 3, backfillPenaltyEnabled: false },
  milestone: { label: 'Milestone', priority: 1, dailyCap: null, backfillPenaltyEnabled: false },
  photo: { label: 'Photo', priority: 1, dailyCap: 5, backfillPenaltyEnabled: false },
};

export const DEFAULT_GAMIFICATION_CONFIG: GamificationConfigData = {
  enabled: false,
  weekStartsOn: 0, // Sunday
  timeZone: 'UTC',
  nightStartHour: 22,
  nightEndHour: 5,
  timelyWindowMinutes: 30,
  tier1LateMinutes: 120,
  tier1PenaltyPct: 15,
  tier2PenaltyPct: 25,
  handoffBonusPoints: 5,
  handoffMaxPerDay: 3,
  teamXpGoal: 2000,
  teamAccuracyGoal: 85,
  teamRewardNote: null,
  leaderRewardNote: null,
  weeklyDigestEnabled: true,
  priorityDefaults: DEFAULT_PRIORITY_RULES,
  taskOverrides: [],
  badgesSeeded: false,
};

export type BuiltInBadgeTemplate = Omit<GamificationBadgeDefinition, 'id'>;

/** Starter pack seeded once per family on first enable. Contains ZERO streaks. */
export const BUILT_IN_BADGES: readonly BuiltInBadgeTemplate[] = [
  {
    slug: 'night-watch',
    name: 'Night Watch',
    description: 'Most logs during the overnight shift (min 3).',
    icon: 'Moon',
    colorId: 'indigo',
    scope: 'winner',
    metric: 'night_logs',
    activityFilter: null,
    operator: 'highest',
    threshold: 3,
    minLogs: 3,
    bonusPoints: 25,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 10,
  },
  {
    slug: 'clockwork-care',
    name: 'Clockwork Care',
    description: 'Highest on-time reminder accuracy (min 10 reminder logs).',
    icon: 'Clock',
    colorId: 'teal',
    scope: 'winner',
    metric: 'on_time_rate',
    activityFilter: null,
    operator: 'highest',
    threshold: null,
    minLogs: 10,
    bonusPoints: 30,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 20,
  },
  {
    slug: 'medicine-guardian',
    name: 'Medicine Guardian',
    description: 'Every scheduled medicine and supplement logged on time all week.',
    icon: 'ShieldCheck',
    colorId: 'emerald',
    scope: 'team',
    metric: 'medicine_on_time_rate',
    activityFilter: null,
    operator: 'gte',
    threshold: 100,
    minLogs: 1,
    bonusPoints: 40,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 30,
  },
  {
    slug: 'quick-draw',
    name: 'Quick Draw',
    description: 'Highest rate of prompt, non-backfilled logs (min 8 eligible logs).',
    icon: 'Zap',
    colorId: 'amber',
    scope: 'winner',
    metric: 'prompt_log_rate',
    activityFilter: null,
    operator: 'highest',
    threshold: null,
    minLogs: 8,
    bonusPoints: 25,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 40,
  },
  {
    slug: 'steady-hand',
    name: 'Steady Hand',
    description: 'Logged care on at least 5 distinct days this week.',
    icon: 'CalendarCheck',
    colorId: 'sky',
    scope: 'qualifier',
    metric: 'active_days',
    activityFilter: null,
    operator: 'gte',
    threshold: 5,
    minLogs: 0,
    bonusPoints: 20,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 50,
  },
  {
    slug: 'tag-team',
    name: 'Tag Team',
    description: 'Two or more caregivers logged together on at least 5 days this week.',
    icon: 'Users',
    colorId: 'violet',
    scope: 'team',
    metric: 'multi_caretaker_days',
    activityFilter: null,
    operator: 'gte',
    threshold: 5,
    minLogs: 0,
    bonusPoints: 40,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 60,
  },
  {
    slug: 'steady-rhythm',
    name: 'Steady Rhythm',
    description: 'Household reached the weekly on-time accuracy target.',
    icon: 'Target',
    colorId: 'green',
    scope: 'team',
    metric: 'on_time_rate',
    activityFilter: null,
    operator: 'gte',
    threshold: 85,
    minLogs: 1,
    bonusPoints: 50,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 70,
  },
  {
    slug: 'storyteller',
    name: 'Storyteller',
    description: 'Captured the most notes, milestones, and photos (min 2).',
    icon: 'BookOpen',
    colorId: 'pink',
    scope: 'winner',
    metric: 'activity_type_count',
    activityFilter: 'memory_logs',
    operator: 'highest',
    threshold: 2,
    minLogs: 2,
    bonusPoints: 15,
    rewardNote: null,
    isBuiltIn: true,
    active: true,
    sortOrder: 80,
  },
];

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function isValidTaskKey(value: unknown): value is GamificationTaskKey {
  return typeof value === 'string' && (ALL_TASK_KEYS as readonly string[]).includes(value);
}

export function isValidActivityFilter(value: unknown): value is BadgeActivityFilter {
  return typeof value === 'string' && (ALLOWED_ACTIVITY_FILTERS as readonly string[]).includes(value);
}

export function parsePriorityDefaults(raw: string | null | undefined): PriorityDefaultsMap {
  const result: PriorityDefaultsMap = {
    '1': { ...DEFAULT_PRIORITY_RULES['1'] },
    '2': { ...DEFAULT_PRIORITY_RULES['2'] },
    '3': { ...DEFAULT_PRIORITY_RULES['3'] },
    '4': { ...DEFAULT_PRIORITY_RULES['4'] },
    '5': { ...DEFAULT_PRIORITY_RULES['5'] },
  };
  if (!raw) return result;
  try {
    const parsed = JSON.parse(raw) as Record<string, Partial<PriorityRule>>;
    for (const key of ['1', '2', '3', '4', '5'] as const) {
      const entry = parsed?.[key];
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.basePoints === 'number') {
        result[key].basePoints = clampInt(entry.basePoints, MIN_TASK_POINTS, MAX_TASK_POINTS);
      }
      if (typeof entry.onTrackBonus === 'number') {
        result[key].onTrackBonus = clampInt(entry.onTrackBonus, 0, MAX_ON_TRACK_BONUS);
      }
      if (typeof entry.backfillPenaltyEnabled === 'boolean') {
        result[key].backfillPenaltyEnabled = entry.backfillPenaltyEnabled;
      }
    }
  } catch {
    // Ignore corrupt JSON and fall back to defaults
  }
  return result;
}

export function parseTaskOverrides(raw: string | null | undefined): TaskOverride[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: TaskOverride[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const targetType = item.targetType;
      const targetKey = typeof item.targetKey === 'string' ? item.targetKey.trim() : '';
      if (!targetKey) continue;
      if (targetType !== 'activity' && targetType !== 'medicine' && targetType !== 'custom_activity') continue;
      const override: TaskOverride = { targetType, targetKey };
      if (typeof item.priority === 'number' && item.priority >= 1 && item.priority <= 5) {
        override.priority = Math.round(item.priority) as GamificationPriority;
      }
      if (typeof item.basePoints === 'number') {
        override.basePoints = clampInt(item.basePoints, MIN_TASK_POINTS, MAX_TASK_POINTS);
      }
      if (typeof item.onTrackBonus === 'number') {
        override.onTrackBonus = clampInt(item.onTrackBonus, 0, MAX_ON_TRACK_BONUS);
      }
      if (item.dailyCap === null) {
        override.dailyCap = null;
      } else if (typeof item.dailyCap === 'number') {
        override.dailyCap = clampInt(item.dailyCap, 1, 100);
      }
      if (typeof item.backfillPenaltyEnabled === 'boolean') {
        override.backfillPenaltyEnabled = item.backfillPenaltyEnabled;
      }
      out.push(override);
    }
    return out;
  } catch {
    return [];
  }
}

export interface RawConfigRow {
  enabled: boolean;
  weekStartsOn: number;
  timeZone: string;
  nightStartHour: number;
  nightEndHour: number;
  timelyWindowMinutes: number;
  tier1LateMinutes: number;
  tier1PenaltyPct: number;
  tier2PenaltyPct: number;
  handoffBonusPoints: number;
  handoffMaxPerDay: number;
  teamXpGoal: number;
  teamAccuracyGoal: number;
  teamRewardNote: string | null;
  leaderRewardNote: string | null;
  weeklyDigestEnabled: boolean;
  priorityDefaults: string | null;
  taskOverrides: string | null;
  badgesSeeded: boolean;
}

export function hydrateConfig(row?: Partial<RawConfigRow> | null): GamificationConfigData {
  if (!row) return { ...DEFAULT_GAMIFICATION_CONFIG };
  return {
    enabled: Boolean(row.enabled ?? DEFAULT_GAMIFICATION_CONFIG.enabled),
    weekStartsOn: clampInt(row.weekStartsOn ?? DEFAULT_GAMIFICATION_CONFIG.weekStartsOn, 0, 6),
    timeZone: resolveReminderTimeZone(row.timeZone ?? DEFAULT_GAMIFICATION_CONFIG.timeZone),
    nightStartHour: clampInt(row.nightStartHour ?? DEFAULT_GAMIFICATION_CONFIG.nightStartHour, 0, 23),
    nightEndHour: clampInt(row.nightEndHour ?? DEFAULT_GAMIFICATION_CONFIG.nightEndHour, 0, 23),
    timelyWindowMinutes: clampInt(row.timelyWindowMinutes ?? DEFAULT_GAMIFICATION_CONFIG.timelyWindowMinutes, 0, 240),
    tier1LateMinutes: clampInt(row.tier1LateMinutes ?? DEFAULT_GAMIFICATION_CONFIG.tier1LateMinutes, 15, 720),
    tier1PenaltyPct: clampInt(row.tier1PenaltyPct ?? DEFAULT_GAMIFICATION_CONFIG.tier1PenaltyPct, 0, MAX_PENALTY_PCT),
    tier2PenaltyPct: clampInt(row.tier2PenaltyPct ?? DEFAULT_GAMIFICATION_CONFIG.tier2PenaltyPct, 0, MAX_PENALTY_PCT),
    handoffBonusPoints: clampInt(row.handoffBonusPoints ?? DEFAULT_GAMIFICATION_CONFIG.handoffBonusPoints, 0, MAX_HANDOFF_BONUS),
    handoffMaxPerDay: clampInt(row.handoffMaxPerDay ?? DEFAULT_GAMIFICATION_CONFIG.handoffMaxPerDay, 0, MAX_HANDOFF_PER_DAY),
    teamXpGoal: clampInt(row.teamXpGoal ?? DEFAULT_GAMIFICATION_CONFIG.teamXpGoal, 100, 100000),
    teamAccuracyGoal: clampInt(row.teamAccuracyGoal ?? DEFAULT_GAMIFICATION_CONFIG.teamAccuracyGoal, 0, 100),
    teamRewardNote: typeof row.teamRewardNote === 'string' && row.teamRewardNote.trim() ? row.teamRewardNote.trim() : null,
    leaderRewardNote: typeof row.leaderRewardNote === 'string' && row.leaderRewardNote.trim() ? row.leaderRewardNote.trim() : null,
    weeklyDigestEnabled: row.weeklyDigestEnabled ?? DEFAULT_GAMIFICATION_CONFIG.weeklyDigestEnabled,
    priorityDefaults: parsePriorityDefaults(row.priorityDefaults),
    taskOverrides: parseTaskOverrides(row.taskOverrides),
    badgesSeeded: Boolean(row.badgesSeeded ?? false),
  };
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateConfigPatch(input: Record<string, unknown>): ValidationResult<Partial<GamificationConfigData>> {
  const patch: Partial<GamificationConfigData> = {};

  if ('enabled' in input) patch.enabled = Boolean(input.enabled);
  if ('weeklyDigestEnabled' in input) patch.weeklyDigestEnabled = Boolean(input.weeklyDigestEnabled);

  if ('weekStartsOn' in input) {
    const v = Number(input.weekStartsOn);
    if (!Number.isInteger(v) || v < 0 || v > 6) {
      return { ok: false, error: 'weekStartsOn must be an integer between 0 (Sunday) and 6 (Saturday).' };
    }
    patch.weekStartsOn = v;
  }

  if ('timeZone' in input && typeof input.timeZone === 'string') {
    patch.timeZone = resolveReminderTimeZone(input.timeZone.trim());
  }

  if ('nightStartHour' in input) {
    const v = Number(input.nightStartHour);
    if (!Number.isInteger(v) || v < 0 || v > 23) return { ok: false, error: 'nightStartHour must be 0–23.' };
    patch.nightStartHour = v;
  }

  if ('nightEndHour' in input) {
    const v = Number(input.nightEndHour);
    if (!Number.isInteger(v) || v < 0 || v > 23) return { ok: false, error: 'nightEndHour must be 0–23.' };
    patch.nightEndHour = v;
  }

  if ('timelyWindowMinutes' in input) {
    const v = Number(input.timelyWindowMinutes);
    if (!Number.isFinite(v) || v < 0 || v > 240) return { ok: false, error: 'timelyWindowMinutes must be 0–240.' };
    patch.timelyWindowMinutes = Math.round(v);
  }

  if ('tier1LateMinutes' in input) {
    const v = Number(input.tier1LateMinutes);
    if (!Number.isFinite(v) || v < 15 || v > 720) return { ok: false, error: 'tier1LateMinutes must be 15–720.' };
    patch.tier1LateMinutes = Math.round(v);
  }

  if ('tier1PenaltyPct' in input) {
    const v = Number(input.tier1PenaltyPct);
    if (!Number.isFinite(v) || v < 0 || v > MAX_PENALTY_PCT) return { ok: false, error: 'tier1PenaltyPct must be 0–50.' };
    patch.tier1PenaltyPct = Math.round(v);
  }

  if ('tier2PenaltyPct' in input) {
    const v = Number(input.tier2PenaltyPct);
    if (!Number.isFinite(v) || v < 0 || v > MAX_PENALTY_PCT) return { ok: false, error: 'tier2PenaltyPct must be 0–50.' };
    patch.tier2PenaltyPct = Math.round(v);
  }

  if ('handoffBonusPoints' in input) {
    const v = Number(input.handoffBonusPoints);
    if (!Number.isFinite(v) || v < 0 || v > MAX_HANDOFF_BONUS) return { ok: false, error: 'handoffBonusPoints must be 0–25.' };
    patch.handoffBonusPoints = Math.round(v);
  }

  if ('handoffMaxPerDay' in input) {
    const v = Number(input.handoffMaxPerDay);
    if (!Number.isFinite(v) || v < 0 || v > MAX_HANDOFF_PER_DAY) return { ok: false, error: 'handoffMaxPerDay must be 0–20.' };
    patch.handoffMaxPerDay = Math.round(v);
  }

  if ('teamXpGoal' in input) {
    const v = Number(input.teamXpGoal);
    if (!Number.isFinite(v) || v < 100 || v > 100000) return { ok: false, error: 'teamXpGoal must be 100–100000.' };
    patch.teamXpGoal = Math.round(v);
  }

  if ('teamAccuracyGoal' in input) {
    const v = Number(input.teamAccuracyGoal);
    if (!Number.isFinite(v) || v < 0 || v > 100) return { ok: false, error: 'teamAccuracyGoal must be 0–100.' };
    patch.teamAccuracyGoal = Math.round(v);
  }

  if ('teamRewardNote' in input) {
    patch.teamRewardNote =
      typeof input.teamRewardNote === 'string' && input.teamRewardNote.trim()
        ? input.teamRewardNote.trim().slice(0, 140)
        : null;
  }

  if ('leaderRewardNote' in input) {
    patch.leaderRewardNote =
      typeof input.leaderRewardNote === 'string' && input.leaderRewardNote.trim()
        ? input.leaderRewardNote.trim().slice(0, 140)
        : null;
  }

  if ('priorityDefaults' in input && input.priorityDefaults && typeof input.priorityDefaults === 'object') {
    const rawMap = input.priorityDefaults as Record<string, Partial<PriorityRule>>;
    const validated: PriorityDefaultsMap = {
      '1': { ...DEFAULT_PRIORITY_RULES['1'] },
      '2': { ...DEFAULT_PRIORITY_RULES['2'] },
      '3': { ...DEFAULT_PRIORITY_RULES['3'] },
      '4': { ...DEFAULT_PRIORITY_RULES['4'] },
      '5': { ...DEFAULT_PRIORITY_RULES['5'] },
    };
    for (const key of ['1', '2', '3', '4', '5'] as const) {
      const entry = rawMap[key];
      if (!entry) continue;
      if (entry.basePoints !== undefined) {
        const bp = Number(entry.basePoints);
        if (!Number.isInteger(bp) || bp < MIN_TASK_POINTS || bp > MAX_TASK_POINTS) {
          return { ok: false, error: `Priority P${key} basePoints must be an integer between 10 and 100.` };
        }
        validated[key].basePoints = bp;
      }
      if (entry.onTrackBonus !== undefined) {
        const ot = Number(entry.onTrackBonus);
        if (!Number.isInteger(ot) || ot < 0 || ot > MAX_ON_TRACK_BONUS) {
          return { ok: false, error: `Priority P${key} onTrackBonus must be between 0 and 25.` };
        }
        validated[key].onTrackBonus = ot;
      }
      if (entry.backfillPenaltyEnabled !== undefined) {
        validated[key].backfillPenaltyEnabled = Boolean(entry.backfillPenaltyEnabled);
      }
    }
    patch.priorityDefaults = validated;
  }

  if ('taskOverrides' in input && Array.isArray(input.taskOverrides)) {
    const validated: TaskOverride[] = [];
    for (const rawItem of input.taskOverrides) {
      if (!rawItem || typeof rawItem !== 'object') {
        return { ok: false, error: 'Each task override must be an object.' };
      }
      const item = rawItem as Record<string, unknown>;
      const targetType = item.targetType;
      const targetKey = typeof item.targetKey === 'string' ? item.targetKey.trim() : '';
      if (!targetKey) return { ok: false, error: 'Task override targetKey is required.' };
      if (targetType !== 'activity' && targetType !== 'medicine' && targetType !== 'custom_activity') {
        return { ok: false, error: 'Task override targetType must be activity, medicine, or custom_activity.' };
      }
      const next: TaskOverride = { targetType, targetKey };
      if (item.priority !== undefined) {
        const p = Number(item.priority);
        if (!Number.isInteger(p) || p < 1 || p > 5) return { ok: false, error: 'Override priority must be 1–5.' };
        next.priority = p as GamificationPriority;
      }
      if (item.basePoints !== undefined) {
        const bp = Number(item.basePoints);
        if (!Number.isInteger(bp) || bp < MIN_TASK_POINTS || bp > MAX_TASK_POINTS) {
          return { ok: false, error: `Override basePoints for ${targetKey} must be an integer between 10 and 100.` };
        }
        next.basePoints = bp;
      }
      if (item.onTrackBonus !== undefined) {
        const ot = Number(item.onTrackBonus);
        if (!Number.isInteger(ot) || ot < 0 || ot > MAX_ON_TRACK_BONUS) {
          return { ok: false, error: `Override onTrackBonus for ${targetKey} must be 0–25.` };
        }
        next.onTrackBonus = ot;
      }
      if (item.dailyCap !== undefined) {
        if (item.dailyCap === null || item.dailyCap === '') {
          next.dailyCap = null;
        } else {
          const cap = Number(item.dailyCap);
          if (!Number.isInteger(cap) || cap < 1 || cap > 100) {
            return { ok: false, error: `Override dailyCap for ${targetKey} must be null or 1–100.` };
          }
          next.dailyCap = cap;
        }
      }
      if (item.backfillPenaltyEnabled !== undefined) {
        next.backfillPenaltyEnabled = Boolean(item.backfillPenaltyEnabled);
      }
      validated.push(next);
    }
    patch.taskOverrides = validated;
  }

  return { ok: true, value: patch };
}

export interface BadgeInputData {
  name: string;
  description: string | null;
  icon: string;
  colorId: string;
  scope: BadgeScope;
  metric: BadgeMetric;
  activityFilter: BadgeActivityFilter | null;
  operator: BadgeOperator;
  threshold: number | null;
  minLogs: number;
  bonusPoints: number;
  rewardNote: string | null;
  active: boolean;
  sortOrder: number;
}

export function validateBadgeInput(
  input: Record<string, unknown>,
  isPartial = false,
): ValidationResult<Partial<BadgeInputData>> {
  const out: Partial<BadgeInputData> = {};

  if (!isPartial || 'name' in input) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 60) {
      return { ok: false, error: 'Badge name is required (max 60 characters).' };
    }
    out.name = name;
  }

  if ('description' in input) {
    out.description =
      typeof input.description === 'string' && input.description.trim()
        ? input.description.trim().slice(0, 200)
        : null;
  }

  if (!isPartial || 'icon' in input) {
    const icon = typeof input.icon === 'string' ? input.icon.trim() : 'Award';
    if (!isValidGamificationIcon(icon)) {
      return { ok: false, error: 'Icon must be one of the allowlisted badge icons.' };
    }
    out.icon = icon;
  }

  if (!isPartial || 'colorId' in input) {
    const colorId = typeof input.colorId === 'string' ? input.colorId.trim() : 'teal';
    if (!isValidBadgeColorId(colorId)) {
      return { ok: false, error: 'Invalid badge color id.' };
    }
    out.colorId = colorId;
  }

  if (!isPartial || 'scope' in input) {
    const scope = input.scope;
    if (typeof scope !== 'string' || !(ALLOWED_BADGE_SCOPES as readonly string[]).includes(scope)) {
      return { ok: false, error: 'Badge scope must be winner, qualifier, or team.' };
    }
    out.scope = scope as BadgeScope;
  }

  if (!isPartial || 'metric' in input) {
    const metric = input.metric;
    if (typeof metric !== 'string' || !(ALLOWED_BADGE_METRICS as readonly string[]).includes(metric)) {
      return { ok: false, error: 'Unsupported badge metric.' };
    }
    out.metric = metric as BadgeMetric;
  }

  if ('activityFilter' in input) {
    if (input.activityFilter === null || input.activityFilter === '') {
      out.activityFilter = null;
    } else if (isValidActivityFilter(input.activityFilter)) {
      out.activityFilter = input.activityFilter;
    } else {
      return { ok: false, error: 'Invalid activity filter.' };
    }
  }

  const effectiveMetric = out.metric;
  if (effectiveMetric === 'activity_type_count' && !isPartial && !out.activityFilter) {
    return { ok: false, error: 'activityFilter is required when metric is activity_type_count.' };
  }

  if (!isPartial || 'operator' in input) {
    const op = typeof input.operator === 'string' ? input.operator : 'highest';
    if (!(ALLOWED_BADGE_OPERATORS as readonly string[]).includes(op)) {
      return { ok: false, error: 'Operator must be highest, gte, or lte.' };
    }
    out.operator = op as BadgeOperator;
  }

  if ('threshold' in input) {
    if (input.threshold === null || input.threshold === '') {
      out.threshold = null;
    } else {
      const th = Number(input.threshold);
      if (!Number.isFinite(th) || th < 0 || th > 100000) {
        return { ok: false, error: 'Threshold must be a number between 0 and 100000.' };
      }
      out.threshold = th;
    }
  }

  if (!isPartial && out.operator && out.operator !== 'highest' && out.threshold === null) {
    return { ok: false, error: 'Threshold is required for gte/lte badge rules.' };
  }

  if ('minLogs' in input) {
    const ml = Number(input.minLogs ?? 0);
    if (!Number.isInteger(ml) || ml < 0 || ml > 1000) {
      return { ok: false, error: 'minLogs must be an integer between 0 and 1000.' };
    }
    out.minLogs = ml;
  } else if (!isPartial) {
    out.minLogs = 0;
  }

  if ('bonusPoints' in input) {
    const bp = Number(input.bonusPoints ?? 0);
    if (!Number.isInteger(bp) || bp < 0 || bp > MAX_BADGE_BONUS_POINTS) {
      return { ok: false, error: 'bonusPoints must be an integer between 0 and 100.' };
    }
    out.bonusPoints = bp;
  } else if (!isPartial) {
    out.bonusPoints = 0;
  }

  if ('rewardNote' in input) {
    out.rewardNote =
      typeof input.rewardNote === 'string' && input.rewardNote.trim()
        ? input.rewardNote.trim().slice(0, 140)
        : null;
  }

  if ('active' in input) out.active = Boolean(input.active);
  if ('sortOrder' in input) {
    const so = Number(input.sortOrder ?? 0);
    out.sortOrder = clampInt(so, 0, 9999);
  }

  return { ok: true, value: out };
}
