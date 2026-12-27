import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  matchesAnyFilter,
  matchesSingleFilter,
  parseFilterParam,
  toggleFilterSelection,
} from '@/src/components/Timeline/filterUtils';

const root = process.cwd();

describe('timeline filterUtils', () => {
  const sleep = {
    id: 's1',
    type: 'NAP',
    duration: 45,
    startTime: '2026-12-27T08:00:00Z',
    endTime: '2026-12-27T08:45:00Z',
  };
  const pump = {
    id: 'p1',
    duration: 15,
    leftAmount: 60,
    rightAmount: 40,
    startTime: '2026-12-27T09:00:00Z',
  };
  const play = {
    id: 'pl1',
    type: 'TUMMY_TIME',
    activities: 'mat',
    duration: 20,
    startTime: '2026-12-27T09:30:00Z',
  };
  const feed = {
    id: 'f1',
    type: 'BOTTLE',
    amount: 120,
    time: '2026-12-27T10:00:00Z',
  };
  const solidsFeed = {
    id: 'f2',
    type: 'SOLIDS',
    amount: 30,
    time: '2026-12-27T10:15:00Z',
  };
  const milkAdj = {
    id: 'ma1',
    amount: -50,
    reason: 'Used',
    time: '2026-12-27T10:30:00Z',
  };
  const multiFood = {
    id: 'fd1',
    foods: JSON.stringify([{ foodId: 'apple', amount: 1 }]),
    foodItems: [{ foodId: 'apple', name: 'Apple' }],
    time: '2026-12-27T11:00:00Z',
  };
  const wetDiaper = { id: 'd1', type: 'WET', condition: 'NORMAL', time: '2026-12-27T12:00:00Z' };
  const dirtyDiaper = { id: 'd2', type: 'DIRTY', condition: 'NORMAL', time: '2026-12-27T12:30:00Z' };
  const bothDiaper = { id: 'd3', type: 'BOTH', condition: 'NORMAL', time: '2026-12-27T13:00:00Z' };
  const dryDiaper = { id: 'd4', type: 'DRY', condition: 'NORMAL', time: '2026-12-27T13:30:00Z' };
  const photoLog = { id: 'ph1', photoLogId: 'ph1', photos: [{ id: 'p-img' }], time: '2026-12-27T14:00:00Z' };
  const feedWithPhoto = { ...feed, id: 'f-ph', photos: [{ id: 'p-img-2' }] };

  it('toggles filter keys for multiselect without duplicates', () => {
    expect(toggleFilterSelection([], 'sleep')).toEqual(['sleep']);
    expect(toggleFilterSelection(['sleep'], 'feed')).toEqual(['sleep', 'feed']);
    expect(toggleFilterSelection(['sleep', 'feed'], 'sleep')).toEqual(['feed']);
    expect(toggleFilterSelection(['feed'], 'feed')).toEqual([]);
  });

  it('does not leak pump/play into sleep or breast-milk-adjustment/solids into feed', () => {
    expect(matchesSingleFilter(sleep, 'sleep')).toBe(true);
    expect(matchesSingleFilter(pump, 'sleep')).toBe(false);
    expect(matchesSingleFilter(play, 'sleep')).toBe(false);

    expect(matchesSingleFilter(feed, 'feed')).toBe(true);
    expect(matchesSingleFilter(milkAdj, 'feed')).toBe(false);
    expect(matchesSingleFilter(solidsFeed, 'feed')).toBe(false);
    expect(matchesSingleFilter(multiFood, 'feed')).toBe(false);
    expect(matchesSingleFilter(multiFood, 'food')).toBe(true);
    expect(matchesSingleFilter(milkAdj, 'breast-milk-adjustment')).toBe(true);
  });

  it('handles diaper all vs split modes and photos', () => {
    expect(matchesSingleFilter(wetDiaper, 'diaper', { diaperMode: 'all' })).toBe(true);
    expect(matchesSingleFilter(dirtyDiaper, 'diaper', { diaperMode: 'all' })).toBe(true);
    expect(matchesSingleFilter(bothDiaper, 'diaper', { diaperMode: 'all' })).toBe(true);
    expect(matchesSingleFilter(dryDiaper, 'diaper', { diaperMode: 'all' })).toBe(true);

    expect(matchesSingleFilter(wetDiaper, 'diaper', { diaperMode: 'split' })).toBe(true);
    expect(matchesSingleFilter(dirtyDiaper, 'diaper', { diaperMode: 'split' })).toBe(false);
    expect(matchesSingleFilter(dirtyDiaper, 'poop', { diaperMode: 'split' })).toBe(true);
    expect(matchesSingleFilter(bothDiaper, 'poop', { diaperMode: 'split' })).toBe(true);

    expect(matchesSingleFilter(photoLog, 'photo')).toBe(true);
    expect(matchesSingleFilter(feedWithPhoto, 'photo')).toBe(true);
    expect(matchesSingleFilter(feed, 'photo')).toBe(false);
  });

  it('returns all items when no filters selected and OR-matches when multiple are selected', () => {
    expect(matchesAnyFilter(dryDiaper, [])).toBe(true);
    expect(matchesAnyFilter(photoLog, [])).toBe(true);
    expect(matchesAnyFilter(sleep, ['sleep', 'feed'])).toBe(true);
    expect(matchesAnyFilter(feed, ['sleep', 'feed'])).toBe(true);
    expect(matchesAnyFilter(pump, ['sleep', 'feed'])).toBe(false);
  });

  it('parses comma-separated filter query parameters cleanly', () => {
    expect(parseFilterParam(null)).toEqual([]);
    expect(parseFilterParam('')).toEqual([]);
    expect(parseFilterParam('sleep')).toEqual(['sleep']);
    expect(parseFilterParam(' Sleep, feed , SLEEP , food ')).toEqual(['sleep', 'feed', 'food']);
  });
});

describe('Timeline filters use colored ActivityIcons, multiselect, and preserve all data', () => {
  it('FullLogFilter renders ActivityIcon colors for all options, includes photo, and stays open for multiselect', () => {
    const src = readFileSync(join(root, 'src/components/FullLogTimeline/FullLogFilter.tsx'), 'utf8');
    expect(src).toContain('activeFilters');
    expect(src).toContain('onFiltersChange');
    expect(src).toContain('onSelect={(e) => e.preventDefault()}');
    expect(src).toContain("Clear filters");
    expect(src).toContain('type="sleep"');
    expect(src).toContain('type="bath"');
    expect(src).toContain('type="note"');
    expect(src).toContain('type="milestone"');
    expect(src).toContain('type="measurement"');
    expect(src).toContain('type="medicine"');
    expect(src).toContain('type="play"');
    expect(src).toContain('type="vaccine"');
    expect(src).toContain('type="food"');
    expect(src).toContain('type="photo"');
  });

  it('TimelineFilter renders ActivityIcon colors for all options, includes photo/play/vaccine/food, and is multiselect', () => {
    const src = readFileSync(join(root, 'src/components/Timeline/TimelineFilter.tsx'), 'utf8');
    expect(src).toContain('activeFilters');
    expect(src).toContain('onFiltersChange');
    expect(src).toContain('onSelect={(e) => e.preventDefault()}');
    expect(src).toContain('type="sleep"');
    expect(src).toContain('type="photo"');
    expect(src).toContain('type="play"');
    expect(src).toContain('type="vaccine"');
    expect(src).toContain('type="food"');
  });

  it('FullLogTimeline shares single filtered array for list and totalPages, resets page on filter change, and supports All rows', () => {
    const indexSrc = readFileSync(join(root, 'src/components/FullLogTimeline/index.tsx'), 'utf8');
    const listSrc = readFileSync(join(root, 'src/components/FullLogTimeline/FullLogActivityList.tsx'), 'utf8');
    expect(indexSrc).toContain('matchesAnyFilter');
    expect(indexSrc).toContain('setCurrentPage(1)');
    expect(indexSrc).toContain('itemsPerPage === 0');
    expect(listSrc).toContain('totalCount');
    expect(listSrc).toContain('value="0"');
  });

  it('TimelineV2 and DailyStats use multiselect activeFilters and Calm Sage var(--icon-*) tokens for all tiles', () => {
    const v2Src = readFileSync(join(root, 'src/components/Timeline/TimelineV2/index.tsx'), 'utf8');
    const statsSrc = readFileSync(join(root, 'src/components/Timeline/TimelineV2/TimelineV2DailyStats.tsx'), 'utf8');
    expect(v2Src).toContain('activeFilters');
    expect(v2Src).toContain('matchesAnyFilter');
    expect(statsSrc).toContain('activeFilters');
    expect(statsSrc).toContain('var(--icon-food)');
    expect(statsSrc).toContain('var(--icon-photo)');
    expect(statsSrc).toContain('var(--icon-note)');
    expect(statsSrc).toContain('var(--icon-play)');
  });

  it('export route supports comma-separated multi-filter queries', () => {
    const exportSrc = readFileSync(join(root, 'app/api/timeline/export/route.ts'), 'utf8');
    expect(exportSrc).toContain('parseFilterParam');
  });
});
