export interface AgeGuidanceBracket {
  id: string;
  label: string;
  minDays: number;
  maxDays: number | null;
  wakeWindowMinMinutes: number;
  wakeWindowMaxMinutes: number;
  wakeWindowDefaultMinutes: number;
  typicalNapsPerDay: string;
  typicalDailySleepHours: string;
  typicalFeedIntervalMinutes: number;
  typicalDiaperIntervalMinutes: number;
  solidsNote: string;
  milestones: readonly string[];
}
