// Service Worker for Push Notifications
// Handles push events and notification clicks

// Required for Android Chrome PWA installability (WebAPK)
self.addEventListener('fetch', () => {});

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Handle skip waiting message (for service worker updates)
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Resolve a URL only if it is same-origin or a single-leading-slash relative path.
// Rejects protocol-relative (//...), javascript:, backslash tricks, and cross-origin URLs.
function resolveSameOriginUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return '/';
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '/';
  }

  if (trimmed.startsWith('//') || trimmed.startsWith('\\') || trimmed.startsWith('/\\')) {
    return '/';
  }

  const isSingleLeadingSlash = trimmed.startsWith('/') && !trimmed.startsWith('//');
  const isHttpUrl = /^https?:\/\//i.test(trimmed);
  if (!isSingleLeadingSlash && !isHttpUrl) {
    return '/';
  }

  try {
    const appOrigin = self.location && self.location.origin;
    if (!appOrigin || appOrigin === 'null') {
      return '/';
    }
    const parsed = new URL(trimmed, appOrigin);
    if (parsed.origin !== appOrigin || parsed.username || parsed.password) {
      return '/';
    }
    if (parsed.pathname.startsWith('//')) {
      return '/';
    }
    return parsed.pathname + parsed.search + parsed.hash;
  } catch (e) {
    return '/';
  }
}

function resolveActionUrl(rawUrl, expectedPathname) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return null;
  }
  const resolved = resolveSameOriginUrl(rawUrl);
  try {
    const appOrigin = self.location && self.location.origin;
    if (!appOrigin || appOrigin === 'null') {
      return null;
    }
    const parsed = new URL(resolved, appOrigin);
    if (
      parsed.origin === appOrigin &&
      parsed.pathname === expectedPathname
    ) {
      return resolved;
    }
  } catch (e) {
    return null;
  }
  return null;
}

// Listen for push events
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch (e) {
      payload = {};
    }
  }

  const data = Object.assign({}, payload.data || {});
  if (payload.reminder && !data.reminder) {
    data.reminder = payload.reminder;
  }

  const title = payload.title || 'Sprout Track';
  const options = {
    body: payload.body || '',
    icon: payload.icon || '/sprout-128.png',
    badge: payload.badge || '/sprout-128.png',
    tag: payload.tag || 'default',
    data,
    requireInteraction: Boolean(payload.requireInteraction),
    silent: Boolean(payload.silent),
  };

  if (typeof payload.image === 'string' && payload.image) {
    options.image = payload.image;
  }
  if (typeof payload.renotify === 'boolean') {
    options.renotify = payload.renotify;
  }
  if (Array.isArray(payload.actions) && payload.actions.length > 0) {
    options.actions = payload.actions;
  }
  if (typeof payload.timestamp === 'number' && Number.isFinite(payload.timestamp)) {
    options.timestamp = payload.timestamp;
  }
  if (Array.isArray(payload.vibrate)) {
    options.vibrate = payload.vibrate;
  }

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// Handle notification clicks
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = (event.notification && event.notification.data) || {};

  if (event.action === 'snooze') {
    const rawSnoozeUrl =
      (data.reminder && data.reminder.snoozeUrl) || data.snoozeUrl || null;
    const snoozeUrl = resolveActionUrl(
      rawSnoozeUrl,
      '/api/notifications/action/snooze',
    );
    if (snoozeUrl) {
      event.waitUntil(
        fetch(snoozeUrl, { method: 'POST' }).catch(() => {})
      );
    }
    return;
  }

  if (event.action === 'mark_given') {
    const rawMarkUrl =
      (data.reminder && data.reminder.markGivenUrl) || data.markGivenUrl || null;
    const markUrl = resolveActionUrl(
      rawMarkUrl,
      '/api/notifications/action/mark-given',
    );
    if (markUrl) {
      event.waitUntil(
        fetch(markUrl, { method: 'POST' }).catch(() => {})
      );
    }
    return;
  }

  const rawUrl = data.url || (data.reminder && data.reminder.openUrl) || '/';
  const targetUrl = resolveSameOriginUrl(rawUrl);

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      const appOrigin = self.location.origin;
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === appOrigin && 'focus' in client) {
            return Promise.resolve(client.focus()).then((focusedClient) => {
              const target =
                focusedClient && 'navigate' in focusedClient ? focusedClient : client;
              if ('navigate' in target && typeof target.navigate === 'function') {
                return target.navigate(targetUrl);
              }
              return focusedClient || client;
            });
          }
        } catch (e) {
          console.warn('Failed to parse client URL:', client.url);
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

// Handle notification close
self.addEventListener('notificationclose', (event) => {
  // Could log analytics here if needed
  console.log('Notification closed:', event.notification.tag);
});
