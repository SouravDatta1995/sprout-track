import type { LucideIcon } from 'lucide-react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  Clock,
  Compass,
  Crown,
  Feather,
  Flag,
  HeartHandshake,
  Medal,
  Moon,
  Rocket,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Target,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';

export const GAMIFICATION_ICON_MAP = {
  Award,
  Trophy,
  Crown,
  Star,
  Sparkles,
  Moon,
  Sun,
  Clock,
  Zap,
  ShieldCheck,
  Target,
  Users,
  HeartHandshake,
  CalendarCheck,
  BookOpen,
  Compass,
  Feather,
  Flag,
  Medal,
  Rocket,
} as const satisfies Record<string, LucideIcon>;

export type GamificationIconName = keyof typeof GAMIFICATION_ICON_MAP;

export const GAMIFICATION_ICON_NAMES: readonly GamificationIconName[] = Object.keys(
  GAMIFICATION_ICON_MAP,
) as GamificationIconName[];

export function isValidGamificationIcon(name: unknown): name is GamificationIconName {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(GAMIFICATION_ICON_MAP, name);
}

export function getGamificationIcon(name: string | null | undefined): LucideIcon {
  if (isValidGamificationIcon(name)) return GAMIFICATION_ICON_MAP[name];
  return Award;
}
