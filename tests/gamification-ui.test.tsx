import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RemindersStripContent } from '../src/components/RemindersStrip';
import {
  ScoreFeedbackPill,
  formatScoreFeedback,
} from '../src/components/Gamification/ScoreFeedbackPill';
import { EntryPointBadge } from '../src/components/Gamification/EntryPointBadge';
import type { ReminderItem } from '../src/lib/reminders/status';

vi.mock('../src/context/localization', () => ({
  useLocalization: () => ({
    t: (key: string) => key,
    language: 'en',
  }),
}));

const OVERDUE_FEED: ReminderItem = {
  key: 'feed',
  kind: 'feed',
  label: 'Feed',
  lastTime: new Date('2026-12-29T10:00:00.000Z').toISOString(),
  targetMinutes: 180,
  elapsedMinutes: 250,
  remainingMinutes: -70,
  progress: 1.38,
  state: 'overdue',
  snoozedUntil: null,
  openUrl: '/demo/log-entry?open=feed',
};

describe('gamification UI components', () => {
  it('renders only the Log button (no Done button) and Overdue Drift Guard banner inside RemindersStripContent', () => {
    const html = renderToStaticMarkup(
      <RemindersStripContent
        babyId="baby-1"
        items={[OVERDUE_FEED]}
        showNonUrgent={false}
        onToggleNonUrgent={() => {}}
        onLogReminder={() => {}}
        onQuickPrefill={() => {}}
        nowMs={new Date('2026-12-29T14:10:00.000Z').getTime()}
      />,
    );
    expect(html).toContain('>Log<');
    expect(html).not.toContain('>Done<');
    expect(html).toContain('Already did Feed? Log when it happened so reminders stay accurate.');
    expect(html).toContain('15m ago');
    expect(html).toContain('2h ago');
    expect(html.toLowerCase()).not.toContain('pts');
    expect(html.toLowerCase()).not.toContain('streak');
  });

  it('formats prompt, backfill penalty, handoff, and daily-cap score pills cleanly', () => {
    const t = (k: string) => k;
    expect(
      formatScoreFeedback(
        {
          id: '1',
          taskKey: 'feed',
          points: 68,
          basePoints: 60,
          penaltyPct: 0,
          onTrackBonus: 8,
          handoffBonus: 0,
          status: 'prompt',
          dailyCapped: false,
          reminderOnTime: true,
        },
        t,
      ),
    ).toBe('+68 pts · On time');

    expect(
      formatScoreFeedback(
        {
          id: '2',
          taskKey: 'feed',
          points: 56,
          basePoints: 60,
          penaltyPct: 15,
          onTrackBonus: 0,
          handoffBonus: 5,
          status: 'backfill_light',
          dailyCapped: false,
          reminderOnTime: false,
        },
        t,
      ),
    ).toBe('+56 pts · Backfill (-15%) · Smooth handoff');

    const html = renderToStaticMarkup(
      <ScoreFeedbackPill
        score={{
          id: '3',
          taskKey: 'medicine',
          points: 90,
          basePoints: 90,
          penaltyPct: 0,
          onTrackBonus: 0,
          handoffBonus: 0,
          status: 'prompt',
          dailyCapped: false,
          reminderOnTime: null,
        }}
        variant="nursery"
      />,
    );
    expect(html).toContain('+90 pts');
    expect(html).toContain('nursery-med-status');
  });

  it('renders EntryPointBadge as +points with tooltip breakdown, Cap when daily-capped, and nothing when missing', () => {
    const plusHtml = renderToStaticMarkup(
      <EntryPointBadge
        score={{
          points: 30,
          basePoints: 40,
          penaltyPct: 25,
          onTrackBonus: 0,
          handoffBonus: 0,
          status: 'backfill_late',
          dailyCapped: false,
          reminderOnTime: false,
        }}
      />,
    );
    expect(plusHtml).toContain('+30');
    expect(plusHtml).toContain('Backfill (-25%)');

    const capHtml = renderToStaticMarkup(
      <EntryPointBadge
        score={{
          points: 0,
          basePoints: 15,
          penaltyPct: 0,
          onTrackBonus: 0,
          handoffBonus: 0,
          status: 'capped',
          dailyCapped: true,
          reminderOnTime: null,
        }}
      />,
    );
    expect(capHtml).toContain('Cap');

    const emptyHtml = renderToStaticMarkup(<EntryPointBadge score={undefined} />);
    expect(emptyHtml).toBe('');
  });
});
