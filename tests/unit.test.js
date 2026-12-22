import { wikiQueue } from '../public/js/posters.js';
wikiQueue.gap = wikiQueue.retry = 0; // no real pauses with mocked requests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOGS, ValidationError, average, getCatalog, normalize, normalizeAI, parseDate } from '../public/js/catalogs.js';
import { exportCSV, importCSV, parseCSV } from '../public/js/csv.js';
import { buildPrompt, fill, parseAnswer } from '../public/js/ai.js';

const films = getCatalog('films');
const books = getCatalog('books');

test('normalize trims, converts and drops empty/unknown/computed', () => {
  assert.deepEqual(normalize(films, { title: '  Дюна ', genre: '', bogus: 'x', avg: '9', date: '05.12.2026', plot: '10' }),
    { title: 'Дюна', date: '2026-12-05', plot: '10' });
});

test('normalize reports every bad field', () => {
  for (const [k, v] of [['plot', '11'], ['plot', '0'], ['plot', '7.5'], ['year', '20x1'], ['status', 'играю'], ['date', '31.02.2026']]) {
    assert.throws(() => normalize(films, { [k]: v }), (e) => e instanceof ValidationError && !!e.problems[k], `${k}=${v}`);
  }
});

test('parseDate rejects impossible dates', () => {
  assert.equal(parseDate('2026-02-29'), null);
  assert.equal(parseDate('16.12.2026'), '2026-12-16');
});

test('normalizeAI keeps only AI fields with valid values', () => {
  assert.deepEqual(normalizeAI(films, { year: '2011', genre: 'драма', overall: '10', notes: 'x', title: 'y', status: 'бросил' }),
    { year: '2011', genre: 'драма' });
  assert.deepEqual(normalizeAI(films, { year: 'around 2011' }), {});
});

test('average matches the sheet formula (overall included)', () => {
  const v = { overall: '8', plot: '8', cast: '10', atmosphere: '7', pace: '5', emotions: '6', humor: '5', romance: '7', visual: '7', originality: '5', more: '7', rewatch: '8' };
  assert.equal(average(films, v), 6.9);
  assert.equal(average(films, { title: 'x' }), null);
});

test('catalog definitions are consistent', () => {
  for (const c of CATALOGS) {
    const keys = c.fields.map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length, `${c.id}: duplicate keys`);
    for (const k of ['title', 'overall', 'avg']) assert.ok(keys.includes(k), `${c.id}: missing ${k}`);
    for (const f of c.fields.filter((f) => f.ai)) {
      assert.ok(!['score', 'textarea'].includes(f.type) && !['status', 'title', 'date'].includes(f.key), `${c.id}.${f.key} is personal`);
    }
    assert.ok(c.fields.length <= 40, 'Firestore rules allow at most 40 values');
  }
});

test('parseCSV handles quotes, escaped quotes, newlines, CRLF, BOM', () => {
  assert.deepEqual(parseCSV('\uFEFFa,"b,1","c ""q""\nline"\r\n1,2,3'), [['a', 'b,1', 'c "q"\nline'], ['1', '2', '3']]);
});

test('imports the sample sheets', () => {
  const f = importCSV(films, readFileSync(new URL('../sheets/films.csv', import.meta.url), 'utf8'));
  assert.equal(f.rows.length, 3);
  assert.deepEqual(f.warnings, []);
  assert.equal(f.rows[0].title, 'Прибытие');
  assert.deepEqual(f.rows.map((r) => average(films, r)), [7.7, 7.1, 2.7]);

  const b = importCSV(books, readFileSync(new URL('../sheets/books.csv', import.meta.url), 'utf8'));
  assert.equal(b.rows.length, 1);
  assert.equal(b.rows[0].title, 'Дюна');
  assert.equal(b.rows[0].date, '2026-01-20');
  assert.ok(b.rows[0].notes.includes('\n'));
});

test('import skips bad cells, blank rows and rows without a title', () => {
  const { rows, warnings } = importCSV(films, 'Название,Год выхода,Сюжет,Лишняя\nА,2020,42,x\n,,,\nБ,1999,7,\n,2000,,\n');
  assert.deepEqual(rows, [{ title: 'А', year: '2020' }, { title: 'Б', year: '1999', plot: '7' }]);
  assert.equal(warnings.length, 2);
  assert.throws(() => importCSV(films, 'a,b\n1,2\n'));
});

test('export round-trips and uses sheet formats', () => {
  const rows = [{ title: 'Книга, с "кавычками"', date: '2026-12-16', overall: '8', plot: '7', notes: 'строка 1\nстрока 2' }];
  const out = exportCSV(books, rows);
  assert.ok(out.startsWith('Название,Автор,'));
  assert.ok(out.includes('16.12.2026') && out.includes('"7,5"'));
  assert.deepEqual(importCSV(books, out).rows, rows);
});

test('parseAnswer tolerates fences, numbers and arrays', () => {
  assert.deepEqual(parseAnswer('```json\n{"year": 2012, "genre": ["драма", "спорт"], "x": null}\n```'), { year: '2012', genre: 'драма, спорт' });
  assert.throws(() => parseAnswer('no json'));
});

test('prompt contains only title and basic fields', () => {
  const p = buildPrompt(books, 'Четвёртое крыло', { author: 'Ребекка Яррос' }, 'extract');
  assert.ok(p.includes('Четвёртое крыло') && p.includes('Ребекка Яррос') && p.includes('extract'));
  assert.ok(!p.includes('overall') && !p.includes('notes'));
});

test('fill filters model output, never sends notes, survives wiki failure', async () => {
  let sent = '';
  const generate = async (_s, prompt) => { sent = prompt; return '{"author":"Ребекка Яррос","series":"Эмпирей #1","overall":"10","genre":"фэнтези"}'; };
  const failingFetch = async () => { throw new Error('offline'); };
  const res = await fill(books, 'Четвёртое крыло', { notes: 'secret diary', overall: '9' }, generate, failingFetch);
  assert.deepEqual(res.values, { author: 'Ребекка Яррос', series: 'Эмпирей #1', genre: 'фэнтези' });
  assert.equal(res.source, null);
  assert.ok(!sent.includes('secret diary'));
  await assert.rejects(fill(books, '  ', {}, generate, failingFetch));
});

// ---------- posters ----------
import { findPoster, safeImageURL } from '../public/js/posters.js';

const fakeFetch = (routes) => async (url) => {
  const hit = Object.entries(routes).find(([k]) => url.includes(k));
  return hit ? { ok: true, json: async () => hit[1] } : { ok: false, json: async () => ({}) };
};
const wikiRu = (thumb, en, title = 'X') => ({ query: { pages: { 1: { title, thumbnail: thumb ? { source: thumb } : undefined, langlinks: en ? [{ lang: 'en', '*': en }] : undefined } } } });

test('safeImageURL accepts only https and strips tracking params', () => {
  assert.equal(safeImageURL('http://a.org/x.jpg'), null);
  assert.equal(safeImageURL('javascript:alert(1)'), null);
  assert.equal(safeImageURL('https://u:p@a.org/x.jpg'), null);
  assert.equal(safeImageURL('https://a.org/x.jpg?utm_source=w&size=2'), 'https://a.org/x.jpg?size=2');
});

test('poster field is validated as an https URL', () => {
  const c = getCatalog('films');
  assert.equal(normalize(c, { title: 'a', poster: 'https://a.org/p.jpg' }).poster, 'https://a.org/p.jpg');
  assert.throws(() => normalize(c, { title: 'a', poster: 'http://a.org/p.jpg' }), ValidationError);
});

test('series prefer TVmaze via the English title', async () => {
  const url = await findPoster('series', { title: 'Во все тяжкие' }, fakeFetch({
    'ru.wikipedia.org': wikiRu('https://x.org/logo.svg', 'Breaking Bad', 'Во все тяжкие'),
    'api.tvmaze.com/singlesearch/shows?q=Breaking%20Bad': { image: { original: 'https://static.tvmaze.com/p.jpg' } },
  }));
  assert.equal(url, 'https://static.tvmaze.com/p.jpg');
});

test('books use Open Library cover, films use the Wikipedia image, failures give null', async () => {
  const book = await findPoster('books', { title: 'Четвёртое крыло' }, fakeFetch({
    'ru.wikipedia.org': wikiRu(null, 'Fourth Wing', 'Четвёртое крыло (роман)'),
    'openlibrary.org/search.json': { docs: [{ cover_i: 7, title: 'Romantic Fantasies' }, { cover_i: 42, title: 'Fourth Wing' }] },
  }));
  assert.equal(book, 'https://covers.openlibrary.org/b/id/42-L.jpg');
  const film = await findPoster('films', { title: 'Голодные игры' }, fakeFetch({ 'ru.wikipedia.org': wikiRu('https://upload.wikimedia.org/p.jpg?utm_source=x', 'The Hunger Games (film)', 'Голодные игры (фильм)') }));
  assert.equal(film, 'https://upload.wikimedia.org/p.jpg');
  assert.equal(await findPoster('games', { title: 'Nope' }, async () => { throw new Error('offline'); }), null);
});

// ---------- recommendations ----------
import { buildRecPrompt, parseRecs, recToValues, PLANNED } from '../public/js/recs.js';

test('rec prompt carries titles and scores but never notes or dates', () => {
  const c = getCatalog('films');
  const entries = [
    { values: { title: 'Голодные игры', year: '2012', genre: 'фантастика', overall: '8', plot: '9', humor: '3', notes: 'СЕКРЕТНАЯ ЗАМЕТКА', date: '2026-12-08', status: 'досмотрел' } },
    { values: { title: 'Дюна', status: PLANNED } },
  ];
  const p = buildRecPrompt(c, entries, 'gems', ['Сумерки']);
  assert.match(p, /Голодные игры/);
  assert.match(p, /общая 8\/10/);
  assert.match(p, /Сюжет 9/);
  assert.match(p, /Lesser-known/);
  assert.match(p, /do not suggest: Голодные игры; Дюна/);
  assert.match(p, /rejected, do not suggest: Сумерки/);
  assert.doesNotMatch(p, /СЕКРЕТНАЯ|2026-12-08/);
  assert.doesNotMatch(p, /- Дюна/); // planned entries are not taste signals
});

test('parseRecs validates, dedupes and drops owned or rejected titles', () => {
  const text = JSON.stringify({ items: [
    { title: 'Бегущий в лабиринте', original: 'The Maze Runner', year: 2014, match: 120, why: 'ok', genre: 'фантастика' },
    { title: 'Голодные Игры', match: 99 },
    { title: 'Сумерки', match: 90 },
    { title: 'Бегущий в лабиринте', match: 50 },
    { title: '', match: 80 },
    { title: 'Дивергент', year: 'около 2014', match: '70' },
  ] });
  const out = parseRecs(text, ['Голодные игры'], ['сумерки']);
  assert.deepEqual(out.map((r) => r.title), ['Бегущий в лабиринте', 'Дивергент']);
  assert.equal(out[0].match, 100);
  assert.equal(out[1].year, '');
  assert.throws(() => parseRecs('not json'), /формате/);
});

test('recToValues maps a recommendation to a planned entry that passes validation', () => {
  const c = getCatalog('books');
  const v = normalize(c, recToValues(c, { title: 'Железное пламя', year: '2023', creator: 'Ребекка Яррос', genre: 'фэнтези', poster: 'https://covers.openlibrary.org/b/id/1-L.jpg' }));
  assert.equal(v.status, PLANNED);
  assert.equal(v.author, 'Ребекка Яррос');
  assert.equal(v.year, undefined); // books have no year field
});

test('displayURL swaps Wikimedia originals and big thumbs for a 500px thumbnail', async () => {
  const { displayURL } = await import('../public/js/posters.js');
  assert.equal(displayURL('https://upload.wikimedia.org/wikipedia/ru/d/dc/The_Hunger_Games.jpg'),
    'https://upload.wikimedia.org/wikipedia/ru/thumb/d/dc/The_Hunger_Games.jpg/500px-The_Hunger_Games.jpg');
  assert.equal(displayURL('https://thumb.wikimedia.org/wikipedia/ru/thumb/e/eb/Hollow_Knight.jpg/960px-Hollow_Knight.jpg'),
    'https://upload.wikimedia.org/wikipedia/ru/thumb/e/eb/Hollow_Knight.jpg/500px-Hollow_Knight.jpg');
  assert.equal(displayURL('https://static.tvmaze.com/p.jpg'), 'https://static.tvmaze.com/p.jpg');
  assert.equal(displayURL('http://x.org/p.jpg'), null);
});

// Mocked network: no need to sit through Fantlab's real pauses.
import { queue as fantlabQueue } from '../public/js/fantlab.js';
Object.assign(fantlabQueue, { gap: 0, retry: 1 });

// ---------- i18n coverage ----------
test('every interface string has an English translation', async () => {
  globalThis.document ??= { documentElement: {} };
  const { hasEN } = await import('../public/js/i18n.js');
  const missing = [];
  const app = ['app', 'me', 'lists', 'people', 'backup', 'welcome'].map((f) => readFileSync(new URL(`../public/js/${f}.js`, import.meta.url), 'utf8')).join('\n');
  for (const m of app.matchAll(/new Error\('([^']*[А-Яа-я][^']*)'/g)) if (!hasEN(m[1])) missing.push(m[1]);
  for (const m of app.matchAll(/\? '([^']*[А-Яа-я][^']*)' : '([^']*[А-Яа-я][^']*)'/g)) for (const k of m.slice(1)) if (!hasEN(k)) missing.push(k);
  for (const m of app.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) if (!hasEN(m[1])) missing.push(m[1]);
  for (const m of app.matchAll(/\[('[^']*[А-Яа-яЁё][^']*'(?:, )?)+\]/g)) for (const w of m[0].matchAll(/'([^']+)'/g)) if (/[А-Яа-яЁё]/.test(w[1]) && !hasEN(w[1]) && !/^(запись|записи|записей|цитата|цитаты|цитат|серия|серии|серий)$/.test(w[1])) missing.push(w[1]);
  for (const c of CATALOGS) {
    for (const k of [c.title, c.singular, c.title.toLowerCase()]) if (!hasEN(k)) missing.push(k);
    for (const f of c.fields) for (const k of [f.label, f.short, ...(f.options || [])]) if (k && !hasEN(k)) missing.push(k);
  }
  const { SERIAL } = await import('../public/js/series.js');
  for (const w of Object.values(SERIAL)) for (const k of [w.nth, w.done, w.doneOf, w.mark]) if (!hasEN(k)) missing.push(k);
  for (const m of readFileSync(new URL('../public/js/people.js', import.meta.url), 'utf8').matchAll(/\['[a-z]+', '([^']+)'\]/g)) if (!hasEN(m[1])) missing.push(m[1]);
  const { MOODS } = await import('../public/js/recs.js');
  for (const m of MOODS) if (!hasEN(m.label)) missing.push(m.label);
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/&#10;/g, '\n');
  for (const m of html.matchAll(/>([^<>]*[А-Яа-яЁё][^<>]*)</g)) if (!hasEN(m[1].trim())) missing.push(m[1].trim());
  for (const m of html.matchAll(/(?:placeholder|aria-label|content)="([^"]*[А-Яа-яЁё][^"]*)"/g)) if (!hasEN(m[1])) missing.push(m[1]);
  assert.deepEqual([...new Set(missing)], []);
});

// ---------- smart import ----------
import { analyze, applyMapping, importList, mapPrompt, parseDelimited, parseMapAnswer } from '../public/js/smartimport.js';

test('analyze: known sheet headers map without AI; foreign headers need AI; plain text is a list', () => {
  const films = getCatalog('films');
  const own = analyze(films, readFileSync(new URL('../sheets/films.csv', import.meta.url), 'utf8'));
  assert.equal(own.kind, 'table');
  assert.equal(own.exact, true);
  const foreign = analyze(films, 'Movie;My rating;Watched on\nDune;4,5;03/14/2024\nAlien;5;01/02/2023');
  assert.equal(foreign.kind, 'table');
  assert.equal(foreign.exact, false);
  assert.deepEqual(parseDelimited('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  const list = analyze(films, 'Дюна — 9/10\nЧужой');
  assert.equal(list.kind, 'list');
  assert.equal(list.lines.length, 2);
});

test('AI column mapping is validated and applied locally with scale and date conversion', () => {
  const films = getCatalog('films');
  const table = parseDelimited('Movie;My rating;Watched on;Junk\nDune;4,5;03/14/2024;x\nAlien;5;01/02/2023;y\n;3;;');
  const prompt = mapPrompt(films, table);
  assert.match(prompt, /Movie/);
  const m = parseMapAnswer('{"mapping":{"0":"title","1":"overall","2":"date","3":"hacker","9":"year"},"scoreMax":5,"dateOrder":"mdy"}', films, 4);
  assert.deepEqual(m.mapping, ['title', 'overall', 'date', null]);
  const { rows, warnings } = applyMapping(films, table, m.mapping, m);
  assert.deepEqual(rows, [{ title: 'Dune', overall: '9', date: '2024-03-14' }, { title: 'Alien', overall: '10', date: '2023-01-02' }]);
  assert.equal(warnings.length, 1); // row without a title
});

test('free-text list import goes through normalize and drops junk', async () => {
  const films = getCatalog('films');
  const gen = async () => JSON.stringify({ items: [{ title: 'Дюна', overall: '9', year: 2021 }, { title: '', overall: 5 }, { title: 'Чужой', overall: '99', evil: 'x' }] });
  const { rows } = await importList(films, ['Дюна 9/10', 'Чужой'], gen);
  assert.deepEqual(rows, [{ title: 'Дюна', overall: '9', year: '2021' }, { title: 'Чужой', overall: '10' }]);
});

test('pick filters reach the prompt: seed titles, era and wish', () => {
  const c = getCatalog('films');
  const seed = { values: { title: 'Аркейн', overall: '10' } };
  const p = buildRecPrompt(c, [seed], 'similar', [], 'en', { seeds: [seed], era: 'new', wish: 'про космос' });
  assert.match(p, /MOST IMPORTANT[\s\S]*Аркейн/);
  assert.match(p, /2020 or later/);
  assert.match(p, /про космос/);
});

test('sameTitle accepts subtitles and Wikipedia qualifiers, rejects other works', async () => {
  const { sameTitle } = await import('../public/js/posters.js');
  assert.ok(sameTitle('Прибытие (фильм, 2016)', 'Прибытие'));
  assert.ok(sameTitle('Ninth House: A Novel', 'Ninth House'));
  assert.ok(sameTitle('Четвёртое крыло', 'Четвертое крыло'));
  assert.ok(!sameTitle('Romantic Fantasies and Other Sexy Ways of Expressing Your Love', 'A Court of Thorns and Roses'));
  assert.ok(!sameTitle('Half-Breed', 'House of Earth and Blood'));
  assert.ok(!sameTitle('Прибытие поезда на вокзал Ла-Сьота', 'Прибытие'));
});

// ---------- book series ----------
import { findBook, parseSeries, parseSeriesField, seriesPrompt } from '../public/js/series.js';

test('series field parsing', () => {
  assert.deepEqual(parseSeriesField('Эмпирей #1'), { name: 'Эмпирей', n: 1 });
  assert.deepEqual(parseSeriesField('Шестерка воронов №2'), { name: 'Шестерка воронов', n: 2 });
  assert.deepEqual(parseSeriesField('Ведьмак, книга 3'), { name: 'Ведьмак', n: 3 });
  assert.deepEqual(parseSeriesField('Гришаверс'), { name: 'Гришаверс', n: null });
  assert.equal(parseSeriesField('  '), null);
});

test('series answer is validated; prompt has no personal fields', () => {
  const p = seriesPrompt({ title: 'Четвёртое крыло', titleEn: 'Fourth Wing', author: 'Ребекка Яррос', series: 'Эмпирей #1', notes: 'СЕКРЕТ', overall: '8' });
  assert.match(p, /Эмпирей/);
  assert.doesNotMatch(p, /СЕКРЕТ|overall|8\/10/);
  const s = parseSeries('ok ' + JSON.stringify({ name: 'Эмпирей', status: 'ongoing', planned: 2, books: [
    { n: 2, title: 'Железное пламя', original: 'Iron Flame', year: 2023 },
    { n: 1, title: 'Четвёртое крыло', original: 'Fourth Wing', year: 2023 },
    { n: 3, title: 'Ониксовая буря', original: 'Onyx Storm', year: 'soon' },
    { title: '' }, { n: 4, title: 'Железное пламя' },
  ] }));
  assert.deepEqual(s.books.map((b) => b.n), [1, 2, 3]);
  assert.equal(s.books[2].year, null);
  assert.equal(s.planned, null); // 2 planned < 3 published is nonsense
  assert.equal(s.status, 'ongoing');
  assert.equal(findBook(s, { title: 'Iron Flame' }), 1);
  assert.equal(findBook(s, { title: 'Четвертое крыло' }), 0);
  assert.equal(parseSeries(JSON.stringify({ status: 'finished', planned: 9, books: [{ title: 'A' }, { title: 'B' }] })).planned, 2);
  assert.throws(() => parseSeries('{"books": []}'));
});

test('book picks carry series data and respect the series filter', async () => {
  const { SERIES_FILTERS, fitsSeriesFilter } = await import('../public/js/recs.js');
  const c = getCatalog('books');
  const p = buildRecPrompt(c, [{ values: { title: 'Дюна', overall: '9' } }], 'similar', [], 'ru', { series: 'short' });
  assert.match(p, /at most 3 books/);
  assert.match(p, /FIRST book/);
  assert.match(p, /"series"/);
  assert.doesNotMatch(buildRecPrompt(getCatalog('films'), [], 'similar'), /"series"|FIRST book/);
  const [a, b, cc] = parseRecs(JSON.stringify({ items: [
    { title: 'A', match: 90, series: { name: 'S', n: 1, total: 5, finished: false } },
    { title: 'B', match: 80, series: null },
    { title: 'C', match: 70, series: { name: 'T', n: 4, total: 2, finished: 'yes' } },
  ] }));
  assert.deepEqual(a.series, { name: 'S', n: 1, total: 5, finished: false });
  assert.equal(b.series, null);
  assert.deepEqual(cc.series, { name: 'T', n: 4, total: null, finished: null });
  assert.ok(SERIES_FILTERS.length === 4);
  assert.ok(!fitsSeriesFilter(a, 'short') && !fitsSeriesFilter(a, 'finished') && !fitsSeriesFilter(a, 'single'));
  const short3 = { series: { name: 'X', n: 1, total: 3, finished: true } };
  const short3open = { series: { name: 'Y', n: 1, total: 3, finished: false } };
  assert.ok(fitsSeriesFilter(short3, ['short', 'finished']));
  assert.ok(!fitsSeriesFilter(short3open, ['short', 'finished']));
  assert.ok(fitsSeriesFilter(b, ['short', 'finished']));
  assert.match(buildRecPrompt(c, [], 'similar', [], 'ru', { series: ['short', 'finished'] }), /all of these must hold[\s\S]*at most 3[\s\S]*already complete/);
  assert.ok(fitsSeriesFilter(b, 'single') && fitsSeriesFilter(b, 'short') && fitsSeriesFilter(a, ''));
  assert.equal(recToValues(c, a).series, 'S #1');
});

test('ratings: numbers only — Open Library, Rotten Tomatoes/Metacritic from Wikidata, IMDb only with a key', async () => {
  const { findRatings } = await import('../public/js/ratings.js');
  const P444 = [
    { rank: 'normal', mainsnak: { datavalue: { value: '7.3/10' } }, qualifiers: { P447: [{ datavalue: { value: { id: 'Q105584' } } }] } },
    { rank: 'normal', mainsnak: { datavalue: { value: '80%' } }, qualifiers: { P447: [{ datavalue: { value: { id: 'Q105584' } } }], P585: [{ datavalue: { value: { time: '+2020-01-01T00:00:00Z' } } }] } },
    { rank: 'normal', mainsnak: { datavalue: { value: '84%' } }, qualifiers: { P447: [{ datavalue: { value: { id: 'Q105584' } } }], P585: [{ datavalue: { value: { time: '+2022-11-29T00:00:00Z' } } }] } },
    { rank: 'normal', mainsnak: { datavalue: { value: '68/100' } }, qualifiers: { P447: [{ datavalue: { value: { id: 'Q150248' } } }] } },
  ];
  const fetchImpl = async (url) => {
    const u = String(url);
    const body = u.includes('openlibrary.org') ? { docs: [{ key: '/works/OL1W', title: 'Romantic Fantasies', ratings_average: 5, ratings_count: 99 }, { key: '/works/OL2W', title: 'Fourth Wing', ratings_average: 4.3083, ratings_count: 120 }] }
      : u.includes('ru.wikipedia.org') ? { query: { pages: { 1: { title: 'Голодные игры (фильм)', index: 1, pageprops: { wikibase_item: 'Q212965' } } } } }
      : u.includes('property=P345') ? { claims: { P345: [{ mainsnak: { datavalue: { value: 'tt1392170' } } }] } }
      : u.includes('property=P444') ? { claims: { P444 } }
      : u.includes('omdbapi.com') ? { imdbRating: '7.2', imdbVotes: '1,012,345' } : null;
    return { ok: !!body, json: async () => body };
  };
  assert.deepEqual(await findRatings('books', { title: 'Четвёртое крыло', titleEn: 'Fourth Wing' }, { fetchImpl }),
    [{ src: 'openlibrary', label: 'Open Library', value: 4.3, max: 5, count: 120 }]);
  assert.deepEqual(await findRatings('films', { title: 'Голодные игры' }, { fetchImpl }), [
    { src: 'rt', label: 'Rotten Tomatoes', value: 84, max: 100, unit: '%' },
    { src: 'mc', label: 'Metacritic', value: 68, max: 100 },
  ]);
  const withKey = await findRatings('films', { title: 'Голодные игры' }, { fetchImpl, omdbKey: 'k' });
  assert.deepEqual(withKey[0], { src: 'imdb', label: 'IMDb', value: 7.2, max: 10, count: 1012345 });
  assert.deepEqual(await findRatings('films', { title: 'Nope' }, { fetchImpl: async () => { throw new Error('offline'); } }), []);
});

test('ReadEra: zip backup -> marked books, merged duplicates, quotes, existing matches', async () => {
  const { deflateRawSync } = await import('node:zlib');
  const { readReadEraBackup, findExisting, bookValues, quoteId, titleFromFile } = await import('../public/js/readera.js');
  const doc = (sha, data, citations = []) => ({ uri: `sha-1:${sha}`, data: { doc_sha1: sha, doc_active: 1, ...data }, citations });
  const cit = (text, page, idx, at) => ({ note_body: text, note_page: page, note_index: idx, note_insert_time: at });
  const docs = [
    doc('a', { doc_title: 'Шестерка воронов', doc_authors: 'Ли Бардуго', doc_series: 'Шестерка воронов #1', doc_have_read_time: Date.UTC(2024, 4, 2), doc_format: 'FB2' },
      [cit('Вторая', 20, 0.6, 2), cit('Первая', 3, 0.1, 1)]),
    doc('b', { doc_title: 'Шестёрка воронов', doc_authors: 'Ли Бардуго', doc_format: 'EPUB' }, [cit('Первая', 3, 0.1, 5), cit('Третья', 40, 0.9, 6)]),
    doc('c', { doc_title: 'Мастер и Маргарита', doc_authors: 'Михаил Булгаков', doc_series: 'Эксмо-Классика', doc_to_read_time: 1, doc_format: 'FB2' }),
    doc('d', { doc_file_name_title: 'Мама,_я_тимлид!_Советы_(1)', doc_to_read_time: 1, doc_format: 'PDF' }),
    doc('e', { doc_file_name_title: '2_5384200659014811655', doc_favorites_time: 1, doc_format: 'PDF' }),
    doc('f', { doc_title: 'Удалённая', doc_have_read_time: 1, doc_delete_time: 5 }),
    doc('g', { doc_title: 'Комикс', doc_format: 'CBZ' }), // unmarked: skipped
    doc('h', { doc_file_name_title: 'phys-problems', doc_format: 'PDF' }),
  ];
  const colls = [{ data: { coll_title: 'fiz' }, docs: ['sha-1:h'] }, { data: { coll_title: 'пусто' }, docs: [] }];
  // Build a real ZIP (deflate) like ReadEra does.
  const files = { 'docs_1.json': JSON.stringify(docs), 'colls.json': JSON.stringify(colls), 'words.json': '[]' };
  const local = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), comp = deflateRawSync(raw), nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    local.push(lh, nm, comp); central.push(ch, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  const zip = Buffer.concat([...local, cd, end]);
  const r = await readReadEraBackup(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength));

  assert.deepEqual(r.books.map((b) => b.title), ['Шестерка воронов', 'Мастер и Маргарита', 'Мама, я тимлид! Советы', '2 5384200659014811655', 'phys problems']);
  assert.deepEqual(r.collections, ['fiz']);
  const six = r.books[0];
  assert.equal(six.rids.length, 2); // two files, one book
  assert.deepEqual(six.quotes.map((q) => q.text), ['Первая', 'Вторая', 'Третья']); // book order, duplicate dropped
  assert.equal(six.quotes[0].page, 4); // ReadEra pages are 0-based
  assert.equal(r.quotes, 3);
  assert.deepEqual(bookValues(six), { title: 'Шестерка воронов', author: 'Ли Бардуго', series: 'Шестерка воронов #1', status: 'дочитал', date: '2024-05-02' });
  assert.equal(r.books[1].series, ''); // publisher line, not a series
  assert.deepEqual(r.books.map((b) => b.suggested), [true, true, true, false, false]);
  assert.equal(quoteId('Первая  цитата'), quoteId(' первая цитата '));
  assert.equal(titleFromFile('Kun_Nikolai_Bogi_deti_bogov._Mify_Litmir.net_bid225009'), 'Kun Nikolai Bogi deti bogov. Mify');

  const entries = [
    { id: 'x', values: { title: 'Шестёрка Воронов', author: 'Ли Бардуго' } },
    { id: 'y', values: { title: 'Crooked Kingdom', series: 'Шестёрка воронов #2' } },
    { id: 'z', values: { title: 'Мастер и Маргарита', author: 'Другой Автор' } },
  ];
  assert.equal(findExisting(six, entries)?.id, 'x');
  assert.equal(findExisting({ title: 'Продажное королевство', author: 'Ли Бардуго', series: 'Шестерка воронов #2' }, entries)?.id, 'y');
  assert.equal(findExisting(r.books[1], entries), null); // same title, different author
});

test('Fantlab: checked match, covers per language, real series, facts win over the AI', async () => {
  const { findWork, getCycle, ownSeriesName } = await import('../public/js/fantlab.js');
  const { configurePosters, findPoster, findPosters, largeURL, posterOf, autoPoster } = await import('../public/js/posters.js');
  const { fill } = await import('../public/js/ai.js');
  const { getCatalog } = await import('../public/js/catalogs.js');
  const ed = (id, lang, name, extra = {}) => ({ edition_id: id, lang_code: lang, name, pic_num: 1, type: 10, ...extra });
  const work = { work_id: 2, work_name: 'Злой король', work_name_orig: 'The Wicked King', work_year: 2019, authors: [{ name: 'Холли Блэк' }],
    rating: { rating: '7.41', voters: 106 }, parents: { cycles: [[{ work_id: 9, work_name: 'Воздушный народ', work_type: 'цикл' }]] },
    editions_blocks: { 10: { list: [ed(5, 'ru', 'Трилогия', { type: 11 }), ed(6, 'ru', 'Злой король', { pic_num: 0 }), ed(7, 'ru', 'Злой король')] }, 80: { list: [ed(8, 'en', 'The Wicked King')] } } };
  const child = (id, ru, en, extra = {}) => ({ work_id: id, work_name: ru, work_name_orig: en, work_year: 2018, work_type: 'роман', deep: 1, plus: null, work_published: 1, ...extra });
  const cycle = { work_id: 9, work_name: 'Воздушный народ', work_name_orig: 'The Folk of the Air', children: [
    child(1, 'Жестокий принц', 'The Cruel Prince'), child(3, 'Сборник', 'Extras', { plus: 1 }), child(4, '', 'Side', { work_type: 'рассказ', deep: 2 }),
    child(2, 'Злой король', 'The Wicked King'), child(5, '', 'Book 3', { work_published: 0 })] };
  const fetchImpl = async (url) => {
    const u = String(url);
    const body = u.includes('/search-works') ? [{ work_id: 1000, rusname: 'Злой король', name: '', all_autor_rusname: 'Ганс Христиан Андерсен' }, { work_id: 2, rusname: 'Злой король', name: 'The Wicked King', all_autor_rusname: 'Холли Блэк', all_autor_name: 'Holly Black' }]
      : u.includes('/work/2/') ? work : u.includes('/work/9/') ? cycle : null;
    return { ok: !!body, json: async () => body };
  };
  const v = { title: 'Злой король', author: 'Холли Блэк' };
  assert.equal((await findWork(v, fetchImpl)).id, 2); // not Andersen's
  assert.deepEqual(await findPosters('books', v, fetchImpl), { poster: 'https://fantlab.ru/images/editions/big/7', posterEn: 'https://fantlab.ru/images/editions/big/8' });
  configurePosters({ lang: 'en' });
  assert.match(await findPoster('books', v, fetchImpl), /\/8$/);
  assert.equal(posterOf({ poster: 'a', posterEn: 'b' }), 'b');
  assert.equal(posterOf({ poster: 'a' }), 'a');
  configurePosters({ lang: 'ru' });
  assert.equal(posterOf({ poster: 'a', posterEn: 'b' }), 'a');
  assert.equal(autoPoster('https://fantlab.ru/images/x'), true);
  assert.equal(largeURL('https://fantlab.ru/images/editions/big/7'), 'https://fantlab.ru/images/editions/orig/7');
  assert.equal(largeURL('https://a.org/big/7.jpg'), 'https://a.org/big/7.jpg');
  assert.equal(autoPoster('https://my-site.org/fantlab.ru/x.jpg'), false); // pasted by hand

  const c = await getCycle(9, fetchImpl);
  assert.deepEqual([c.status, c.planned, c.books.map((b) => b.title)], ['ongoing', 3, ['Жестокий принц', 'Злой король']]);
  assert.equal(ownSeriesName(c, [{ values: { title: 'Жестокий принц', series: 'Народ воздуха #1' } }]), 'Народ воздуха');
  assert.equal(ownSeriesName(c, [{ values: { title: 'Дюна', series: 'Дюна #1' } }]), null);

  let prompt = '';
  const res = await fill(getCatalog('books'), v.title, { author: v.author }, async (s, p) => { prompt = p; return '{"series":"Сказки #5","genre":"фэнтези"}'; }, fetchImpl);
  assert.match(prompt, /Fantlab/);
  assert.deepEqual([res.values.series, res.values.titleEn, res.values.genre], ['Воздушный народ #2', 'The Wicked King', 'фэнтези']);
});

test('fiction and non-fiction books have their own scores', async () => {
  const { getCatalog, scoreFields, average, normalize, NONFICTION, FICTION } = await import('../public/js/catalogs.js');
  const { exportCSV, importCSV } = await import('../public/js/csv.js');
  const { unsorted, kindPrompt, parseKinds } = await import('../public/js/bookkind.js');
  const { buildRecPrompt, parseRecs, recToValues } = await import('../public/js/recs.js');
  const c = getCatalog('books');
  const keys = (v) => scoreFields(c, v).map((f) => f.key);
  assert.deepEqual(keys({}), ['overall', 'plot', 'hero', 'growth', 'romance', 'world', 'pace', 'style', 'emotions', 'ease', 'humor', 'more']); // unset = as before
  assert.deepEqual(keys({ kind: NONFICTION }), ['overall', 'useful', 'novelty', 'depth', 'evidence', 'examples', 'structure', 'concise', 'impact', 'style', 'ease', 'more']);
  assert.equal(scoreFields(c, { kind: NONFICTION }).at(-1).label, 'Хочу перечитать / ещё такое');
  // Hidden scores are kept but don't count.
  const v = normalize(c, { title: 'Эго – это враг', kind: 'Нон-фикшн', plot: '2', useful: '9', style: '7' });
  assert.equal(v.plot, '2');
  assert.equal(average(c, v), 8);
  assert.equal(average(c, { ...v, kind: FICTION }), 4.5);
  assert.equal(c.fields.findIndex((f) => f.key === 'kind') > c.fields.findIndex((f) => f.key === 'titleEn'), true); // old columns stay put
  assert.deepEqual(importCSV(c, exportCSV(c, [v])).rows, [v]);

  const list = [{ id: 'a', values: { title: 'Карнеги', notes: 'секрет' } }, { id: 'b', values: { title: 'Дюна' } }, { id: 'c', values: { title: 'X', hero: '5' } }, { id: 'd', values: { title: 'Y', kind: FICTION } }];
  const todo = unsorted(list);
  assert.deepEqual(todo.map((e) => e.id), ['a', 'b']);
  assert.doesNotMatch(kindPrompt(todo), /секрет/);
  assert.deepEqual([...parseKinds('```json\n{"nonfiction":[1,99,0,"x"]}\n```', todo)], ['a']);
  assert.throws(() => parseKinds('{"items":[]}', todo));

  const p = buildRecPrompt(c, [{ id: '1', values: v }, { id: '2', values: { title: 'Дюна', plot: '9' } }], 'similar', [], 'ru', { kind: 'nonfiction' });
  assert.match(p, /only non-fiction/);
  assert.match(p, /- Эго/);
  assert.doesNotMatch(p, /- Дюна/);
  assert.equal(recToValues(c, parseRecs('{"items":[{"title":"Z","nonfiction":true}]}')[0]).kind, NONFICTION);
});

// ---------- progress, backup, insights ----------
test('in-progress entries: percent, next step, finishing', async () => {
  const { finish, isActive, isFinished, percent, step } = await import('../public/js/progress.js');
  assert.equal(isActive({ status: 'читаю' }), true);
  assert.equal(isFinished({}), true);
  assert.deepEqual(['читаю', 'в планах', 'бросил', 'дочитал'].map((status) => isFinished({ status })), [false, false, false, true]);
  assert.equal(percent('books', { page: '120', pages: '400' }), 30);
  assert.equal(percent('books', { page: '500', pages: '400' }), 100);
  assert.equal(percent('books', { page: '5' }), null);
  assert.deepEqual(step('series', { season: '2', episode: '5' }), { season: '2', episode: '6' });
  assert.deepEqual(step('series', {}), { season: '1', episode: '1' });
  assert.equal(step('games', { hours: '2.5' }).hours, '3.5');
  assert.deepEqual(finish(getCatalog('books'), { title: 'X', status: 'читаю', page: '10', pages: '400' }, '2026-12-21'), { title: 'X', status: 'дочитал', date: '2026-12-21', page: '400', pages: '400' });
});

test('backup round-trip restores what is missing and never touches the rest', async () => {
  const { buildBackup, countBackup, parseBackup, planRestore } = await import('../public/js/backup.js');
  const { quoteId } = await import('../public/js/readera.js');
  const data = {
    films: [{ id: 'f1', values: { title: 'Дюна', overall: '9', notes: 'песок' }, createdAt: 5 }],
    books: [{ id: 'b1', values: { title: 'Эго', kind: 'нон-фикшн', useful: '8' }, createdAt: 6, quotes: [{ id: 'z', text: 'Раз', page: 3, pos: 0.1, src: 'readera', at: 7 }, { id: 'y', text: 'Два', src: 'manual', at: 8 }] }],
  };
  const b = parseBackup(buildBackup(data, 1000));
  assert.deepEqual(countBackup(b), { entries: 2, quotes: 2 });
  assert.equal(b.at, 1000);
  assert.deepEqual(b.catalogs.books[0].values, data.books[0].values);
  // Empty archive: everything comes back under the same ids.
  const all = planRestore(b, {});
  assert.deepEqual([all.add, all.update, all.quotes, all.catalogs.films[0].id, all.catalogs.films[0].create], [2, 0, 2, 'f1', true]);
  // Entry changed since, one quote lost, film re-imported under another id.
  const cur = { films: [{ id: 'new', values: { title: 'Дюна', overall: '9', notes: 'песок' } }], books: [{ id: 'b1', values: { title: 'Эго', useful: '3' } }] };
  const ids = new Map([['b1', new Set([quoteId('Раз')])]]);
  const keep = planRestore(b, cur, ids);
  assert.deepEqual([keep.add, keep.update, keep.quotes, keep.catalogs.books[0].values, keep.catalogs.films.length], [0, 0, 1, null, 0]);
  const over = planRestore(b, cur, ids, true);
  assert.deepEqual([over.add, over.update, over.catalogs.books[0].values.useful], [0, 1, '8']);
  // Untrusted input.
  assert.throws(() => parseBackup('nope'), /не резервная копия/);
  assert.throws(() => parseBackup('{"app":"x","catalogs":{}}'), /не резервная копия/);
  assert.throws(() => parseBackup('{"app":"content-archive","version":9,"catalogs":{}}'), /новой версии/);
  const bad = parseBackup(JSON.stringify({ app: 'content-archive', version: 1, catalogs: { evil: [{}], films: [{ id: '../x', values: { title: 'A' } }, { id: 'ok', values: { title: 'B', overall: '99', poster: 'javascript:1', extra: {} } }, { id: 'no', values: {} }] } }));
  assert.deepEqual(Object.keys(bad.catalogs), ['films']);
  assert.deepEqual(bad.catalogs.films.map((e) => [e.id, e.values]), [['ok', { title: 'B' }]]);
});

test('year in review and taste profile', async () => {
  const { correlation, publicScore, quoteOfDay, tasteProfile, versusPublic, yearReview, yearsOf } = await import('../public/js/insights.js');
  const films = getCatalog('films');
  const mk = (i, v) => ({ id: `e${i}`, values: { title: `T${i}`, status: 'досмотрел', ...v } });
  const list = [
    mk(1, { date: '2026-01-05', overall: '9', plot: '9', humor: '3', genre: 'Драма, спорт' }), mk(2, { date: '2026-01-09', overall: '7', plot: '7', humor: '8', genre: 'драма' }),
    mk(3, { date: '2026-03-01', overall: '5', plot: '5', humor: '4', genre: 'ужасы' }), mk(4, { date: '2026-04-01', overall: '3', plot: '3', humor: '7' }),
    mk(5, { date: '2025-04-01', overall: '8', plot: '8', humor: '5' }), mk(6, { date: '2026-05-01', status: 'смотрю', overall: '1' }),
    mk(7, { date: '2026-05-01', status: 'бросил' }), mk(8, { date: '2024-01-01', status: 'в планах' }),
    mk(9, { date: '2026-06-01', overall: '6' }), mk(10, { date: '2026-06-02', overall: '6' }),
  ];
  const y = yearReview({ films: list }, [films], 2026);
  assert.deepEqual([y.total, y.prev, y.dropped, y.months[0], y.mean], [6, 1, 1, 2, 6]);
  assert.equal(y.best[0].e.id, 'e1');
  assert.equal(y.worst.e.id, 'e4');
  const fine = list.map((e) => ({ ...e, values: { ...e.values, overall: e.id === 'e1' ? '9' : '7' } }));
  assert.equal(yearReview({ films: fine }, [films], 2026).worst, null); // 7/10 is no letdown
  const bk = getCatalog('books');
  const nf = [1, 2, 3, 4, 5].map((i) => ({ id: `n${i}`, values: { title: 'N', kind: 'нон-фикшн', overall: String(i), more: String(i) } }));
  assert.equal(tasteProfile(bk, nf).drivers[0].f.short, 'Хочу ещё');
  assert.deepEqual(y.genres[0], ['драма', 2]);
  assert.deepEqual(yearsOf({ films: list }), [2026, 2025]);

  assert.equal(correlation([[1, 1], [2, 1]]), null);
  const p = tasteProfile(films, list);
  assert.equal(p.drivers[0].f.key, 'plot');
  assert.ok(p.drivers[0].r > 0.999);
  assert.ok(p.drivers.at(-1).r < 0.3);
  assert.deepEqual(p.genres, [{ name: 'драма', n: 2, mean: 8 }]);
  assert.deepEqual(tasteProfile(films, list.slice(0, 4)).drivers, []); // too few to say anything

  assert.deepEqual(publicScore([{ src: 'rt', value: 94, max: 100 }, { src: 'openlibrary', label: 'Open Library', value: 4, max: 5 }]), { label: 'Open Library', value: 8 });
  assert.equal(publicScore([{ src: 'rt', value: 94, max: 100 }]), null);
  const vs = versusPublic([{ e: list[0], pub: { value: 7 } }, { e: list[3], pub: { value: 8 } }, { e: list[1], pub: null }]);
  assert.deepEqual([vs.n, vs.higher[0].e.id, vs.lower[0].e.id, vs.diff], [2, 'e1', 'e4', -1.5]);

  const qs = ['a', 'b', 'c', 'd', 'e'];
  assert.equal(quoteOfDay(qs, '2026-12-21'), quoteOfDay(qs, '2026-12-21'));
  assert.equal(quoteOfDay([], '2026-12-21'), null);
});

test('Fantlab requests go one at a time and a 429 is retried', async () => {
  const { queue, searchWork } = await import('../public/js/fantlab.js');
  const old = { ...queue };
  Object.assign(queue, { gap: 0, retry: 1, tries: 3, failed: 0 });
  let running = 0, most = 0, calls = 0;
  const fake = (codes) => async () => {
    most = Math.max(most, ++running); calls++;
    await new Promise((r) => setTimeout(r, 2));
    running--;
    const code = codes.length > 1 ? codes.shift() : codes[0];
    return { ok: code === 200, status: code, json: async () => [] };
  };
  await Promise.all(['q1', 'q2', 'q3'].map((title) => searchWork({ title }, fake([429, 200]))));
  assert.deepEqual([most, calls, queue.failed], [1, 6, 0]);
  await searchWork({ title: 'q4' }, fake([429]));
  assert.equal(queue.failed, 1);
  Object.assign(queue, old);
});

test('picked books become one series', async () => {
  const { draftSeries, matchSeries, parseSeriesField, seriesField } = await import('../public/js/series.js');
  assert.equal(seriesField(' Эмпирей  #1 ', 2), 'Эмпирей #2');
  assert.equal(seriesField('Эмпирей', null), 'Эмпирей');
  assert.equal(seriesField('', 3), '');
  assert.deepEqual(parseSeriesField(seriesField('Район 9', 1)), { name: 'Район 9', n: 1 });
  assert.ok(seriesField('я'.repeat(300), 999).length <= 200);
  const mk = (id, v) => ({ id, values: { title: id, ...v } });
  const d = draftSeries([mk('c', { date: '2026-03-01' }), mk('b', { series: 'Эмпирей #2' }), mk('a', { date: '2026-01-01' })]);
  assert.deepEqual(d, { name: 'Эмпирей', items: [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }] });
  // A book from another series gets a new number, not its old one.
  assert.deepEqual(draftSeries([mk('a', { series: 'X #1' }), mk('b', { series: 'X #2' }), mk('c', { series: 'Y #1' })]).items.find((i) => i.id === 'c').n, 3);
  const cycle = { books: [{ n: 1, title: 'Четвёртое крыло', original: 'Fourth Wing' }, { n: 2, title: 'Железное пламя', original: 'Iron Flame' }] };
  const picked = [mk('Железное пламя'), mk('Fourth Wing')];
  assert.deepEqual([...matchSeries(cycle, picked)], [['Железное пламя', 2], ['Fourth Wing', 1]]);
  assert.equal(matchSeries(cycle, [picked[0], mk('Эго')]), null); // one hit of two is not enough
  assert.equal(matchSeries(null, picked), null);
});

test('sequels are not the first part', async () => {
  const { bestMatch, sameTitle } = await import('../public/js/posters.js');
  assert.ok(!sameTitle('Iron Man', 'Iron Man 2'));
  assert.ok(!sameTitle('Rocky II', 'Rocky III'));
  assert.ok(sameTitle('Rocky II', 'Rocky 2'));
  assert.ok(sameTitle('Ninth House', 'Ninth House: A Novel'));
  const maze = [{ title: 'Бегущий в лабиринте', original: 'The Maze Runner' }, { title: 'Бегущий в лабиринте: Испытание огнём', original: 'Maze Runner: The Scorch Trials' }];
  assert.equal(bestMatch(maze, { title: 'Бегущий в лабиринте: Испытание огнем' }), 1);
  assert.equal(bestMatch(maze, { title: 'Бегущий в лабиринте' }), 0);
  assert.equal(bestMatch(maze, { title: 'Дюна' }), -1);
});

test('franchises: narrowest series, released parts only, main games only', async () => {
  const { partOf, pickFranchise } = await import('../public/js/franchise.js');
  const row = (s, name, f, date, ord) => ({ s: { value: `http://x/${s}` }, sru: { value: name }, fmul: { value: f }, ...(date && { date: { value: `${date}T00:00:00Z` } }), ...(ord && { ord: { value: String(ord) } }) });
  const wide = Array.from({ length: 40 }, (_, i) => row('Q1', 'Universe', `U${i}`, '2001-01-01'));
  const rows = [...wide, row('Q2', 'Saga', 'Saga: Two', '2012-01-01', 2), row('Q2', 'Saga', 'Saga One', '2010-01-01', 1), row('Q2', 'Saga', 'Saga: Mobile', '2011-01-01'), row('Q2', 'Saga', 'Saga Four', '', 4)];
  const all = pickFranchise(rows, {}, '2026-01-01');
  assert.deepEqual([all.name, all.status, all.planned, all.books.length], ['Saga', 'ongoing', 4, 3]);
  const main = pickFranchise(rows, {}, '2026-01-01', true);
  assert.deepEqual(main.books.map((b) => b.title), ['Saga One', 'Saga: Two']);
  assert.equal(partOf(main, { title: 'Saga: Two' }).n, 2);
  assert.equal(pickFranchise([row('Q3', 'Solo', 'Only one', '2010-01-01')]), null);
  assert.equal(pickFranchise(undefined), null);
});

test('seasons: only the right show, future seasons are not aired', async () => {
  const { findSeasons } = await import('../public/js/franchise.js');
  const show = { name: 'Arcane: League of Legends', status: 'Running', _embedded: { seasons: [{ number: 1, episodeOrder: 9, premiereDate: '2021-11-06' }, { number: 2, episodeOrder: null, premiereDate: '2030-01-01' }], nextepisode: { airdate: '2030-01-01', season: 2, number: 1 } } };
  const f = async () => ({ ok: true, json: async () => show });
  const d = await findSeasons({ title: 'Аркейн', titleEn: 'Arcane' }, f, '2026-01-01');
  assert.deepEqual(d.seasons.map((s) => s.aired), [true, false]);
  assert.equal(d.next.date, '2030-01-01');
  assert.equal(await findSeasons({ title: 'Dark' }, f), null);
});

test('wikipedia requests: one at a time, retried on 429, failures are reported', async () => {
  const { getJSON } = await import('../public/js/posters.js');
  let live = 0, peak = 0, calls = 0;
  const f = async (u) => { calls++; live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 2)); live--; const bad = u.endsWith('bad') || (u.endsWith('once') && calls === 1); return bad ? { ok: false, status: 429 } : { ok: true, status: 200, json: async () => ({ u }) }; };
  const base = 'https://ru.wikipedia.org/w/';
  assert.ok((await getJSON(`${base}once`, f)).u);
  await Promise.all([1, 2, 3].map((i) => getJSON(base + i, f)));
  assert.equal(peak, 1);
  const before = wikiQueue.failed;
  assert.equal(await getJSON(`${base}bad`, f), null);
  assert.equal(wikiQueue.failed, before + 1);
  const { findFranchise } = await import('../public/js/franchise.js');
  await assert.rejects(findFranchise('films', { title: 'X' }, async () => ({ ok: false, status: 429 })), /unavailable/);
});

test('genre variants share a key', async () => {
  const { genreKey } = await import('../public/js/insights.js');
  for (const [a, b] of [['драма', 'драмы'], ['боевик', 'боевики'], ['комедия', 'комедии'], ['thriller', 'thrillers']]) assert.equal(genreKey(a), genreKey(b));
  assert.notEqual(genreKey('драма'), genreKey('детектив'));
  assert.equal(genreKey('рпг'), 'рпг');
});

test('sharing: keys, links and what the public card reveals', async () => {
  const { KEY_RE, accessOf, buildCard, cardPoster, newKey, parseLink } = await import('../public/js/share.js');
  const keys = new Set(Array.from({ length: 200 }, newKey));
  assert.equal(keys.size, 200);
  for (const k of keys) assert.match(k, KEY_RE);
  const k = newKey();
  assert.deepEqual(parseLink(['l', 'Uid1', k, 'films']), { uid: 'Uid1', key: k });
  for (const bad of [['l', 'Uid1', 'short'], ['l', '../x', k], ['x', 'Uid1', k], ['l']]) assert.equal(parseLink(bad), null);
  assert.deepEqual([null, { public: true }, { access: 'link', public: false }, { access: 'zzz' }].map(accessOf), ['closed', 'handle', 'link', 'closed']);
  const ok = 'https://covers.openlibrary.org/b/id/1-L.jpg';
  assert.equal(cardPoster(ok), ok);
  for (const bad of ['http://covers.openlibrary.org/x', 'https://evil.example/log.png', 'https://notfantlab.ru/x', '']) assert.equal(cardPoster(bad), '');
  const e = (title, v) => ({ id: title, values: { title, status: 'дочитал', notes: 'СЕКРЕТ', date: '2026-01-01', ...v } });
  const card = buildCard({ name: 'Аня', handle: 'anya' }, { books: [e('A', { overall: 9, poster: 'https://evil.example/a.png' }), e('B', { overall: 7, poster: ok }), e('P', { status: 'в планах' })], films: [e('Скрытый', { overall: 10 })] }, ['films']);
  assert.deepEqual(card, { name: 'Аня', handle: 'anya', prime: 'books', counts: { books: 2 }, top: [{ title: 'B', poster: ok }, { title: 'A', poster: '' }] });
});

test('prime category: the picked one, else the fullest, never a hidden one', async () => {
  const { primeOf } = await import('../public/js/share.js');
  assert.equal(primeOf('games', { films: 9, games: 1 }), 'games');
  assert.equal(primeOf('', { films: 2, books: 5 }), 'books');
  assert.equal(primeOf('games', { films: 2 }, ['games']), 'films');
  assert.equal(primeOf('evil', {}), '');
});

test('search: exact first, then wrong layout and typos, never unrelated', async () => {
  const { distance, searchEntries } = await import('../public/js/search.js');
  const list = ['Голодные игры', 'Дюна', 'Человек, который изменил всё', 'Чёрное зеркало'].map((title) => ({ values: { title, notes: 'Хорошо', titleEn: title === 'Дюна' ? 'Dune' : '' } }));
  const find = (q) => { const r = searchEntries(list, q); return [r.list.map((e) => e.values.title), r.fuzzy]; };
  assert.deepEqual(find('игры'), [['Голодные игры'], false]);
  assert.deepEqual(find('черное'), [['Чёрное зеркало'], false]);
  assert.deepEqual(find('l.yf'), [['Дюна'], true]);       // English layout
  assert.deepEqual(find('x`hyjt'), [['Чёрное зеркало'], true]);
  assert.deepEqual(find('вгту'), [['Дюна'], true]);       // Russian layout for "dune"
  assert.deepEqual(find('голдоные'), [['Голодные игры'], true]);
  assert.deepEqual(find('челавек изменил'), [['Человек, который изменил всё'], true]);
  assert.deepEqual(find('матрица'), [[], false]);
  assert.deepEqual(find('юю'), [[], false]);
  assert.equal(find('  ')[0].length, 4);
  assert.equal(distance('abcd', 'abdc', 2), 1);
});

test('installable: manifest icons exist and match what is declared', () => {
  const m = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  for (const i of m.icons) {
    const png = readFileSync(new URL(`../public${i.src}`, import.meta.url));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, i.sizes);
  }
  for (const s of m.shortcuts) assert.ok(getCatalog(s.url.slice(2)));
});

test('lists, favourites and goals: cleaning, moving, card and backup round trip', async () => {
  const L = await import('../public/js/lists.js');
  const { buildBackup, parseBackup, planRestore } = await import('../public/js/backup.js');
  const { buildCard } = await import('../public/js/share.js');
  assert.deepEqual(L.cleanList({ name: '  Топ   10 ', items: ['films:a', 'films:a', 'evil:x', 'books:../x', 5], ranked: 1 }), { name: 'Топ 10', items: ['films:a'], ranked: false });
  assert.equal(L.cleanList({ name: ' ' }), null);
  assert.deepEqual(L.moveItem(['a', 'x', 'b'], 'b', -1, ['a', 'b']), ['b', 'x', 'a']); // hidden x stays put
  assert.deepEqual(L.moveItem(['a', 'b'], 'a', -1), ['a', 'b']);
  const e = (id, title, v = {}) => ({ id, createdAt: 1, values: { title, status: 'досмотрел', ...v } });
  const films = [e('a', 'A', { date: '2026-01-02', overall: '5' }), e('b', 'B', { date: '2026-03-02', status: 'бросил' }), e('c', 'C', { date: '2025-03-02', overall: '10' }), e('d', 'D', { date: '2026-05-02', status: 'в планах' })];
  assert.equal(L.goalDone(films, 2026), 1);
  assert.deepEqual(L.cleanGoals({ 2026: { films: '12', evil: 3, books: -4 }, x: { films: 1 } }), { 2026: { films: 12 } });
  assert.deepEqual(buildCard({}, { films }, [], ['films:a', 'films:gone']).top.map((x) => x.title), ['A']);
  assert.deepEqual(buildCard({}, { films }, []).top.map((x) => x.title), ['C', 'A']);
  assert.deepEqual(buildCard({}, { films }, ['films'], ['films:a']).top, []);
  const extras = { lists: [{ id: 'L1', name: 'Топ', items: ['films:a', 'films:c'], ranked: true }], pins: ['films:a'], goals: { 2026: { films: 12 } } };
  const b = parseBackup(buildBackup({ films }, 1, extras));
  assert.deepEqual({ lists: b.lists, pins: b.pins, goals: b.goals }, extras);
  const plan = planRestore(b, { films: [e('a2', 'A')] }); // the same film now has another id
  assert.deepEqual(plan.lists[0].items, ['films:a2', 'films:c']);
  assert.deepEqual([plan.pins, plan.goals], [['films:a2'], extras.goals]);
  const same = planRestore(b, { films }, new Map(), false, extras);
  assert.deepEqual([same.lists, same.pins, same.goals], [[], null, null]);
});

test('index.html preloads every module, so nothing loads in a chain', async () => {
  const { withPreloads, modules } = await import('../scripts/stamp.mjs');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.equal(html, withPreloads(html), 'run: node scripts/stamp.mjs');
  assert.ok(modules().includes('js/firebase.js') && modules().includes('firebase-config.js') && modules().includes('js/i18n.js'));
});

test('prime catalog: comes first, and auto means the one with most finished entries', async () => {
  const { countsOf, primeFirst, primeOf } = await import('../public/js/share.js');
  const { CATALOGS } = await import('../public/js/catalogs.js');
  const order = (p) => primeFirst(CATALOGS, p).map((c) => c.id);
  assert.deepEqual(order('books'), ['books', 'films', 'series', 'games']);
  assert.deepEqual(order('games'), ['games', 'films', 'books', 'series']);
  assert.deepEqual(order(''), ['films', 'books', 'series', 'games']);
  const done = { values: { title: 'a', status: 'дочитал' } }, plan = { values: { title: 'b', status: 'в планах' } };
  const counts = countsOf({ films: [plan, plan, plan], books: [done, done], games: [done] }, ['games']);
  assert.deepEqual(counts, { books: 2 });
  assert.equal(primeOf('', counts), 'books');
});

test('made-up people: every entry is valid, counts and prime match, names cannot clash with real ones', async () => {
  const { mocCards, mocPerson, mocByHandle } = await import('../public/js/moc.js');
  const cards = mocCards();
  assert.equal(cards.length, 8);
  for (const c of CATALOGS) assert.equal(mocCards(c.id).length, 2, c.id);
  for (const card of cards) {
    assert.match(card.name, / moc$/);
    assert.doesNotMatch(card.handle, /^[a-z0-9_]{3,24}$/);
    const p = mocPerson(card.uid);
    assert.equal(mocByHandle(card.handle), p);
    for (const [cat, list] of Object.entries(p.entries)) for (const e of list) {
      const v = normalize(getCatalog(cat), e.values);
      for (const [k, x] of Object.entries(e.values)) assert.equal(String(v[k]), String(x), `${card.name} ${e.values.title} ${k}`);
      if (e.values.status === 'в планах') assert.equal(e.values.overall, undefined);
    }
    assert.equal(Math.max(...Object.values(card.counts)), card.counts[card.prime], `${card.name}: prime is the fullest`);
  }
});

test('language follows the device: Russian or English, whichever comes first, else English', async () => {
  const { deviceLang, getLang, setLang } = await import('../public/js/i18n.js');
  assert.equal(deviceLang(['ru-RU', 'en']), 'ru');
  assert.equal(deviceLang(['en-US', 'ru']), 'en');
  assert.equal(deviceLang(['tk', 'ru-RU', 'en']), 'ru');
  assert.equal(deviceLang(['de-DE']), 'en');
  const doc = globalThis.document; globalThis.document = { documentElement: {} };
  try { setLang('en'); assert.equal(getLang(), 'en'); setLang('ru'); assert.equal(getLang(), 'ru'); } finally { globalThis.document = doc; }
});

test('donation links: only real Stripe and PayPal pages', async () => {
  const { donateLinks } = await import('../public/js/donate.js');
  assert.deepEqual(donateLinks({ stripe: '', paypal: '' }), []);
  assert.deepEqual(donateLinks(undefined), []);
  assert.deepEqual(donateLinks({ stripe: 'https://buy.stripe.com/abc', paypal: 'https://paypal.me/someone' }).map((l) => l.name), ['Stripe', 'PayPal']);
  for (const stripe of ['http://buy.stripe.com/a', 'https://buy.stripe.com.evil.io/a', 'https://buy.stripe.com/test_a', 'javascript:alert(1)', 'https://u@buy.stripe.com/a']) assert.deepEqual(donateLinks({ stripe }), [], stripe);
});

test('the page itself is never kept by the browser cache, so a new version shows at once', () => {
  const { hosting } = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
  assert.equal(hosting.site, 'feltarchive');
  const root = hosting.headers.find((h) => h.source === '/');
  assert.equal(root?.headers.find((h) => h.key === 'Cache-Control')?.value, 'no-cache');
  assert.match(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), /fetch\(request\.url, \{ cache: 'no-cache'/);
});

test('English readers get English genres, names and only the right titles', async () => {
  const { genreKey, genreName } = await import('../public/js/genres.js');
  const { makerName, translit } = await import('../public/js/names.js');
  const { needsTranslation, translateNote } = await import('../public/js/translate.js');
  const { findEnglishTitle, findMakerEn, isPageOf, wikiQueue } = await import('../public/js/posters.js');
  const { setLang, getLang } = await import('../public/js/i18n.js');
  const { CATALOGS } = await import('../public/js/catalogs.js');
  const was = getLang();
  try {
    setLang('en');
    assert.deepEqual(['Боевики', 'документальные', 'янг-эдалт', 'тёмное фэнтези', 'редкость'].map(genreName), ['action', 'documentary', 'young adult', 'dark fantasy', 'редкость']);
    setLang('ru');
    assert.equal(genreName('Боевики'), 'Боевики');
  } finally { setLang(was); }
  assert.equal(genreKey('ya'), genreKey('молодежная литература'));
  assert.notEqual(genreKey('фэнтези'), genreKey('темное фэнтези'));

  assert.equal(makerName({ author: 'Наоми Новик', makerEn: 'Naomi Novik' }, 'en'), 'Naomi Novik');
  assert.equal(makerName({ author: 'Наоми Новик', makerEn: 'Naomi Novik' }, 'ru'), 'Наоми Новик');
  assert.equal(makerName({ developer: 'Анна Щукина' }, 'en'), 'Anna Shchukina');
  assert.equal(translit('Достоевский'), 'Dostoevsky');
  for (const c of CATALOGS) assert.ok(c.fields.filter((x) => x.type !== 'avg').length <= 40, c.id); // limit in firestore.rules

  assert.equal(isPageOf('The Last of Us', 'Создание игры «The Last of Us»'), false);
  assert.equal(isPageOf('Дюна (роман)', 'Дюна'), true);
  assert.equal(isPageOf('Sapiens', 'Sapiens. Краткая история человечества'), true);
  const wiki = (title, en) => async (url) => ({ ok: String(url).includes('ru.wikipedia'), status: 200, json: async () => ({ query: { pages: { 1: { index: 1, title, langlinks: [{ '*': en }] } } } }) });
  const gap = wikiQueue.gap; wikiQueue.gap = 0;
  try {
    assert.equal(await findEnglishTitle('films', { title: 'Создание игры «The Last of Us»' }, wiki('The Last of Us', 'The Last of Us')), null);
    assert.equal(await findEnglishTitle('films', { title: 'Игра на понижение' }, wiki('Игра на понижение (фильм)', 'The Big Short (film)')), 'The Big Short');
    assert.equal(await findMakerEn('films', { director: 'Федор Михайлович Достоевский' }, wiki('Достоевский, Фёдор Михайлович', 'Fyodor Dostoevsky')), 'Fyodor Dostoevsky');
    assert.equal(await findMakerEn('films', { director: 'Иван Петров' }, wiki('Сидоров, Олег', 'Oleg Sidorov')), null);
  } finally { wikiQueue.gap = gap; }

  assert.equal(needsTranslation('chital knigu do etogo, poshlo horosho. mne ponravilsya henk', 'en'), true);
  assert.equal(needsTranslation('Плакала дважды', 'en'), true);
  assert.equal(needsTranslation('I loved the ending and the music was great', 'en'), false);
  assert.equal(needsTranslation('Плакала дважды', 'ru'), false);
  assert.equal(await translateNote('Хорошо', 'en', async () => '```json\n{"text":"Good"}\n```'), 'Good');
  await assert.rejects(translateNote('Хорошо', 'en', async () => 'sorry'));
});

test('feedback link takes only a plain address', async () => {
  const { feedbackLink } = await import('../public/js/donate.js');
  assert.equal(feedbackLink('me@example.com', 'Hi there'), 'mailto:me@example.com?subject=Hi%20there');
  for (const bad of ['', undefined, 'me@example', 'me@example.com?bcc=x@y.zz', 'javascript:alert(1)']) assert.equal(feedbackLink(bad, 'x'), '');
});

test('WebKit is recognised, Chrome is not', async () => {
  const { isWebKit } = await import('../public/js/webkit.js');
  const base = 'Mozilla/5.0 (X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
  assert.equal(isWebKit(`${base}Version/26.0 Safari/605.1.15`), true);
  assert.equal(isWebKit(`${base}CriOS/140.0 Mobile/15E148 Safari/604.1`), true); // Chrome on iPhone
  assert.equal(isWebKit(`${base}Chrome/140.0.0.0 Safari/537.36`), false);
  assert.equal(isWebKit('Mozilla/5.0 (X; rv:140.0) Gecko/20100101 Firefox/140.0'), false);
});

test('tour before sign-in: valid entries, a pick from liked genres, choices kept for one sign-in only', async () => {
  const { hasEN } = await import('../public/js/i18n.js');
  const w = await import('../public/js/welcome.js');
  const { WORKS } = await import('../public/js/works.js');
  for (const q of ['Найти следующий фильм', 'Найти следующую книгу', 'Найти следующий сериал', 'Найти следующую игру', 'Что из этого ты смотрел?', 'Что из этого ты читал?', 'Во что из этого ты играл?']) assert.ok(hasEN(q), q);
  for (const c of CATALOGS) {
    const keys = w.worksOf(c.id);
    assert.ok(keys.length >= 10, c.id);
    const list = w.toEntries(c.id, { [keys[0]]: { overall: 9, emotions: 10 }, [keys[1]]: {} });
    assert.equal(list.length, 1, 'unrated titles are not saved');
    assert.equal(Number(list[0].values.overall), 9);
    assert.equal(list[0].values.status, c.fields.find((f) => f.key === 'status').options[0]);
  }
  const liked = w.suggest('films', { inter: { overall: 10 } });
  assert.equal(liked.from, 'inter');
  assert.equal(WORKS[liked.key][0], 'films');
  assert.ok(WORKS[liked.key][4].includes(liked.genre));
  const hated = w.suggest('films', { inter: { overall: 1 } });
  assert.equal(hated.from, '');
  assert.doesNotMatch(WORKS[hated.key][4], /фантастика|драма/);
  assert.equal(w.topTaste('films', { inter: { overall: 8, plot: 6, emotions: 9 } }), 'emotions');
  assert.equal(w.topTaste('films', { inter: { overall: 8 } }), '');
  const mem = {}, had = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } } });
  const list = w.toEntries('films', { inter: { overall: 9 } });
  w.keepPending(list);
  assert.deepEqual(w.takePending(), JSON.parse(JSON.stringify(list)));
  assert.deepEqual(w.takePending(), [], 'used once');
  w.keepPending(list);
  assert.deepEqual(w.takePending(Date.now() + 2 * 3600e3), [], 'too old');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: had });
});

test('score strokes: a fast move still passes over every bar in between', async () => {
  const { between } = await import('../public/js/paint.js');
  const pts = between({ x: 0, y: 0 }, { x: 0, y: 300 });
  assert.deepEqual(pts.at(-1), { x: 0, y: 300 });
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i].y - pts[i - 1].y <= 6);
  assert.deepEqual(between({ x: 5, y: 5 }, { x: 5, y: 5 }), [{ x: 5, y: 5 }]);
});
