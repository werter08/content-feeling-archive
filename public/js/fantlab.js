// Fantlab (fantlab.ru): free, keyless book database with Russian and original titles,
// authors, years, descriptions, reader ratings, edition covers per language and series
// ("циклы") with their books in order. Strong for fiction, weak for non-fiction.
// Every match is checked by title (and author when known); otherwise null.

import { sameTitle } from './posters.js';

const API = 'https://api.fantlab.ru';
const IMG = 'https://fantlab.ru/images/editions/big/';
const MAIN_TYPES = /^(роман|повесть|роман-эпопея|novel|novella)$/i;

const mem = new Map();
// Fantlab answers 429 to bursts, so requests go one at a time with a pause, and a 429 is retried.
export const queue = { gap: 50, retry: 1500, tries: 4, failed: 0 };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
let tail = Promise.resolve();
function inLine(job) {
  const run = tail.then(job);
  tail = run.catch(() => {}).then(() => wait(queue.gap));
  return run;
}

async function getJSON(url, fetchImpl) {
  if (mem.has(url)) return mem.get(url);
  const job = inLine(async () => {
    for (let i = 1; i <= queue.tries; i++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetchImpl(url, { signal: ctrl.signal });
        if (res.ok) return await res.json();
        if (res.status === 404) return null; // a real "not found"
      } catch { /* a 429 has no CORS headers, so browsers report it as a network error */ } finally {
        clearTimeout(timer);
      }
      if (i < queue.tries) await wait(queue.retry * i);
    }
    queue.failed++;
    return null;
  });
  mem.set(url, job);
  const out = await job;
  if (out == null) mem.delete(url); // retry later
  return out;
}

const words = (s) => new Set(String(s || '').toLowerCase().replace(/ё/g, 'е').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
/** Same author when both are known: any shared name part (Russian or Latin spelling). */
const authorOk = (known, ...cands) => {
  const k = words(known);
  if (!k.size) return true;
  return cands.some((c) => [...words(c)].some((w) => k.has(w)));
};

/** Best matching work from the search: { id, title, original, author, year } or null. */
export async function searchWork(values, fetchImpl = fetch) {
  const titles = [values.title, values.titleEn].map((x) => String(x || '').trim()).filter(Boolean);
  for (const q of titles) {
    const p = new URLSearchParams({ q: q.slice(0, 200), page: '1', onlymatches: '1' });
    const data = await getJSON(`${API}/search-works?${p}`, fetchImpl);
    const list = Array.isArray(data) ? data : data?.matches || [];
    const hit = list.find((w) => w?.work_id
      && titles.some((tt) => sameTitle(w.rusname || '', tt) || sameTitle(w.name || '', tt) || (w.altname && sameTitle(w.altname, tt)))
      && authorOk(values.author, w.all_autor_rusname, w.all_autor_name, w.autor_rusname));
    if (hit) return { id: hit.work_id, title: hit.rusname || hit.name, original: hit.name || '', author: hit.all_autor_rusname || '', year: hit.year || null };
  }
  return null;
}

const coverOf = (blocks, lang, title) => {
  const all = Object.values(blocks || {}).flatMap((b) => b?.list || []).filter((e) => e?.edition_id && e.pic_num > 0);
  const inLang = all.filter((e) => e.lang_code === lang);
  // Prefer a single-book edition whose name matches, then any edition in that language.
  const pick = inLang.find((e) => e.type === 10 && (!title || sameTitle(e.name || '', title))) || inLang.find((e) => e.type === 10) || inLang[0];
  return pick ? `${IMG}${pick.edition_id}` : null;
};

const clean = (s, max) => String(s || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Full work: titles, author, year, description, rating, covers (ru/en) and its nearest series. */
export async function getWork(id, fetchImpl = fetch) {
  if (!Number.isInteger(Number(id))) return null;
  const d = await getJSON(`${API}/work/${Number(id)}/extended`, fetchImpl);
  if (!d?.work_id) return null;
  const chain = (d.parents?.cycles || []).find((g) => Array.isArray(g) && g.length) || [];
  const cyc = [...chain].reverse().find((c) => /цикл|series/i.test(c?.work_type || ''));
  const voters = Number(d.rating?.voters || d.val_voters) || 0;
  const rating = Number(d.rating?.rating || d.val_midmark_by_weight) || 0;
  return {
    id: d.work_id,
    title: clean(d.work_name, 200),
    original: clean(d.work_name_orig, 200),
    author: (d.authors || []).map((a) => clean(a.name, 80)).filter(Boolean).join(', '),
    authorEn: (d.authors || []).map((a) => clean(a.name_orig, 80)).filter((n) => /[a-z]/i.test(n) && !/[а-яё]/i.test(n)).join(', '),
    english: !d.lang_code || d.lang_code === 'en', // otherwise `original` is French, Japanese…
    year: Number(d.work_year) > 1000 ? Number(d.work_year) : null,
    description: clean(d.work_description, 1200),
    rating: rating > 0 && voters > 0 ? { value: Math.round(rating * 10) / 10, voters } : null,
    cover: { ru: coverOf(d.editions_blocks, 'ru', d.work_name), en: coverOf(d.editions_blocks, 'en', d.work_name_orig) },
    cycle: cyc ? { id: cyc.work_id, name: clean(cyc.work_name, 120) } : null,
    url: `https://fantlab.ru/work${d.work_id}`,
  };
}

/** The work for an entry (search + details), or null. */
export async function findWork(values, fetchImpl = fetch) {
  const hit = await searchWork(values, fetchImpl);
  return hit ? getWork(hit.id, fetchImpl) : null;
}

/**
 * A series in the shape the app's series carousel uses:
 * { name, original, status, planned, books: [{ n, title, original, year, fid }] }.
 * Main novels only (no extras, short stories or art books); announced books count as planned.
 */
export async function getCycle(id, fetchImpl = fetch) {
  const d = await getJSON(`${API}/work/${Number(id)}/extended`, fetchImpl);
  if (!d?.work_id) return null;
  const main = (d.children || []).filter((c) => c && c.deep === 1 && !c.plus && MAIN_TYPES.test(c.work_type || ''));
  const out = main.filter((c) => c.work_published && (c.work_name || c.work_name_orig));
  const announced = main.length - out.length;
  if (!out.length) return null;
  const books = out.map((c, i) => ({
    n: i + 1,
    title: clean(c.work_name || c.work_name_orig, 200),
    original: clean(c.work_name_orig, 200),
    year: Number(c.work_year) > 1000 ? Number(c.work_year) : null,
    fid: c.work_id,
  }));
  const ongoing = announced > 0 || d.work_notfinished === 1;
  return {
    name: clean(d.work_name, 120),
    original: clean(d.work_name_orig, 120),
    status: ongoing ? 'ongoing' : 'finished',
    planned: ongoing ? (announced ? books.length + announced : null) : books.length,
    books,
    source: 'fantlab',
  };
}

/** Covers of a work: { ru, en } (either may be null). */
export async function workCovers(values, fetchImpl = fetch) {
  const w = values.fid ? await getWork(values.fid, fetchImpl) : await findWork(values, fetchImpl);
  return w ? w.cover : { ru: null, en: null };
}

/**
 * The name the user's archive already uses for this series, taken from an owned
 * book of the same cycle ("Шоломанча" vs Fantlab's "Смертельное образование"), or null.
 */
export function ownSeriesName(cycle, entries) {
  for (const b of cycle?.books || []) {
    const own = entries.find((e) => e.values.series && [e.values.title, e.values.titleEn].filter(Boolean)
      .some((x) => sameTitle(x, b.title) || (b.original && sameTitle(x, b.original))));
    const name = own?.values.series.replace(/\s*#\s*\d+\s*$/, '').trim();
    if (name) return name;
  }
  return null;
}
