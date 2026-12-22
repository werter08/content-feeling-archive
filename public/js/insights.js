// Year in review and taste profile: plain statistics over the archive, no AI. Pure module.
import { genreKey } from './genres.js';
import { average, scoreFields } from './catalogs.js';
import { DROPPED, isActive, isFinished, PLANNED } from './progress.js';

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const overallOf = (e) => Number(e.values.overall) || 0;

/** Counts names case-insensitively, keeping the first spelling. -> [[name, n]] most frequent first. */
function tally(names) {
  const m = new Map();
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const k = name.toLowerCase();
    const cur = m.get(k) || [name, 0];
    cur[1]++;
    m.set(k, cur);
  }
  return [...m.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
/** One key for singular and plural: "драма" = "драмы", "thriller" = "thrillers". */
export { genreKey };
export const genresOf = (v) => [...new Set(String(v.genre || '').split(/[,;/]/).map((g) => g.trim().toLowerCase()).filter(Boolean))];

/** Genres of each entry, with every genre spelled the way it is met first. */
function oneSpelling(entries) {
  const first = new Map();
  return entries.map((e) => [...new Set(genresOf(e.values).map((g) => { const k = genreKey(g); if (!first.has(k)) first.set(k, g); return first.get(k); }))]);
}

const dated = (e, year) => (e.values.date || '').startsWith(`${year}-`) && !isActive(e.values) && e.values.status !== PLANNED;

/** Years that have at least one finished or dropped entry, newest first. */
export function yearsOf(data) {
  const ys = new Set();
  for (const list of Object.values(data)) for (const e of list) if (/^\d{4}-/.test(e.values.date || '') && dated(e, e.values.date.slice(0, 4))) ys.add(Number(e.values.date.slice(0, 4)));
  return [...ys].sort((a, b) => b - a);
}

/** data: { catalogId: entries }; cats: catalogs to include. */
export function yearReview(data, cats, year) {
  const rows = cats.flatMap((c) => (data[c.id] || []).filter((e) => dated(e, year)).map((e) => ({ c, e, avg: average(c, e.values) })));
  const done = rows.filter((r) => isFinished(r.e.values));
  const rated = done.filter((r) => overallOf(r.e)).sort((a, b) => overallOf(b.e) - overallOf(a.e) || (b.avg ?? 0) - (a.avg ?? 0));
  const months = Array(12).fill(0);
  for (const r of done) months[Number(r.e.values.date.slice(5, 7)) - 1]++;
  const low = rated.length >= 4 ? rated.at(-1) : null;
  const prev = cats.reduce((n, c) => n + (data[c.id] || []).filter((e) => dated(e, year - 1) && isFinished(e.values)).length, 0);
  return {
    year,
    total: done.length,
    prev,
    dropped: rows.filter((r) => r.e.values.status === DROPPED).length,
    byCat: cats.map((c) => ({ c, n: done.filter((r) => r.c === c).length })).filter((x) => x.n),
    months,
    mean: mean(rated.map((r) => overallOf(r.e))),
    best: rated.slice(0, 5),
    worst: low && overallOf(low.e) <= 6 && overallOf(low.e) < overallOf(rated[0].e) && !rated.slice(0, 5).includes(low) ? low : null,
    genres: tally(oneSpelling(done.map((r) => r.e)).flat()).slice(0, 6),
    authors: tally(done.map((r) => r.e.values.author || '')).filter(([, n]) => n > 1).slice(0, 4),
  };
}

/** Pearson correlation, or null when either side never varies. */
export function correlation(pairs) {
  const mx = mean(pairs.map((p) => p[0])), my = mean(pairs.map((p) => p[1]));
  let xy = 0, xx = 0, yy = 0;
  for (const [x, y] of pairs) { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; yy += (y - my) ** 2; }
  return xx && yy ? xy / Math.sqrt(xx * yy) : null;
}

export const MIN_PAIRS = 5;

/** Which category scores move together with the overall score, and which genres score high. */
export function tasteProfile(c, entries) {
  const rated = entries.filter((e) => overallOf(e) && !isActive(e.values) && e.values.status !== PLANNED);
  const pairs = new Map(); // key -> { f, list }
  for (const e of rated) {
    for (const f of scoreFields(c, e.values)) {
      if (f.key === 'overall' || !e.values[f.key]) continue;
      if (!pairs.has(f.key)) pairs.set(f.key, { f: c.fields.find((x) => x.key === f.key), list: [] }); // the shared label, not a type's own
      pairs.get(f.key).list.push([Number(e.values[f.key]), overallOf(e)]);
    }
  }
  const drivers = [...pairs.values()].filter((p) => p.list.length >= MIN_PAIRS)
    .map(({ f, list }) => ({ f, n: list.length, r: correlation(list), mean: mean(list.map((p) => p[0])) }))
    .filter((d) => d.r != null).sort((a, b) => b.r - a.r);
  const all = mean(rated.map(overallOf));
  const byGenre = new Map();
  const spelled = oneSpelling(rated);
  for (const [i, e] of rated.entries()) for (const g of spelled[i]) byGenre.set(g, [...(byGenre.get(g) || []), overallOf(e)]);
  const genres = [...byGenre].filter(([, l]) => l.length > 1).map(([name, l]) => ({ name, n: l.length, mean: mean(l) }))
    .sort((a, b) => b.mean - a.mean || b.n - a.n).slice(0, 8);
  return { rated: rated.length, mean: all, drivers, genres };
}

const PUBLIC = ['imdb', 'fantlab', 'tvmaze', 'openlibrary']; // audience ratings only; critics' % is a different scale
/** Audience rating on a 10-point scale. */
export function publicScore(ratings) {
  const r = PUBLIC.map((s) => (ratings || []).find((x) => x.src === s)).find((x) => x && Number.isFinite(x.value));
  return r ? { label: r.label, value: (r.value / r.max) * 10 } : null;
}

/** rows: [{ e, pub }] -> how the user differs from the audience. */
export function versusPublic(rows) {
  const list = rows.filter((r) => r.pub && overallOf(r.e)).map((r) => ({ ...r, diff: overallOf(r.e) - r.pub.value }));
  const by = list.slice().sort((a, b) => b.diff - a.diff);
  return { n: list.length, diff: mean(list.map((r) => r.diff)), higher: by.filter((r) => r.diff >= 0.5).slice(0, 3), lower: by.filter((r) => r.diff <= -0.5).reverse().slice(0, 3) };
}

/** Same quote for the whole day; shift gives another one. */
export function quoteOfDay(quotes, iso, shift = 0) {
  if (!quotes.length) return null;
  let h = 2166136261;
  for (const ch of `${iso}:${shift}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return quotes[h % quotes.length];
}
