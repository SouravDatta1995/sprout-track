/**
 * Icon set for Nursery Mode — delegates activity glyphs to the unified
 * ActivityIcon registry so Nursery Mode matches the rest of Sprout Track.
 */

import type { ReactElement } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Image,
  Maximize2,
  Pause,
  Play,
  Square,
  Star,
  Sun,
} from 'lucide-react';
import { ActivityIcon } from '@/src/components/ui/activity-icon';

export type IconName =
  | 'bottle' | 'pump' | 'diaper' | 'moon' | 'sun' | 'image' | 'star' | 'food' | 'pill' | 'play' | 'bath' | 'timer'
  | 'switch' | 'pause' | 'resume' | 'stop' | 'resumeLeft' | 'resumeRight' | 'fullscreen';

export function Icon({ n, s = 24 }: { n: IconName; s?: number }): ReactElement {
  const shared = { size: s, strokeWidth: 1.75, 'aria-hidden': true } as const;
  const activitySize = s <= 15 ? 'xs' : s <= 18 ? 'sm' : s <= 22 ? 'md' : 'lg';

  switch (n) {
    case 'bottle':
      return <ActivityIcon type="bottle" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'pump':
      return <ActivityIcon type="pump" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'diaper':
      return <ActivityIcon type="diaper" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'moon':
      return <ActivityIcon type="sleep" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'food':
      return <ActivityIcon type="food" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'pill':
      return <ActivityIcon type="supplement" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'play':
      return <ActivityIcon type="play" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'timer':
      return <ActivityIcon type="timer" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'bath':
      return <ActivityIcon type="bath" size={activitySize} container={false} iconClassName="shrink-0" />;
    case 'sun':
      return <Sun {...shared} />;
    case 'image':
      return <Image {...shared} />;
    case 'star':
      return <Star {...shared} />;
    case 'switch':
      return <ArrowLeftRight {...shared} />;
    case 'pause':
      return <Pause {...shared} />;
    case 'resume':
      return <Play {...shared} />;
    case 'stop':
      return <Square {...shared} />;
    case 'resumeLeft':
      return <ArrowLeft {...shared} />;
    case 'resumeRight':
      return <ArrowRight {...shared} />;
    case 'fullscreen':
      return <Maximize2 {...shared} />;
  }
}
