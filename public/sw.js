// Poster cache: images from the poster sources are stored on the device
// (Cache Storage) the first time they load, then served instantly, even offline.
// The app itself is network-first: always the newest version online, the last seen one offline.
const CACHE = 'posters-v1';
const MAX_ITEMS = 800;
const SHELL = 'shell-v1';
const HOSTS = [
  'upload.wikimedia.org', 'thumb.wikimedia.org', 'covers.openlibrary.org', 'archive.org',
  'static.tvmaze.com', 'fonts.gstatic.com', 'm.media-amazon.com',
];
const handled = (url) => url.protocol === 'https:' && HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('posters-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

let trimming = null;
async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ITEMS; i++) await cache.delete(keys[i]); // oldest first
}

async function fromCacheOrNetwork(request) {
  const cache = await caches.open(CACHE);
  const key = request.url;
  const hit = await cache.match(key);
  if (hit) return hit;
  let res;
  try {
    // CORS mode keeps the response readable, so it is cached at its real size.
    res = await fetch(key, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow' });
  } catch {
    return fetch(request); // let the browser try its normal way
  }
  if (res.ok && (res.headers.get('content-type') || '').match(/^(image|font)\//)) {
    cache.put(key, res.clone()).then(() => { trimming ||= trim(cache).finally(() => { trimming = null; }); });
  }
  return res;
}

// Own files, the Firebase SDK and the font list. Never sign-in pages (/__/) or data requests.
const isShell = (url) => (url.origin === self.location.origin && !url.pathname.startsWith('/__/') && url.pathname !== '/sw.js')
  || (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) || url.hostname === 'fonts.googleapis.com';

async function networkFirst(request) {
  const cache = await caches.open(SHELL);
  const key = request.mode === 'navigate' ? '/' : request.url;
  try {
    const res = await fetch(request);
    if (res.ok || res.type === 'opaque') cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (isShell(url)) { e.respondWith(networkFirst(e.request)); return; }
  if (!handled(url)) return;
  if (e.request.destination && !['image', 'font', ''].includes(e.request.destination)) return;
  e.respondWith(fromCacheOrNetwork(e.request));
});
