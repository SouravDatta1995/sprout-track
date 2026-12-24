'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { useLocalization } from '@/src/context/localization';

export interface NotificationHealthStatus {
  webPushEnabled: boolean;
  vapidConfigured: boolean;
  ntfyEndpointCount: number;
  lastCronRunAt: string | null;
  lastCronSentCount: number | null;
  lastCronError: string | null;
  hasCronError?: boolean;
  cronStale: boolean;
  publicBaseUrl: string | null;
}

interface ReminderHealthBannerProps {
  health: NotificationHealthStatus | null;
}

function formatElapsed(isoTimestamp: string): string | null {
  const timestamp = new Date(isoTimestamp).getTime();
  if (!Number.isFinite(timestamp)) return null;

  const diffMs = Math.max(0, Date.now() - timestamp);
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 1) return null;
  if (totalMinutes < 60) return `${totalMinutes}m`;

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }

  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export default function ReminderHealthBanner({ health }: ReminderHealthBannerProps) {
  const { t } = useLocalization();

  if (!health) {
    return null;
  }

  const hasError = Boolean(health.hasCronError ?? health.lastCronError);
  const isHealthy = Boolean(health.lastCronRunAt) && !health.cronStale && !hasError;
  const elapsed = health.lastCronRunAt ? formatElapsed(health.lastCronRunAt) : null;

  const checkedText = elapsed
    ? t('checked {time} ago').replace('{time}', elapsed)
    : t('checked just now');

  const lastRanText = elapsed
    ? t('last ran {time} ago').replace('{time}', elapsed)
    : t('checked just now');

  const sentText =
    health.lastCronSentCount !== null
      ? t('{count} sent').replace('{count}', String(health.lastCronSentCount))
      : null;

  return (
    <div className="space-y-2 mb-6">
      {isHealthy ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="font-medium">{t('Reminder check active')}</span>
          <span aria-hidden="true">•</span>
          <span>{checkedText}</span>
          {sentText && (
            <>
              <span aria-hidden="true">•</span>
              <span>{sentText}</span>
            </>
          )}
        </div>
      ) : (
        <div
          role="alert"
          className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-medium">
              {hasError && !health.cronStale
                ? t('Reminder check error')
                : health.lastCronRunAt
                ? t('Reminder check stale')
                : t('Reminder check has not run yet')}
            </span>
            {health.lastCronRunAt && (
              <>
                <span aria-hidden="true">•</span>
                <span>{lastRanText}</span>
              </>
            )}
            {sentText && (
              <>
                <span aria-hidden="true">•</span>
                <span>{sentText}</span>
              </>
            )}
          </div>
          {health.lastCronError && (
            <p className="mt-1 break-words pl-6 text-xs font-mono opacity-90">
              {health.lastCronError}
            </p>
          )}
        </div>
      )}

      {!health.webPushEnabled && (
        <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t('Web Push is disabled by administrator. ntfy reminders remain available.')}</span>
        </div>
      )}
    </div>
  );
}
