import React from 'react';
import { cn } from '@/src/lib/utils';
import {
  ActivityIcon,
  ACTIVITY_ICON_KEYS,
  type ActivityIconKey,
} from '@/src/components/ui/activity-icon';
import { activityTileStyles as styles } from './activity-tile.styles';
import { ActivityTileIconProps, ActivityTileVariant } from './activity-tile.types';
import { getActivityVariant } from './activity-tile-utils';

function mapVariantToIconKey(variant: ActivityTileVariant): ActivityIconKey {
  if ((ACTIVITY_ICON_KEYS as readonly string[]).includes(variant)) {
    return variant as ActivityIconKey;
  }
  return 'note';
}

/**
 * ActivityTileIcon renders the unified Soft Tint vector icon for an activity.
 */
export function ActivityTileIcon({
  activity,
  className,
  variant: variantProp,
  isButton = false,
}: ActivityTileIconProps & { variant?: ActivityTileVariant; isButton?: boolean }) {
  const variant = variantProp || getActivityVariant(activity);
  const iconKey: ActivityIconKey =
    'photoLogId' in activity
      ? 'photo'
      : 'vaccineName' in activity
        ? 'vaccine'
        : mapVariantToIconKey(variant);

  return (
    <div
      aria-hidden="true"
      className={cn(
        styles.iconContainer.base,
        styles.iconContainer.variants[variant],
        className
      )}
    >
      <ActivityIcon
        type={iconKey}
        size={isButton ? 'md' : 'sm'}
        container={true}
      />
    </div>
  );
}