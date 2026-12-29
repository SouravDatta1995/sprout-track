import type { ActivityIconKey, ActivityIconSize } from './activity-icon.types';

export const ACTIVITY_ICON_SIZES: Record<
  ActivityIconSize,
  { iconPx: number; boxClass: string }
> = {
  xs: { iconPx: 14, boxClass: 'h-6 w-6' },
  sm: { iconPx: 16, boxClass: 'h-8 w-8' },
  md: { iconPx: 20, boxClass: 'h-10 w-10' },
  lg: { iconPx: 24, boxClass: 'h-12 w-12' },
};

export const ACTIVITY_ICON_COLORS: Record<ActivityIconKey, string> = {
  sleep: 'var(--icon-sleep)',
  feed: 'var(--icon-feed)',
  bottle: 'var(--icon-feed)',
  breastfeed: 'var(--icon-feed)',
  diaper: 'var(--icon-diaper)',
  pump: 'var(--icon-pump)',
  play: 'var(--icon-play)',
  timer: 'var(--icon-play)',
  bath: 'var(--icon-bath)',
  medicine: 'var(--icon-medicine)',
  supplement: 'var(--icon-medicine)',
  food: 'var(--icon-food)',
  measurement: 'var(--icon-measurement)',
  milestone: 'var(--icon-milestone)',
  vaccine: 'var(--icon-vaccine)',
  note: 'var(--icon-note)',
  photo: 'var(--icon-photo)',
  temperature: 'var(--icon-temperature)',
};
