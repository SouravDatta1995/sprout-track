import React from 'react';
import {
  Camera,
  Clock,
  Droplet,
  FileText,
  Moon,
  Pill,
  PillBottle,
  Star,
  Syringe,
  Thermometer,
  Timer,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { BottleIcon, BreastPumpIcon, DiaperIcon } from './custom-svgs';
import { ACTIVITY_ICON_COLORS, ACTIVITY_ICON_SIZES } from './activity-icon.styles';
import {
  ACTIVITY_ICON_KEYS,
  type ActivityIconKey,
  type ActivityIconProps,
  type ActivityIconSize,
} from './activity-icon.types';

export { ACTIVITY_ICON_KEYS };
export type { ActivityIconKey, ActivityIconProps, ActivityIconSize };

const STROKE_WIDTH = 1.75;

function renderGlyph(
  type: ActivityIconKey,
  size: number,
  sharedProps: React.SVGProps<SVGSVGElement>
): React.ReactElement {
  switch (type) {
    case 'sleep':
      return <Moon size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'feed':
    case 'bottle':
    case 'breastfeed':
      return <BottleIcon size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'diaper':
      return <DiaperIcon size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'pump':
      return <BreastPumpIcon size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'play':
      return <Clock size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'timer':
      return <Timer size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'bath':
      return <Droplet size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'medicine':
      return <PillBottle size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'supplement':
      return <Pill size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'food':
      return <Utensils size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'measurement':
      return <TrendingUp size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'milestone':
      return <Star size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'vaccine':
      return <Syringe size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'note':
      return <FileText size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'photo':
      return <Camera size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
    case 'temperature':
      return <Thermometer size={size} strokeWidth={STROKE_WIDTH} {...sharedProps} />;
  }
}

export function ActivityIcon({
  type,
  size = 'md',
  container = true,
  className,
  iconClassName,
  'aria-label': ariaLabel,
}: ActivityIconProps): React.ReactElement {
  const { iconPx, boxClass } = ACTIVITY_ICON_SIZES[size];
  const color = ACTIVITY_ICON_COLORS[type];
  const a11yProps = ariaLabel
    ? { role: 'img' as const, 'aria-label': ariaLabel }
    : { 'aria-hidden': true as const };

  const svg = renderGlyph(type, iconPx, {
    className: cn('shrink-0', iconClassName),
    style: container ? undefined : { color },
    ...(container ? { 'aria-hidden': true as const } : a11yProps),
  });

  if (!container) {
    return svg;
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[10px] bg-surface-muted',
        boxClass,
        className
      )}
      style={{ color }}
      {...a11yProps}
    >
      {svg}
    </span>
  );
}
