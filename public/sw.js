// Poster cache: images from the poster sources are stored on the device
// (Cache Storage) the first time they load, then served instantly, even offline.
// The page itself is asked from the network each time. Its build stamp says whether the app files
// saved here are still current; if so they are served from the device, otherwise fetched again.
const CACHE = 'posters-v1';
const MAX_ITEMS = 800;
const SHELL = 'shell-v2';
const SDK = 'sdk-v1';
const HOSTS = [
  'upload.wikimedia.org', 'thumb.wikimedia.org', 'covers.openlibrary.org', 'archive.org',
  'static.tvmaze.com', 'fonts.gstatic.com', 'm.media-amazon.com',
];
const handled = (url) => url.protocol === 'https:' && HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(precache().catch(() => {})); // files are also saved as they are used
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (/^(posters|shell|sdk)-/.test(k) && ![CACHE, SHELL, SDK].includes(k)) await caches.delete(k);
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

const isPage = (url) => url.origin === self.location.origin && (url.pathname === '/' || url.pathname === '/index.html');
// Own files. Never sign-in pages (/__/) or this worker.
const isOwn = (url) => url.origin === self.location.origin && !url.pathname.startsWith('/__/') && url.pathname !== '/sw.js';
const isSDK = (url) => url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'); // the version is in the address
const isFontList = (url) => url.hostname === 'fonts.googleapis.com';
const buildOf = (html) => html.match(/<meta name="build" content="([^"]+)"/)?.[1] || '';

/** Saves the page; a new build first drops the app files of the old one. */
async function keepPage(res) {
  const cache = await caches.open(SHELL);
  const html = await res.clone().text();
  const old = await cache.match('/');
  if (!old || buildOf(await old.text()) !== buildOf(html)) {
    for (const k of await cache.keys()) if (new URL(k.url).origin === self.location.origin) await cache.delete(k);
  }
  await cache.put('/', res.clone());
  return html;
}

async function page(request) {
  const saved = await (await caches.open(SHELL)).match('/');
  let late = false;
  // Always asks the server: the browser's own cache could hold an old version.
  const net = fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(async (res) => {
    if (!late && res.ok && !res.redirected) await keepPage(res);
    return res;
  });
  if (!saved) return net;
  // Offline or a very slow network: the last seen version, whole.
  const wait = new Promise((r) => { setTimeout(r, 2500); }).then(() => { late = true; return saved; });
  return Promise.race([net.catch(() => saved), wait]);
}

async function own(url) {
  const cache = await caches.open(SHELL);
  const key = url.origin + url.pathname;
  const hit = await cache.match(key);
  if (hit) return hit;
  const saved = await cache.match('/');
  const build = saved ? buildOf(await saved.text()) : '';
  const res = await fetch(`${key}?v=${build}`, { cache: 'reload' }); // past every cache in between
  if (!res.ok) return res;
  const copy = new Response(await res.blob(), { status: res.status, headers: res.headers });
  if (build) await cache.put(key, copy.clone());
  return copy;
}

async function cacheFirst(name, request, refresh) {
  const cache = await caches.open(name);
  const hit = await cache.match(request.url);
  const load = () => fetch(request).then((res) => { if (res.ok || res.type === 'opaque') cache.put(request.url, res.clone()); return res; });
  if (!hit) return load();
  if (refresh) load().catch(() => {});
  return hit;
}

/** Everything the page lists, so the very next visit is already fast. */
async function precache() {
  const res = await fetch('/', { cache: 'reload' });
  if (!res.ok) return;
  const html = await keepPage(res);
  const urls = [...html.matchAll(/<link rel="(?:modulepreload|stylesheet)"[^>]*? href="([^"]+)"/g)].map((m) => new URL(m[1].replaceAll('&amp;', '&'), self.location.origin));
  await Promise.all(urls.map((u) => (isSDK(u) ? cacheFirst(SDK, new Request(u, { mode: 'cors', credentials: 'omit' })) : isOwn(u) ? own(u) : null)));
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (e.request.mode === 'navigate') { if (isPage(url)) e.respondWith(page(e.request)); return; }
  if (isSDK(url)) { e.respondWith(cacheFirst(SDK, e.request)); return; }
  if (isFontList(url)) { e.respondWith(cacheFirst(SHELL, e.request, true)); return; }
  if (isOwn(url)) { e.respondWith(own(url)); return; }
  if (!handled(url)) return;
  if (e.request.destination && !['image', 'font', ''].includes(e.request.destination)) return;
  e.respondWith(fromCacheOrNetwork(e.request));
});
