// Film and game franchises from Wikidata, seasons of a TV show from TVmaze. Both free and keyless.
// Same shape as a book cycle, so the series carousel can show either:
// { id, name, original, status, planned, books: [{ n, title, original, year }] }.
import { bestMatch, findWiki, getJSON, sameTitle, safeImageURL, wikiQueue } from './posters.js';

const ROOT = { films: 'Q11424', games: 'Q7889' }; // film, video game
const QID = /^Q\d+$/;
const MAX = 30;
// Not entries of their own: expansion, downloadable content, edition of a game.
const EXTRAS = 'wd:Q209163 wd:Q1066707 wd:Q60997816';

const label = (v, out, lang) => `OPTIONAL { ?${v} rdfs:label ?${out} FILTER(LANG(?${out}) = "${lang}") }`;
// Fixed join order: the engine's own plan takes several times longer. "mul" is Wikidata's any-language label.
const query = (item, root) => `SELECT ?s ?f (SAMPLE(?sr) AS ?sru) (SAMPLE(?se) AS ?sen) (SAMPLE(?sm) AS ?smul) (SAMPLE(?fr) AS ?fru) (SAMPLE(?fe) AS ?fen) (SAMPLE(?fm) AS ?fmul) (MIN(?d) AS ?date) (SAMPLE(?o) AS ?ord) WHERE {
  hint:Query hint:optimizer "None" .
  wd:${item} wdt:P179 ?s . ?f wdt:P179 ?s .
  FILTER EXISTS { ?f wdt:P31/wdt:P279* wd:${root} }
  FILTER NOT EXISTS { VALUES ?x { ${EXTRAS} } ?f wdt:P31 ?x }
  OPTIONAL { ?f p:P179 ?st . ?st ps:P179 ?s ; pq:P1545 ?o } OPTIONAL { ?f wdt:P577 ?d }
  ${label('s', 'sr', 'ru')} ${label('s', 'se', 'en')} ${label('s', 'sm', 'mul')}
  ${label('f', 'fr', 'ru')} ${label('f', 'fe', 'en')} ${label('f', 'fm', 'mul')}
} GROUP BY ?s ?f LIMIT 200`;

/** SPARQL rows -> the franchise that fits best, or null. */
export function pickFranchise(rows, values = {}, today = new Date().toISOString().slice(0, 10), mainOnly = false) {
  const groups = new Map();
  for (const r of rows || []) {
    const id = r.s?.value?.split('/').pop();
    const en = r.fen?.value || r.fmul?.value || '', sen = r.sen?.value || r.smul?.value || '';
    const title = r.fru?.value || en;
    if (!QID.test(id || '') || !title) continue;
    if (!groups.has(id)) groups.set(id, { id, name: r.sru?.value || sen, original: sen, list: [] });
    const date = /^\d{4}-\d\d-\d\d/.test(r.date?.value || '') ? r.date.value.slice(0, 10) : '';
    groups.get(id).list.push({ title: title.slice(0, 200), original: en.slice(0, 200), date, ord: Number(r.ord?.value) || null });
  }
  const want = String(values.series || '').replace(/\s*#\s*\d+\s*$/, '');
  // When the main parts are numbered, the rest are spin-offs and remasters.
  if (mainOnly) for (const g of groups.values()) { const main = g.list.filter((x) => x.ord); if (main.length > 1) g.list = main; }
  const fits = [...groups.values()].filter((g) => g.name && g.list.length > 1 && g.list.length <= MAX);
  // The one the user named, else the narrowest: a trilogy rather than a whole cinematic universe.
  const g = fits.find((x) => want && (sameTitle(x.name, want) || sameTitle(x.original, want))) || fits.sort((a, b) => a.list.length - b.list.length)[0];
  if (!g) return null;
  const out = g.list.filter((x) => x.date && x.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (out.length < 2) return null;
  const ords = out.map((x) => x.ord);
  if (ords.every((o) => Number.isInteger(o) && o > 0) && new Set(ords).size === ords.length) out.sort((a, b) => a.ord - b.ord);
  const soon = g.list.length - out.length;
  return {
    id: g.id, name: g.name.slice(0, 120), original: g.original.slice(0, 120),
    status: soon ? 'ongoing' : 'open', // Wikidata can't say that a franchise is over
    planned: soon ? out.length + soon : null,
    books: out.map((x, i) => ({ n: i + 1, title: x.title, original: x.original, year: Number(x.date.slice(0, 4)) })),
  };
}

/** Franchise of a film or game, or null. Matched by a title-checked Wikipedia page. */
export async function findFranchise(catId, values, fetchImpl = fetch) {
  if (!ROOT[catId] || !values?.title) return null;
  const failed = wikiQueue.failed;
  const item = (await findWiki(catId, values, fetchImpl))?.item;
  if (!item && wikiQueue.failed !== failed) throw new Error('wikipedia-unavailable'); // not the same as "no franchise"
  if (!QID.test(item || '')) return null;
  const p = new URLSearchParams({ format: 'json', query: query(item, ROOT[catId]) });
  const data = await getJSON(`https://query.wikidata.org/sparql?${p}`, fetchImpl, 15000);
  if (!data) throw new Error('wikidata-unavailable');
  return pickFranchise(data.results?.bindings, values, undefined, catId === 'games');
}

/** Which part of the franchise this entry is, or null. */
export const partOf = (fr, values) => fr?.books[bestMatch(fr.books, values)] || null;

/** -> { ended, next: { date, season, number } | null, seasons: [{ n, episodes, year, aired, image }] } or null */
export async function findSeasons(values, fetchImpl = fetch, today = new Date().toISOString().slice(0, 10)) {
  const names = [values?.titleEn, values?.title].map((x) => String(x || '').trim()).filter(Boolean);
  for (const q of names) {
    const d = await getJSON(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(q)}&embed[]=seasons&embed[]=nextepisode`, fetchImpl);
    if (!d || !names.some((x) => sameTitle(d.name || '', x) || sameTitle(String(d.name || '').split(':')[0], x))) continue;
    const seasons = (d._embedded?.seasons || []).filter((s) => Number.isInteger(s?.number) && s.number > 0 && s.number < 100).map((s) => ({
      n: s.number,
      episodes: Number.isInteger(s.episodeOrder) && s.episodeOrder > 0 ? s.episodeOrder : null,
      year: /^\d{4}/.test(s.premiereDate || '') ? Number(s.premiereDate.slice(0, 4)) : null,
      aired: !!s.premiereDate && s.premiereDate <= today,
      image: safeImageURL(s.image?.medium) || '',
    }));
    if (!seasons.length) continue;
    const nx = d._embedded?.nextepisode;
    return {
      ended: d.status === 'Ended', seasons,
      next: nx && /^\d{4}-\d\d-\d\d$/.test(nx.airdate || '') ? { date: nx.airdate, season: Number(nx.season) || null, number: Number(nx.number) || null } : null,
    };
  }
  return null;
}
