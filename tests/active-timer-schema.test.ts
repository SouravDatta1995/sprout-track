import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8');
const migrationPath = join(
  root,
  'prisma/migrations/20261226000000_add_active_timer_and_goals/migration.sql'
);

describe('ActiveTimer schema and migration', () => {
  it('defines ActiveTimerKind enum and TIMER_GOAL_REACHED notification event', () => {
    expect(schema).toContain('enum ActiveTimerKind');
    for (const kind of ['PUMP', 'BATH', 'BOTTLE', 'PLAY', 'WAKE_WINDOW', 'CUSTOM']) {
      expect(schema).toContain(kind);
    }
    expect(schema).toContain('TIMER_GOAL_REACHED');
  });

  it('defines ActiveTimer with Pump side-switching, goalVersion, and app-level singleton index (no unique babyId+kind)', () => {
    const start = schema.indexOf('model ActiveTimer {');
    expect(start).toBeGreaterThan(-1);
    const block = schema.slice(start, schema.indexOf('\n}', start));
    expect(block).toContain('activeSide');
    expect(block).toContain('leftDuration');
    expect(block).toContain('rightDuration');
    expect(block).toContain('goalSeconds');
    expect(block).toContain('goalVersion');
    expect(block).toContain('targetEndAt');
    expect(block).toContain('@@index([babyId, kind])');
    expect(block).not.toContain('@@unique([babyId, kind])');
    expect(block).not.toContain('notifiedAt');
  });

  it('adds nullable BathLog.duration and Baby.wakeWindowMinutes', () => {
    const bathBlock = schema.slice(
      schema.indexOf('model BathLog {'),
      schema.indexOf('\n}', schema.indexOf('model BathLog {'))
    );
    const babyBlock = schema.slice(
      schema.indexOf('model Baby {'),
      schema.indexOf('\n}', schema.indexOf('model Baby {'))
    );
    expect(bathBlock).toContain('duration');
    expect(babyBlock).toContain('wakeWindowMinutes');
  });

  it('ships matching SQLite migration SQL', () => {
    expect(existsSync(migrationPath)).toBe(true);
    const sql = readFileSync(migrationPath, 'utf8');
    expect(sql).toContain('CREATE TABLE "ActiveTimer"');
    expect(sql).toContain('ALTER TABLE "BathLog" ADD COLUMN "duration" INTEGER');
    expect(sql).toContain('ALTER TABLE "Baby" ADD COLUMN "wakeWindowMinutes" INTEGER');
  });

  it('adds nullable chimeIntervalSeconds and chimeSound to ActiveTimer and CustomActivity', () => {
    const timerBlock = schema.slice(
      schema.indexOf('model ActiveTimer {'),
      schema.indexOf('\n}', schema.indexOf('model ActiveTimer {'))
    );
    const customBlock = schema.slice(
      schema.indexOf('model CustomActivity {'),
      schema.indexOf('\n}', schema.indexOf('model CustomActivity {'))
    );
    expect(timerBlock).toContain('chimeIntervalSeconds');
    expect(timerBlock).toContain('chimeSound');
    expect(customBlock).toContain('chimeIntervalSeconds');
    expect(customBlock).toContain('chimeSound');

    const chimeMigrationPath = join(
      root,
      'prisma/migrations/20261229000000_add_timer_chime_settings/migration.sql'
    );
    expect(existsSync(chimeMigrationPath)).toBe(true);
    const sql = readFileSync(chimeMigrationPath, 'utf8');
    expect(sql).toContain('ALTER TABLE "ActiveTimer" ADD COLUMN "chimeIntervalSeconds" INTEGER');
    expect(sql).toContain('ALTER TABLE "ActiveTimer" ADD COLUMN "chimeSound" TEXT');
    expect(sql).toContain('ALTER TABLE "CustomActivity" ADD COLUMN "chimeIntervalSeconds" INTEGER');
    expect(sql).toContain('ALTER TABLE "CustomActivity" ADD COLUMN "chimeSound" TEXT');
  });
});

import { patchTimerSchema, startTimerSchema } from '@/src/lib/timers/validation';

describe('timer chime Zod validation', () => {
  it('accepts valid chimeIntervalSeconds and chimeSound on startTimerSchema and patchTimerSchema', () => {
    expect(
      startTimerSchema.safeParse({
        babyId: 'baby-1',
        kind: 'CUSTOM',
        chimeIntervalSeconds: 60,
        chimeSound: 'bell',
      }).success
    ).toBe(true);
    expect(
      startTimerSchema.safeParse({
        babyId: 'baby-1',
        kind: 'CUSTOM',
        chimeIntervalSeconds: null,
        chimeSound: 'none',
      }).success
    ).toBe(true);
    expect(
      patchTimerSchema.safeParse({
        action: 'edit',
        chimeIntervalSeconds: 120,
        chimeSound: 'doubleChime',
      }).success
    ).toBe(true);
  });

  it('rejects out-of-range chimeIntervalSeconds and unknown chimeSound', () => {
    expect(
      startTimerSchema.safeParse({
        babyId: 'baby-1',
        kind: 'CUSTOM',
        chimeIntervalSeconds: 5,
      }).success
    ).toBe(false);
    expect(
      startTimerSchema.safeParse({
        babyId: 'baby-1',
        kind: 'CUSTOM',
        chimeIntervalSeconds: 3601,
      }).success
    ).toBe(false);
    expect(
      patchTimerSchema.safeParse({
        action: 'edit',
        chimeSound: 'siren',
      }).success
    ).toBe(false);
  });
});

