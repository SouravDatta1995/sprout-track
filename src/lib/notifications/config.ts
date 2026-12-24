import prisma from '../../../app/api/db';
import { NotificationConfig } from '@prisma/client';
import { decrypt, isEncrypted } from '../../../app/api/utils/encryption';

/**
 * Cached notification configuration with TTL
 * Central module for all notification code to read config from DB
 */

let cachedConfig: NotificationConfig | null = null;
let cacheTimestamp: number = 0;
const CACHE_TTL_MS = 60_000; // 60 seconds

/**
 * Decrypted notification config shape
 */
export interface DecryptedNotificationConfig {
  id: string;
  enabled: boolean;
  vapidPublicKey: string | null;
  vapidPrivateKey: string | null;
  vapidSubject: string | null;
  logRetentionDays: number;
  lastCronRunAt: Date | null;
  lastCronSentCount: number | null;
  lastCronError: string | null;
  publicBaseUrl: string | null;
  updatedAt: Date;
}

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

const CRON_STALE_MS = 5 * 60_000;

/**
 * Get the raw NotificationConfig record from DB (with caching)
 * Encrypted fields remain encrypted in this result
 */
export async function getNotificationConfig(): Promise<NotificationConfig | null> {
  const now = Date.now();
  if (cachedConfig && (now - cacheTimestamp) < CACHE_TTL_MS) {
    return cachedConfig;
  }

  try {
    const config = await prisma.notificationConfig.findFirst();
    cachedConfig = config;
    cacheTimestamp = now;
    return config;
  } catch (error) {
    console.error('Error fetching notification config from DB:', error);
    return cachedConfig; // Return stale cache on error
  }
}

/**
 * Get the notification config with sensitive fields decrypted
 */
export async function getDecryptedNotificationConfig(): Promise<DecryptedNotificationConfig | null> {
  const config = await getNotificationConfig();
  if (!config) return null;

  return {
    ...config,
    vapidPrivateKey: config.vapidPrivateKey && isEncrypted(config.vapidPrivateKey)
      ? decrypt(config.vapidPrivateKey)
      : config.vapidPrivateKey,
  };
}

/**
 * Fast-path check for whether Web Push notifications are enabled
 * Falls back to false if no DB record exists
 */
export async function isNotificationsEnabled(): Promise<boolean> {
  const config = await getNotificationConfig();
  if (config) return config.enabled;
  return false;
}

/**
 * Returns true if Web Push is enabled OR at least one enabled ntfy endpoint exists.
 * Decouples reminder cron execution and ntfy delivery from global Web Push / VAPID setup.
 */
export async function isAnyReminderChannelEnabled(): Promise<boolean> {
  if (await isNotificationsEnabled()) {
    return true;
  }

  try {
    const enabledNtfyCount = await prisma.ntfyEndpoint.count({
      where: { enabled: true },
    });
    return enabledNtfyCount > 0;
  } catch (error) {
    console.error('Error checking enabled ntfy endpoints:', error);
    return false;
  }
}

/**
 * Records the outcome of a reminder cron pass on NotificationConfig.
 * Creates the singleton NotificationConfig row (with enabled: false) if absent.
 */
export async function recordCronHealth(stats: {
  sentCount: number;
  error?: string | null;
}): Promise<void> {
  try {
    const now = new Date();
    const existing = await prisma.notificationConfig.findFirst({
      select: { id: true },
    });

    if (existing) {
      await prisma.notificationConfig.update({
        where: { id: existing.id },
        data: {
          lastCronRunAt: now,
          lastCronSentCount: stats.sentCount,
          lastCronError: stats.error ?? null,
        },
      });
    } else {
      await prisma.notificationConfig.create({
        data: {
          enabled: false,
          lastCronRunAt: now,
          lastCronSentCount: stats.sentCount,
          lastCronError: stats.error ?? null,
        },
      });
    }

    clearNotificationConfigCache();
  } catch (error) {
    console.error('Error recording cron health:', error);
  }
}

/**
 * Returns real-time health diagnostics for Web Push, ntfy, and reminder cron.
 */
export async function getNotificationHealth(): Promise<NotificationHealthStatus> {
  const [config, ntfyEndpointCount] = await Promise.all([
    prisma.notificationConfig.findFirst(),
    prisma.ntfyEndpoint.count({ where: { enabled: true } }),
  ]);

  const lastCronRunAtDate = config?.lastCronRunAt ?? null;
  const cronStale =
    !lastCronRunAtDate || Date.now() - lastCronRunAtDate.getTime() > CRON_STALE_MS;

  return {
    webPushEnabled: config?.enabled ?? false,
    vapidConfigured: Boolean(config?.vapidPublicKey && config?.vapidPrivateKey),
    ntfyEndpointCount,
    lastCronRunAt: lastCronRunAtDate ? lastCronRunAtDate.toISOString() : null,
    lastCronSentCount: config?.lastCronSentCount ?? null,
    lastCronError: config?.lastCronError ?? null,
    cronStale,
    publicBaseUrl: config?.publicBaseUrl ?? null,
  };
}

/**
 * Clear the cached config (call after PUT updates)
 */
export function clearNotificationConfigCache(): void {
  cachedConfig = null;
  cacheTimestamp = 0;
}

/**
 * Track whether web-push has been initialized with VAPID credentials
 * Used by push.ts — reset when VAPID keys change via admin UI
 */
let webPushInitialized = false;

export function isWebPushInitialized(): boolean {
  return webPushInitialized;
}

export function setWebPushInitialized(value: boolean): void {
  webPushInitialized = value;
}

/**
 * Reset web-push initialization state (call when VAPID keys change)
 */
export function resetWebPushState(): void {
  webPushInitialized = false;
}
