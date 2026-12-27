'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActiveTimerResponse, ActiveTimerSnapshotResponse } from '@/app/api/types';
import type { PumpSide, StartActiveTimerInput, TimerEditPatch } from '@/src/lib/timers/types';

const POLL_INTERVAL_MS = 15_000;

function authHeaders(): HeadersInit {
  const token =
    typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export function useActiveTimers(babyId: string | null | undefined) {
  const [snapshot, setSnapshot] = useState<ActiveTimerSnapshotResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!babyId) {
      setSnapshot(null);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(
        `/api/active-timers?babyId=${encodeURIComponent(babyId)}`,
        {
          cache: 'no-store',
          signal: controller.signal,
          headers: authHeaders(),
        }
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      if (json.success) {
        setSnapshot(json.data);
        setError(null);
      } else {
        setError(json.error || 'Failed to load timers');
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Failed to load timers');
    } finally {
      setIsLoading(false);
    }
  }, [babyId]);

  useEffect(() => {
    if (!babyId) {
      setSnapshot(null);
      setError(null);
      return;
    }
    setIsLoading(true);
    void refresh();

    const interval = setInterval(() => {
      void refresh();
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    const onFocus = () => void refresh();
    const onExternalUpdate = () => void refresh();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('activeTimersChanged', onExternalUpdate);

    return () => {
      abortRef.current?.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('activeTimersChanged', onExternalUpdate);
    };
  }, [babyId, refresh]);

  const notifyPeers = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('activeTimersChanged'));
    }
  }, []);

  const startTimer = useCallback(
    async (payload: StartActiveTimerInput): Promise<ActiveTimerResponse> => {
      const res = await fetch('/api/active-timers', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to start timer');
      }
      await refresh();
      notifyPeers();
      return json.data as ActiveTimerResponse;
    },
    [refresh, notifyPeers]
  );

  const patchAction = useCallback(
    async (id: string, body: Record<string, unknown>): Promise<void> => {
      const res = await fetch(`/api/active-timers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to update timer');
      }
      await refresh();
      notifyPeers();
    },
    [refresh, notifyPeers]
  );

  const pauseTimer = useCallback((id: string) => patchAction(id, { action: 'pause' }), [patchAction]);
  const resumeTimer = useCallback((id: string) => patchAction(id, { action: 'resume' }), [patchAction]);
  const switchPumpSide = useCallback(
    (id: string, side: PumpSide) => patchAction(id, { action: 'switchSide', side }),
    [patchAction]
  );
  const editTimer = useCallback(
    (id: string, patch: TimerEditPatch) =>
      patchAction(id, {
        action: 'edit',
        ...patch,
        sessionStartTime:
          patch.sessionStartTime instanceof Date
            ? patch.sessionStartTime.toISOString()
            : patch.sessionStartTime,
      }),
    [patchAction]
  );
  const cancelTimer = useCallback((id: string) => patchAction(id, { action: 'cancel' }), [patchAction]);

  const deleteAfterSave = useCallback(
    async (id: string): Promise<void> => {
      const res = await fetch(`/api/active-timers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || 'Failed to clear timer');
      }
      await refresh();
      notifyPeers();
    },
    [refresh, notifyPeers]
  );

  return {
    snapshot,
    isLoading,
    error,
    refresh,
    startTimer,
    pauseTimer,
    resumeTimer,
    switchPumpSide,
    editTimer,
    cancelTimer,
    deleteAfterSave,
  };
}
