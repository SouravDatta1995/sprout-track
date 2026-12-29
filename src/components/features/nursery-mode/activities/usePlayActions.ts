'use client';

import type { ActiveTimerResponse } from '@/app/api/types';
import { computeElapsedSeconds, computeRemainingSeconds } from '@/src/lib/timers/lifecycle';
import { ActivityView, formatMMSS } from './types';

export function buildPlayActivityView(params: {
  timer: ActiveTimerResponse | null;
  now: Date;
  t: (k: string) => string;
  onStart: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onStop: (timer: ActiveTimerResponse) => void;
  onFullscreen?: (timer: ActiveTimerResponse) => void;
}): ActivityView {
  const { timer, now, t } = params;
  if (!timer) {
    return {
      id: 'play',
      icon: 'play',
      label: t('Activity'),
      statusText: null,
      active: false,
      question: false,
      buttons: [
        {
          key: 'startPlay',
          label: t('Start Tummy Time'),
          onClick: params.onStart,
          emphasized: true,
        },
      ],
    };
  }

  const fields = {
    isPaused: timer.isPaused,
    duration: timer.duration,
    currentStartTime: timer.currentStartTime ? new Date(timer.currentStartTime) : null,
    goalSeconds: timer.goalSeconds,
  };
  const elapsed = computeElapsedSeconds(fields, now);
  const remaining = computeRemainingSeconds(fields, now);
  const clock =
    remaining !== null && remaining > 0
      ? `${formatMMSS(remaining)} ${t('left')}`
      : remaining === 0
        ? `${formatMMSS(elapsed)} · ${t('Goal met')}`
        : formatMMSS(elapsed);
  const statusText = timer.isPaused ? `${t('Paused')} · ${clock}` : clock;

  const buttons = [
    {
      key: timer.isPaused ? 'resume' : 'pause',
      label: timer.isPaused ? t('Resume') : t('Pause'),
      onClick: () => (timer.isPaused ? params.onResume(timer.id) : params.onPause(timer.id)),
    },
    ...(params.onFullscreen
      ? [
          {
            key: 'fullscreen',
            label: t('Fullscreen'),
            onClick: () => params.onFullscreen?.(timer),
          },
        ]
      : []),
    {
      key: 'stop',
      label: t('Stop'),
      onClick: () => params.onStop(timer),
      emphasized: true,
    },
  ];

  return {
    id: 'play',
    icon: 'play',
    label: timer.label || t('Tummy Time'),
    statusText,
    active: true,
    question: false,
    buttons,
  };
}
