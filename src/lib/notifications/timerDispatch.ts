import { NotificationEventType } from '@prisma/client';
import { NotificationPayload, sendNotificationWithLogging } from './push';
import { sendToDeviceTokens } from './nativePush';
import { NtfyEndpointTarget, sendNtfyWithLogging } from './ntfyPush';
import { nativeOwnerKey, PreferenceOwner } from './preferenceOwner';

/**
 * Fires notification channels for one timer preference row.
 *
 * When `ntfyEndpoint` is present the row is strictly ntfy-only: we send to
 * ntfy and return without fanning out to Web Push or FCM/APNs.
 *
 * For non-ntfy rows, web push and native push are independent and neither may
 * block the other. Web push used to be awaited unguarded with the native
 * dispatch below it, so a rejected web send - VAPID keys absent, undecryptable
 * or malformed - skipped the native send entirely. Because the caller rolls
 * reminder state back when this throws, every subsequent cron pass retried and
 * failed identically: the app never received another timer notification, and
 * the only trace was a line in the cron log.
 *
 * The web and ntfy sends are awaited (this runs in a cron, and the caller
 * counts completed notifications) but their failures are contained here.
 * `activityHook` deliberately does NOT share this helper: it runs on the
 * activity-creation request path and must not await any transport.
 */
export interface TimerDispatchDeps {
  sendWeb: typeof sendNotificationWithLogging;
  sendNtfy: typeof sendNtfyWithLogging;
  sendNative: typeof sendToDeviceTokens;
}

export interface TimerDispatchArgs {
  subscription: {
    id: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  } | null;
  ntfyEndpoint?: NtfyEndpointTarget | null;
  webPushEnabled?: boolean;
  publicBaseUrl?: string | null;
  payload: NotificationPayload;
  eventType: NotificationEventType;
  activityType: string | null;
  babyId: string;
  familyId: string | null;
  owner: PreferenceOwner;
  /** Per-pass guard so one owner gets one native push, not one per row. */
  nativeSent: Set<string>;
}

export interface TimerDispatchResult {
  delivered: boolean;
  retryableFailure: boolean;
}

export async function dispatchTimerPush(
  args: TimerDispatchArgs,
  depsOverride?: Partial<TimerDispatchDeps>
): Promise<TimerDispatchResult | void> {
  const deps: TimerDispatchDeps = {
    sendWeb: sendNotificationWithLogging,
    sendNtfy: sendNtfyWithLogging,
    sendNative: sendToDeviceTokens,
    ...depsOverride,
  };

  // ntfy preference rows are strictly ntfy-only: never fan out to Web Push or FCM/APNs.
  if (args.ntfyEndpoint) {
    try {
      const result = await deps.sendNtfy(
        args.ntfyEndpoint,
        args.payload,
        args.eventType,
        args.activityType,
        args.babyId,
        { publicBaseUrl: args.publicBaseUrl },
      );
      if (result?.success) {
        return { delivered: true, retryableFailure: false };
      }
      const status = result?.httpStatus;
      const retryableFailure = !status || status >= 500 || status === 429;
      return { delivered: false, retryableFailure };
    } catch (error) {
      console.error('[TimerCheck] ntfy push failed:', error);
      return { delivered: false, retryableFailure: true };
    }
  }

  // Web push: requires a real subscription (endpoint/keys) and Web Push enabled.
  if (args.subscription && args.webPushEnabled !== false) {
    try {
      await deps.sendWeb(
        args.subscription.id,
        {
          endpoint: args.subscription.endpoint,
          p256dh: args.subscription.p256dh,
          auth: args.subscription.auth,
        },
        args.payload,
        args.eventType,
        args.activityType,
        args.babyId
      );
    } catch (error) {
      console.error('[TimerCheck] web push failed, continuing to native:', error);
    }
  }

  if (!args.familyId) return;
  const ownerKey = nativeOwnerKey(args.owner);
  if (!ownerKey || args.nativeSent.has(ownerKey)) return;
  args.nativeSent.add(ownerKey);

  // Deliberately not awaited, matching the behaviour this replaced: native
  // sends across preference rows overlap rather than serialising, which
  // matters because each APNs send currently opens its own TLS connection.
  // The .catch() is what keeps a transport failure off the caller.
  void deps
    .sendNative(
      {
        familyId: args.familyId,
        caretakerId: args.owner.caretakerId,
        accountId: args.owner.accountId,
      },
      args.payload
    )
    .catch((error) => console.error('[TimerCheck] native push failed:', error));
}
