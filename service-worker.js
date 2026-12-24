// Keeps the app's own files on the device, so repeat visits open instantly and offline.
// vite.config.ts fills in the lists below and publishes this as /sw.js. Data isn't handled
// here: the last known beacons are kept by src/lib/lastSeen.ts, and map images are left to
// the browser's normal cache.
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
