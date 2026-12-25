// Keeps the app's own files on the device, so repeat visits open instantly and offline.
// vite.config.ts fills in the lists below and publishes this as /sw.js. Data isn't handled
// here: the last known beacons are kept by src/lib/lastSeen.ts, and map images are left to
// the browser's normal cache. It also shows notifications, for people who've turned them on.
//
// Opening the app always uses the saved copy. After a deploy, that visit downloads the new
// version in the background and the next one uses it.

const VERSION = '__VERSION__';
/** What the app needs to open and work. */
const FILES = ['__FILES__'];
/** Big parts most people never use (sign-in, crash reports): saved once they've been used. */
const OPTIONAL = ['__OPTIONAL__'];

const PREFIX = 'app-';
const CACHE = PREFIX + VERSION;

async function install() {
  const cache = await caches.open(CACHE);
  const page = await fetch('/', { cache: 'no-cache' });
  // Only ever save the app's own page (not, say, a login wall in front of it).
  if (!page.ok || page.redirected || !(await page.clone().text()).includes('<div id="root"></div>')) {
    throw new Error('Unexpected page');
  }
  await Promise.all([cache.put('/', page), cache.addAll(FILES)]);
  // Bring along any optional parts this device already has.
  for (const file of OPTIONAL) {
    const saved = await caches.match(file);
    if (saved) await cache.put(file, saved);
  }
  await self.skipWaiting();
}

async function activate() {
  // Keep the previous version too: tabs that are still open may need parts of it, and deploys
  // remove old files from the server. Caches are listed oldest first.
  const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CACHE);
  await Promise.all(names.slice(0, -1).map((name) => caches.delete(name)));
  await self.clients.claim();
}

async function openApp(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match('/')) ?? fetch(request);
}

async function file(request) {
  const saved = await caches.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(activate()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Shared links (/?b=<id>) open the same page; other pages (/privacy) go to the server.
  if (request.mode === 'navigate') {
    if (url.pathname === '/') event.respondWith(openApp(request));
  } else if (url.pathname.startsWith('/assets/')) {
    // These have a hash of their contents in the name, so a saved copy is never out of date.
    event.respondWith(file(request));
  }
});

// Phones withdraw permission from apps that get a message and show nothing, so something is always
// shown, whatever arrives. The words come from supabase/functions/send-push/messages.ts.
async function notify(data) {
  let message = {};
  try {
    message = data.json().notification;
  } catch {
    // Unreadable: the fallback below.
  }
  const { title = "Jama'ah Beacon", body = 'Something has changed. Open to see it.', tag, navigate = '/' } = message ?? {};
  await self.registration.showNotification(title, {
    body,
    tag,
    // Sound or buzz again when it takes an older one's place.
    renotify: Boolean(tag),
    icon: '/icon-192.png',
    data: { url: navigate },
  });
}

async function openFrom(notification) {
  const url = new URL(notification.data?.url ?? '/', self.location.origin);
  // Only ever this app, on whichever address it was opened from.
  const path = `/${url.search}`;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.find((w) => new URL(w.url).pathname === '/');
  if (!open) return self.clients.openWindow(path);
  // Already open: ask it to show the beacon or the reports, so that nothing being typed is lost.
  open.postMessage(url.searchParams.has('reports') ? { type: 'open-reports' } : { type: 'open-beacon', id: url.searchParams.get('b') });
  return open.focus();
}

self.addEventListener('push', (event) => event.waitUntil(notify(event.data)));
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openFrom(event.notification));
});
