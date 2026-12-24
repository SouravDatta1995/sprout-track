import net from 'node:net';
import { NotificationEventType } from '@prisma/client';
import prisma from '../../../app/api/db';
import { decrypt, isEncrypted } from '../../../app/api/utils/encryption';
import { type ReminderKind, type ReminderState } from '../reminders/status';
import type { NotificationPayload, SendNotificationResult } from './push';
import {
  assertPublicHostDns,
  isPublicReachableUrl,
  validateNtfyServerUrl,
  validateNtfyTopic,
  type DnsLookupFn,
} from './ntfyValidation';

export interface ReminderPayloadMeta {
  kind: ReminderKind;
  targetKey: string;
  progress: number;
  state: ReminderState;
  elapsedMinutes: number | null;
  targetMinutes: number | null;
  remainingMinutes: number | null;
  label: string;
  snoozeUrl?: string | null;
  markGivenUrl?: string | null;
  priorityOverride?: number | null;
  openUrl?: string | null;
}

export interface NtfyNotificationPayload extends NotificationPayload {
  image?: string;
  renotify?: boolean;
  requireInteraction?: boolean;
  actions?: Array<{ action: string; title: string }>;
  timestamp?: number;
  reminder?: ReminderPayloadMeta;
}

export interface NtfyEndpointTarget {
  id: string;
  serverUrl: string;
  topic: string;
  authToken?: string | null;
  includeImage?: boolean;
}

function resolveHttpUrl(
  rawUrl: string | null | undefined,
  publicBaseUrl?: string | null,
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/') && publicBaseUrl && /^https?:\/\//i.test(publicBaseUrl)) {
    return `${publicBaseUrl.replace(/\/+$/, '')}${trimmed}`;
  }
  return null;
}

function getNtfyPriority(
  state?: ReminderState,
  priorityOverride?: number | null,
): number {
  if (
    typeof priorityOverride === 'number' &&
    Number.isInteger(priorityOverride) &&
    priorityOverride >= 1 &&
    priorityOverride <= 5
  ) {
    return priorityOverride;
  }
  switch (state) {
    case 'overdue':
      return 5;
    case 'due':
      return 4;
    case 'approaching':
    default:
      return 3;
  }
}

function getNtfyTags(payload: NtfyNotificationPayload): string[] {
  const tags: string[] = [];
  const kind = payload.reminder?.kind ?? payload.data?.activityType?.toLowerCase();

  switch (kind) {
    case 'feed':
      tags.push('baby_bottle');
      break;
    case 'diaper':
      tags.push('baby');
      break;
    case 'medicine':
      tags.push('pill');
      break;
    case 'pump':
      tags.push('milk_glass');
      break;
    case 'sleep':
      tags.push('sleeping');
      break;
    default:
      tags.push('bell');
      break;
  }

  switch (payload.reminder?.state) {
    case 'overdue':
      tags.push('warning');
      break;
    case 'due':
      tags.push('alarm_clock');
      break;
    case 'approaching':
      tags.push('hourglass_flowing_sand');
      break;
    default:
      break;
  }

  return tags;
}

function stripClutterLines(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\*\*/g, '').trim())
    .filter((line) => line.length > 0 && !/[▓░]/.test(line))
    .join(' · ');
}

function formatNtfyMessage(
  payload: NtfyNotificationPayload,
  hasImageAttachment: boolean,
): string {
  const cleaned = stripClutterLines(payload.body ?? '');
  if (!payload.reminder) {
    return cleaned;
  }

  // Image mode: keep text ultra-minimal so the card is the star (ntfy would
  // replace an empty message with "You received a file: reminder.png").
  if (hasImageAttachment) {
    return cleaned || payload.reminder.label;
  }

  // Text-only mode: crisp single line with percentage, no blocky Unicode bars.
  const pct = `${Math.round(Math.max(0, payload.reminder.progress) * 100)}%`;
  if (!cleaned) return `${payload.reminder.label} · ${pct}`;
  return cleaned.includes('%') ? cleaned : `${cleaned} · ${pct}`;
}

/**
 * Builds an ntfy JSON publishing payload for POST to the server root URL.
 */
export function buildNtfyPayload(
  topic: string,
  payload: NtfyNotificationPayload,
  opts?: { includeImage?: boolean; publicBaseUrl?: string | null },
): Record<string, unknown> {
  const openUrl = resolveHttpUrl(
    payload.reminder?.openUrl ?? payload.data?.url,
    opts?.publicBaseUrl,
  );
  const snoozeUrl = resolveHttpUrl(
    payload.reminder?.snoozeUrl,
    opts?.publicBaseUrl,
  );
  const markGivenUrl = resolveHttpUrl(
    payload.reminder?.markGivenUrl,
    opts?.publicBaseUrl,
  );

  const actions: Array<Record<string, unknown>> = [];
  if (markGivenUrl) {
    actions.push({
      action: 'http',
      label: 'Mark Given',
      url: markGivenUrl,
      method: 'POST',
      clear: true,
    });
  }
  if (openUrl) {
    actions.push({
      action: 'view',
      label: 'Log now',
      url: openUrl,
    });
  }
  if (snoozeUrl) {
    actions.push({
      action: 'http',
      label: 'Snooze 15m',
      url: snoozeUrl,
      method: 'POST',
      clear: true,
    });
  }

  const includeImage = opts?.includeImage ?? true;
  const resolvedImage =
    includeImage && payload.image
      ? resolveHttpUrl(payload.image, opts?.publicBaseUrl)
      : null;
  const attachUrl =
    resolvedImage && isPublicReachableUrl(resolvedImage) ? resolvedImage : null;

  const body: Record<string, unknown> = {
    topic,
    title: payload.title,
    message: formatNtfyMessage(payload, Boolean(attachUrl)),
    priority: getNtfyPriority(
      payload.reminder?.state,
      payload.reminder?.priorityOverride,
    ),
    tags: getNtfyTags(payload),
    markdown: false,
  };

  if (openUrl) {
    body.click = openUrl;
  }

  if (attachUrl) {
    body.attach = attachUrl;
    body.filename = 'reminder.png';
  }

  if (actions.length > 0) {
    body.actions = actions;
  }

  return body;
}

function resolveBearerToken(authToken?: string | null): string | null {
  if (!authToken) return null;
  if (isEncrypted(authToken)) {
    return decrypt(authToken);
  }
  return authToken;
}

/**
 * Sends a single notification to an ntfy endpoint using ntfy's JSON root API.
 */
export async function sendNtfyNotification(
  endpoint: {
    serverUrl: string;
    topic: string;
    authToken?: string | null;
    includeImage?: boolean;
  },
  payload: NtfyNotificationPayload,
  opts?: { publicBaseUrl?: string | null; lookupFn?: DnsLookupFn },
): Promise<SendNotificationResult> {
  const allowPrivate = process.env.NTFY_ALLOW_PRIVATE_URLS === 'true';
  const urlValidation = validateNtfyServerUrl(endpoint.serverUrl, allowPrivate);
  if (!urlValidation.ok) {
    return {
      success: false,
      httpStatus: 400,
      error: urlValidation.error,
    };
  }

  const topicValidation = validateNtfyTopic(endpoint.topic);
  if (!topicValidation.ok) {
    return {
      success: false,
      httpStatus: 400,
      error: topicValidation.error,
    };
  }

  if (!allowPrivate) {
    const parsed = new URL(urlValidation.url);
    const bareHost =
      parsed.hostname.startsWith('[') && parsed.hostname.endsWith(']')
        ? parsed.hostname.slice(1, -1)
        : parsed.hostname;
    if (!net.isIP(bareHost)) {
      const dnsCheck = await assertPublicHostDns(parsed.hostname, opts?.lookupFn);
      if (!dnsCheck.ok) {
        return {
          success: false,
          httpStatus: 400,
          error: dnsCheck.error,
        };
      }
    }
  }

  try {
    const bearerToken = resolveBearerToken(endpoint.authToken);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }

    const jsonPayload = buildNtfyPayload(topicValidation.topic, payload, {
      includeImage: endpoint.includeImage ?? true,
      publicBaseUrl: opts?.publicBaseUrl,
    });

    const response = await fetch(urlValidation.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(jsonPayload),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });

    if (response.ok) {
      return {
        success: true,
        httpStatus: response.status,
      };
    }

    const errorText = await response.text().catch(() => '');
    return {
      success: false,
      httpStatus: response.status,
      error: errorText || `HTTP ${response.status}`,
    };
  } catch (error: unknown) {
    return {
      success: false,
      httpStatus: 500,
      error: error instanceof Error ? error.message : 'Unknown ntfy error',
    };
  }
}

/**
 * Sends a notification to an ntfy endpoint, logs to NotificationLog (with
 * subscriptionId: null), and updates NtfyEndpoint delivery health stats.
 */
export async function sendNtfyWithLogging(
  endpoint: NtfyEndpointTarget,
  payload: NtfyNotificationPayload,
  eventType: NotificationEventType,
  activityType: string | null,
  babyId: string,
  opts?: { publicBaseUrl?: string | null; lookupFn?: DnsLookupFn },
): Promise<SendNotificationResult> {
  const result = await sendNtfyNotification(endpoint, payload, opts);

  try {
    await prisma.notificationLog.create({
      data: {
        subscriptionId: null,
        ntfyEndpointId: endpoint.id,
        eventType,
        activityType,
        babyId,
        success: result.success,
        errorMessage: result.error ? result.error : null,
        httpStatus: result.httpStatus ?? null,
        payload: JSON.stringify(payload),
      },
    });
  } catch (logError) {
    console.error('[ntfyPush] Error logging notification attempt:', logError);
  }

  try {
    if (result.success) {
      await prisma.ntfyEndpoint.update({
        where: { id: endpoint.id },
        data: {
          failureCount: 0,
          lastSuccessAt: new Date(),
          lastError: null,
        },
      });
    } else {
      await prisma.ntfyEndpoint.update({
        where: { id: endpoint.id },
        data: {
          failureCount: { increment: 1 },
          lastFailureAt: new Date(),
          lastError: result.error ? result.error.slice(0, 500) : 'Unknown error',
        },
      });
    }
  } catch (updateError) {
    console.error('[ntfyPush] Error updating ntfy endpoint stats:', updateError);
  }

  return result;
}
