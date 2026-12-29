'use client';

import React, { useEffect, useState, useRef, Suspense, useCallback } from 'react';
import '../../../(app)/[slug]/log-entry/no-activities.css';
import { ActiveBreastFeedResponse, ActiveActivityResponse, PhotoResponse } from '@/app/api/types';
import { Card } from "@/src/components/ui/card";
import { Baby as BabyIcon } from 'lucide-react';
import TimelineV2 from '@/src/components/Timeline/TimelineV2';
import SettingsModal from '@/src/components/modals/SettingsModal';
import { useBaby } from '../../../context/baby';
import { useFamily } from '@/src/context/family';
import { useLocalization } from '@/src/context/localization';
import { ActivityTileGroup } from '@/src/components/ActivityTileGroup';
import SleepForm from '@/src/components/forms/SleepForm';
import FeedForm from '@/src/components/forms/FeedForm';
import DiaperForm from '@/src/components/forms/DiaperForm';
import NoteForm from '@/src/components/forms/NoteForm';
import BathForm from '@/src/components/forms/BathForm';
import PumpForm from '@/src/components/forms/PumpForm';
import MeasurementForm from '@/src/components/forms/MeasurementForm';
import MilestoneForm from '@/src/components/forms/MilestoneForm';
import MedicineForm from '@/src/components/forms/MedicineForm';
import ActivityForm from '@/src/components/forms/ActivityForm';
import VaccineForm from '@/src/components/forms/VaccineForm';
import FoodForm from '@/src/components/forms/FoodForm';
import PhotoForm from '@/src/components/forms/PhotoForm';
import PhotoDetail from '@/src/components/PhotoDetail';
import { useParams, useSearchParams } from 'next/navigation';
import { NoBabySelected } from '@/src/components/ui/no-baby-selected';
import ActiveFeedBanner from '@/src/components/ActiveFeedBanner';
import ActiveActivityBanner from '@/src/components/ActiveActivityBanner';
import RemindersStrip from '@/src/components/RemindersStrip';
import { useActiveTimers } from '@/src/hooks/useActiveTimers';
import { AgeGuidanceCard } from '@/src/components/AgeGuidanceCard';
import { CarePulseCard } from '@/src/components/Gamification/CarePulseCard';
import { ScoreFeedbackPill, fetchLastScore } from '@/src/components/Gamification/ScoreFeedbackPill';
import type { LastScoreResult } from '@/src/lib/gamification/types';
import type { ReminderItem } from '@/src/lib/reminders/status';
import { fetchPhotosEnabled, fetchPhotos } from '@/src/utils/photoClientApi';
import { formatLocalDateTimeInput } from '@/src/utils/dateTimeInput';

function HomeContent(): React.ReactElement {
  const { selectedBaby, setSelectedBaby, sleepingBabies, setSleepingBabies, feedingBabies, setFeedingBabies, accountStatus, isAccountAuth, isCheckingAccountStatus } = useBaby();
  const activeTimers = useActiveTimers(selectedBaby?.id);
  const { family } = useFamily();
  const { t } = useLocalization();
  const params = useParams();
  const familySlug = params?.slug as string;
  const searchParams = useSearchParams();
  const dateParam = searchParams?.get('date') ?? null;
  const babyIdParam = searchParams?.get('babyId') ?? null;
  const openParam = searchParams?.get('open') ?? null;
  const medicineIdParam = searchParams?.get('medicineId') ?? null;

  // Optional ?date=YYYY-MM-DD deep link (e.g. from allergen entries) — invalid
  // or missing values fall back to today. Memoized on the param VALUE so the
  // Date identity (and thus TimelineV2's sync effect) only changes when the
  // date param itself changes, not on unrelated query updates.
  const initialTimelineDate = React.useMemo(() => {
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const [year, month, day] = dateParam.split('-').map(Number);
      const date = new Date(year, month - 1, day);
      if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
        return date;
      }
    }
    return undefined;
  }, [dateParam]);

  // Optional ?babyId= deep link — switch the selected baby when the link
  // targets a different one (e.g. a "View in log" allergen link). Keyed on
  // the param only: a manual baby switch must not snap back to the URL baby.
  useEffect(() => {
    if (!babyIdParam || babyIdParam === selectedBaby?.id) return;
    const selectBabyFromParam = async () => {
      try {
        const authToken = localStorage.getItem('authToken');
        const response = await fetch('/api/baby', {
          headers: authToken ? { 'Authorization': `Bearer ${authToken}` } : {},
        });
        if (!response.ok) return;
        const data = await response.json();
        if (data.success && Array.isArray(data.data)) {
          const baby = data.data.find((b: any) => b.id === babyIdParam && !b.inactive);
          if (baby) setSelectedBaby(baby);
        }
      } catch (error) {
        console.error('Error selecting baby from URL:', error);
      }
    };
    selectBabyFromParam();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [babyIdParam]);


  const [showSleepModal, setShowSleepModal] = useState(false);
  const [showFeedModal, setShowFeedModal] = useState(false);
  const [showDiaperModal, setShowDiaperModal] = useState(false);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [showBathModal, setShowBathModal] = useState(false);
  const [showPumpModal, setShowPumpModal] = useState(false);
  const [showMeasurementModal, setShowMeasurementModal] = useState(false);
  const [showMilestoneModal, setShowMilestoneModal] = useState(false);
  const [showMedicineModal, setShowMedicineModal] = useState(false);
  const [initialMedicineId, setInitialMedicineId] = useState<string | undefined>(undefined);
  const [initialMedicineIsSupplement, setInitialMedicineIsSupplement] = useState<boolean | undefined>(undefined);
  const [initialScheduledFor, setInitialScheduledFor] = useState<string | undefined>(undefined);
  const [initialSlotLabel, setInitialSlotLabel] = useState<string | undefined>(undefined);
  const [quickPrefillTime, setQuickPrefillTime] = useState<string | null>(null);
  const [scoreFeedback, setScoreFeedback] = useState<LastScoreResult | null>(null);
  const scoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasHandledOpenParamRef = useRef(false);

  const showScoreFeedback = useCallback(async (logId: string | null | undefined) => {
    if (!logId) return;
    const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
    const res = await fetchLastScore(logId, tz);
    if (!res) return;
    setScoreFeedback(res);
    if (scoreTimerRef.current) clearTimeout(scoreTimerRef.current);
    scoreTimerRef.current = setTimeout(() => setScoreFeedback(null), 4500);
  }, []);

  // Optional ?open=feed|diaper|pump|medicine&medicineId=... deep link — handle once on load
  // after the target baby is active so forms open against the right baby.
  useEffect(() => {
    if (hasHandledOpenParamRef.current || !openParam || !selectedBaby?.id) return;
    if (babyIdParam && selectedBaby.id !== babyIdParam) return;

    hasHandledOpenParamRef.current = true;
    switch (openParam) {
      case 'feed':
        setShowFeedModal(true);
        break;
      case 'diaper':
        setShowDiaperModal(true);
        break;
      case 'pump':
        setShowPumpModal(true);
        break;
      case 'medicine':
        setInitialMedicineId(medicineIdParam || undefined);
        setInitialMedicineIsSupplement(undefined);
        setShowMedicineModal(true);
        break;
      case 'timers':
        window.dispatchEvent(new CustomEvent('openTimersSheet'));
        break;
      default:
        break;
    }
  }, [openParam, medicineIdParam, babyIdParam, selectedBaby?.id]);
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [showVaccineModal, setShowVaccineModal] = useState<boolean>(false);
  const [showFoodModal, setShowFoodModal] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [photosEnabled, setPhotosEnabled] = useState(false);
  const [detailPhoto, setDetailPhoto] = useState<PhotoResponse | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [localTime, setLocalTime] = useState<string>('');
  const [sleepStartTime, setSleepStartTime] = useState<Record<string, Date>>({});
  const [lastSleepEndTime, setLastSleepEndTime] = useState<Record<string, Date>>({});
  const [lastFeedTime, setLastFeedTime] = useState<Record<string, Date>>({});
  const [lastFeedEndTime, setLastFeedEndTime] = useState<Record<string, Date>>({});
  const [lastDiaperTime, setLastDiaperTime] = useState<Record<string, Date>>({});
  const [lastPumpTime, setLastPumpTime] = useState<Record<string, Date>>({});

  // Check whether the Photos feature is enabled for this deployment
  useEffect(() => {
    fetchPhotosEnabled().then(setPhotosEnabled);
  }, []);

  // Open the PhotoDetail drawer for a photo tapped inside the Photo Library tab
  const handleOpenPhoto = useCallback(async (photoId: string) => {
    if (!selectedBaby?.id) return;
    try {
      const result = await fetchPhotos({ babyId: selectedBaby.id });
      const photo = result.photos.find((p) => p.id === photoId);
      if (photo) {
        setDetailPhoto(photo);
      }
    } catch (error) {
      console.error('Error fetching photo:', error);
    }
  }, [selectedBaby?.id]);

  const [activeFeedData, setActiveFeedData] = useState<ActiveBreastFeedResponse | null>(null);
  const [feedStartTime, setFeedStartTime] = useState<Record<string, Date>>({});
  const [activeActivityData, setActiveActivityData] = useState<ActiveActivityResponse | null>(null);
  const [activityPrefillData, setActivityPrefillData] = useState<{
    startTime: string;
    durationMinutes: number;
    playType: string;
    subCategory: string | null;
    notes: string | null;
  } | null>(null);

  // Sleep status is now provided by TimelineV2 via onLatestStatusReady callback

  // Check for active breastfeed sessions
  const checkFeedStatus = useCallback(async (babyId: string) => {
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/active-breastfeed?babyId=${babyId}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        }
      });
      if (!response.ok) return;

      const data = await response.json();
      if (data.success && data.data) {
        setActiveFeedData(data.data);
        setFeedingBabies((prev: Set<string>) => {
          const newSet = new Set(prev);
          newSet.add(babyId);
          return newSet;
        });
        setFeedStartTime((prev: Record<string, Date>) => ({
          ...prev,
          [babyId]: new Date(data.data.sessionStartTime)
        }));
      } else {
        setActiveFeedData(null);
        setFeedingBabies((prev: Set<string>) => {
          const newSet = new Set(prev);
          newSet.delete(babyId);
          return newSet;
        });
      }
    } catch (error) {
      console.error('Error checking feed status:', error);
    }
  }, [setFeedingBabies]);

  // Check for active activity sessions
  const checkActivityStatus = useCallback(async (babyId: string) => {
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/active-activity?babyId=${babyId}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        }
      });
      if (!response.ok) return;

      const data = await response.json();
      if (data.success && data.data) {
        setActiveActivityData(data.data);
      } else {
        setActiveActivityData(null);
      }
    } catch (error) {
      console.error('Error checking activity status:', error);
    }
  }, []);

  // Timeline data fetching is now owned by TimelineV2 component
  // Use refreshTrigger to signal TimelineV2 to re-fetch after form submissions
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const triggerRefresh = useCallback(() => {
    setRefreshTrigger(prev => prev + 1);
  }, []);

  // Update unlock timer on any activity
  const updateUnlockTimer = () => {
    const unlockTime = localStorage.getItem('unlockTime');
    if (unlockTime) {
      localStorage.setItem('unlockTime', Date.now().toString());
    }
  };

  const refreshLocalTime = useCallback(() => {
    setLocalTime(formatLocalDateTimeInput(new Date()));
  }, []);

  useEffect(() => {
    refreshLocalTime();

    const interval = setInterval(refreshLocalTime, 60000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshLocalTime();
      }
    };

    const handleWindowFocus = () => {
      refreshLocalTime();
    };

    window.addEventListener('click', updateUnlockTimer);
    window.addEventListener('keydown', updateUnlockTimer);
    window.addEventListener('mousemove', updateUnlockTimer);
    window.addEventListener('touchstart', updateUnlockTimer);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('click', updateUnlockTimer);
      window.removeEventListener('keydown', updateUnlockTimer);
      window.removeEventListener('mousemove', updateUnlockTimer);
      window.removeEventListener('touchstart', updateUnlockTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [refreshLocalTime]);

  useEffect(() => {
    const initializeData = async () => {
      if (selectedBaby?.id) {
        // Timeline data and sleep status are now handled by TimelineV2
        await checkFeedStatus(selectedBaby.id);
        await checkActivityStatus(selectedBaby.id);
      }
    };

    initializeData();
  }, [selectedBaby, checkFeedStatus, checkActivityStatus]);

  // Sleep status changes are now handled by handleLatestStatusReady callback from TimelineV2

  // Poll only for active feed/activity status (timeline polling is handled by TimelineV2)
  useEffect(() => {
    if (!selectedBaby?.id) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkFeedStatus(selectedBaby.id);
        checkActivityStatus(selectedBaby.id);
      }
    };

    const poll = setInterval(() => {
      checkFeedStatus(selectedBaby.id);
      checkActivityStatus(selectedBaby.id);
    }, 30000); // Check every 30 seconds

    window.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(poll);
      window.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [selectedBaby?.id, checkFeedStatus, checkActivityStatus]);

  // Active breastfeed action handlers
  const handleFeedSwitch = async () => {
    if (!activeFeedData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      await fetch(`/api/active-breastfeed?id=${activeFeedData.id}&action=switch`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
      });
      await checkFeedStatus(selectedBaby.id);
    } catch (error) {
      console.error('Error switching feed side:', error);
    }
  };

  const handleFeedSwap = async () => {
    if (!activeFeedData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      await fetch(`/api/active-breastfeed?id=${activeFeedData.id}&action=swap`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
      });
      await checkFeedStatus(selectedBaby.id);
    } catch (error) {
      console.error('Error correcting feed side:', error);
    }
  };

  const handleFeedPause = async () => {
    if (!activeFeedData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      await fetch(`/api/active-breastfeed?id=${activeFeedData.id}&action=pause`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
      });
      await checkFeedStatus(selectedBaby.id);
    } catch (error) {
      console.error('Error pausing feed:', error);
    }
  };

  const handleFeedResume = async (side: 'LEFT' | 'RIGHT') => {
    if (!activeFeedData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      await fetch(`/api/active-breastfeed?id=${activeFeedData.id}&action=resume`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
        body: JSON.stringify({ side }),
      });
      await checkFeedStatus(selectedBaby.id);
    } catch (error) {
      console.error('Error resuming feed:', error);
    }
  };

  const handleFeedEnd = async () => {
    if (!activeFeedData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      await fetch(`/api/active-breastfeed?id=${activeFeedData.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
      });
      setActiveFeedData(null);
      setFeedingBabies((prev: Set<string>) => {
        const newSet = new Set(prev);
        newSet.delete(selectedBaby.id);
        return newSet;
      });
      triggerRefresh();
    } catch (error) {
      console.error('Error ending feed:', error);
    }
  };

  // Active activity action handlers
  const handleActivityStart = async (playType: string, subCategory: string, notes: string, existingDurationSeconds: number) => {
    if (!selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch('/api/active-activity', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
        body: JSON.stringify({
          babyId: selectedBaby.id,
          playType,
          subCategory: subCategory || null,
          notes: notes || null,
          existingDuration: existingDurationSeconds,
        }),
      });
      if (response.ok) {
        await checkActivityStatus(selectedBaby.id);
      }
    } catch (error) {
      console.error('Error starting activity timer:', error);
    }
  };

  const handleActivityPause = async () => {
    if (!activeActivityData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      await fetch(`/api/active-activity?id=${activeActivityData.id}&action=pause`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
      });
      await checkActivityStatus(selectedBaby.id);
    } catch (error) {
      console.error('Error pausing activity:', error);
    }
  };

  const handleActivityResume = async () => {
    if (!activeActivityData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      await fetch(`/api/active-activity?id=${activeActivityData.id}&action=resume`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
      });
      await checkActivityStatus(selectedBaby.id);
    } catch (error) {
      console.error('Error resuming activity:', error);
    }
  };

  const handleActivityEnd = async () => {
    if (!activeActivityData || !selectedBaby?.id) return;
    try {
      const authToken = localStorage.getItem('authToken');
      const response = await fetch(`/api/active-activity?id=${activeActivityData.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken && { 'Authorization': `Bearer ${authToken}` })
        },
      });
      const data = await response.json();
      if (data.success && data.data) {
        setActivityPrefillData({
          startTime: data.data.sessionStartTime,
          durationMinutes: Math.ceil(data.data.duration / 60),
          playType: data.data.playType,
          subCategory: data.data.subCategory,
          notes: data.data.notes,
        });
        setShowActivityModal(true);
      }
      setActiveActivityData(null);
    } catch (error) {
      console.error('Error ending activity:', error);
    }
  };

  // Receive latest status data from TimelineV2
  const handleLatestStatusReady = useCallback((data: import('@/src/components/Timeline/types').LatestStatusData) => {
    if (!selectedBaby?.id) return;

    if (data.lastFeedTime) {
      setLastFeedTime(prev => ({ ...prev, [selectedBaby.id]: data.lastFeedTime! }));
    }
    // Always sync (set or clear) so a stale end time from an older breast feed
    // doesn't linger after a feed with no end time (e.g. bottle) becomes the latest
    setLastFeedEndTime(prev => {
      const next = { ...prev };
      if (data.lastFeedEndTime) {
        next[selectedBaby.id] = data.lastFeedEndTime;
      } else {
        delete next[selectedBaby.id];
      }
      return next;
    });
    if (data.lastDiaperTime) {
      setLastDiaperTime(prev => ({ ...prev, [selectedBaby.id]: data.lastDiaperTime! }));
    }
    setLastPumpTime(prev => {
      const next = { ...prev };
      if (data.lastPumpTime) {
        next[selectedBaby.id] = data.lastPumpTime;
      } else {
        delete next[selectedBaby.id];
      }
      return next;
    });
    if (data.lastSleepEndTime) {
      setLastSleepEndTime(prev => ({ ...prev, [selectedBaby.id]: data.lastSleepEndTime! }));
    }

    // Update sleeping babies set
    if (data.ongoingSleep) {
      setSleepingBabies((prev: Set<string>) => {
        const newSet = new Set(prev);
        newSet.add(selectedBaby.id);
        return newSet;
      });
      setSleepStartTime((prev: Record<string, Date>) => ({
        ...prev,
        [selectedBaby.id]: new Date(data.ongoingSleep!.startTime)
      }));
    } else {
      setSleepingBabies((prev: Set<string>) => {
        const newSet = new Set(prev);
        newSet.delete(selectedBaby.id);
        return newSet;
      });
      setSleepStartTime((prev: Record<string, Date>) => {
        const newState = { ...prev };
        delete newState[selectedBaby.id];
        return newState;
      });
    }
  }, [selectedBaby?.id]);

  return (
    <div className="relative isolate mx-auto max-w-4xl space-y-2 pb-6">
      {/* Quick Log Grid (top for instant mobile thumb access) */}
      {selectedBaby?.id && (
        <ActivityTileGroup
          selectedBaby={selectedBaby}
          sleepingBabies={sleepingBabies}
          feedingBabies={feedingBabies}
          activeKinds={new Set([
            ...(sleepingBabies.has(selectedBaby.id) ? ['sleep'] : []),
            ...(feedingBabies.has(selectedBaby.id) ? ['feed'] : []),
            ...(activeTimers.snapshot?.timers ?? []).map((tm) => tm.kind.toLowerCase()),
            ...((activeTimers.snapshot?.timers ?? []).some((tm) => tm.kind === 'CUSTOM')
              ? ['timer']
              : []),
          ])}
          activeCustomTimerCount={
            (activeTimers.snapshot?.timers ?? []).filter((tm) => tm.kind === 'CUSTOM').length
          }
          onTimerClick={() => {
            window.dispatchEvent(
              new CustomEvent('openTimersSheet', { detail: { focusCustom: true } })
            );
          }}
          onQuickStartTimer={(activityKey) => {
            if (!selectedBaby?.id) return;
            if (activityKey === 'sleep') {
              setShowSleepModal(true);
            } else if (activityKey === 'feed') {
              setShowFeedModal(true);
            } else if (activityKey === 'pump') {
              void activeTimers.startTimer({ babyId: selectedBaby.id, kind: 'PUMP', label: t('Pump'), activeSide: 'BOTH', goalSeconds: 15 * 60 }).catch(() => setShowPumpModal(true));
            } else if (activityKey === 'play') {
              void activeTimers.startTimer({ babyId: selectedBaby.id, kind: 'PLAY', playType: 'TUMMY_TIME', label: t('Tummy Time'), goalSeconds: 10 * 60 }).catch(() => setShowActivityModal(true));
            } else if (activityKey === 'bath') {
              void activeTimers.startTimer({ babyId: selectedBaby.id, kind: 'BATH', label: t('Bath') }).catch(() => setShowBathModal(true));
            }
          }}
          sleepStartTime={sleepStartTime}
          lastSleepEndTime={lastSleepEndTime}
          lastFeedTime={lastFeedTime}
          lastFeedEndTime={lastFeedEndTime}
          lastDiaperTime={lastDiaperTime}
          lastPumpTime={lastPumpTime}
          feedStartTime={feedStartTime}
          updateUnlockTimer={updateUnlockTimer}
          onSleepClick={() => setShowSleepModal(true)}
          onFeedClick={() => {
            // Auto-pause the timer when opening the End Feed form
            if (selectedBaby?.id && feedingBabies.has(selectedBaby.id) && activeFeedData && !activeFeedData.isPaused) {
              handleFeedPause();
            }
            setShowFeedModal(true);
          }}
          onDiaperClick={() => setShowDiaperModal(true)}
          onNoteClick={() => setShowNoteModal(true)}
          onBathClick={() => setShowBathModal(true)}
          onPumpClick={() => setShowPumpModal(true)}
          onMeasurementClick={() => setShowMeasurementModal(true)}
          onMilestoneClick={() => setShowMilestoneModal(true)}
          onMedicineClick={() => {
            setInitialMedicineId(undefined);
            setInitialMedicineIsSupplement(undefined);
            setShowMedicineModal(true);
          }}
          onPlayClick={() => setShowActivityModal(true)}
          onVaccineClick={() => setShowVaccineModal(true)}
          onFoodClick={() => setShowFoodModal(true)}
          onPhotoClick={() => setShowPhotoModal(true)}
          photosEnabled={photosEnabled}
        />
      )}

      {/* Active Breastfeed Banner */}
      {selectedBaby?.id && activeFeedData && (
        <ActiveFeedBanner
          activeFeed={activeFeedData}
          onSwitch={handleFeedSwitch}
          onPause={handleFeedPause}
          onResume={handleFeedResume}
          onEnd={handleFeedEnd}
          onOpenForm={() => setShowFeedModal(true)}
        />
      )}

      {/* Active Activity Banner */}
      {selectedBaby?.id && activeActivityData && (
        <ActiveActivityBanner
          activeActivity={activeActivityData}
          onPause={handleActivityPause}
          onResume={handleActivityResume}
          onEnd={handleActivityEnd}
          onOpenForm={() => setShowActivityModal(true)}
        />
      )}

      {/* Care Team Rhythm Pulse (hidden when gamification is disabled) */}
      {selectedBaby?.id && familySlug && (
        <CarePulseCard familySlug={familySlug} refreshKey={refreshTrigger} />
      )}

      {/* Compact Two-Row Reminders (Needs attention + expandable Upcoming & on track) */}
      {selectedBaby?.id && (
        <RemindersStrip
          babyId={selectedBaby.id}
          refreshKey={refreshTrigger}
          onSlotChanged={triggerRefresh}
          onQuickPrefill={(item, isoTime) => {
            setQuickPrefillTime(isoTime);
            if (item.kind === 'feed') {
              if (feedingBabies.has(selectedBaby.id) && activeFeedData && !activeFeedData.isPaused) {
                handleFeedPause();
              }
              setShowFeedModal(true);
            } else if (item.kind === 'medicine') {
              setInitialMedicineId(item.medicineId);
              setInitialMedicineIsSupplement(item.isSupplement);
              setInitialScheduledFor(item.activeSlotKey ?? undefined);
              setShowMedicineModal(true);
            } else if (item.kind === 'diaper') {
              setShowDiaperModal(true);
            }
          }}
          onQuickLogged={(createdId) => {
            triggerRefresh();
            void showScoreFeedback(createdId);
          }}
          onLogReminder={(item: ReminderItem, slot) => {
            setQuickPrefillTime(null);
            if (item.kind === 'feed') {
              if (feedingBabies.has(selectedBaby.id) && activeFeedData && !activeFeedData.isPaused) {
                handleFeedPause();
              }
              setShowFeedModal(true);
            } else if (item.kind === 'diaper') {
              setShowDiaperModal(true);
            } else if (item.kind === 'pump') {
              setShowPumpModal(true);
            } else if (item.kind === 'medicine') {
              const targetSlotKey = slot?.slotKey ?? item.activeSlotKey ?? undefined;
              const days = item.habitDays ?? [];
              const todayKey = days[days.length - 1]?.dateKey;
              const yesterdayKey = days[days.length - 2]?.dateKey;
              const targetDateKey = slot?.dateKey ?? item.activeSlotDateKey ?? undefined;
              const targetTime = slot?.label ?? slot?.time ?? item.activeSlotTime ?? undefined;
              let slotLabel: string | undefined;
              if (targetTime) {
                if (targetDateKey && targetDateKey === yesterdayKey) {
                  slotLabel = `${t('Yesterday')} ${targetTime}`;
                } else if (targetDateKey && targetDateKey === todayKey) {
                  slotLabel = `${t('Today')} ${targetTime}`;
                } else if (targetDateKey) {
                  slotLabel = `${targetDateKey} ${targetTime}`;
                } else {
                  slotLabel = targetTime;
                }
              }
              setInitialMedicineId(item.medicineId);
              setInitialMedicineIsSupplement(item.isSupplement);
              setInitialScheduledFor(targetSlotKey);
              setInitialSlotLabel(slotLabel);
              setShowMedicineModal(true);
            }
          }}
        />
      )}

      {scoreFeedback && <ScoreFeedbackPill score={scoreFeedback} />}

      {/* Actionable Age-Based Guidance Card */}
      {selectedBaby?.id && selectedBaby.birthDate && (
        <AgeGuidanceCard
          babyId={selectedBaby.id}
          birthDate={selectedBaby.birthDate}
          currentWakeWindowMinutes={(selectedBaby as { wakeWindowMinutes?: number | null }).wakeWindowMinutes}
          onUpdateBaby={async (patch) => {
            const token = typeof window !== 'undefined' ? localStorage.getItem('authToken') : null;
            const res = await fetch('/api/baby', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({ id: selectedBaby.id, ...patch }),
            });
            const json = await res.json().catch(() => ({}));
            if (res.ok && json.success && json.data) {
              setSelectedBaby(json.data);
              triggerRefresh();
            }
          }}
          onStartWakeWindow={async (goalMinutes) => {
            await activeTimers.startTimer({
              babyId: selectedBaby.id,
              kind: 'WAKE_WINDOW',
              label: t('Wake Window'),
              goalSeconds: goalMinutes * 60,
            });
          }}
          onLogMilestone={() => setShowMilestoneModal(true)}
          onLogFood={() => setShowFoodModal(true)}
        />
      )}

      {/* Timeline Section */}
      {selectedBaby?.id && (
        <Card className="relative z-0 mx-4 overflow-hidden rounded-[14px] border border-border bg-surface shadow-none backdrop-blur-none">
          <TimelineV2
            babyId={selectedBaby.id}
            refreshTrigger={refreshTrigger}
            initialDate={initialTimelineDate}
            feedTimerTypes={selectedBaby.feedTimerTypes}
            onLatestStatusReady={handleLatestStatusReady}
          />
        </Card>
      )}

      {/* No Baby Selected Screen or Account Setup Needed */}
      {!selectedBaby && (
        <div className="h-full">
          {isCheckingAccountStatus ? (
            <div className="flex flex-col items-center justify-center h-[calc(100vh-192px)] text-center bg-white border-t border-gray-200">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-indigo-100 flex items-center justify-center animate-pulse">
                <BabyIcon className="h-8 w-8 text-indigo-600" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-medium text-gray-900 mb-1">{t('Loading')}...</h3>
              <p className="text-sm text-gray-500">
                {t('Checking your account status')}
              </p>
            </div>
          ) : isAccountAuth && accountStatus && !accountStatus.hasFamily ? (
            <div className="flex flex-col items-center justify-center h-[calc(100vh-192px)] text-center bg-white border-t border-gray-200">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-green-100 flex items-center justify-center">
                <BabyIcon className="h-8 w-8 text-green-600" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-medium text-gray-900 mb-1">{t('Family Setup Required')}</h3>
              <p className="text-sm text-gray-500 mb-4">
                {t('Welcome')} {accountStatus.firstName}! {t('You need to set up your family before you can start tracking activities.')}
              </p>
              <button
                onClick={() => window.location.href = '/account/family-setup'}
                className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
              >
                {t('Set up your family')}
              </button>
            </div>
          ) : isAccountAuth && accountStatus && !accountStatus.verified ? (
            <div className="flex flex-col items-center justify-center h-[calc(100vh-192px)] text-center bg-white border-t border-gray-200">
              <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-yellow-100 flex items-center justify-center">
                <BabyIcon className="h-8 w-8 text-yellow-600" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-medium text-gray-900 mb-1">{t('Email Verification Required')}</h3>
              <p className="text-sm text-gray-500 mb-4">
                {t('Welcome')} {accountStatus.firstName}! {t('Please verify your email address to continue.')}
              </p>
              <p className="text-xs text-gray-400">
                {t('Check your inbox for a verification link, or click your account button to resend the email.')}
              </p>
            </div>
          ) : (
            <NoBabySelected />
          )}
        </div>
      )}

      {/* Forms */}
      {/* Sleep Form */}
      <SleepForm
        isOpen={showSleepModal}
        onClose={async () => {
          setShowSleepModal(false);
        }}
        isSleeping={selectedBaby?.id ? sleepingBabies.has(selectedBaby.id) : false}
        onSleepToggle={() => {
          if (selectedBaby?.id) {
            setSleepingBabies((prev: Set<string>) => {
              const newSet = new Set(prev);
              if (newSet.has(selectedBaby.id)) {
                newSet.delete(selectedBaby.id);
              } else {
                newSet.add(selectedBaby.id);
              }
              return newSet;
            });
          }
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Feed Form */}
      <FeedForm
        isOpen={showFeedModal}
        onClose={() => {
          setShowFeedModal(false);
          setQuickPrefillTime(null);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={quickPrefillTime || localTime}
        isFeeding={selectedBaby?.id ? feedingBabies.has(selectedBaby.id) : false}
        activeFeedData={activeFeedData}
        onFeedToggle={() => {
          if (selectedBaby?.id) {
            checkFeedStatus(selectedBaby.id);
          }
        }}
        onSwitch={handleFeedSwitch}
        onPause={handleFeedPause}
        onResume={handleFeedResume}
        onSwap={handleFeedSwap}
        onSuccess={async () => {
          if (selectedBaby?.id) {
            triggerRefresh();
            await checkFeedStatus(selectedBaby.id);
          }
        }}
      />
      
      {/* Diaper Form */}
      <DiaperForm
        isOpen={showDiaperModal}
        onClose={() => {
          setShowDiaperModal(false);
          setQuickPrefillTime(null);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={quickPrefillTime || localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Note Form */}
      <NoteForm
        isOpen={showNoteModal}
        onClose={() => {
          setShowNoteModal(false);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Bath Form */}
      <BathForm
        isOpen={showBathModal}
        onClose={() => {
          setShowBathModal(false);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Pump Form */}
      <PumpForm
        isOpen={showPumpModal}
        onClose={() => {
          setShowPumpModal(false);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Measurement Form */}
      <MeasurementForm
        isOpen={showMeasurementModal}
        onClose={() => {
          setShowMeasurementModal(false);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Milestone Form */}
      <MilestoneForm
        isOpen={showMilestoneModal}
        onClose={() => {
          setShowMilestoneModal(false);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Medicine Form */}
      <MedicineForm
        isOpen={showMedicineModal}
        onClose={() => {
          setShowMedicineModal(false);
          setQuickPrefillTime(null);
          setInitialMedicineId(undefined);
          setInitialMedicineIsSupplement(undefined);
          setInitialScheduledFor(undefined);
          setInitialSlotLabel(undefined);
        }}
        babyId={selectedBaby?.id}
        initialTime={quickPrefillTime || localTime}
        initialMedicineId={initialMedicineId}
        initialIsSupplement={initialMedicineIsSupplement}
        initialScheduledFor={initialScheduledFor}
        initialSlotLabel={initialSlotLabel}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />
      
      {/* Activity Form */}
      <ActivityForm
        isOpen={showActivityModal}
        onClose={() => {
          setShowActivityModal(false);
          setActivityPrefillData(null);
        }}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        activeActivityData={activeActivityData}
        onStartTimer={handleActivityStart}
        onStartCountdownTimer={async ({ playType, label, subCategory, notes, goalSeconds }) => {
          if (!selectedBaby?.id) return;
          await activeTimers.startTimer({
            babyId: selectedBaby.id,
            kind: playType === 'CUSTOM' ? 'CUSTOM' : 'PLAY',
            playType,
            label: label || undefined,
            subCategory: subCategory || null,
            notes: notes || null,
            goalSeconds,
          });
        }}
        onPauseTimer={handleActivityPause}
        onResumeTimer={handleActivityResume}
        onEndTimer={handleActivityEnd}
        prefillData={activityPrefillData}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
            checkActivityStatus(selectedBaby.id);
          }
        }}
      />

      {/* Vaccine Form */}
      <VaccineForm
        isOpen={showVaccineModal}
        onClose={() => setShowVaccineModal(false)}
        babyId={selectedBaby?.id || ''}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />

      {/* Food Form */}
      <FoodForm
        isOpen={showFoodModal}
        onClose={() => setShowFoodModal(false)}
        babyId={selectedBaby?.id}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />

      {/* Photo Form */}
      <PhotoForm
        isOpen={showPhotoModal}
        onClose={() => setShowPhotoModal(false)}
        babyId={selectedBaby?.id}
        initialTime={localTime}
        onSuccess={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
        onOpenPhoto={handleOpenPhoto}
      />

      {/* Photo Detail */}
      <PhotoDetail
        isOpen={!!detailPhoto}
        onClose={() => setDetailPhoto(null)}
        photo={detailPhoto}
        onChanged={() => {
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
      />

      {/* Settings Modal */}
      <SettingsModal
        open={showSettingsModal}
        onClose={() => {
          setShowSettingsModal(false);
          if (selectedBaby?.id) {
            triggerRefresh();
          }
        }}
        variant="settings"
      />
    </div>
  );
}

export default function Home() {
  const { t } = useLocalization();
  
  return (
    <Suspense fallback={<div>{t('Loading')}...</div>}>
      <HomeContent />
    </Suspense>
  );
}
