import { z } from 'zod';

export const activeTimerKindSchema = z.enum([
  'PUMP',
  'BATH',
  'BOTTLE',
  'PLAY',
  'WAKE_WINDOW',
  'CUSTOM',
]);

export const pumpSideSchema = z.enum(['LEFT', 'RIGHT', 'BOTH']);

export const playTypeSchema = z.enum([
  'TUMMY_TIME',
  'INDOOR_PLAY',
  'OUTDOOR_PLAY',
  'WALK',
  'CUSTOM',
]);

export const chimeSoundSchema = z.enum([
  'chime',
  'bell',
  'softBeep',
  'doubleChime',
  'none',
]);

export const chimeIntervalSecondsSchema = z.number().int().min(10).max(3600);

export const startTimerSchema = z.object({
  babyId: z.string().min(1),
  kind: activeTimerKindSchema,
  label: z.string().max(120).nullable().optional(),
  playType: playTypeSchema.nullable().optional(),
  activeSide: pumpSideSchema.nullable().optional(),
  subCategory: z.string().max(80).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  sessionStartTime: z.string().datetime({ offset: true }).or(z.string().min(1)).nullable().optional(),
  goalSeconds: z.number().int().positive().max(86400).nullable().optional(),
  chimeIntervalSeconds: chimeIntervalSecondsSchema.nullable().optional(),
  chimeSound: chimeSoundSchema.nullable().optional(),
});

export const patchTimerSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('cancel') }),
  z.object({ action: z.literal('switchSide'), side: pumpSideSchema }),
  z.object({
    action: z.literal('edit'),
    label: z.string().max(120).nullable().optional(),
    notes: z.string().max(500).nullable().optional(),
    subCategory: z.string().max(80).nullable().optional(),
    playType: playTypeSchema.nullable().optional(),
    sessionStartTime: z.string().min(1).optional(),
    duration: z.number().int().min(0).max(86400 * 7).optional(),
    leftDuration: z.number().int().min(0).max(86400 * 7).optional(),
    rightDuration: z.number().int().min(0).max(86400 * 7).optional(),
    goalSeconds: z.number().int().positive().max(86400).nullable().optional(),
    chimeIntervalSeconds: chimeIntervalSecondsSchema.nullable().optional(),
    chimeSound: chimeSoundSchema.nullable().optional(),
  }),
]);
