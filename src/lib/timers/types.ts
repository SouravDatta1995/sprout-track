import type { PlayType } from '@prisma/client';
import type { ActiveTimerKindValue, ChimeSound } from '@/app/api/types';

export type { ChimeSound };
export type PumpSide = 'LEFT' | 'RIGHT' | 'BOTH';

export interface TimerTimingFields {
  isPaused: boolean;
  duration: number;
  currentStartTime: Date | null;
  goalSeconds: number | null;
}

export interface TimerState extends TimerTimingFields {
  id: string;
  kind: ActiveTimerKindValue;
  label: string | null;
  playType: PlayType | null;
  activeSide: string | null;
  leftDuration: number;
  rightDuration: number;
  subCategory: string | null;
  notes: string | null;
  sessionStartTime: Date;
  goalVersion: number;
  targetEndAt: Date | null;
  chimeIntervalSeconds: number | null;
  chimeSound: ChimeSound | null;
}

export interface StartActiveTimerInput {
  babyId: string;
  kind: ActiveTimerKindValue;
  label?: string | null;
  playType?: PlayType | null;
  activeSide?: PumpSide | null;
  subCategory?: string | null;
  notes?: string | null;
  sessionStartTime?: string | null;
  goalSeconds?: number | null;
  chimeIntervalSeconds?: number | null;
  chimeSound?: ChimeSound | null;
}

export interface TimerEditPatch {
  label?: string | null;
  notes?: string | null;
  subCategory?: string | null;
  playType?: PlayType | null;
  sessionStartTime?: Date | string;
  duration?: number;
  leftDuration?: number;
  rightDuration?: number;
  goalSeconds?: number | null;
  chimeIntervalSeconds?: number | null;
  chimeSound?: ChimeSound | null;
}
