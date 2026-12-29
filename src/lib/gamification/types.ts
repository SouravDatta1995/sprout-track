export type GamificationPriority = 1 | 2 | 3 | 4 | 5;

export type GamificationTaskKey =
  | 'feed'
  | 'diaper'
  | 'sleep'
  | 'pump'
  | 'play'
  | 'bath'
  | 'mood'
  | 'food'
  | 'medicine'
  | 'vaccine'
  | 'measurement'
  | 'note'
  | 'milestone'
  | 'photo';

export type BadgeScope = 'winner' | 'qualifier' | 'team';

export type BadgeOperator = 'highest' | 'gte' | 'lte';

export type BadgeMetric =
  | 'total_points'
  | 'log_count'
  | 'activity_type_count'
  | 'night_logs'
  | 'on_time_rate'
  | 'medicine_on_time_rate'
  | 'prompt_log_rate'
  | 'active_days'
  | 'handoff_count'
  | 'distinct_caretakers'
  | 'multi_caretaker_days';

export type BadgeActivityFilter = GamificationTaskKey | 'memory_logs';

export type LogScoreStatus =
  | 'prompt'
  | 'backfill_light'
  | 'backfill_late'
  | 'capped'
  | 'excluded';

export interface PriorityRule {
  basePoints: number; // Integer 10..100
  onTrackBonus: number; // Integer 0..25
  backfillPenaltyEnabled: boolean;
}

export type PriorityDefaultsMap = Record<'1' | '2' | '3' | '4' | '5', PriorityRule>;

export interface TaskOverride {
  targetType: 'activity' | 'medicine' | 'custom_activity';
  targetKey: string; // taskKey, medicine.id, or CustomActivity.name (case-insensitive match)
  priority?: GamificationPriority;
  basePoints?: number; // Integer 10..100
  onTrackBonus?: number; // Integer 0..25
  dailyCap?: number | null; // null = unlimited
  backfillPenaltyEnabled?: boolean;
}

export interface GamificationConfigData {
  enabled: boolean;
  weekStartsOn: number; // 0 = Sunday .. 6 = Saturday
  timeZone: string;
  nightStartHour: number; // 0..23
  nightEndHour: number; // 0..23
  timelyWindowMinutes: number;
  tier1LateMinutes: number;
  tier1PenaltyPct: number; // 0..50
  tier2PenaltyPct: number; // 0..50
  handoffBonusPoints: number; // 0..25
  handoffMaxPerDay: number; // 0..20
  teamXpGoal: number;
  teamAccuracyGoal: number; // 0..100
  teamRewardNote: string | null;
  leaderRewardNote: string | null;
  weeklyDigestEnabled: boolean;
  priorityDefaults: PriorityDefaultsMap;
  taskOverrides: TaskOverride[];
  badgesSeeded: boolean;
}

export interface GamificationBadgeDefinition {
  id: string;
  slug: string | null;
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
  bonusPoints: number; // 0..100
  rewardNote: string | null;
  isBuiltIn: boolean;
  active: boolean;
  sortOrder: number;
}

export interface GamificationCaretakerInfo {
  id: string;
  name: string;
  loginId: string;
  badgeColor: string | null;
  type: string | null;
}

export interface GamificationBabyInfo {
  id: string;
  firstName: string;
  feedWarningTime: string | null;
  diaperWarningTime: string | null;
  pumpWarningTime: string | null;
  feedTimerTypes: string | null;
}

export interface GamificationMedicineInfo {
  id: string;
  name: string;
  babyId: string | null;
  alertPriority: number | null;
  doseMinTime: string | null;
  dosesPerDay: number | null;
  scheduleTimes: string | null;
  courseEndDate: Date | string | null;
  active: boolean;
  isSupplement: boolean;
  recentDoseLogs: Array<{
    id: string;
    time: Date | string;
    scheduledFor: string | null;
    caretakerId: string | null;
  }>;
  skippedSlotKeys: string[];
}

export interface RawGamificationEvent {
  id: string;
  sourceTable: string;
  taskKey: GamificationTaskKey;
  babyId: string;
  caretakerId: string | null;
  eventTime: Date;
  createdAt: Date;
  medicineId?: string | null;
  medicineAlertPriority?: number | null;
  customActivityName?: string | null;
  sessionId?: string | null;
  isAutoFromPump?: boolean;
  linkedFeedLogId?: string | null;
  isExternallyImported?: boolean;
  isOpenSleep?: boolean;
  /** Used when evaluating feed reminder baseline (e.g. solids food). */
  countsForFeedReminder?: boolean;
}

export interface ScoredEvent {
  id: string;
  sourceTable: string;
  taskKey: GamificationTaskKey;
  babyId: string;
  caretakerId: string | null;
  isSystemOrUnassigned: boolean;
  eventTime: string;
  createdAt: string;
  dateKey: string;
  isPausedDay: boolean;
  isNight: boolean;
  priority: GamificationPriority;
  basePoints: number;
  penaltyPct: number;
  onTrackEligible: boolean;
  onTrackBonus: number;
  handoffBonus: number;
  totalPoints: number;
  status: LogScoreStatus;
  dailyCapped: boolean;
  isReminderEvent: boolean;
  reminderOnTime: boolean | null;
  lagMinutes: number;
  customActivityName: string | null;
  medicineId: string | null;
}

export interface CaretakerStanding {
  caretakerId: string;
  name: string;
  badgeColor: string | null;
  type: string | null;
  rank: number;
  isCoLeader: boolean;
  weeklyXp: number; // Points from scored logs (including handoff + on-track)
  projectedBadgeBonus: number;
  totalWithBadges: number;
  logCount: number;
  dayLogs: number;
  nightLogs: number;
  activeDays: number;
  onTimeCount: number;
  reminderTotal: number;
  onTimeRate: number | null;
  promptCount: number;
  promptEligibleCount: number;
  promptRate: number | null;
  handoffCount: number;
  memoryLogs: number;
  medicineOnTimeCount: number;
  medicineReminderTotal: number;
  medicineOnTimeRate: number | null;
  activityCounts: Partial<Record<GamificationTaskKey, number>>;
}

export interface TeamStats {
  totalTeamXp: number; // Includes system/unassigned logs + team bonus preview
  baseTeamXp: number;
  effectiveTeamXpGoal: number;
  rawTeamXpGoal: number;
  xpProgressPct: number;
  onTimeCount: number;
  totalDueEvents: number;
  missedMedicineSlots: number;
  pendingOverdueCount: number;
  teamOnTimeRate: number | null;
  teamAccuracyGoal: number;
  medicineOnTimeCount: number;
  medicineTotalDue: number;
  medicineOnTimeRate: number | null;
  dayLogs: number;
  nightLogs: number;
  totalLogs: number;
  distinctCaretakers: number;
  multiCaretakerDays: number;
  activeDaysInWeek: number;
  pausedDaysCount: number;
  trophyUnlocked: boolean;
  status: 'in_progress' | 'completed' | 'paused';
  teamRewardNote: string | null;
  leaderRewardNote: string | null;
}

export interface BadgeEvaluationResult {
  badgeId: string;
  slug: string | null;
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
  isBuiltIn: boolean;
  active: boolean;
  earned: boolean;
  winnerCaretakerIds: string[];
  winnerNames: string[];
  currentValue: number | null;
  targetValue: number | null;
  progressPct: number;
}

export interface PriorityTableEntry {
  taskKey: GamificationTaskKey;
  label: string;
  priority: GamificationPriority;
  basePoints: number;
  onTrackBonus: number;
  backfillPenaltyEnabled: boolean;
  dailyCap: number | null;
}

export interface PausedDayInfo {
  dateKey: string;
  reason: string | null;
}

export interface WeeklyGamificationSummary {
  enabled: boolean;
  weekStartKey: string;
  weekEndKey: string;
  timeZone: string;
  weekStartsOn: number;
  isCurrentWeek: boolean;
  isClosedWeek: boolean;
  isLockedSnapshot: boolean;
  activeBabyCount: number;
  todayDateKey: string;
  isTodayPaused: boolean;
  pausedDays: PausedDayInfo[];
  leaderCaretakerIds: string[];
  teamStats: TeamStats;
  leaderboard: CaretakerStanding[];
  badges: BadgeEvaluationResult[];
  priorityTable: PriorityTableEntry[];
  config: {
    timelyWindowMinutes: number;
    tier1LateMinutes: number;
    tier1PenaltyPct: number;
    tier2PenaltyPct: number;
    nightStartHour: number;
    nightEndHour: number;
    handoffBonusPoints: number;
    handoffMaxPerDay: number;
    teamXpGoal: number;
    teamAccuracyGoal: number;
    teamRewardNote: string | null;
    leaderRewardNote: string | null;
  };
  previousWeekAward?: {
    weekStartKey: string;
    weekEndKey: string;
    trophyUnlocked: boolean;
    teamOnTimeRate: number | null;
    leaderNames: string[];
    badgesCount: number;
  } | null;
}

export interface LastScoreResult {
  id: string;
  taskKey: GamificationTaskKey;
  points: number;
  basePoints: number;
  penaltyPct: number;
  onTrackBonus: number;
  handoffBonus: number;
  status: LogScoreStatus;
  dailyCapped: boolean;
  reminderOnTime: boolean | null;
}

export interface HallOfFameResponse {
  weeks: WeeklyGamificationSummary[];
  allTime: Array<{
    caretakerId: string;
    name: string;
    badgeColor: string | null;
    totalXp: number;
    weeksWon: number;
    badgesWon: number;
    totalLogs: number;
  }>;
}

export interface EntryScoreItem {
  points: number;
  basePoints: number;
  penaltyPct: number;
  onTrackBonus: number;
  handoffBonus: number;
  status: LogScoreStatus;
  dailyCapped: boolean;
  reminderOnTime: boolean | null;
}

export interface EntryScoresResponse {
  enabled: boolean;
  caretakerId: string | null;
  scores: Record<string, EntryScoreItem>;
}
