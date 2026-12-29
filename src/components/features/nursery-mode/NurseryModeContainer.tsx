'use client';

import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef, CSSProperties } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useBaby } from '@/app/context/baby';
import { useTimezone } from '@/app/context/timezone';
import { useLocalization } from '@/src/context/localization';
import { useWakeLock } from '@/src/hooks/useWakeLock';
import { useFullscreen } from '@/src/hooks/useFullscreen';
import { useNurserySettings } from '@/src/hooks/useNurserySettings';
import { useActiveTimers } from '@/src/hooks/useActiveTimers';
import { useTimerChime } from '@/src/hooks/useTimerChime';
import { autoIconColor } from '@/src/utils/nursery/colorMath';
import { TileEntry, formatTileLogs } from '@/src/utils/nursery/tileLog';
import { isWithinTileWindow } from '@/src/utils/nursery/activityFreshness';
import { computeLatestStatus } from '@/src/utils/latestStatus';
import { parseFeedTimerTypes, foodCountsForTimer } from '@/src/utils/feedTimerConfig';
import { wakeTimer } from '@/src/utils/nursery/timerBlocks';
import { computeElapsedSeconds } from '@/src/lib/timers/lifecycle';
import { getAgeGuidance } from '@/src/lib/age-guidance';
import type { LatestStatusData } from '@/src/components/Timeline/types';
import type { ReminderItem } from '@/src/lib/reminders/status';
import { fetchLastScore } from '@/src/components/Gamification/ScoreFeedbackPill';
import type { ActiveTimerResponse } from '@/app/api/types';
import { fetchPhotosEnabled } from '@/src/utils/photoClientApi';
import { isNativeApp } from '@/src/utils/native-app';
import { nurseryDisplayControls } from '@/src/utils/shell-chrome';
import { formatClockDuration } from '@/src/lib/timers/format';
import { TimerConfirmSheet } from '@/src/components/TimerDock/TimerConfirmSheet';
import { TimersSheet } from '@/src/components/TimerDock/TimersSheet';
import { FullscreenTimerView } from '@/src/components/TimerDock/FullscreenTimerView';
import { Baby } from '@prisma/client';
import { Moon, Sun, Volume2 } from 'lucide-react';
import { ClockBlock } from './ClockBlock';
import { TimerBlocks } from './TimerBlocks';
import { MedicationStrip } from './TimerBlocks/MedicationStrip';
import { timerBlocksStyles } from './TimerBlocks/timer-blocks.styles';
import { SceneBackground } from './scenes/SceneBackground';
import { SettingsDrawer } from './SettingsDrawer';
import { useFeedActions } from './activities/useFeedActions';
import { usePumpActions } from './activities/usePumpActions';
import { useDiaperActions } from './activities/useDiaperActions';
import { useSleepActions } from './activities/useSleepActions';
import { useFoodActions } from './activities/useFoodActions';
import { buildPlayActivityView } from './activities/usePlayActions';
import { buildBathActivityView } from './activities/useBathActions';
import {
  buildCustomTimerActivityView,
  useCustomTimerPresets,
} from './activities/useCustomTimerActions';
import { ActivityCard } from './activities/ActivityCard';
import { BigTile } from './activities/BigTile';
import { UndoToast } from './activities/UndoToast';
import { UndoInfo, undoDeleteLog } from './activities/types';
import './nursery.css';

export function NurseryModeContainer() {
  const router = useRouter();
  const params = useParams();
  const slug = params?.slug as string;
  const { selectedBaby, setSelectedBaby } = useBaby();
  const { toUTCString, timeFormat, userTimezone } = useTimezone();
  const { t } = useLocalization();
  const wakeLock = useWakeLock();
  const fullscreen = useFullscreen();
  const { settings, isLoading, updateSettings } = useNurserySettings();
  const activeTimers = useActiveTimers(selectedBaby?.id);

  const [entries, setEntries] = useState<Record<string, TileEntry>>({});
  // Feed/sleep/diaper status for the timer blocks — null until the first poll lands.
  const [timerStatus, setTimerStatus] = useState<LatestStatusData | null>(null);
  const [medications, setMedications] = useState<ReminderItem[]>([]);
  const [babies, setBabies] = useState<Baby[]>([]);
  const [undo, setUndo] = useState<UndoInfo | null>(null);
  const [confirmTimer, setConfirmTimer] = useState<ActiveTimerResponse | null>(null);
  const [timersSheetOpen, setTimersSheetOpen] = useState(false);
  const [fullscreenTimerId, setFullscreenTimerId] = useState<string | null>(null);
  const [timerNow, setTimerNow] = useState(() => new Date());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [enableBreastMilkTracking, setEnableBreastMilkTracking] = useState(true);
  const [photosEnabled, setPhotosEnabled] = useState(false);
  const [photoTint, setPhotoTint] = useState<string | null>(null);
  const customPresets = useCustomTimerPresets(Boolean(selectedBaby?.id) && settings.acts.timer);
  const [isLandscape, setIsLandscape] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches
  );
  // Matches nursery.css's mobile breakpoint — on narrow screens, active cards
  // (a timer running) sort to the top of the single-column cards layout.
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 680px)').matches
  );
  const [inShell, setInShell] = useState(false);
  useEffect(() => setInShell(isNativeApp()), []);
  const displayControls = nurseryDisplayControls(inShell);

  // Same feed-timer rules as the log-entry page: which feed types count, and
  // whether food logs need fetching for the feed timer even with the food tile off.
  const feedTimerTypes = selectedBaby?.feedTimerTypes ?? null;
  const feedTimerCategories = useMemo(() => parseFeedTimerTypes(feedTimerTypes), [feedTimerTypes]);
  const needFood = settings.acts.food || (settings.timers.feed && foodCountsForTimer(feedTimerCategories));

  const lastSeenRef = useRef<Record<string, string>>({});
  const lastSeenDayRef = useRef<string>('');
  const fetchActivityRef = useRef<(() => void) | null>(null);
  const fetchRemindersRef = useRef<(() => void) | null>(null);

  // Listen for orientation changes
  useLayoutEffect(() => {
    const mql = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    setIsLandscape(mql.matches);
    const onChange = (e: MediaQueryListEvent) => setIsLandscape(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  // Listen for the mobile breakpoint
  useLayoutEffect(() => {
    const mql = window.matchMedia('(max-width: 680px)');
    setIsMobile(mql.matches);
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  // Fetch family settings for breast milk tracking flag
  useEffect(() => {
    const fetchFamilySettings = async () => {
      try {
        const authToken = localStorage.getItem('authToken');
        const res = await fetch('/api/settings', {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success) {
            setEnableBreastMilkTracking(data.data?.enableBreastMilkTracking ?? true);
          }
        }
      } catch (err) {
        // Default to enabled on error
      }
    };
    fetchFamilySettings();
  }, []);

  // Deployment-wide photos feature flag (Task 13 wires the actual picker)
  useEffect(() => {
    fetchPhotosEnabled().then(setPhotosEnabled);
  }, []);

  // Fetch babies list and auto-select if needed
  useEffect(() => {
    const fetchBabies = async () => {
      try {
        const authToken = localStorage.getItem('authToken');
        const res = await fetch('/api/baby', {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success) {
            const activeBabies = data.data.filter((b: Baby) => !b.inactive);
            setBabies(activeBabies);
            if (!selectedBaby && activeBabies.length > 0) {
              setSelectedBaby(activeBabies[0]);
            }
          }
        }
      } catch (err) {
        console.error('Failed to fetch babies:', err);
      }
    };
    fetchBabies();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll for recent activity updates every 10 seconds
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!selectedBaby) return;

    // A switched baby (or a newly enabled activity) must repopulate every tile,
    // so drop the dedup cache and let the immediate refetch rebuild the entries.
    lastSeenRef.current = {};

    const fetchRecentActivity = async () => {
      try {
        const authToken = localStorage.getItem('authToken');
        const headers: Record<string, string> = authToken ? { Authorization: `Bearer ${authToken}` } : {};
        const babyId = selectedBaby.id;

        const [feedRes, diaperRes, sleepRes, pumpRes, foodRes] = await Promise.all([
          fetch(`/api/feed-log?babyId=${babyId}`, { headers }),
          fetch(`/api/diaper-log?babyId=${babyId}`, { headers }),
          fetch(`/api/sleep-log?babyId=${babyId}`, { headers }),
          fetch(`/api/pump-log?babyId=${babyId}`, { headers }),
          needFood ? fetch(`/api/food-log?babyId=${babyId}`, { headers }) : Promise.resolve(null),
        ]);

        const [feedData, diaperData, sleepData, pumpData, foodData] = await Promise.all([
          feedRes.ok ? feedRes.json() : null,
          diaperRes.ok ? diaperRes.json() : null,
          sleepRes.ok ? sleepRes.json() : null,
          pumpRes.ok ? pumpRes.json() : null,
          foodRes && foodRes.ok ? foodRes.json() : null,
        ]);

        // Timer blocks: only on a complete read, so a failed request can't blank a timer.
        // Diaper logs are always polled, so the diaper timer works with the diaper tile hidden.
        if (feedData?.success && sleepData?.success && diaperData?.success && (!needFood || foodData?.success)) {
          setTimerStatus(computeLatestStatus(
            [...feedData.data, ...(foodData?.data ?? []), ...sleepData.data, ...diaperData.data],
            feedTimerCategories
          ));
        }

        // A tile's meta line shows a clock time with no date, so an entry from days
        // ago reads like a recent one — null means "hide this tile's line" (#250).
        const now = Date.now();
        // Nursery mode stays open across midnight (wake lock) — when the day
        // rolls over, drop the dedup cache so "Today" prefixes become "Yesterday".
        const day = new Date(now).toDateString();
        if (lastSeenDayRef.current !== day) {
          lastSeenDayRef.current = day;
          lastSeenRef.current = {};
        }
        const newEntries: Record<string, TileEntry | null> = {};

        // Latest feed
        if (feedData?.success && feedData.data?.length > 0) {
          const latest = feedData.data[0];
          const id = latest.id;
          if (!isWithinTileWindow(latest.time || latest.startTime, now)) {
            newEntries.feed = null;
          } else if (id !== lastSeenRef.current.feed) {
            lastSeenRef.current.feed = id;
            const breastSides = latest.type === 'BREAST' && latest.sessionId
              ? feedData.data
                  .filter((f: any) => f.sessionId === latest.sessionId && f.type === 'BREAST')
                  .map((f: any) => ({ side: f.side, seconds: f.feedDuration || 0 }))
              : null;
            newEntries.feed = {
              kind: 'feed',
              at: latest.time || latest.startTime,
              feed: { type: latest.type, amount: latest.amount, unitAbbr: latest.unitAbbr, food: latest.food, breastSides },
            };
          }
        }

        // Latest diaper
        if (diaperData?.success && diaperData.data?.length > 0) {
          const latest = diaperData.data[0];
          const id = latest.id;
          if (!isWithinTileWindow(latest.time, now)) {
            newEntries.diaper = null;
          } else if (id !== lastSeenRef.current.diaper) {
            lastSeenRef.current.diaper = id;
            newEntries.diaper = { kind: 'diaper', at: latest.time, diaperType: latest.type };
          }
        }

        // Latest sleep (completed only)
        if (sleepData?.success && sleepData.data?.length > 0) {
          const latest = sleepData.data.find((s: any) => s.endTime);
          if (latest) {
            const id = latest.id;
            if (!isWithinTileWindow(latest.endTime, now)) {
              newEntries.sleep = null;
            } else if (id !== lastSeenRef.current.sleep) {
              lastSeenRef.current.sleep = id;
              newEntries.sleep = {
                kind: 'sleep',
                at: latest.endTime,
                location: latest.location ?? null,
                durationMinutes: latest.duration ?? null,
              };
            }
          }
        }

        // Latest pump
        if (pumpData?.success && pumpData.data?.length > 0) {
          const latest = pumpData.data[0];
          const id = latest.id;
          if (!isWithinTileWindow(latest.startTime, now)) {
            newEntries.pump = null;
          } else if (id !== lastSeenRef.current.pump) {
            lastSeenRef.current.pump = id;
            newEntries.pump = {
              kind: 'pump',
              at: latest.startTime,
              pump: {
                leftAmount: latest.leftAmount, rightAmount: latest.rightAmount, totalAmount: latest.totalAmount,
                unitAbbr: latest.unitAbbr, durationMinutes: latest.duration, action: latest.pumpAction,
              },
            };
          }
        }

        // Latest food try
        if (foodData?.success && foodData.data?.length > 0) {
          const latest = foodData.data[0];
          const id = latest.id;
          if (!isWithinTileWindow(latest.time, now)) {
            newEntries.food = null;
          } else if (id !== lastSeenRef.current.food) {
            lastSeenRef.current.food = id;
            newEntries.food = {
              kind: 'food',
              at: latest.time,
              foodName: latest.food?.name ?? null,
              enjoyment: latest.enjoyment,
            };
          }
        }

        if (Object.keys(newEntries).length > 0) {
          setEntries(prev => {
            const next = { ...prev };
            let changed = false;
            for (const [tileId, entry] of Object.entries(newEntries)) {
              if (entry) {
                next[tileId] = entry;
                changed = true;
              } else if (tileId in next) {
                // Aged out of the window; drop it. Returning `prev` when nothing
                // moved keeps a permanently stale tile from re-rendering the
                // container on every 10s poll.
                delete next[tileId];
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
      } catch (err) {
        console.error('Failed to poll activities:', err);
      }
    };

    fetchActivityRef.current = fetchRecentActivity;
    fetchRecentActivity();
    pollRef.current = setInterval(fetchRecentActivity, 10000);

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [selectedBaby?.id, needFood, feedTimerCategories]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll /api/reminders every 30s (plus on visibilitychange) for the active medication strip.
  useEffect(() => {
    setMedications([]);
    const babyId = selectedBaby?.id;
    if (!babyId || !settings.timers.meds) {
      return;
    }

    let cancelled = false;
    let controller: AbortController | null = null;

    const fetchReminders = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const authToken = localStorage.getItem('authToken');
        const tzParam = userTimezone
          ? `&tz=${encodeURIComponent(userTimezone)}`
          : '';
        const res = await fetch(`/api/reminders?babyId=${encodeURIComponent(babyId)}${tzParam}`, {
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            'Cache-Control': 'no-cache',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.success && Array.isArray(data.data?.medications)) {
          setMedications(data.data.medications);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        // Keep last good state on transient failure.
      }
    };

    fetchRemindersRef.current = fetchReminders;
    fetchReminders();
    const id = setInterval(fetchReminders, 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchReminders();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      fetchRemindersRef.current = null;
      controller?.abort();
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [selectedBaby?.id, settings.timers.meds, userTimezone]);

  const serverTimers = activeTimers.snapshot?.timers ?? [];
  const pumpTimer = serverTimers.find(tm => tm.kind === 'PUMP') ?? null;
  const playTimer = serverTimers.find(tm => tm.kind === 'PLAY') ?? null;
  const bathTimer = serverTimers.find(tm => tm.kind === 'BATH') ?? null;
  const wakeWindowTimer = serverTimers.find(tm => tm.kind === 'WAKE_WINDOW') ?? null;
  const customTimers = serverTimers.filter(tm => tm.kind === 'CUSTOM');
  const chime = useTimerChime(serverTimers, timerNow);

  useEffect(() => {
    if (fullscreenTimerId && !serverTimers.some(tm => tm.id === fullscreenTimerId)) {
      setFullscreenTimerId(null);
    }
  }, [serverTimers, fullscreenTimerId]);

  const hasRunningServerTimer = [pumpTimer, playTimer, bathTimer, wakeWindowTimer, ...customTimers].some(
    tm => tm !== null && !tm.isPaused
  );
  useEffect(() => {
    if (!hasRunningServerTimer) return;
    setTimerNow(new Date());
    const id = setInterval(() => setTimerNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [hasRunningServerTimer]);

  // Localized here rather than in the poller: non-English bundles lazy-load, so
  // strings frozen at poll time stayed English for the life of the entry.
  const logs = useMemo(() => formatTileLogs(entries, timeFormat, t), [entries, timeFormat, t]);

  const refreshActiveTimers = activeTimers.refresh;
  const handleLog = useCallback((tileId: string, note: string) => {
    setEntries(prev => ({ ...prev, [tileId]: { kind: 'note', at: new Date().toISOString(), note } }));
    // The write has landed — refresh now so the timer blocks don't wait for the next poll.
    fetchActivityRef.current?.();
    if (tileId === 'sleep') {
      void refreshActiveTimers();
    }
  }, [refreshActiveTimers]);

  const handleMarkMedicationGiven = useCallback(async (item: ReminderItem) => {
    if (
      !selectedBaby ||
      !item.medicineId ||
      typeof item.typicalDoseSize !== 'number' ||
      item.typicalDoseSize <= 0
    ) {
      return;
    }
    try {
      const authToken = localStorage.getItem('authToken');
      const res = await fetch('/api/medicine-log', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          babyId: selectedBaby.id,
          medicineId: item.medicineId,
          doseAmount: item.typicalDoseSize,
          unitAbbr: item.unitAbbr ?? null,
          scheduledFor: item.activeSlotKey ?? null,
          time: toUTCString(new Date()),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        const logId = data.data?.id as string | undefined;
        fetchRemindersRef.current?.();
        if (logId) {
          setUndo({
            tileId: 'medicine',
            message: `${item.label} ${t('logged')}`,
            undo: () => undoDeleteLog('/api/medicine-log', logId),
          });
          void fetchLastScore(logId).then((score) => {
            if (score && !score.dailyCapped && score.points > 0) {
              setUndo({
                tileId: 'medicine',
                message: `${item.label} ${t('logged')} · +${score.points} ${t('pts')}`,
                undo: () => undoDeleteLog('/api/medicine-log', logId),
              });
            }
          });
        }
      }
    } catch (err) {
      console.error('Failed to mark medication given:', err);
    }
  }, [selectedBaby, toUTCString, t]);

  // Stable identity: the container re-renders every second while an activity
  // timer runs, and UndoToast's auto-dismiss effect depends on this callback —
  // an inline arrow would re-arm the 6s timeout on every tick.
  const dismissUndo = useCallback(() => setUndo(null), []);

  const handleUndo = useCallback(async () => {
    if (!undo) return;
    const ok = await undo.undo();
    if (ok) {
      if (undo.tileId === 'medicine') {
        fetchRemindersRef.current?.();
      } else {
        setEntries(prev => {
          const next = { ...prev };
          delete next[undo.tileId];
          return next;
        });
        lastSeenRef.current[undo.tileId] = '';
        if (fetchActivityRef.current) fetchActivityRef.current();
      }
    }
    setUndo(null);
  }, [undo]);

  const handleExit = useCallback(() => {
    wakeLock.release();
    if (fullscreen.isFullscreen) fullscreen.exit();
    router.push(`/${slug}/log-entry`);
  }, [wakeLock, fullscreen, router, slug]);

  const handleSelectBaby = useCallback((id: string) => {
    const baby = babies.find(b => b.id === id);
    if (!baby) return;
    setSelectedBaby(baby);
    setEntries({});
    setTimerStatus(null);
    setMedications([]);
    setConfirmTimer(null);
    setTimersSheetOpen(false);
    setFullscreenTimerId(null);
    lastSeenRef.current = {};
  }, [babies, setSelectedBaby]);

  const handleOpenFullscreen = useCallback((timer: ActiveTimerResponse) => {
    chime.unlockAudio();
    setTimersSheetOpen(false);
    setFullscreenTimerId(timer.id);
  }, [chime]);

  const handleToggleRedShift = useCallback(() => {
    if (settings.lightingPreset === 'redShift') {
      updateSettings({ lightingPreset: 'sage', hue: 174, dim: 28, sat: 24, trans: 64 });
    } else {
      updateSettings({ lightingPreset: 'redShift' });
    }
  }, [settings.lightingPreset, updateSettings]);

  // Activity hooks — always called unconditionally (rules of hooks)
  const hookArgs = { babyId: selectedBaby?.id ?? '', toUTCString, onLog: handleLog, onUndoable: setUndo, enableBreastMilkTracking, sleepLocations: settings.sleep.locations };
  const feedView = useFeedActions(hookArgs);
  const pumpView = usePumpActions(
    hookArgs,
    selectedBaby
      ? {
          timer: pumpTimer,
          now: timerNow,
          onStart: async (side) => {
            chime.unlockAudio();
            await activeTimers.startTimer({
              babyId: selectedBaby.id,
              kind: 'PUMP',
              label: t('Pump'),
              activeSide: side,
            });
          },
          onPause: activeTimers.pauseTimer,
          onResume: async (id) => {
            chime.unlockAudio();
            await activeTimers.resumeTimer(id);
          },
          onSwitchSide: activeTimers.switchPumpSide,
          onStop: (timer) => setConfirmTimer(timer),
          onFullscreen: handleOpenFullscreen,
        }
      : undefined
  );
  const diaperView = useDiaperActions(hookArgs);
  const sleepView = useSleepActions(hookArgs);
  const foodView = useFoodActions(hookArgs);
  const playView = buildPlayActivityView({
    timer: playTimer,
    now: timerNow,
    t,
    onStart: () => {
      if (!selectedBaby) return;
      chime.unlockAudio();
      void activeTimers.startTimer({
        babyId: selectedBaby.id,
        kind: 'PLAY',
        label: t('Tummy Time'),
        playType: 'TUMMY_TIME',
        goalSeconds: 10 * 60,
      }).catch(err => console.error('Failed to start play timer:', err));
    },
    onPause: (id) => { void activeTimers.pauseTimer(id).catch(err => console.error(err)); },
    onResume: (id) => {
      chime.unlockAudio();
      void activeTimers.resumeTimer(id).catch(err => console.error(err));
    },
    onStop: (timer) => setConfirmTimer(timer),
    onFullscreen: handleOpenFullscreen,
  });
  const bathView = buildBathActivityView({
    timer: bathTimer,
    now: timerNow,
    t,
    onStart: () => {
      if (!selectedBaby) return;
      chime.unlockAudio();
      void activeTimers.startTimer({
        babyId: selectedBaby.id,
        kind: 'BATH',
        label: t('Bath'),
      }).catch(err => console.error('Failed to start bath timer:', err));
    },
    onPause: (id) => { void activeTimers.pauseTimer(id).catch(err => console.error(err)); },
    onResume: (id) => {
      chime.unlockAudio();
      void activeTimers.resumeTimer(id).catch(err => console.error(err));
    },
    onStop: (timer) => setConfirmTimer(timer),
    onFullscreen: handleOpenFullscreen,
  });
  const timerView = buildCustomTimerActivityView({
    timers: customTimers,
    presets: customPresets,
    now: timerNow,
    t,
    onStartPreset: (preset) => {
      if (!selectedBaby) return;
      chime.unlockAudio();
      void activeTimers.startTimer({
        babyId: selectedBaby.id,
        kind: 'CUSTOM',
        playType: preset.baseType || 'CUSTOM',
        label: preset.name,
        subCategory: preset.name,
        goalSeconds: preset.defaultDurationMinutes
          ? preset.defaultDurationMinutes * 60
          : null,
        chimeIntervalSeconds: preset.chimeIntervalSeconds ?? null,
        chimeSound: preset.chimeSound ?? null,
      }).catch(err => console.error('Failed to start custom timer:', err));
    },
    onPause: (id) => { void activeTimers.pauseTimer(id).catch(err => console.error(err)); },
    onResume: (id) => {
      chime.unlockAudio();
      void activeTimers.resumeTimer(id).catch(err => console.error(err));
    },
    onFullscreen: handleOpenFullscreen,
    onOpenManage: () => {
      chime.unlockAudio();
      setTimersSheetOpen(true);
    },
    onStop: (timer) => setConfirmTimer(timer),
  });

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-[9999] flex items-center justify-center" style={{ background: '#111715' }}>
        <div className="text-[#8FA099] text-sm font-sans">{t('Loading')}...</div>
      </div>
    );
  }

  const isRedShift = settings.lightingPreset === 'redShift';
  const isSage = settings.lightingPreset === 'sage';
  const stageClass = `nursery-stage${isRedShift ? ' nursery-red-shift' : isSage ? ' nursery-sage' : ''}`;

  const trans = settings.trans;
  const cardBg = (0.16 - (trans / 100) * 0.15).toFixed(3);
  const btnBg = (0.2 - (trans / 100) * 0.16).toFixed(3);
  const line = (0.24 - (trans / 100) * 0.16).toFixed(3);
  const stageVars = { '--cardbg': cardBg, '--btnbg': btnBg, '--cardline': line, '--btnline': line } as CSSProperties;

  const iconColor = isRedShift
    ? '#E3ABA3'
    : settings.iconColor ?? (settings.scene === 'photo' && photoTint ? photoTint : autoIconColor(settings.hue));
  const shape = settings.iconShape;
  const clockBabies = babies.map(b => ({ id: b.id, firstName: b.firstName }));
  const babyName = selectedBaby?.firstName ?? t('Sprout Track');

  const defaultWakeWindowMinutes = selectedBaby
    ? selectedBaby.wakeWindowMinutes ??
      (selectedBaby.birthDate
        ? getAgeGuidance(selectedBaby.birthDate).bracket.wakeWindowDefaultMinutes
        : 90)
    : 90;

  let wakeWindowRemainingSec = 0;
  let wakeWindowOverdue = false;
  let wakeWindowDisplay = `${defaultWakeWindowMinutes}m`;
  if (wakeWindowTimer) {
    const elapsed = computeElapsedSeconds(
      {
        isPaused: wakeWindowTimer.isPaused,
        duration: wakeWindowTimer.duration,
        currentStartTime: wakeWindowTimer.currentStartTime ? new Date(wakeWindowTimer.currentStartTime) : null,
        goalSeconds: wakeWindowTimer.goalSeconds,
      },
      timerNow
    );
    const goal = wakeWindowTimer.goalSeconds ?? defaultWakeWindowMinutes * 60;
    const diff = goal - elapsed;
    wakeWindowOverdue = diff < 0;
    wakeWindowRemainingSec = Math.abs(diff);
    wakeWindowDisplay = wakeWindowOverdue
      ? `+${formatClockDuration(wakeWindowRemainingSec)}`
      : formatClockDuration(wakeWindowRemainingSec);
  }

  const views = [feedView, pumpView, diaperView, sleepView, foodView, playView, timerView, bathView];
  const visible = views.filter(v => settings.acts[v.id]);
  const anyQuestion = visible.some(v => v.question);
  // Single-column mobile layout: surface running timers first instead of a fixed
  // feed/pump/diaper/sleep order, so an active card isn't buried below a scroll.
  const cardOrder = isMobile
    ? [...visible].sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0))
    : visible;

  const activityArea = settings.layout === 'tiles' ? (
    <div className={`nursery-tilegrid${visible.length <= 2 ? ' two' : ''}`}>
      {visible.map(v => (
        <BigTile key={v.id} view={v} log={logs[v.id] || null} iconColor={iconColor} iconShape={shape} />
      ))}
    </div>
  ) : (
    <div className="nursery-grid">
      {cardOrder.map(v => (
        <ActivityCard key={v.id} view={v} log={logs[v.id] || null} iconColor={iconColor} iconShape={shape} dimmed={anyQuestion && !v.question} />
      ))}
    </div>
  );

  const isBabySleeping =
    sleepView.active ||
    (timerStatus ? wakeTimer(timerStatus, timerNow).kind === 'sleeping' : false);

  const wakeStatus = wakeLock.isActive
    ? t('Screen lock active')
    : wakeLock.isSupported
      ? t('Requesting wake lock...')
      : t('Wake lock not supported');

  return (
    <div className={stageClass} style={stageVars}>
      <style>{`* { -webkit-tap-highlight-color: transparent; }
        .nursery-stage input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; width: 28px; height: 28px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.25); cursor: pointer; }`}</style>

      {isRedShift ? (
        <div
          className="nursery-bg"
          aria-hidden="true"
          style={{
            background: 'radial-gradient(ellipse at 50% 0%, #210C0B 0%, #090606 68%)',
          }}
        />
      ) : (
        <SceneBackground settings={settings} onPhotoTint={setPhotoTint} />
      )}

      <div className="nursery-fg">
        <div className="nursery-topbar" style={{ justifyContent: 'space-between' }}>
          {isLandscape ? (
            <ClockBlock babyName={babyName} babies={clockBabies} selectedBabyId={selectedBaby?.id} onSelectBaby={handleSelectBaby} compact />
          ) : (
            <button
              type="button"
              className={`nursery-preset-chip${isRedShift ? ' active' : ''}`}
              aria-pressed={isRedShift}
              onClick={handleToggleRedShift}
            >
              {isRedShift ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              <span>{isRedShift ? t('Sage Night') : t('Red-Shift')}</span>
            </button>
          )}
          <div className="nursery-topbar-actions">
            {isLandscape && (
              <button
                type="button"
                className={`nursery-preset-chip${isRedShift ? ' active' : ''}`}
                aria-pressed={isRedShift}
                onClick={handleToggleRedShift}
              >
                {isRedShift ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
                <span>{isRedShift ? t('Sage Night') : t('Red-Shift')}</span>
              </button>
            )}
            <button type="button" className="nursery-ghost" onClick={() => setSettingsOpen(true)}>{t('Settings')}</button>
            <button type="button" className="nursery-ghost" onClick={handleExit}>{t('Exit')}</button>
          </div>
        </div>

        <div className="nursery-center">
          {!isLandscape && (
            <ClockBlock babyName={babyName} babies={clockBabies} selectedBabyId={selectedBaby?.id} onSelectBaby={handleSelectBaby} />
          )}
          {selectedBaby && (
            <div className={timerBlocksStyles.stack}>
              <TimerBlocks
                status={timerStatus}
                baby={selectedBaby}
                feeding={feedView.active}
                showWake={settings.timers.wake}
                showFeed={settings.timers.feed}
                showDiaper={settings.timers.diaper}
                iconColor={iconColor}
                iconShape={shape}
              />
              {settings.timers.wakeWindow && (!isBabySleeping || wakeWindowTimer !== null) && (
                <div className={`nursery-wake-strip${wakeWindowOverdue ? ' overdue' : ''}`} role="region" aria-label={t('Wake Window')}>
                  <div className="nursery-wake-meta">
                    <div>
                      <div className="nursery-wake-label">{t('Wake Window')}</div>
                      <div className="nursery-wake-time">
                        {wakeWindowTimer
                          ? `${wakeWindowDisplay}${wakeWindowTimer.isPaused ? ` · ${t('Paused')}` : wakeWindowOverdue ? ` ${t('overdue')}` : ` ${t('left')}`}`
                          : `${defaultWakeWindowMinutes}m`}
                      </div>
                    </div>
                  </div>
                  <div className="nursery-wake-actions">
                    {wakeWindowTimer ? (
                      <>
                        <button
                          type="button"
                          className="nursery-wake-btn"
                          onClick={() => {
                            if (!wakeWindowTimer.isPaused) {
                              void activeTimers.pauseTimer(wakeWindowTimer.id).catch(err => console.error(err));
                            } else {
                              chime.unlockAudio();
                              void activeTimers.resumeTimer(wakeWindowTimer.id).catch(err => console.error(err));
                            }
                          }}
                        >
                          {wakeWindowTimer.isPaused ? t('Resume') : t('Pause')}
                        </button>
                        <button
                          type="button"
                          className="nursery-wake-btn"
                          onClick={() => handleOpenFullscreen(wakeWindowTimer)}
                        >
                          {t('Fullscreen')}
                        </button>
                        <button
                          type="button"
                          className="nursery-wake-btn"
                          onClick={() => {
                            void activeTimers.cancelTimer(wakeWindowTimer.id).catch(err => console.error(err));
                          }}
                        >
                          {t('Dismiss')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="nursery-wake-btn primary"
                        onClick={() => {
                          chime.unlockAudio();
                          void activeTimers.startTimer({
                            babyId: selectedBaby.id,
                            kind: 'WAKE_WINDOW',
                            label: t('Wake Window'),
                            goalSeconds: defaultWakeWindowMinutes * 60,
                          }).catch(err => console.error(err));
                        }}
                      >
                        {t('Start')} ({defaultWakeWindowMinutes}m)
                      </button>
                    )}
                  </div>
                </div>
              )}
              {chime.needsIntervalUnlock && (
                <button
                  type="button"
                  onClick={chime.unlockAudio}
                  className="nursery-wake-btn primary"
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: '100%' }}
                >
                  <Volume2 size={14} aria-hidden="true" />
                  <span>{t('Tap to enable sound')}</span>
                </button>
              )}
              <MedicationStrip
                medications={medications}
                show={settings.timers.meds}
                iconColor={iconColor}
                onMarkGiven={handleMarkMedicationGiven}
              />
            </div>
          )}
          {selectedBaby && <div className="nursery-actscroll">{activityArea}</div>}
        </div>
      </div>

      {!isLandscape && (
        <div className="nursery-footer">
          <div className="m" style={{ textTransform: 'uppercase' }}>{t('Nursery Mode')}</div>
          {displayControls.showWakeLock && (
            <div className="l" style={{ textTransform: 'uppercase' }}>
              {wakeLock.isActive && <span className="nursery-dotlock" />}
              {wakeStatus}
            </div>
          )}
        </div>
      )}

      <UndoToast undo={undo} onUndo={handleUndo} onDismiss={dismissUndo} />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        updateSettings={updateSettings}
        wakeLockActive={wakeLock.isActive}
        wakeLockSupported={wakeLock.isSupported}
        onToggleWakeLock={() => (wakeLock.isActive ? wakeLock.release() : wakeLock.request())}
        fullscreenActive={fullscreen.isFullscreen}
        fullscreenSupported={fullscreen.isSupported}
        onToggleFullscreen={() => fullscreen.toggle()}
        photosEnabled={photosEnabled}
        showWakeLock={displayControls.showWakeLock}
        showFullscreen={displayControls.showFullscreen}
      />

      {selectedBaby && timersSheetOpen && (
        <div className={isRedShift ? 'nursery-red-shift' : 'dark'}>
          <TimersSheet
            isOpen={timersSheetOpen}
            onClose={() => setTimersSheetOpen(false)}
            babyId={selectedBaby.id}
            wakeWindowMinutes={defaultWakeWindowMinutes}
            snapshot={activeTimers.snapshot}
            now={timerNow}
            initialFocusCustom={true}
            initialRedShift={isRedShift}
            audioUnlocked={chime.audioUnlocked}
            onUnlockAudio={chime.unlockAudio}
            onTestSound={(sound) => chime.testSound(sound)}
            onOpenFullscreen={(timerId) => {
              chime.unlockAudio();
              setTimersSheetOpen(false);
              setFullscreenTimerId(timerId);
            }}
            onStart={async (input) => {
              chime.unlockAudio();
              return activeTimers.startTimer(input);
            }}
            onPause={activeTimers.pauseTimer}
            onResume={async (id) => {
              chime.unlockAudio();
              await activeTimers.resumeTimer(id);
            }}
            onSwitchPumpSide={activeTimers.switchPumpSide}
            onEdit={activeTimers.editTimer}
            onCancel={activeTimers.cancelTimer}
            onRequestConfirmStop={(timer) => {
              setTimersSheetOpen(false);
              setFullscreenTimerId(null);
              setConfirmTimer(timer);
            }}
          />
        </div>
      )}

      {fullscreenTimerId && (() => {
        const fsTimer = serverTimers.find((tm) => tm.id === fullscreenTimerId);
        if (!fsTimer) return null;
        return (
          <FullscreenTimerView
            timer={fsTimer}
            timers={serverTimers}
            onSelectTimer={(id) => setFullscreenTimerId(id)}
            now={timerNow}
            onClose={() => setFullscreenTimerId(null)}
            onPause={activeTimers.pauseTimer}
            onResume={async (id) => {
              chime.unlockAudio();
              await activeTimers.resumeTimer(id);
            }}
            onSwitchPumpSide={activeTimers.switchPumpSide}
            onEdit={activeTimers.editTimer}
            onCancel={activeTimers.cancelTimer}
            onRequestConfirmStop={(timer) => {
              setFullscreenTimerId(null);
              setConfirmTimer(timer);
            }}
            audioUnlocked={chime.audioUnlocked}
            onUnlockAudio={chime.unlockAudio}
            onTestSound={(sound) => chime.testSound(sound)}
            initialRedShift={isRedShift}
            manageWakeLock={false}
          />
        );
      })()}

      {confirmTimer && (
        <div className={isRedShift ? 'nursery-red-shift' : 'dark'}>
          <TimerConfirmSheet
            timer={confirmTimer}
            onClose={() => setConfirmTimer(null)}
            deleteAfterSave={activeTimers.deleteAfterSave}
            onSaved={() => {
              const kind = confirmTimer.kind.toLowerCase();
              setConfirmTimer(null);
              handleLog(kind, t('Logged'));
            }}
          />
        </div>
      )}
    </div>
  );
}
