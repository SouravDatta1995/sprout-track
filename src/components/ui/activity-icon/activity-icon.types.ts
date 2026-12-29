export const ACTIVITY_ICON_KEYS = [
  'sleep',
  'feed',
  'bottle',
  'breastfeed',
  'diaper',
  'pump',
  'play',
  'timer',
  'bath',
  'medicine',
  'supplement',
  'food',
  'measurement',
  'milestone',
  'vaccine',
  'note',
  'photo',
  'temperature',
] as const;

export type ActivityIconKey = (typeof ACTIVITY_ICON_KEYS)[number];

export type ActivityIconSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ActivityIconProps {
  type: ActivityIconKey;
  size?: ActivityIconSize;
  container?: boolean;
  className?: string;
  iconClassName?: string;
  'aria-label'?: string;
}
