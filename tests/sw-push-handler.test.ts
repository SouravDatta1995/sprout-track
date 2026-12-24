import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SW_PATH = path.join(process.cwd(), 'public', 'sw.js');

interface MockClient {
  url: string;
  focus: ReturnType<typeof vi.fn>;
  navigate?: ReturnType<typeof vi.fn>;
}

function createSwHarness(origin = 'https://app.sprouttrack.test') {
  const listeners = new Map<string, Array<(event: any) => unknown>>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const clients = {
    claim: vi.fn().mockResolvedValue(undefined),
    matchAll: vi.fn().mockResolvedValue([] as MockClient[]),
    openWindow: vi.fn().mockResolvedValue(null),
  };
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });

  const selfMock: any = {
    location: { origin },
    registration: { showNotification },
    clients,
    skipWaiting: vi.fn().mockResolvedValue(undefined),
    addEventListener(type: string, listener: (event: any) => unknown) {
      const existing = listeners.get(type) ?? [];
      existing.push(listener);
      listeners.set(type, existing);
    },
  };

  const context = vm.createContext({
    self: selfMock,
    clients,
    fetch: fetchMock,
    URL,
    console: {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
  });

  const code = fs.readFileSync(SW_PATH, 'utf8');
  vm.runInContext(code, context, { filename: 'public/sw.js' });

  async function dispatch(type: string, event: Record<string, any> = {}) {
    const waitUntilPromises: Array<Promise<unknown>> = [];
    const wrappedEvent = {
      ...event,
      waitUntil(promise: Promise<unknown>) {
        waitUntilPromises.push(Promise.resolve(promise));
      },
    };
    const handlers = listeners.get(type) ?? [];
    for (const handler of handlers) {
      handler(wrappedEvent);
    }
    await Promise.all(waitUntilPromises);
  }

  return {
    listeners,
    showNotification,
    clients,
    fetchMock,
    selfMock,
    dispatch,
  };
}

describe('public/sw.js push & notificationclick handlers', () => {
  it('preserves existing lifecycle and notification listeners', () => {
    const sw = createSwHarness();
    for (const eventName of [
      'fetch',
      'install',
      'activate',
      'message',
      'push',
      'notificationclick',
      'notificationclose',
    ]) {
      expect(sw.listeners.get(eventName)?.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('forwards image, actions, renotify, requireInteraction, timestamp, vibrate, and reminder metadata on push', async () => {
    const sw = createSwHarness();
    const actions = [
      { action: 'log', title: 'Log now' },
      { action: 'snooze', title: 'Snooze 15m' },
    ];
    const timestamp = 1766544000000;
    const vibrate = [100, 50, 100];
    const reminder = {
      kind: 'medicine',
      targetKey: 'medicine:m1',
      snoozeUrl: '/api/notifications/action/snooze?token=tok1',
      openUrl: '/my-family/log-entry?babyId=b1&open=medicine&medicineId=m1',
    };

    await sw.dispatch('push', {
      data: {
        json: () => ({
          title: 'Medicine due',
          body: 'Give Vitamin D',
          icon: '/sprout-128.png',
          badge: '/sprout-128.png',
          image: '/api/notifications/card/card-tok',
          tag: 'timer-b1-medicine-m1',
          renotify: true,
          requireInteraction: true,
          actions,
          timestamp,
          vibrate,
          reminder,
          data: {
            url: '/my-family/log-entry?babyId=b1&open=medicine&medicineId=m1',
            babyId: 'b1',
          },
        }),
      },
    });

    expect(sw.showNotification).toHaveBeenCalledTimes(1);
    const [title, options] = sw.showNotification.mock.calls[0];
    expect(title).toBe('Medicine due');
    expect(options.body).toBe('Give Vitamin D');
    expect(options.image).toBe('/api/notifications/card/card-tok');
    expect(options.actions).toEqual(actions);
    expect(options.renotify).toBe(true);
    expect(options.requireInteraction).toBe(true);
    expect(options.timestamp).toBe(timestamp);
    expect(options.vibrate).toEqual(vibrate);
    expect(options.data.url).toBe('/my-family/log-entry?babyId=b1&open=medicine&medicineId=m1');
    expect(options.data.reminder).toEqual(reminder);
  });

  it('calls POST on snoozeUrl and does not open a window when clicking snooze action', async () => {
    const sw = createSwHarness();
    const close = vi.fn();
    const snoozeUrl = '/api/notifications/action/snooze?token=signed-token-123';

    await sw.dispatch('notificationclick', {
      action: 'snooze',
      notification: {
        close,
        data: {
          url: '/my-family/log-entry?babyId=b1',
          reminder: { snoozeUrl },
        },
      },
    });

    expect(close).toHaveBeenCalledTimes(1);
    expect(sw.fetchMock).toHaveBeenCalledTimes(1);
    expect(sw.fetchMock).toHaveBeenCalledWith(snoozeUrl, { method: 'POST' });
    expect(sw.clients.openWindow).not.toHaveBeenCalled();
    expect(sw.clients.matchAll).not.toHaveBeenCalled();
  });

  it('also accepts full same-origin snoozeUrl and rejects cross-origin or wrong-path snooze URLs', async () => {
    const sw = createSwHarness('https://app.sprouttrack.test');
    const close = vi.fn();

    await sw.dispatch('notificationclick', {
      action: 'snooze',
      notification: {
        close,
        data: {
          reminder: {
            snoozeUrl: 'https://app.sprouttrack.test/api/notifications/action/snooze?token=same',
          },
        },
      },
    });
    expect(sw.fetchMock).toHaveBeenCalledWith('/api/notifications/action/snooze?token=same', {
      method: 'POST',
    });

    sw.fetchMock.mockClear();

    for (const badUrl of [
      'https://evil.example/api/notifications/action/snooze?token=leak',
      '//evil.example/api/notifications/action/snooze?token=leak',
      'javascript:alert(1)',
      '/api/other/endpoint?token=leak',
      '/api/notifications/action/snooze/../other',
    ]) {
      await sw.dispatch('notificationclick', {
        action: 'snooze',
        notification: {
          close,
          data: {
            snoozeUrl: badUrl,
            reminder: { snoozeUrl: badUrl },
          },
        },
      });
    }

    expect(sw.fetchMock).not.toHaveBeenCalled();
    expect(sw.clients.openWindow).not.toHaveBeenCalled();
  });

  it('swallows failed snooze fetch without throwing', async () => {
    const sw = createSwHarness();
    sw.fetchMock.mockRejectedValueOnce(new Error('network down'));

    await expect(
      sw.dispatch('notificationclick', {
        action: 'snooze',
        notification: {
          close: vi.fn(),
          data: {
            reminder: { snoozeUrl: '/api/notifications/action/snooze?token=abc' },
          },
        },
      }),
    ).resolves.toBeUndefined();
  });

  it('opens same-origin relative path on log action or default tap when no window is open', async () => {
    const sw = createSwHarness();
    const targetPath = '/my-family/log-entry?babyId=b1&open=medicine&medicineId=m1';

    await sw.dispatch('notificationclick', {
      action: 'log',
      notification: {
        close: vi.fn(),
        data: { url: targetPath },
      },
    });

    expect(sw.clients.openWindow).toHaveBeenCalledWith(targetPath);

    sw.clients.openWindow.mockClear();

    await sw.dispatch('notificationclick', {
      action: '',
      notification: {
        close: vi.fn(),
        data: { url: targetPath },
      },
    });

    expect(sw.clients.openWindow).toHaveBeenCalledWith(targetPath);
  });

  it('focuses and navigates an existing same-origin window client when supported', async () => {
    const sw = createSwHarness('https://app.sprouttrack.test');
    const targetPath = '/my-family/log-entry?babyId=b1&open=medicine&medicineId=m1';
    const existingClient: MockClient = {
      url: 'https://app.sprouttrack.test/my-family',
      focus: vi.fn(),
      navigate: vi.fn(),
    };
    existingClient.focus.mockResolvedValue(existingClient);
    existingClient.navigate!.mockResolvedValue(existingClient);

    sw.clients.matchAll.mockResolvedValueOnce([
      { url: 'https://other.example/', focus: vi.fn(), navigate: vi.fn() },
      existingClient,
    ]);

    await sw.dispatch('notificationclick', {
      action: 'log',
      notification: {
        close: vi.fn(),
        data: { url: targetPath },
      },
    });

    expect(existingClient.focus).toHaveBeenCalledTimes(1);
    expect(existingClient.navigate).toHaveBeenCalledWith(targetPath);
    expect(sw.clients.openWindow).not.toHaveBeenCalled();
  });

  it('uses safe defaults and omits optional rich fields when absent on push', async () => {
    const sw = createSwHarness();

    await sw.dispatch('push', {
      data: {
        json: () => ({
          title: 'Simple ping',
          body: 'Hello',
        }),
      },
    });

    expect(sw.showNotification).toHaveBeenCalledTimes(1);
    const [title, options] = sw.showNotification.mock.calls[0];
    expect(title).toBe('Simple ping');
    expect(options.requireInteraction).toBe(false);
    expect('image' in options).toBe(false);
    expect('renotify' in options).toBe(false);
    expect('actions' in options).toBe(false);
    expect('timestamp' in options).toBe(false);
    expect('vibrate' in options).toBe(false);
  });

  it('focuses an existing same-origin client even when navigate is unavailable', async () => {
    const sw = createSwHarness('https://app.sprouttrack.test');
    const existingClient: MockClient = {
      url: 'https://app.sprouttrack.test/my-family',
      focus: vi.fn().mockResolvedValue(undefined),
    };
    sw.clients.matchAll.mockResolvedValueOnce([existingClient]);

    await sw.dispatch('notificationclick', {
      action: '',
      notification: {
        close: vi.fn(),
        data: {
          url: 'https://app.sprouttrack.test/my-family/log-entry?babyId=b1',
        },
      },
    });

    expect(existingClient.focus).toHaveBeenCalledTimes(1);
    expect(sw.clients.openWindow).not.toHaveBeenCalled();
  });

  it('falls back to "/" for cross-origin, protocol-relative, javascript:, and backslash URLs, and normalizes same-origin URLs', async () => {
    const sw = createSwHarness('https://app.sprouttrack.test');

    for (const unsafeUrl of [
      'https://evil.example/phish',
      '//evil.example/phish',
      'javascript:alert(1)',
      '/\\evil.example/phish',
      'relative/without/leading/slash',
    ]) {
      sw.clients.openWindow.mockClear();
      await sw.dispatch('notificationclick', {
        action: '',
        notification: {
          close: vi.fn(),
          data: { url: unsafeUrl },
        },
      });
      expect(sw.clients.openWindow).toHaveBeenCalledWith('/');
    }

    sw.clients.openWindow.mockClear();
    await sw.dispatch('notificationclick', {
      action: 'log',
      notification: {
        close: vi.fn(),
        data: {
          url: 'https://app.sprouttrack.test/my-family/log-entry?babyId=b1&open=medicine&medicineId=m1',
        },
      },
    });
    expect(sw.clients.openWindow).toHaveBeenCalledWith(
      '/my-family/log-entry?babyId=b1&open=medicine&medicineId=m1',
    );
  });
});
