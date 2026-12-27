import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Sun,
  Eye,
  EyeOff,
} from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';
import { DiaperIcon } from '@/src/components/ui/activity-icon/custom-svgs';
import { Button } from '@/src/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/src/components/ui/popover';
import { Calendar as CalendarComponent } from '@/src/components/ui/calendar';
import { FilterType, TimelineFilterKey, ActivityType } from '../types';
import TimelineV2Heatmap from './TimelineV2Heatmap';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { formatDateLong } from '@/src/utils/dateFormat';
import { convertVolume } from '@/src/utils/unit-conversion';
import { aggregateFeedStats } from '@/src/utils/feedStatsUtils';
import { formatAmountsByUnit, isFoodLogActivity } from '@/src/utils/foodLogUtils';
import { useUnit } from '@/src/hooks/useUnit';
import { fetchPhotosEnabled } from '@/src/utils/photoClientApi';
import { countUniquePhotoIds } from '@/src/utils/photoUtils';
import { isDirtyDiaper, isWetDiaper } from '@/src/utils/diaperStats';
import { formatAmount } from '@/src/utils/formatAmount';

import './TimelineV2DailyStats.css';

interface TimelineV2DailyStatsProps {
  activities: ActivityType[];
  /** Activities from the surrounding days too, so breast-feed sessions that span midnight group correctly. Falls back to activities. */
  windowActivities?: ActivityType[];
  heatmapActivities: ActivityType[];
  date: Date;
  isLoading?: boolean;
  activeFilters: TimelineFilterKey[];
  onDateChange: (days: number) => void;
  onDateSelection: (date: Date) => void;
  onToggleFilter: (filter: TimelineFilterKey) => void;
  onClearFilters: () => void;
  isHeatmapVisible: boolean;
  onHeatmapToggle: () => void;
  breastMilkBalance?: string;
  defaultBottleUnit?: string;
  enableBreastMilkTracking?: boolean;
}

interface StatTile {
  filter: FilterType;
  label: string;
  value: string;
  icon: React.ReactNode;
  iconCssColor: string;
  /** Overrides the default filter-toggle behavior when the tile is tapped (e.g. navigating away). */
  onClick?: () => void;
}

const TimelineV2DailyStats: React.FC<TimelineV2DailyStatsProps> = ({
  activities,
  windowActivities,
  heatmapActivities,
  date,
  isLoading = false,
  activeFilters,
  onDateChange,
  onDateSelection,
  onToggleFilter,
  onClearFilters,
  isHeatmapVisible,
  onHeatmapToggle,
  breastMilkBalance,
  defaultBottleUnit,
  enableBreastMilkTracking = true
}) => {
  const { t } = useLocalization();
  const { unitSymbol } = useUnit();
  const { dateFormat } = useTimezone();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [photosEnabled, setPhotosEnabled] = useState(false);
  const [portalReady, setPortalReady] = useState(false);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  useEffect(() => {
    fetchPhotosEnabled().then(setPhotosEnabled);
  }, []);

  // Helper function to format minutes into hours and minutes
  const formatMinutes = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours}h ${mins}${t('min')}`;
  };

  // Calculate stats and create dynamic tiles
  const statTiles = useMemo(() => {
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);
    
    let totalSleepMinutes = 0;
    let wetCount = 0;
    let dirtyCount = 0;
    let poopCount = 0;
    const preferredUnit = defaultBottleUnit || 'OZ';
    const medicineStats: Record<string, { count: number, total: number, unit: string }> = {};
    const supplementStats: Record<string, { count: number, total: number, unit: string }> = {};
    let noteCount = 0;
    let bathCount = 0;
    let pumpCount = 0;
    let pumpTotal = 0;
    let milestoneCount = 0;
    let measurementCount = 0;
    let playCount = 0;
    let totalPlayMinutes = 0;
    let vaccineCount = 0;
    let awakeMinutes = 0;

    const PLAY_TYPES = ['TUMMY_TIME', 'INDOOR_PLAY', 'OUTDOOR_PLAY', 'WALK', 'CUSTOM'];

    activities.forEach(activity => {
      // Food logs (issue #203 / #247) - counted by aggregateFeedStats as solids
      if (isFoodLogActivity(activity)) {
        return; // Skip further checks for this activity
      }

      // Play activities - check before sleep since both have duration, startTime, type
      if ('activities' in activity && 'type' in activity && PLAY_TYPES.includes((activity as any).type)) {
        const time = new Date((activity as any).startTime);
        if (time >= startOfDay && time <= endOfDay) {
          playCount++;
          if ((activity as any).duration) {
            totalPlayMinutes += (activity as any).duration;
          }
        }
        return; // Skip further checks for this activity
      }

      // Sleep activities (exclude pump activities which also have duration and startTime)
      if ('duration' in activity && 'startTime' in activity &&
          'type' in activity && // Sleep activities have type (NAP or NIGHT_SLEEP)
          !('leftAmount' in activity || 'rightAmount' in activity)) { // Exclude pump activities
        const startTime = new Date(activity.startTime);
        const endTime = 'endTime' in activity && activity.endTime ? new Date(activity.endTime) : null;
        
        if (endTime) {
          const overlapStart = Math.max(startTime.getTime(), startOfDay.getTime());
          const overlapEnd = Math.min(endTime.getTime(), endOfDay.getTime());
          
          if (overlapEnd > overlapStart) {
            const overlapMinutes = Math.floor((overlapEnd - overlapStart) / (1000 * 60));
            totalSleepMinutes += overlapMinutes;
          }
        }
      }
      
      // Diaper activities
      if ('condition' in activity && 'type' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          // Count wet and dirty diapers. BOTH counts as both; DRY as neither.
          if (isWetDiaper(activity.type)) {
            wetCount++;
          }
          if (isDirtyDiaper(activity.type)) {
            dirtyCount++;
            poopCount++;
          }
        }
      }
      
      // Medicine and supplement activities
      if ('doseAmount' in activity && 'medicineId' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          // Determine if supplement
          const isSupplement = 'medicine' in activity && activity.medicine && typeof activity.medicine === 'object' && 'isSupplement' in activity.medicine && (activity.medicine as any).isSupplement;
          const targetStats = isSupplement ? supplementStats : medicineStats;

          // Get medicine/supplement name
          let medicineName = t('unknown');
          if ('medicine' in activity && activity.medicine && typeof activity.medicine === 'object' && 'name' in activity.medicine) {
            medicineName = (activity.medicine as { name?: string }).name || medicineName;
          }

          // Initialize record if it doesn't exist
          if (!targetStats[medicineName]) {
            targetStats[medicineName] = {
              count: 0,
              total: 0,
              unit: unitSymbol(activity.unitAbbr)
            };
          }

          // Increment count and add to total
          targetStats[medicineName].count += 1;
          if (activity.doseAmount && typeof activity.doseAmount === 'number') {
            targetStats[medicineName].total += activity.doseAmount;
          }
        }
      }
      
      // Note activities
      if ('content' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          noteCount++;
        }
      }
      
      // Bath activities
      if ('soapUsed' in activity) {
        const time = new Date(activity.time);
        if (time >= startOfDay && time <= endOfDay) {
          bathCount++;
        }
      }
      
      // Pump activities
      if ('leftAmount' in activity || 'rightAmount' in activity) {
        let time: Date | null = null;
        if ('startTime' in activity && activity.startTime) {
          time = new Date(activity.startTime);
        } else if ('time' in activity && activity.time) {
          time = new Date(activity.time);
        }
        if (time && time >= startOfDay && time <= endOfDay) {
          pumpCount++;
          const total = (activity as any).totalAmount || 0;
          if (total > 0) {
            const entryUnit = (activity as any).unitAbbr || 'OZ';
            pumpTotal += convertVolume(total, entryUnit, preferredUnit);
          }
        }
      }
      
      // Vaccine activities
      if ('vaccineName' in activity) {
        const time = new Date((activity as any).time);
        if (time >= startOfDay && time <= endOfDay) {
          vaccineCount++;
        }
        return;
      }

      // Milestone activities
      if ('title' in activity && 'category' in activity) {
        const activityDate = new Date(activity.date);
        if (activityDate >= startOfDay && activityDate <= endOfDay) {
          milestoneCount++;
        }
      }
      
      // Measurement activities
      if ('value' in activity && 'unit' in activity) {
        const activityDate = new Date(activity.date);
        if (activityDate >= startOfDay && activityDate <= endOfDay) {
          measurementCount++;
        }
      }
    });

    // Feed stats: bottle + breast (grouped into nursing sessions, issue #198)
    // counted together, solids counted separately (issue #207).
    const feedStats = aggregateFeedStats(activities, windowActivities, startOfDay, endOfDay, preferredUnit);

    // Check for active sleep (sleep without endTime)
    // Note: Must exclude pump activities which also have duration and startTime
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    
    const activeSleep = activities.find(activity => 
      'duration' in activity && 
      'startTime' in activity && 
      'type' in activity && // Sleep activities have type (NAP or NIGHT_SLEEP)
      !('leftAmount' in activity || 'rightAmount' in activity) && // Exclude pump activities
      !('endTime' in activity && activity.endTime) &&
      new Date(activity.startTime) >= startOfDay &&
      new Date(activity.startTime) <= endOfDay
    );

    if (activeSleep && 'startTime' in activeSleep && activeSleep.startTime) {
      const startTime = new Date(activeSleep.startTime);
      const endTime = isToday ? now : endOfDay;
      const activeSleepMinutes = Math.floor((endTime.getTime() - startTime.getTime()) / (1000 * 60));
      if (activeSleepMinutes > 0) {
        totalSleepMinutes += activeSleepMinutes;
      }
    }

    // Calculate awake time (elapsed time since start of day - sleep time)
    const referenceTime = isToday ? now : endOfDay;
    
    const elapsedMinutes = Math.floor((referenceTime.getTime() - startOfDay.getTime()) / (1000 * 60));
    awakeMinutes = Math.max(0, elapsedMinutes - totalSleepMinutes);

    // Photos today - unique photo ids across the day's activities (standalone
    // photo-log entries plus photos attached to other activity types), deduped by id
    const photosTodayCount = countUniquePhotoIds(activities as { photos?: { id: string }[] }[]);

    const tiles: StatTile[] = [];

    // Awake Time tile - always first
    if (awakeMinutes > 0) {
      tiles.push({
        filter: null,
        label: t('Awake Time'),
        value: formatMinutes(awakeMinutes),
        icon: <Sun className="h-full w-full" aria-hidden="true" />,
        iconCssColor: 'var(--st-warn)',
      });
    }

    // Sleep tile
    if (totalSleepMinutes > 0) {
      tiles.push({
        filter: 'sleep',
        label: t('Total Sleep'),
        value: formatMinutes(totalSleepMinutes),
        icon: <ActivityIcon type="sleep" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-sleep)',
      });
    }

    // Feeds tile (bottle and breast)
    if (feedStats.milkFeedCount > 0) {
      // Format bottle feed amounts
      const formattedBottleAmounts = feedStats.bottleFeedTotal > 0
        ? `${Math.round(feedStats.bottleFeedTotal * 100) / 100} ${preferredUnit.toLowerCase()}`
        : '';

      // Format breast feed amounts separately for left and right
      const breastFeedParts: string[] = [];
      if (feedStats.leftBreastMinutes > 0 && feedStats.rightBreastMinutes > 0) {
        breastFeedParts.push(`${t('L:')} ${formatMinutes(feedStats.leftBreastMinutes)}`);
        breastFeedParts.push(`${t('R:')} ${formatMinutes(feedStats.rightBreastMinutes)}`);
      } else if (feedStats.leftBreastMinutes > 0) {
        breastFeedParts.push(`${t('Left:')} ${formatMinutes(feedStats.leftBreastMinutes)}`);
      } else if (feedStats.rightBreastMinutes > 0) {
        breastFeedParts.push(`${t('Right:')} ${formatMinutes(feedStats.rightBreastMinutes)}`);
      }
      const formattedBreastFeed = breastFeedParts.length > 0 ? breastFeedParts.join(', ') : '';

      // Build combined label
      const labelParts: string[] = [];
      if (formattedBottleAmounts) {
        labelParts.push(formattedBottleAmounts);
      }
      if (formattedBreastFeed) {
        labelParts.push(formattedBreastFeed);
      }

      const combinedLabel = labelParts.length > 0
        ? labelParts.join(' • ')
        : t('Feeds');

      tiles.push({
        filter: 'feed',
        label: combinedLabel,
        value: feedStats.milkFeedCount.toString(),
        icon: <ActivityIcon type="feed" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-feed)',
      });
    }

    // Foods tile (issues #203/#207): food logs are the single source of truth
    // for solids eating, so this replaces the former separate Solids tile
    if (feedStats.solidsCount > 0) {
      const formattedSolidsAmounts = formatAmountsByUnit(feedStats.solidsAmounts);

      tiles.push({
        filter: 'food',
        label: formattedSolidsAmounts || t('Foods'),
        value: feedStats.solidsCount.toString(),
        icon: <ActivityIcon type="food" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-food)',
      });
    }

    // Wet diaper tile
    if (wetCount > 0) {
      tiles.push({
        filter: 'diaper',
        label: t('Wet Diapers'),
        value: wetCount.toString(),
        icon: <ActivityIcon type="diaper" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-diaper)',
      });
    }

    // Poop tile
    if (poopCount > 0) {
      tiles.push({
        filter: 'poop',
        label: t('Poops'),
        value: poopCount.toString(),
        icon: <DiaperIcon size={20} strokeWidth={1.75} className="h-full w-full shrink-0" aria-hidden="true" />,
        iconCssColor: 'var(--st-warn)',
      });
    }

    // Medicine tiles
    const medicineEntries = Object.entries(medicineStats).filter(([_, stats]) => stats.count > 0);
    if (medicineEntries.length > 0) {
      if (medicineEntries.length === 1) {
        const [medicineName, stats] = medicineEntries[0];
        tiles.push({
          filter: 'medicine',
          label: `${medicineName}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`,
          value: stats.count.toString(),
          icon: <ActivityIcon type="medicine" size="sm" container={false} iconClassName="h-full w-full" />,
          iconCssColor: 'var(--icon-medicine)',
        });
      } else {
        const totalCount = medicineEntries.reduce((sum, [_, stats]) => sum + stats.count, 0);
        const label = medicineEntries
          .map(([name, stats]) => `${name}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`)
          .join(', ');
        tiles.push({
          filter: 'medicine',
          label: label,
          value: totalCount.toString(),
          icon: <ActivityIcon type="medicine" size="sm" container={false} iconClassName="h-full w-full" />,
          iconCssColor: 'var(--icon-medicine)',
        });
      }
    }

    // Supplement tiles
    const supplementEntries = Object.entries(supplementStats).filter(([_, stats]) => stats.count > 0);
    if (supplementEntries.length > 0) {
      if (supplementEntries.length === 1) {
        const [supplementName, stats] = supplementEntries[0];
        tiles.push({
          filter: 'medicine',
          label: `${supplementName}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`,
          value: stats.count.toString(),
          icon: <ActivityIcon type="supplement" size="sm" container={false} iconClassName="h-full w-full" />,
          iconCssColor: 'var(--icon-medicine)',
        });
      } else {
        const totalCount = supplementEntries.reduce((sum, [_, stats]) => sum + stats.count, 0);
        const label = supplementEntries
          .map(([name, stats]) => `${name}: ${stats.count}x (${formatAmount(stats.total)} ${stats.unit})`)
          .join(', ');
        tiles.push({
          filter: 'medicine',
          label: label,
          value: totalCount.toString(),
          icon: <ActivityIcon type="supplement" size="sm" container={false} iconClassName="h-full w-full" />,
          iconCssColor: 'var(--icon-medicine)',
        });
      }
    }

    // Note tile
    if (noteCount > 0) {
      tiles.push({
        filter: 'note',
        label: t('Notes'),
        value: noteCount.toString(),
        icon: <ActivityIcon type="note" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-note)',
      });
    }

    // Bath tile
    if (bathCount > 0) {
      tiles.push({
        filter: 'bath',
        label: t('Baths'),
        value: bathCount.toString(),
        icon: <ActivityIcon type="bath" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-bath)',
      });
    }

    // Pump tile
    if (pumpCount > 0) {
      const formattedPumpAmounts = pumpTotal > 0
        ? `${Math.round(pumpTotal * 100) / 100} ${preferredUnit.toLowerCase()}`
        : '';
      tiles.push({
        filter: 'pump',
        label: formattedPumpAmounts || t('Pump'),
        value: pumpCount.toString(),
        icon: <ActivityIcon type="pump" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-pump)',
      });
    }

    // Breast milk stored balance tile (only when tracking is enabled)
    if (breastMilkBalance && enableBreastMilkTracking !== false) {
      tiles.push({
        filter: null,
        label: t('Breast Milk Stored'),
        value: breastMilkBalance,
        icon: <ActivityIcon type="pump" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-pump)',
      });
    }

    // Vaccine tile
    if (vaccineCount > 0) {
      tiles.push({
        filter: 'vaccine',
        label: t('Vaccines'),
        value: vaccineCount.toString(),
        icon: <ActivityIcon type="vaccine" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-vaccine)',
      });
    }

    // Milestone tile
    if (milestoneCount > 0) {
      tiles.push({
        filter: 'milestone',
        label: t('Milestones'),
        value: milestoneCount.toString(),
        icon: <ActivityIcon type="milestone" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-milestone)',
      });
    }

    // Measurement tile
    if (measurementCount > 0) {
      tiles.push({
        filter: 'measurement',
        label: t('Measurements'),
        value: measurementCount.toString(),
        icon: <ActivityIcon type="measurement" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-measurement)',
      });
    }

    // Play/Activity tile
    if (playCount > 0) {
      const playLabel = totalPlayMinutes > 0 ? formatMinutes(totalPlayMinutes) : t('Play Time');
      tiles.push({
        filter: 'play',
        label: playLabel,
        value: playCount.toString(),
        icon: <ActivityIcon type="play" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-play)',
      });
    }

    // Photos Today tile - only shown when the deployment has photos enabled
    if (photosEnabled && photosTodayCount > 0) {
      tiles.push({
        filter: 'photo',
        label: t('Photos Today'),
        value: photosTodayCount.toString(),
        icon: <ActivityIcon type="photo" size="sm" container={false} iconClassName="h-full w-full" />,
        iconCssColor: 'var(--icon-photo)',
      });
    }

    return tiles;
  }, [activities, windowActivities, date, t, photosEnabled, breastMilkBalance, enableBreastMilkTracking, defaultBottleUnit, unitSymbol]);

  const formatDateDisplay = (date: Date): string => {
    return formatDateLong(date, dateFormat);
  };

  return (
    <section aria-label={t('Daily Summary')} className="overflow-hidden border-0 bg-white timeline-v2-daily-stats relative z-10">
      <div className="px-5 py-1 relative z-10">
        {/* Date Navigation Header */}
        <div className="flex items-center justify-center mb-2">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onDateChange(-1)}
              className="h-8 w-8 text-gray-700 hover:bg-gray-100"
              aria-label={t('Previous day')}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            
            <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
              <PopoverTrigger asChild>
                <Button 
                  variant="ghost" 
                  size="sm"
                  className="h-8 px-3 text-sm font-medium text-gray-800 hover:bg-gray-100 min-w-[140px]"
                >
                  {formatDateDisplay(date)}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="p-0 w-auto" align="start">
                <CalendarComponent
                  selected={date}
                  onSelect={(selectedDate) => {
                    if (selectedDate) {
                      selectedDate.setHours(0, 0, 0, 0);
                      onDateSelection(selectedDate);
                      setCalendarOpen(false);
                    }
                  }}
                  initialFocus
                />
              </PopoverContent>
            </Popover>
            
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onDateChange(1)}
              className="h-8 w-8 text-gray-700 hover:bg-gray-100"
              aria-label={t('Next day')}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {/* Daily Summary Title with Collapse Toggle + Heatmap Toggle */}
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsCollapsed(!isCollapsed)}
              className="flex items-center gap-3 text-sm font-medium text-gray-600 hover:text-gray-800 transition-colors"
              aria-label={isCollapsed ? t('Expand daily summary') : t('Collapse daily summary')}
            >
              <span>{t('Daily Summary')}</span>
              {isCollapsed ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            {activeFilters.length > 0 && (
              <button
                type="button"
                onClick={onClearFilters}
                className="text-xs font-medium text-primary hover:underline"
              >
                {t('Clear filters')} ({activeFilters.length})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile toggle */}
            <button
              type="button"
              className="text-xs inline-flex md:hidden items-center gap-1 text-teal-600 hover:text-teal-700"
              onClick={onHeatmapToggle}
            >
              {isHeatmapVisible ? (
                <>
                  <EyeOff className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Hide heatmap')}</span>
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Show heatmap')}</span>
                </>
              )}
            </button>

            {/* Desktop toggle */}
            <button
              type="button"
              className="ml-2 text-xs hidden md:inline-flex items-center gap-1 text-teal-600 hover:text-teal-700 underline underline-offset-2"
              onClick={onHeatmapToggle}
            >
              {isHeatmapVisible ? (
                <>
                  <EyeOff className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Hide heatmap')}</span>
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  <span>{t('Show heatmap')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Stats Grid */}
        {!isCollapsed && (
          <>
            {statTiles.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {statTiles.map((tile) => {
                  const isSelected = tile.filter !== null && activeFilters.includes(tile.filter);
                  const isInteractive = tile.filter !== null || Boolean(tile.onClick);
                  return (
                    <button
                      type="button"
                      key={tile.filter ? `${tile.filter}-${tile.label.toLowerCase().replace(/\s+/g, '-')}` : tile.label.toLowerCase().replace(/\s+/g, '-')}
                      aria-pressed={tile.filter !== null ? isSelected : undefined}
                      onClick={() => {
                        if (tile.onClick) {
                          tile.onClick();
                          return;
                        }
                        if (tile.filter !== null) {
                          onToggleFilter(tile.filter);
                        }
                      }}
                      className={`relative rounded-xl text-left transition-all duration-200 overflow-hidden ${
                        isSelected
                          ? 'bg-gray-100 ring-1 ring-border cursor-pointer'
                          : isInteractive
                          ? 'bg-transparent cursor-pointer hover:bg-gray-50'
                          : 'bg-transparent cursor-default'
                      }`}
                    >
                      {/* Horizontal layout: icon left, text right */}
                      <div className="flex items-center gap-2.5 px-2 py-1">
                        {/* Icon */}
                        <div className="flex-shrink-0" style={{ color: tile.iconCssColor }}>
                          <div className="w-5 h-5">
                            {tile.icon}
                          </div>
                        </div>
                        
                        {/* Content */}
                        <div className="flex flex-col min-w-0">
                          <div className="text-base font-bold text-gray-800 leading-tight">{tile.value}</div>
                          <div className="text-xs text-gray-600 font-medium leading-tight">{tile.label}</div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-sm text-gray-500 text-center py-4">
                {t('No activities recorded for this day')}
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile heatmap slide-out panel — portaled so header/tiles cannot cover it */}
      {portalReady && createPortal(
        <div className="fixed inset-0 z-[90] md:hidden pointer-events-none">
          <div
            className={`absolute inset-0 bg-black/40 touch-none transition-opacity duration-300 ${
              isHeatmapVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
            onClick={onHeatmapToggle}
          />
          <div
            className={`
              fixed inset-y-0 w-24 bg-white shadow-xl flex flex-col
              transition-[right] duration-300
              timeline-v2-heatmap-panel
              ${isHeatmapVisible ? 'right-0 pointer-events-auto' : '-right-24 pointer-events-none'}
            `}
          >
            <div className="flex justify-end px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] mb-2 shrink-0">
              <button
                type="button"
                className="text-xs inline-flex items-center gap-1 text-teal-600 hover:text-teal-700 underline underline-offset-2"
                onClick={onHeatmapToggle}
              >
                <EyeOff className="h-3 w-3" aria-hidden="true" />
                <span>{t('Hide')}</span>
              </button>
            </div>
            <div className="flex-1 min-h-0 px-1 py-2 pb-[env(safe-area-inset-bottom)]">
              <TimelineV2Heatmap
                activities={heatmapActivities}
                selectedDate={date}
                isVisible={isHeatmapVisible}
              />
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
};

export default TimelineV2DailyStats;
