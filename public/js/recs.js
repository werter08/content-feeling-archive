// AI recommendations from the user's own ratings in one catalog.
// Privacy: only titles, years, genres, creators, statuses and scores are sent.
// Notes and dates never leave the device.
import { FICTION, NONFICTION, average, kindOf, scoreFields } from './catalogs.js';

export const MOODS = [
  { id: 'similar', label: 'Похожее на любимое', hint: 'Close in tone, themes and feel to the highest-rated entries.' },
  { id: 'fresh', label: 'Что-то новое', hint: 'Outside the usual genres, but matching the categories the user rates highest.' },
  { id: 'light', label: 'Лёгкое на вечер', hint: 'Easy, warm, low-commitment picks that still match the user\'s taste.' },
  { id: 'gems', label: 'Недооценённое', hint: 'Lesser-known, critically liked titles, not the obvious blockbusters.' },
];

export { PLANNED } from './progress.js';
import { PLANNED } from './progress.js';

export const ERAS = [
  { id: '', label: 'Любые годы', hint: '' },
  { id: 'new', label: 'Новинки (2020+)', hint: 'Only works first released in 2020 or later.' },
  { id: 'modern', label: '2000–2019', hint: 'Only works first released between 2000 and 2019.' },
  { id: 'classic', label: 'Классика (до 2000)', hint: 'Only works first released before 2000.' },
];
const COUNT = 8;
const MAX_ENTRIES = 80;

export function recSystem(lang = 'ru') {
  const L = lang === 'en' ? 'English' : 'Russian';
  return `You are a sharp, well-read recommender for a personal media diary.
Recommend only real, existing works you are confident about. Never invent titles.
Never recommend anything the user already has or has rejected. Archive titles are often
Russian release titles: a work counts as owned under ANY of its titles (e.g. "Человек, который
изменил всё" is "Moneyball"). Use the official Russian release title; if unsure, use the original.
Write every "why" in ${L}, 1–2 short sentences, addressed to the user directly (${lang === 'en' ? '"you"' : '"ты"'}),
referring to concrete titles and score categories from their diary. No spoilers.
Answer with JSON only.`;
}
export const REC_SYSTEM = recSystem('ru');

function profileLine(c, v) {
  const parts = [v.title];
  const creator = v.author || v.developer || v.director || v.creator;
  if (v.year) parts.push(v.year);
  if (creator) parts.push(creator);
  if (v.genre) parts.push(v.genre);
  const scored = scoreFields(c, v).filter((f) => f.key !== 'overall' && v[f.key])
    .map((f) => [f.short || f.label, Number(v[f.key])]).sort((a, b) => b[1] - a[1]);
  const bits = [];
  if (v.overall) bits.push(`общая ${v.overall}/10`);
  const avg = average(c, v);
  if (avg != null) bits.push(`средняя ${avg}`);
  if (scored.length) bits.push(`сильное: ${scored.slice(0, 3).map(([l, n]) => `${l} ${n}`).join(', ')}`);
  if (scored.length > 3) bits.push(`слабое: ${scored.slice(-2).map(([l, n]) => `${l} ${n}`).join(', ')}`);
  if (v.status) bits.push(v.status);
  return `- ${parts.join(' · ')}${bits.length ? ` (${bits.join('; ')})` : ''}`;
}

/** Entries worth sending: rated or finished, newest first, capped. */
export function tasteEntries(c, entries) {
  return entries
    .filter((e) => e.values?.title && e.values.status !== PLANNED)
    .slice()
    .sort((a, b) => (b.values.date || '').localeCompare(a.values.date || ''))
    .slice(0, MAX_ENTRIES);
}

// Book picks only: how long a series may be.
export const SERIES_FILTERS = [
  { id: '', label: 'Любые серии', hint: '' },
  { id: 'single', label: 'Отдельные книги', hint: 'Only standalone books that are NOT part of a series.' },
  { id: 'short', label: 'Серии до 3 книг', hint: 'Only standalone books or series with at most 3 books in total (including announced ones).' },
  { id: 'finished', label: 'Серия уже закончена', hint: 'Only standalone books or series that are already complete, with no more books planned.' },
];

/** Selected series conditions as a list ('' or a single id from older versions included). */
export const seriesIds = (v) => (Array.isArray(v) ? v : v ? [v] : []).filter((id) => SERIES_FILTERS.some((x) => x.id && x.id === id));

/** Does a pick satisfy ALL selected series conditions? A standalone book passes every one. */
export function fitsSeriesFilter(r, ids) {
  const s = r.series;
  return seriesIds(ids).every((id) => {
    if (!s) return true;
    if (id === 'single') return false;
    if (id === 'short') return s.total != null && s.total <= 3;
    if (id === 'finished') return s.finished === true;
    return true;
  });
}

export function buildRecPrompt(c, entries, moodId, rejected = [], lang = 'ru', filters = {}) {
  const mood = MOODS.find((m) => m.id === moodId) || MOODS[0];
  const kind = c.id === 'books' && ['fiction', 'nonfiction'].includes(filters.kind) ? filters.kind : '';
  const taste = tasteEntries(c, kind ? entries.filter((e) => kindOf(e.values) === kind) : entries);
  const owned = entries.flatMap((e) => [e.values?.title, e.values?.titleEn]).filter(Boolean);
  const L = lang === 'en' ? 'English' : 'Russian';
  const creatorKey = c.id === 'books' ? 'author' : c.id === 'games' ? 'developer' : 'director or creator';
  const seeds = (filters.seeds || []).map((e) => e.values).filter((v) => v?.title);
  const era = ERAS.find((x) => x.id === filters.era);
  const wish = String(filters.wish || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const books = c.id === 'books';
  const serHints = books ? seriesIds(filters.series).map((id) => SERIES_FILTERS.find((x) => x.id === id).hint) : [];
  return [
    `Catalog: ${c.aiKind} (${c.title}).`,
    `Mood: ${mood.hint}`,
    ...(seeds.length ? ['', 'MOST IMPORTANT: recommend works that feel very close to THESE specific titles (tone, themes, pacing, what the user scored high):',
      ...seeds.map((v) => profileLine(c, v))] : []),
    ...(era?.hint ? [`Release years: ${era.hint}`] : []),
    ...(wish ? [`User's wish (follow it): "${wish}"`] : []),
    ...(kind ? [`Type: only ${kind === 'nonfiction' ? 'non-fiction (science, psychology, history, business, biographies…), never novels' : 'fiction, never non-fiction'}.`] : []),
    ...(serHints.length ? [`Series (all of these must hold): ${serHints.join(' ')}`] : []),
    ...(books ? ['For a book series, recommend its FIRST book (unless my diary shows I already read earlier ones, then the next unread one).'] : []),
    '',
    'My diary (title · year · creator · genre (scores 1–10)):',
    ...taste.map((e) => profileLine(c, e.values)),
    '',
    `Already in my archive, do not suggest: ${owned.join('; ') || '—'}`,
    `I rejected, do not suggest: ${rejected.join('; ') || '—'}`,
    '',
    `Return {"items":[...]} with exactly ${COUNT} objects:`,
    `{"title": "official Russian release title if it exists, else original", "original": "original title", "year": 2019, "creator": "${creatorKey}", "genre": "2–3 genres in ${L}, comma separated", "match": 0–100 how well it fits, "why": "in ${L}"${books ? `, "series": null for a standalone book, else {"name": "series name in ${L}", "n": number of this book in the series, "total": total main books published or announced, "finished": true if no more books are planned}, "nonfiction": true or false` : ''}}`,
    'Sort by match, best first.',
  ].join('\n');
}

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Validates model output; drops anything malformed or already owned/rejected. */
export function parseRecs(text, owned = [], rejected = []) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new Error('ИИ ответил не в том формате, попробуй ещё раз');
  }
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) throw new Error('ИИ не прислал подборку');
  const skip = new Set([...owned, ...rejected].map(norm));
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const title = String(it?.title || '').trim().slice(0, 200);
    if (!title) continue;
    const original = String(it.original || '').trim().slice(0, 200);
    const keys = [norm(title), norm(original)].filter(Boolean);
    if (keys.some((k) => skip.has(k) || seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    const year = /^\d{4}$/.test(String(it.year)) ? String(it.year) : '';
    const match = Math.max(0, Math.min(100, Math.round(Number(it.match) || 0)));
    const sr = it.series && typeof it.series === 'object' ? it.series : null;
    const int = (x) => (Number.isInteger(x) && x > 0 && x < 200 ? x : null);
    const series = sr && String(sr.name || '').trim() ? {
      name: String(sr.name).trim().slice(0, 120),
      n: int(sr.n),
      total: int(sr.total) && (!int(sr.n) || sr.total >= sr.n) ? sr.total : null,
      finished: sr.finished === true ? true : sr.finished === false ? false : null,
    } : null;
    out.push({
      series,
      title, original: original && norm(original) !== norm(title) ? original : '', year,
      creator: String(it.creator || '').trim().slice(0, 200),
      genre: String(it.genre || '').trim().slice(0, 200),
      why: String(it.why || '').trim().slice(0, 600),
      match,
      nonfiction: typeof it.nonfiction === 'boolean' ? it.nonfiction : null,
    });
  }
  return out.sort((a, b) => b.match - a.match);
}

/** Entry values for "add to plans" from a recommendation. */
export function recToValues(c, r) {
  const v = { title: r.title, status: PLANNED };
  const en = r.original || (/^[\x00-\x7F]+$/.test(r.title) ? r.title : '');
  if (en) v.titleEn = en;
  if (r.year && c.fields.some((f) => f.key === 'year')) v.year = r.year;
  if (r.genre) v.genre = r.genre;
  if (r.creator) {
    if (c.id === 'books') v.author = r.creator;
    if (c.id === 'games') v.developer = r.creator;
    if (c.id === 'films') v.director = r.creator;
    if (c.id === 'series') v.creator = r.creator;
  }
  if (r.poster) v.poster = r.poster;
  if (c.id === 'books' && r.nonfiction != null) v.kind = r.nonfiction ? NONFICTION : FICTION;
  if (r.series?.name && c.fields.some((f) => f.key === 'series')) v.series = r.series.n ? `${r.series.name} #${r.series.n}` : r.series.name;
  return v;
}
