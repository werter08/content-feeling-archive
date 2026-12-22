// Sharing an archive: secret links and the public card shown on the people page.
// Pure helpers; access itself is enforced by firestore.rules.
import { getCatalog } from './catalogs.js';
import { isFinished } from './progress.js';

export const KEY_RE = /^[A-Za-z0-9_-]{32}$/;
const UID_RE = /^[A-Za-z0-9]{1,128}$/;

/** 192 random bits, URL-safe. */
export function newKey() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_');
}

/** "l/<uid>/<key>" hash parts -> { uid, key } or null. The hash never reaches a server log. */
export const parseLink = ([l, uid, key]) => (l === 'l' && UID_RE.test(uid || '') && KEY_RE.test(key || '') ? { uid, key } : null);

/** closed | link | list, or 'handle' for archives opened by username before the people page existed. */
export const accessOf = (p) => (['closed', 'link', 'list'].includes(p?.access) ? p.access : p?.public ? 'handle' : 'closed');

// Cards are loaded by strangers' browsers, so only known poster sites: a pasted
// link to somebody's own server would let its owner log everyone who looks.
const HOSTS = ['wikimedia.org', 'openlibrary.org', 'tvmaze.com', 'media-amazon.com', 'fantlab.ru'];
export function cardPoster(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && url.length <= 500 && HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? url : '';
  } catch { return ''; }
}

/** Main catalog of a person: the one picked in settings, else the fullest. Never a hidden one. */
export function primeOf(picked, counts, hidden = []) {
  if (getCatalog(picked) && !hidden.includes(picked)) return picked;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/** Finished entries per open catalog. */
export function countsOf(entries, hidden = []) {
  return Object.fromEntries(Object.entries(entries).filter(([id]) => !hidden.includes(id))
    .map(([id, list]) => [id, list.filter((e) => isFinished(e.values)).length]).filter(([, n]) => n));
}

/** Catalogs with the prime one first, the rest in their usual order. */
export const primeFirst = (cats, prime) => [...cats].sort((a, b) => (b.id === prime) - (a.id === prime));

/** What strangers see on the people page: name, counts and the favourites or up to 4 best titles. No scores, notes or dates. */
export function buildCard(profile, entries, hidden = [], pins = [], prime = '') {
  const counts = countsOf(entries, hidden);
  const best = Object.keys(counts).flatMap((id) => entries[id].filter((e) => isFinished(e.values) && Number(e.values.overall) > 0));
  const pinned = pins.map((r) => { const [c, id] = r.split(':'); return hidden.includes(c) ? null : (entries[c] || []).find((e) => e.id === id); }).filter(Boolean).slice(0, 5)
    .map((e) => ({ title: e.values.title.slice(0, 200), poster: cardPoster(e.values.poster) }));
  const top = pinned.length ? pinned : best.map((e) => ({ s: Number(e.values.overall), title: e.values.title.slice(0, 200), poster: cardPoster(e.values.poster) }))
    .sort((a, b) => !!b.poster - !!a.poster || b.s - a.s || a.title.localeCompare(b.title)).slice(0, 4).map(({ title, poster }) => ({ title, poster }));
  return { name: String(profile.name || '').slice(0, 60), handle: profile.handle || '', prime: primeOf(prime, counts, hidden), counts, top };
}
