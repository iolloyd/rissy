/**
 * Rissy - Service Worker
 * Handles offline caching and background sync
 */

const CACHE_NAME = 'rissy-v2';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.json',
  '/modules/storage.js',
  '/modules/feeds.js',
  '/modules/articles.js',
  '/modules/ui.js',
  '/modules/opml.js',
  '/modules/keyboard.js',
  '/modules/search.js',
  '/modules/extension.js',
  '/lib/rss-parser.js',
  '/assets/icons/icon.svg'
];

// Refresh interval in milliseconds (15 minutes)
const REFRESH_INTERVAL = 15 * 60 * 1000;

/**
 * Install event - cache static assets
 */
self.addEventListener('install', (event) => {
  console.log('SW: Installing...');

  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('SW: Caching static assets');
        return cache.addAll(STATIC_ASSETS);
      })
      .then(() => {
        console.log('SW: Installed');
        return self.skipWaiting();
      })
  );
});

/**
 * Activate event - clean up old caches
 */
self.addEventListener('activate', (event) => {
  console.log('SW: Activating...');

  event.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => {
              console.log('SW: Deleting old cache:', name);
              return caches.delete(name);
            })
        );
      })
      .then(() => {
        console.log('SW: Activated');
        return self.clients.claim();
      })
  );
});

/**
 * Fetch event - serve from cache, fallback to network
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle same-origin requests
  if (url.origin !== location.origin) {
    return;
  }

  // For navigation requests, try network first
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // For static assets, try cache first
  event.respondWith(
    caches.match(request)
      .then((cached) => {
        if (cached) {
          return cached;
        }

        return fetch(request)
          .then((response) => {
            // Don't cache non-successful responses
            if (!response || response.status !== 200) {
              return response;
            }

            // Clone and cache the response
            const responseToCache = response.clone();
            caches.open(CACHE_NAME)
              .then((cache) => {
                cache.put(request, responseToCache);
              });

            return response;
          });
      })
  );
});

/**
 * Periodic background sync (for feed refresh)
 */
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'refresh-feeds') {
    console.log('SW: Periodic sync - refreshing feeds');
    event.waitUntil(refreshFeeds());
  }
});

/**
 * Message handler for communication with main app
 */
self.addEventListener('message', (event) => {
  const { type, payload } = event.data || {};

  switch (type) {
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;

    case 'GET_VERSION':
      event.ports[0].postMessage({ version: CACHE_NAME });
      break;

    case 'REFRESH_FEEDS':
      // Triggered by foreground timer
      event.waitUntil(
        refreshFeeds()
          .then((result) => {
            if (event.ports && event.ports[0]) {
              event.ports[0].postMessage(result);
            }
          })
      );
      break;

    case 'REGISTER_PERIODIC_SYNC':
      event.waitUntil(registerPeriodicSync());
      break;

    default:
      console.log('SW: Unknown message type:', type);
  }
});

/**
 * Register periodic background sync
 */
async function registerPeriodicSync() {
  try {
    const registration = await self.registration;
    if ('periodicSync' in registration) {
      const status = await navigator.permissions.query({
        name: 'periodic-background-sync'
      });

      if (status.state === 'granted') {
        await registration.periodicSync.register('refresh-feeds', {
          minInterval: REFRESH_INTERVAL
        });
        console.log('SW: Periodic sync registered');
        return { success: true, type: 'periodic' };
      }
    }
    console.log('SW: Periodic sync not available, using foreground timer');
    return { success: false, type: 'foreground' };
  } catch (error) {
    console.warn('SW: Failed to register periodic sync:', error);
    return { success: false, type: 'foreground', error: error.message };
  }
}

/**
 * Refresh feeds (called by periodic sync or message)
 * Note: Service workers can't directly import ES modules,
 * so we notify clients to do the actual refresh
 */
async function refreshFeeds() {
  console.log('SW: Triggering feed refresh...');

  try {
    // Notify all open clients to refresh
    await notifyClients({
      type: 'REFRESH_FEEDS',
      timestamp: Date.now()
    });

    return { success: true, timestamp: Date.now() };
  } catch (error) {
    console.error('SW: Feed refresh failed:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Notify all clients of an update
 */
async function notifyClients(message) {
  const clients = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true
  });

  console.log(`SW: Notifying ${clients.length} client(s)`);

  clients.forEach((client) => {
    client.postMessage(message);
  });
}

/**
 * Handle push notifications (future enhancement)
 */
self.addEventListener('push', (event) => {
  if (!event.data) return;

  const data = event.data.json();
  console.log('SW: Push received:', data);

  // Could show notification for new articles
  // self.registration.showNotification(...)
});
