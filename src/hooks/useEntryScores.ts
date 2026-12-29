'use client';

import { useEffect, useState } from 'react';
import type { EntryScoreItem, EntryScoresResponse } from '@/src/lib/gamification/types';

/**
 * Loads per-entry Care Team points strictly for the currently logged-in user
 * over [startDate, endDate]. Returns an empty map when gamification is disabled.
 */
export function useEntryScores(
  startDate: Date | null,
  endDate: Date | null,
  refreshKey?: number,
  timeZone?: string | null,
): Record<string, EntryScoreItem> {
  const [scores, setScores] = useState<Record<string, EntryScoreItem>>({});
  const startIso = startDate && Number.isFinite(startDate.getTime()) ? startDate.toISOString() : '';
  const endIso = endDate && Number.isFinite(endDate.getTime()) ? endDate.toISOString() : '';

  useEffect(() => {
    if (!startIso || !endIso) {
      setScores({});
      return;
    }

    const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
    if (!token) {
      setScores({});
      return;
    }

    const controller = new AbortController();
    const load = async () => {
      try {
        const params = new URLSearchParams({
          startDate: startIso,
          endDate: endIso,
        });
        if (timeZone) params.set('tz', timeZone);

        const res = await fetch(`/api/gamification/entry-scores?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const json = (await res.json()) as { success: boolean; data?: EntryScoresResponse };
        if (json.success && json.data) {
          setScores(json.data.enabled ? json.data.scores : {});
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setScores({});
        }
      }
    };

    void load();
    return () => controller.abort();
  }, [startIso, endIso, refreshKey, timeZone]);

  return scores;
}
