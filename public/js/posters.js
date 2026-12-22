// Free, keyless poster lookup. All sources allow browser CORS requests:
//   - Wikipedia (ru, then en): the infobox image, plus the English title for the other sources
//   - TVmaze: series posters
//   - Open Library: book covers
//   - Fantlab: book covers of the Russian and the English edition
//   - OMDb (optional free key): original posters for films, series and games
// Two covers are kept per entry: `poster` (Russian edition / Russian Wikipedia) and
// `posterEn` (English edition / original poster), shown by interface language.
// Every lookup is best-effort: any failure resolves to null.
import { isCyrillic, makerOf } from './names.js';
import { findWork, workCovers } from './fantlab.js';

let opts = { lang: 'ru', omdbKey: '' };
/** Interface language (which cover findPoster prefers) and the optional OMDb key. */
export function configurePosters(o) { opts = { ...opts, ...o }; }

const TIMEOUT_MS = 6000;
const KIND = { films: 'фильм', books: 'книга', series: 'телесериал', games: 'видеоигра' };

// Wikipedia and Wikidata answer 429 to bursts, so their requests go one at a time and are retried.
export const wikiQueue = { gap: 120, retry: 1500, failed: 0, tail: Promise.resolve() };
const POLITE = /^https:\/\/[a-z.]*(wikipedia|wikidata)\.org\//;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Parsed JSON, or null. `wikiQueue.failed` tells "could not ask" from "nothing there". */
async function getJSON(url, fetchImpl, timeout = TIMEOUT_MS) {
  if (!POLITE.test(url)) return (await tryJSON(url, fetchImpl, timeout)).data;
  const job = wikiQueue.tail.then(async () => {
    for (let i = 0; ; i++) {
      const r = await tryJSON(url, fetchImpl, timeout);
      if (r.data || !r.retry) return r.data;
      if (i === 2) { wikiQueue.failed++; return null; }
      await sleep(wikiQueue.retry * (i + 1));
    }
  });
  wikiQueue.tail = job.then(() => sleep(wikiQueue.gap), () => {});
  return job;
}

async function tryJSON(url, fetchImpl, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    return { data: res.ok ? await res.json() : null, retry: res.status === 429 || res.status >= 500 };
  } catch {
    return { data: null, retry: true };
  } finally {
    clearTimeout(timer);
  }
}

/** Only plain https image URLs are ever stored or rendered. */
export function safeImageURL(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    u.searchParams.delete('utm_source'); u.searchParams.delete('utm_campaign'); u.searchParams.delete('utm_content');
    const s = u.toString();
    return s.length <= 1000 ? s : null;
  } catch {
    return null;
  }
}

/** Strips "(film)", "(novel)" etc. from a Wikipedia title. */
const bare = (t) => String(t || '').replace(/\s*\([^)]*\)\s*$/, '').trim();

const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
const tokens = (t) => bare(t).toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean).map((w) => (ROMAN[w] > 1 ? String(ROMAN[w]) : w));

// Numbers inside a title: "Iron Man 2" is not "Iron Man", "Part II" is not "Part I".
const seqNo = (list) => list.map((w) => (/^\d+$/.test(w) ? Number(w) : 0)).filter((n) => n > 1).sort((a, b) => a - b).join();

/** Same words, nothing extra. */
export const exactTitle = (a, b) => { const x = tokens(a).join(' '); return !!x && x === tokens(b).join(' '); };

/**
 * Index of the item in a list of related works that an entry is, or -1. An exact title wins, so
 * "The Maze Runner: The Scorch Trials" is not taken for "The Maze Runner". Items: { title, original }.
 */
export function bestMatch(items, values) {
  const names = [values.title, values.titleEn].filter(Boolean);
  const by = (same) => items.findIndex((b) => names.some((x) => same(x, b.title) || (b.original && same(x, b.original))));
  const exact = by(exactTitle);
  return exact >= 0 ? exact : by(sameTitle);
}

/**
 * True when two titles name the same work: equal word sets, or one is the other
 * plus a subtitle ("Ninth House" ~ "Ninth House: A Novel"). Guards against search
 * engines returning the "closest" but unrelated page or book.
 */
export function sameTitle(a, b) {
  const x = tokens(a), y = tokens(b);
  if (!x.length || !y.length || seqNo(x) !== seqNo(y)) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const set = new Set(long);
  const common = short.filter((w) => set.has(w)).length;
  if (common === short.length && short.length / long.length >= 0.5) return true; // subset (subtitle)
  return common / new Set([...x, ...y]).size >= 0.75;
}

/**
 * True when a page is about the work itself. sameTitle() also accepts a shorter page title, and
 * "The Last of Us" is not "Making The Last of Us"; only a subtitle after . : ( or a dash may be missing.
 */
export const isPageOf = (page, title) => exactTitle(page, title) || exactTitle(page, String(title).split(/[.:(—–]/)[0])
  || (sameTitle(page, title) && tokens(page).length > tokens(title).length);

/** Best ru.wikipedia page whose title matches one of `titles`, else null. */
async function wikiPage(query, titles, fetchImpl) {
  const p = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: query, gsrlimit: '5',
    prop: 'pageimages|langlinks|pageprops', piprop: 'thumbnail', pithumbsize: '600', pilicense: 'any', lllang: 'en', ppprop: 'wikibase_item',
  });
  const data = await getJSON(`https://ru.wikipedia.org/w/api.php?${p}`, fetchImpl);
  const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const page = pages[bestMatch(pages.map((pg) => ({ title: pg.title, original: pg.langlinks?.[0]?.['*'] })), { title: titles[0], titleEn: titles[1] })];
  if (!page) return null;
  const thumb = page.thumbnail?.source || '';
  return {
    // Series pages often show a logo (SVG) rather than a poster: skip those.
    image: /\.svg/i.test(thumb) ? null : safeImageURL(thumb),
    title: page.title,
    en: page.langlinks?.[0]?.['*'] || null,
    item: /^Q\d+$/.test(page.pageprops?.wikibase_item || '') ? page.pageprops.wikibase_item : null,
  };
}

/** The matching ru.wikipedia page for an entry: { image, en, item } or null. */
export async function findWiki(catId, values, fetchImpl = fetch) {
  const title = String(values?.title || '').trim().slice(0, 300);
  if (!title) return null;
  const titles = [title, String(values?.titleEn || '').trim()].filter(Boolean);
  return (await wikiPage([title, KIND[catId], values.author].filter(Boolean).join(' '), titles, fetchImpl))
    || (await wikiPage(title, titles, fetchImpl));
}

export { getJSON, LATIN_RE as LATIN };

async function enWikiImage(title, fetchImpl, kind = '') {
  // Try "Title (novel)" style pages first so a book is not confused with its film.
  for (const t of [kind && `${title} (${kind})`, title].filter(Boolean)) {
    const p = new URLSearchParams({
      action: 'query', format: 'json', origin: '*', titles: t, redirects: '1',
      prop: 'pageimages|pageprops', piprop: 'thumbnail', pithumbsize: '600', pilicense: 'any', ppprop: 'disambiguation',
    });
    const data = await getJSON(`https://en.wikipedia.org/w/api.php?${p}`, fetchImpl);
    const page = Object.values(data?.query?.pages || {})[0];
    if (!page || page.missing !== undefined || page.pageprops?.disambiguation !== undefined || !sameTitle(page.title, title)) continue;
    const thumb = page.thumbnail?.source || '';
    if (thumb && !/\.svg/i.test(thumb)) return safeImageURL(thumb);
  }
  return null;
}

async function tvmaze(title, fetchImpl) {
  const data = await getJSON(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}`, fetchImpl);
  return safeImageURL(data?.image?.original || data?.image?.medium);
}

const LATIN = /^[\x00-\x7F\u2019\u2013\u2014]+$/;
const LATIN_RE = LATIN;

async function openLibrary(title, author, fetchImpl) {
  const p = new URLSearchParams({ title, limit: '10', fields: 'cover_i,title,author_name' });
  if (author && LATIN.test(author)) p.set('author', author);
  const data = await getJSON(`https://openlibrary.org/search.json?${p}`, fetchImpl);
  const doc = (data?.docs || []).find((d) => Number.isInteger(d.cover_i) && sameTitle(d.title, title));
  return doc ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : null;
}

/**
 * Finds a poster for an entry. `values` needs at least `title`.
 * Resolves to an https URL or null.
 */
// A missing poster (generated cover) is better than a wrong one: every source's
// hit must match the title we asked for.
const EN_KIND = { films: 'film', books: 'novel', series: 'TV series', games: 'video game' };

const OMDB_TYPE = { films: 'movie', series: 'series', games: 'game' };

/** Original poster from OMDb (needs the free key), title-checked; bigger size requested. */
async function omdbPoster(en, catId, year, fetchImpl) {
  if (!opts.omdbKey || !en || !OMDB_TYPE[catId]) return null;
  for (const y of [year, null]) {
    const p = new URLSearchParams({ t: en, type: OMDB_TYPE[catId], apikey: opts.omdbKey });
    if (y) p.set('y', String(y));
    const d = await getJSON(`https://www.omdbapi.com/?${p}`, fetchImpl);
    if (d?.Response === 'True' && sameTitle(d.Title || '', en)) {
      const url = safeImageURL(d.Poster);
      return url ? url.replace(/\._V1_[^/]*\.jpg$/, '._V1_SX600.jpg') : null;
    }
    if (!year) break;
  }
  return null;
}

/** -> { poster, posterEn }: Russian-language and original/English cover, either may be null. */
export async function findPosters(catId, values, fetchImpl = fetch) {
  const title = String(values?.title || '').trim().slice(0, 300);
  if (!title) return { poster: null, posterEn: null };
  const known = String(values?.titleEn || '').trim().slice(0, 300);
  const titles = [title, known].filter(Boolean);
  let ru = null, enCover = null;
  if (catId === 'books') {
    const fl = await workCovers(values, fetchImpl).catch(() => null);
    ru = fl?.ru || null;
    enCover = fl?.en || null;
    if (ru && enCover) return { poster: ru, posterEn: enCover };
  }
  const wiki = (await wikiPage([title, KIND[catId], values.author].filter(Boolean).join(' '), titles, fetchImpl))
    || (await wikiPage(title, titles, fetchImpl)); // e.g. "мультсериал" pages miss the kind word
  const en = known || bare(wiki?.en) || (LATIN.test(title) ? title : '');
  ru ||= wiki?.image || null;
  if (catId === 'books') {
    // Open Library knows English titles far better; the author helps when written in Latin.
    enCover ||= en ? await openLibrary(en, values.author, fetchImpl) : null;
  } else {
    if (catId === 'series') enCover = en ? await tvmaze(en, fetchImpl) : null;
    enCover = (await omdbPoster(en, catId, values.year, fetchImpl)) || enCover;
  }
  if (!ru && !enCover && en) enCover = await enWikiImage(en, fetchImpl, EN_KIND[catId]);
  const poster = ru || enCover || null;
  return { poster, posterEn: enCover && enCover !== poster ? enCover : null };
}

/** One cover, the one for the current interface language. */
export async function findPoster(catId, values, fetchImpl = fetch) {
  const { poster, posterEn } = await findPosters(catId, values, fetchImpl);
  return opts.lang === 'en' ? posterEn || poster : poster;
}

/** Which stored cover to show: the English one in the English interface, when there is one. */
export const posterOf = (v) => (opts.lang === 'en' ? v?.posterEn || v?.poster : v?.poster || v?.posterEn) || '';

/** Covers that came from automatic lookup (safe to replace with better ones). */
export const autoPoster = (url) => /^https:\/\/([a-z0-9-]+\.)*(wikimedia\.org|openlibrary\.org|archive\.org|tvmaze\.com|fantlab\.ru|media-amazon\.com)\//i.test(String(url || ''));

/**
 * URL to actually load: a 500px Wikimedia thumbnail instead of the original
 * (enough for a 2x card or the detail poster). Other hosts are returned as is.
 */
export function displayURL(raw) {
  const url = safeImageURL(raw);
  if (!url) return null;
  const u = new URL(url);
  if (!/(^|\.)wikimedia\.org$/.test(u.hostname) || /\.svg$/i.test(u.pathname)) return url;
  const thumb = u.pathname.match(/^(\/wikipedia\/[^/]+)\/thumb\/(.+?)\/(\d+)px-([^/]+)$/);
  if (thumb) return `https://upload.wikimedia.org${thumb[1]}/thumb/${thumb[2]}/500px-${thumb[4]}`;
  const orig = u.pathname.match(/^(\/wikipedia\/[^/]+)\/([0-9a-f]\/[0-9a-f]{2}\/([^/]+))$/);
  if (orig) return `https://upload.wikimedia.org${orig[1]}/thumb/${orig[2]}/500px-${orig[3]}`;
  return url;
}

/** Sharper image for the detail view: Fantlab keeps full-size originals next to its 200px covers. */
export function largeURL(raw) {
  const url = displayURL(raw);
  return url && url.replace(/^(https:\/\/fantlab\.ru\/images\/editions\/)big\//, '$1orig/');
}

/** English title via Wikipedia interlanguage links (no AI quota used). */
export async function findEnglishTitle(catId, values, fetchImpl = fetch) {
  const title = String(values?.title || '').trim().slice(0, 300);
  if (!title) return null;
  if (/^[\x00-\x7F\u2019\u2013\u2014]+$/.test(title)) return title; // already Latin
  const w = catId === 'books' ? await findWork(values, fetchImpl).catch(() => null) : null;
  if (w?.english && LATIN_RE.test(w.original)) return w.original;
  const wiki = await wikiPage([title, KIND[catId], values.author].filter(Boolean).join(' '), [title], fetchImpl);
  return (wiki && isPageOf(wiki.title, title) && bare(wiki.en)) || null;
}

/** How a Russian-spelled author, director or studio is written in English, or null. */
export async function findMakerEn(catId, values, fetchImpl = fetch) {
  const who = makerOf(values).trim().slice(0, 200);
  if (!isCyrillic(who)) return null;
  const p = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: who, gsrlimit: '5', prop: 'langlinks', lllang: 'en' });
  const data = await getJSON(`https://ru.wikipedia.org/w/api.php?${p}`, fetchImpl);
  const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const en = bare(pages.find((x) => sameTitle(x.title, who))?.langlinks?.[0]?.['*']);
  if (en && !isCyrillic(en)) return en;
  const w = catId === 'books' ? await findWork(values, fetchImpl).catch(() => null) : null;
  return w?.authorEn || null;
}
