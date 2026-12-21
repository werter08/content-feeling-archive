// Public ratings from free sources, shown as plain numbers next to the user's own score.
//   - Books: Fantlab and Open Library reader ratings (keyless).
//   - Series: TVmaze rating (keyless).
//   - Films, games, series: Rotten Tomatoes and Metacritic scores from Wikidata (keyless),
//     IMDb only when an OMDb key is configured (free tier, 1000/day).
// Only numbers are returned; nothing without a value is shown.
// Results are cached on the device for 14 days. Every lookup is best-effort.
import { findWork } from './fantlab.js';
import { LATIN, findWiki, getJSON, sameTitle } from './posters.js';

export const RATING_TTL = 14 * 24 * 3600 * 1000;
const IMDB_ID = /^tt\d{5,10}$/;

const claims = async (item, prop, fetchImpl) => {
  const p = new URLSearchParams({ action: 'wbgetclaims', format: 'json', origin: '*', entity: item, property: prop });
  return (await getJSON(`https://www.wikidata.org/w/api.php?${p}`, fetchImpl))?.claims?.[prop] || [];
};

const RT = 'Q105584', MC = 'Q150248'; // "review score by": Rotten Tomatoes, Metacritic
const qual = (c, p) => (c.qualifiers?.[p] || []).map((x) => x.datavalue?.value);

/** Latest Rotten Tomatoes % and Metacritic score from Wikidata P444 (review score). */
export function reviewScores(list) {
  const pick = (by, re) => list
    .filter((c) => c.rank !== 'deprecated' && qual(c, 'P447').some((v) => v?.id === by) && re.test(c.mainsnak?.datavalue?.value || ''))
    .sort((a, b) => String(qual(b, 'P585')[0]?.time || '').localeCompare(String(qual(a, 'P585')[0]?.time || '')))[0];
  const out = [];
  const rt = pick(RT, /^\d{1,3}%$/);
  if (rt) out.push({ src: 'rt', label: 'Rotten Tomatoes', value: Number(rt.mainsnak.datavalue.value.slice(0, -1)), max: 100, unit: '%' });
  const mc = pick(MC, /^\d{1,3}\/100$/);
  if (mc) out.push({ src: 'mc', label: 'Metacritic', value: Number(mc.mainsnak.datavalue.value.split('/')[0]), max: 100 });
  return out.filter((r) => r.value >= 0 && r.value <= 100);
}

async function wikidataScores(item, fetchImpl) {
  if (!item) return { imdb: null, scores: [] };
  const [ids, reviews] = await Promise.all([claims(item, 'P345', fetchImpl), claims(item, 'P444', fetchImpl)]);
  const id = ids[0]?.mainsnak?.datavalue?.value;
  return { imdb: IMDB_ID.test(id || '') ? id : null, scores: reviewScores(reviews) };
}

async function omdb(id, key, fetchImpl) {
  if (!key || !id) return null;
  const data = await getJSON(`https://www.omdbapi.com/?i=${encodeURIComponent(id)}&apikey=${encodeURIComponent(key)}`, fetchImpl);
  const r = Number(data?.imdbRating);
  const votes = Number(String(data?.imdbVotes || '').replace(/,/g, ''));
  return Number.isFinite(r) && r > 0 ? { value: r, count: Number.isFinite(votes) ? votes : null } : null;
}

async function openLibraryRating(values, fetchImpl) {
  const en = String(values.titleEn || '').trim() || (LATIN.test(values.title || '') ? values.title : '');
  if (!en) return null;
  const p = new URLSearchParams({ title: en, limit: '10', fields: 'key,title,ratings_average,ratings_count' });
  if (values.author && LATIN.test(values.author)) p.set('author', values.author);
  const data = await getJSON(`https://openlibrary.org/search.json?${p}`, fetchImpl);
  const doc = (data?.docs || []).filter((d) => sameTitle(d.title, en) && d.ratings_count >= 3)
    .sort((a, b) => b.ratings_count - a.ratings_count)[0];
  if (!doc || !/^\/works\/OL\d+W$/.test(doc.key || '')) return null;
  return { src: 'openlibrary', label: 'Open Library', value: Math.round(doc.ratings_average * 10) / 10, max: 5, count: doc.ratings_count };
}

/** -> [{ src, label, value, max, unit?, count? }] */
export async function findRatings(catId, values, { omdbKey = '', fetchImpl = fetch } = {}) {
  if (!values?.title) return [];
  if (catId === 'books') {
    const [w, ol] = await Promise.all([findWork(values, fetchImpl).catch(() => null), openLibraryRating(values, fetchImpl)]);
    return [w?.rating && { src: 'fantlab', label: 'Fantlab', value: w.rating.value, max: 10, count: w.rating.voters }, ol].filter(Boolean);
  }
  const out = [];
  let imdb = null;
  if (catId === 'series') {
    const en = String(values.titleEn || '').trim() || values.title;
    const tv = await getJSON(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(en)}`, fetchImpl);
    if (tv && sameTitle(tv.name, en)) {
      if (IMDB_ID.test(tv.externals?.imdb || '')) imdb = tv.externals.imdb;
      if (Number(tv.rating?.average) > 0) out.push({ src: 'tvmaze', label: 'TVmaze', value: Number(tv.rating.average), max: 10 });
    }
  }
  const wd = await wikidataScores((await findWiki(catId, values, fetchImpl))?.item, fetchImpl);
  imdb ||= wd.imdb;
  out.push(...wd.scores);
  const r = await omdb(imdb, omdbKey, fetchImpl);
  if (r) out.unshift({ src: 'imdb', label: 'IMDb', value: r.value, max: 10, count: r.count });
  return out;
}

export const ratingKey = (catId, values) => `rating5:${catId}:${String(values.titleEn || values.title || '').toLowerCase()}`;
