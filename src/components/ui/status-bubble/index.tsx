import React, { useEffect, useState, useCallback } from 'react';
import { Droplets, Moon, Sun, Icon } from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';
import { cn } from "@/src/lib/utils";
import { statusBubbleStyles as styles } from './status-bubble.styles';
import { StatusBubbleProps, StatusStyle } from './status-bubble.types';
import { useTimezone } from '@/app/context/timezone';
import { useLocalization } from '@/src/context/localization';
import { formatDurationLabel, isPastWarning } from '@/src/utils/latestStatus';
import { parseIntervalMinutes } from '@/src/lib/reminders/intervals';

/**
 * A component that displays the current status and duration in a stylized bubble
 */
export function StatusBubble({
  status,
  durationInMinutes,
  warningTime,
  className,
  startTime,
  activityType
}: StatusBubbleProps & { startTime?: string }) {
  const { userTimezone, calculateDurationMinutes, formatDuration } = useTimezone();
  const { t } = useLocalization();
  const [calculatedDuration, setCalculatedDuration] = useState(durationInMinutes);
  
  const updateDuration = useCallback(() => {
    if (startTime) {
      try {
        // Use the calculateDurationMinutes function from the timezone context
        // This properly handles DST changes
        const now = new Date();
        
        // Only calculate duration if this is the correct activity type
        // This ensures that "awake" status only considers sleep activities
        // and isn't affected by other activities like pumping
        if (!activityType || 
            (status === 'sleeping' && activityType === 'sleep') || 
            (status === 'awake' && activityType === 'sleep') ||
            (status === 'feed' && activityType === 'feed') ||
            (status === 'diaper' && activityType === 'diaper') ||
            (status === 'pump' && activityType === 'pump')) {
          const diffMinutes = calculateDurationMinutes(startTime, now.toISOString());
          setCalculatedDuration(diffMinutes);
        }
      } catch (error) {
        console.error('Error calculating duration:', error);
        // Fallback to the provided duration if calculation fails
        setCalculatedDuration(durationInMinutes);
      }
    }
  }, [startTime, calculateDurationMinutes, status, activityType, durationInMinutes]);
  
  // If startTime is provided, calculate duration based on current time in user's timezone
  useEffect(() => {
    if (startTime) {
      // Update immediately
      updateDuration();
      
      // Then update every minute
      const interval = setInterval(updateDuration, 60000);

      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          updateDuration();
        }
      };
      
      document.addEventListener('visibilitychange', handleVisibilityChange);

      return () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      };
    }
  }, [startTime, updateDuration]);
  
  // Use calculated duration if available, otherwise use prop
  const displayDuration = startTime ? calculatedDuration : durationInMinutes;
  
  // Check if duration exceeds warning time
  const isWarning = isPastWarning(displayDuration, warningTime);

  // Get status-specific styles and icon
  const getStatusStyles = (): StatusStyle => {
    switch (status) {
      case 'sleeping':
        return {
          bgColor: styles.statusStyles.sleeping.bgColor,
          icon: <Moon className={styles.icon} aria-hidden="true" />
        };
      case 'awake':
        return {
          bgColor: styles.statusStyles.awake.bgColor,
          icon: <Sun className={cn(styles.icon, styles.statusStyles.awake.iconColor)} aria-hidden="true" />
        };
      case 'feedActive':
        return {
          bgColor: styles.statusStyles.feedActive.bgColor,
          icon: <ActivityIcon type="feed" size="xs" container={false} iconClassName={styles.icon} />
        };
      case 'feed':
        return {
          bgColor: isWarning ? styles.statusStyles.feed.warning : styles.statusStyles.feed.normal,
          icon: <ActivityIcon type="feed" size="xs" container={false} iconClassName={styles.icon} />
        };
      case 'diaper':
        return {
          bgColor: isWarning ? styles.statusStyles.diaper.warning : styles.statusStyles.diaper.normal,
          icon: <ActivityIcon type="diaper" size="xs" container={false} iconClassName={styles.icon} />
        };
      case 'pump':
        return {
          bgColor: isWarning ? styles.statusStyles.pump.warning : styles.statusStyles.pump.normal,
          icon: <Droplets className={styles.icon} aria-hidden="true" />
        };
      default:
        return {
          bgColor: styles.statusStyles.default.bgColor,
          icon: null
        };
    }
  };

  const { bgColor, icon } = getStatusStyles();

  const getStatusLabel = (): string => {
    switch (status) {
      case 'sleeping':
        return t('Sleeping');
      case 'awake':
        return t('Awake');
      case 'feedActive':
        return t('Feeding');
      case 'feed':
        return t('Time since last feed');
      case 'diaper':
        return t('Time since last diaper');
      case 'pump':
        return t('Time since last pump');
      default:
        return '';
    }
  };

  const durationLabel = formatDurationLabel(displayDuration, t);
  const ariaLabel = status === 'feedActive'
    ? t('Feeding')
    : `${getStatusLabel()}, ${durationLabel}`;

  const showProgressTrack =
    status === 'feed' || status === 'diaper' || status === 'pump';
  const targetMinutes = showProgressTrack ? parseIntervalMinutes(warningTime) : null;
  const progressPercent =
    targetMinutes !== null
      ? Math.min(100, Math.max(0, (Math.max(0, displayDuration) / targetMinutes) * 100))
      : null;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className={cn(
        styles.base,
        bgColor,
        progressPercent !== null && styles.withProgress,
        className
      )}
    >
      {icon}
      <span className="min-w-0 truncate">{status === 'feedActive' ? t('Feeding') : formatDuration(displayDuration)}</span>
      {progressPercent !== null && (
        <span className={styles.progressTrack} aria-hidden="true">
          <span
            className={styles.progressFill}
            style={{ width: `${progressPercent}%` }}
          />
        </span>
      )}
    </div>
  );
}
