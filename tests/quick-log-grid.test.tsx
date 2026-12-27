import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

describe('Today screen Quick Log grid and RemindersStrip styling', () => {
  const tileGroup = readFileSync(
    join(root, 'src/components/ActivityTileGroup/index.tsx'),
    'utf8'
  );
  const tileGroupCss = readFileSync(
    join(root, 'src/components/ActivityTileGroup/activity-tile-group.css'),
    'utf8'
  );
  const remindersCss = readFileSync(
    join(root, 'src/components/RemindersStrip/reminders-strip.css'),
    'utf8'
  );

  it('uses a responsive 4-column CSS grid and supports optional activeKinds / onQuickStartTimer props', () => {
    expect(tileGroup).toContain('grid-cols-4');
    expect(tileGroup).toContain('activeKinds');
    expect(tileGroup).toContain('onQuickStartTimer');
    expect(tileGroup).toContain('TIMER_CAPABLE_ACTIVITIES');
  });

  it('removes diagonal teal clip-path banner and !important dark-mode overrides from activity-tile-group.css', () => {
    expect(tileGroupCss).not.toContain('clip-path: polygon');
    expect(tileGroupCss).not.toContain('!important');
  });

  it('uses Calm Sage tokens in reminders-strip.css without !important overrides', () => {
    expect(remindersCss).toContain('--st-surface');
    expect(remindersCss).toContain('--st-border');
    expect(remindersCss).not.toContain('!important');
  });
});
