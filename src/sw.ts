import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching';

interface SwWindowClient {
  url: string;
  focused?: boolean;
  visibilityState?: string;
  focus: () => Promise<SwWindowClient>;
}

interface SwPushEvent {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwNotificationEvent {
  notification: { close: () => void };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  skipWaiting: () => Promise<void>;
  registration: {
    showNotification: (title: string, options?: NotificationOptions & { renotify?: boolean }) => Promise<void>;
  };
  clients: {
    matchAll: (options?: { type?: 'window' | 'all'; includeUncontrolled?: boolean }) => Promise<SwWindowClient[]>;
    openWindow: (url: string) => Promise<SwWindowClient | null>;
  };
  location: Location;
  addEventListener: (
    type: string,
    listener: (event: unknown) => void
  ) => void;
}

const sw = self as unknown as SwGlobalScope;

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SwGlobalScope).__WB_MANIFEST || []);

sw.addEventListener('install', (rawEvent) => {
  const event = rawEvent as SwPushEvent;
  event.waitUntil(sw.skipWaiting());
});

// Zero-Knowledge Blind Push: strictly generic notification, never exposing sender, contact, or content
sw.addEventListener('push', (rawEvent) => {
  const event = rawEvent as SwPushEvent;
  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      const hasFocusedVisibleWindow = windowClients.some(
        (client) => client.visibilityState === 'visible' && Boolean(client.focused)
      );

      if (hasFocusedVisibleWindow) {
        return;
      }

      await sw.registration.showNotification('Selo', {
        body: 'Nova atividade criptografada aguardando.',
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: 'selo-blind-activity',
        renotify: true,
        data: { url: '/' },
      });
    })()
  );
});

sw.addEventListener('notificationclick', (rawEvent) => {
  const event = rawEvent as SwNotificationEvent;
  event.notification.close();

  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(sw.location.origin) && 'focus' in client) {
          await client.focus();
          return;
        }
      }

      await sw.clients.openWindow('/');
    })()
  );
});
