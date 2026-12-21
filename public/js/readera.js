// ReadEra backup (.bak) -> books + saved quotes, parsed entirely on the device.
// A .bak is a ZIP with docs_N.json (one record per file: metadata, read / to-read /
// favourite marks, citations) and colls.json (user collections).

import { readZip } from './zip.js';

export const READ = 'дочитал';
export const PLAN = 'в планах';
export const NOW = 'читаю';
const RECENT = 180 * 24 * 3600 * 1000; // opened within half a year = still reading

const MAX_QUOTE = 5000;

/** Title key for matching: case, ё, punctuation and "(пер. …)" notes ignored. */
export const normTitle = (s) => String(s || '')
  .toLowerCase().replace(/ё/g, 'е')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

const tokens = (s) => new Set(normTitle(s).split(' ').filter((w) => w.length > 1));

/** "Name #2" -> { name, n } using the app's series format. */
const seriesOf = (s) => {
  const m = /^(.+?)\s*#\s*(\d{1,3})\s*$/.exec(String(s || '').trim());
  return m ? { name: m[1].trim(), n: Number(m[2]) } : null;
};

/** Readable title from a file name when the book has no metadata. */
export function titleFromFile(name) {
  let t = String(name || '')
    .replace(/^avidreaders\.ru__/i, '')
    .replace(/[\s_]+litmir\.net.*$/i, '')
    .replace(/[ ._-]*(fb2|epub|pdf|mobi|azw3|txt|docx?)\b.*$/i, '')
    .replace(/\.[\w-]{6}\.\d{3,}$/, '') // "Name.7-YJCA.755305" (site ids)
    .replace(/[_]+/g, ' ')
    .replace(/\s*\(\d{1,2}\)$/, '') // "Name (1)" file copies
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!/\s/.test(t) && /\p{L}-\p{L}/u.test(t)) t = t.replace(/-/g, ' '); // "slug-like-name"
  return t;
}

const looksLikeFile = (title) => !title || /^\d[\d\s_-]*$/.test(title) || /^(doc|img|scan)[-_ ]?\d/i.test(title);

const day = (ms) => (ms > 0 ? new Date(ms).toISOString().slice(0, 10) : '');

/** Short stable id for a quote, so the same text is never stored twice. */
export function quoteId(text) {
  const s = String(text).replace(/\s+/g, ' ').trim().toLowerCase();
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `q${h1.toString(36)}${h2.toString(36)}`;
}

export const cleanQuote = (s) => String(s || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_QUOTE);

function docToBook(d, collsOf) {
  const x = d.data || {};
  const meta = String(x.doc_title || '').trim();
  const title = (meta || titleFromFile(x.doc_file_name_title)).slice(0, 200);
  let progress = 0, page = 0, pages = 0;
  try {
    const p = JSON.parse(x.doc_position || '{}');
    progress = Math.max(0, Number(p.ratio) || 0);
    if (p.pagesCount > 0 && p.page >= 0) { pages = Math.round(p.pagesCount); page = Math.min(pages, Math.round(p.page) + 1); }
  } catch { /* ignore */ }
  const ser = seriesOf(x.doc_series);
  const quotes = (d.citations || [])
    .map((c) => ({
      text: cleanQuote(c.note_body),
      page: Number.isInteger(c.note_page) && c.note_page >= 0 ? c.note_page + 1 : null,
      pos: Number.isFinite(c.note_index) ? Math.min(1, Math.max(0, c.note_index)) : null,
      at: Number(c.note_insert_time) || 0,
    }))
    .filter((q) => q.text);
  return {
    rid: String(x.doc_sha1 || d.uri || ''),
    title,
    author: String(x.doc_authors || '').trim().slice(0, 200),
    series: ser ? `${ser.name} #${ser.n}` : '',
    status: x.doc_have_read_time ? READ : x.doc_to_read_time ? PLAN : '',
    date: day(x.doc_have_read_time),
    fav: !!x.doc_favorites_time,
    colls: collsOf.get(d.uri) || [],
    quotes,
    format: String(x.doc_format || ''),
    hasMeta: !!meta,
    progress, page, pages,
    lastRead: Number(x.doc_last_read_time) || 0,
  };
}

const authorsMeet = (a, b) => {
  if (!a || !b) return true;
  const A = tokens(a);
  return [...tokens(b)].some((w) => A.has(w));
};

function merge(into, b) {
  if (!into.hasMeta && b.hasMeta) for (const k of ['title', 'author', 'series', 'hasMeta', 'format']) into[k] = b[k];
  if (b.status === READ || (b.status === PLAN && !into.status)) { into.status = b.status; into.date = b.date || into.date; }
  into.fav ||= b.fav;
  into.colls = [...new Set([...into.colls, ...b.colls])];
  const seen = new Set(into.quotes.map((q) => quoteId(q.text)));
  for (const q of b.quotes) if (!seen.has(quoteId(q.text))) into.quotes.push(q);
  if (b.progress > into.progress) for (const k of ['progress', 'page', 'pages']) into[k] = b[k];
  into.lastRead = Math.max(into.lastRead, b.lastRead);
  into.rids.push(b.rid);
}

/**
 * Parsed backup JSON -> { books, collections, quotes }.
 * Only books the user marked (read, to read, favourite, in a collection),
 * quoted, or started reading (ebooks with metadata) are kept;
 * the same book stored as several files becomes one.
 */
export function parseReadEra({ docs = [], colls = [] }) {
  const collsOf = new Map();
  const collections = [];
  for (const c of colls) {
    const name = String(c?.data?.coll_title || '').trim();
    if (!name) continue;
    collections.push(name);
    for (const uri of c.docs || []) collsOf.set(uri, [...(collsOf.get(uri) || []), name]);
  }
  const byTitle = new Map();
  const books = [];
  for (const d of docs) {
    const x = d?.data;
    if (!x || x.doc_delete_time || x.doc_active === 0) continue;
    const b = docToBook(d, collsOf);
    const started = b.hasMeta && b.progress >= 0.05 && /^(FB2|EPUB|MOBI|AZW3?)$/i.test(b.format);
    if (!b.title || !(b.status || b.fav || b.colls.length || b.quotes.length || started)) continue;
    const key = normTitle(b.title);
    const same = (byTitle.get(key) || []).find((o) => authorsMeet(o.author, b.author));
    if (same) { merge(same, b); continue; }
    b.rids = [b.rid];
    byTitle.set(key, [...(byTitle.get(key) || []), b]);
    books.push(b);
  }
  const newest = Math.max(0, ...docs.map((d) => Number(d?.data?.doc_last_read_time) || 0)); // about when the backup was made
  for (const b of books) {
    b.quotes.sort((p, q) => (p.pos ?? 2) - (q.pos ?? 2) || p.at - q.at);
    b.started = b.hasMeta && !b.status && b.progress >= 0.05;
    b.reading = b.started && b.progress < 0.98 && newest - b.lastRead < RECENT;
    // Pre-selected: clearly books the user cares about; scans and personal files are left for them to pick.
    b.suggested = !!(b.status || b.quotes.length) && (b.hasMeta || !looksLikeFile(b.title));
  }
  const used = new Set(books.flatMap((b) => b.colls));
  return {
    books,
    collections: collections.filter((n) => used.has(n)),
    quotes: books.reduce((n, b) => n + b.quotes.length, 0),
  };
}

/** Reads a .bak file (ArrayBuffer) and parses it. */
export async function readReadEraBackup(buffer) {
  const files = await readZip(buffer, { want: (n) => /^(docs_\d+|colls|meta)\.json$/.test(n) });
  if (![...files.keys()].some((n) => n.startsWith('docs_'))) throw new Error('not a ReadEra backup');
  const json = (n) => JSON.parse(new TextDecoder().decode(files.get(n)));
  const docs = [...files.keys()].filter((n) => n.startsWith('docs_')).sort().flatMap((n) => json(n));
  const colls = files.has('colls.json') ? json('colls.json') : [];
  return parseReadEra({ docs, colls });
}

/**
 * The archive entry a ReadEra book already is, if any: same title (Russian or
 * English) or the same series and number.
 */
export function findExisting(book, entries) {
  const key = normTitle(book.title);
  const ser = seriesOf(book.series);
  return entries.find((e) => {
    const v = e.values || {};
    if (key && (normTitle(v.title) === key || normTitle(v.titleEn) === key)) return authorsMeet(v.author, book.author);
    const s = seriesOf(v.series);
    return !!(ser && s && s.n === ser.n && normTitle(s.name) === normTitle(ser.name));
  }) || null;
}

/** Entry values for a new book (catalog normalisation happens in the caller). */
export const bookValues = (b) => Object.fromEntries(Object.entries({
  title: b.title, author: b.author, series: b.series, status: b.reading ? NOW : b.status, date: b.status === READ ? b.date : '',
  ...(b.reading && b.pages ? { page: String(b.page), pages: String(b.pages) } : {}),
}).filter(([, v]) => v));
