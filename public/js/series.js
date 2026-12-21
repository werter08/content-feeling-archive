// Book series: the AI lists the books of a series and whether it is finished.
// Only the series name, the book title and the author are sent. Results are
// cached on the device for 30 days, so a detail view costs one AI call per series.
import { bestMatch } from './posters.js';

export const SERIES_TTL = 30 * 24 * 3600 * 1000;
const MAX_BOOKS = 30;

/** Catalogs whose entries can form a series, and how to talk about them (keys for t()). */
export const SERIAL = {
  books: { noun: 'book', ru: ['книга', 'книги', 'книг'], en: ['book', 'books'], nth: 'Книга {n} из {m}', done: 'прочитано {n}', doneOf: 'прочитано {n} из {m}', mark: 'Прочитано' },
  films: { noun: 'film', ru: ['фильм', 'фильма', 'фильмов'], en: ['film', 'films'], nth: 'Фильм {n} из {m}', done: 'просмотрено {n}', doneOf: 'просмотрено {n} из {m}', mark: 'Просмотрено' },
  games: { noun: 'video game', ru: ['игра', 'игры', 'игр'], en: ['game', 'games'], nth: 'Игра {n} из {m}', done: 'пройдено {n}', doneOf: 'пройдено {n} из {m}', mark: 'Пройдено' },
};

export const SERIES_SYSTEM = `You are a precise bibliographic assistant for book series.
Answer with JSON only. Use only facts you are sure of; never invent books.
Count only the main numbered books, not novellas or companion books.`;
/** Same rules for film and game franchises. */
export const seriesSystem = (catId) => (catId === 'books' ? SERIES_SYSTEM : `You are a precise assistant for ${SERIAL[catId].noun} franchises.
Answer with JSON only. Use only facts you are sure of; never invent titles.
Count only the main entries, not shorts, spin-offs or remasters.`);

/** "Эмпирей #1" -> { name: 'Эмпирей', n: 1 } */
export function parseSeriesField(s) {
  const raw = String(s || '').trim();
  if (!raw) return null;
  const m = raw.match(/^(.*?)[\s,.(]*(?:#|№|кн\.?|книга|book|vol\.?|том)?\s*(\d{1,3})\)?\s*$/i);
  if (m && m[1].trim()) return { name: m[1].trim(), n: Number(m[2]) };
  return { name: raw, n: null };
}

export function seriesPrompt(values, lang = 'ru', catId = 'books') {
  const noun = SERIAL[catId].noun;
  const ser = parseSeriesField(values.series);
  return [
    `Series: ${ser?.name || values.series}`,
    `One of its ${noun}s: ${values.title}${values.titleEn ? ` (${values.titleEn})` : ''}`,
    values.author ? `Author: ${values.author}` : '',
    '',
    `Return {"name": "<series name in ${lang === 'en' ? 'English' : 'Russian'}>", "original": "<series name in the original language>",`,
    ` "status": "finished" | "ongoing" | "unknown", "planned": <total number of main ${noun}s announced, or null>,`,
    ` "books": [{"n": 1, "title": "<title in ${lang === 'en' ? 'English' : 'Russian'}, the official translation if it exists>", "original": "<original title>", "year": <first publication year or null>}]}`,
    `List only ${noun}s that are already released, in order.`,
  ].filter((x) => x !== '').join('\n');
}

const cleanStr = (v, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Validates the model's answer. Throws when there is nothing usable. */
export function parseSeries(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('bad-format');
  const raw = JSON.parse(text.slice(s, e + 1));
  const seen = new Set();
  const books = (Array.isArray(raw.books) ? raw.books : [])
    .map((b, i) => ({
      n: Number.isInteger(b?.n) && b.n > 0 && b.n < 200 ? b.n : i + 1,
      title: cleanStr(b?.title),
      original: cleanStr(b?.original),
      year: Number.isInteger(b?.year) && b.year > 1000 && b.year < 2200 ? b.year : null,
    }))
    .filter((b) => b.title && !seen.has(b.title.toLowerCase()) && seen.add(b.title.toLowerCase()))
    .slice(0, MAX_BOOKS)
    .sort((a, b) => a.n - b.n);
  if (!books.length) throw new Error('bad-format');
  const status = ['finished', 'ongoing'].includes(raw.status) ? raw.status : 'unknown';
  let planned = Number.isInteger(raw.planned) && raw.planned > 0 && raw.planned <= 200 ? raw.planned : null;
  if (planned && planned < books.length) planned = null;
  if (status === 'finished') planned = books.length;
  return { name: cleanStr(raw.name, 120), original: cleanStr(raw.original, 120), status, planned, books };
}

/** Index of the book that matches an entry (by Russian or original title). */
export const findBook = (series, values) => bestMatch(series.books, values);

export const seriesKey = (values, lang) => `series:${lang}:${(parseSeriesField(values.series)?.name || '').toLowerCase()}|${String(values.author || '').toLowerCase()}`;

/** Value for the "series" field; the name is cut so that the number always fits. */
export function seriesField(name, n) {
  const clean = String(name || '').replace(/\s+/g, ' ').replace(/\s*#\s*\d*\s*$/, '').trim().slice(0, 190).trim();
  return clean && n ? `${clean} #${n}` : clean;
}

/**
 * Starting point for turning picked books into one series: the name most of them
 * already have, and an order: known numbers stay, the rest fill the gaps by date read.
 * -> { name, items: [{ id, n }] } sorted by n.
 */
export function draftSeries(entries) {
  const names = new Map();
  for (const e of entries) {
    const s = parseSeriesField(e.values.series);
    if (s) { const k = s.name.toLowerCase(); names.set(k, { name: s.name, c: (names.get(k)?.c || 0) + 1 }); }
  }
  const name = [...names.values()].sort((a, b) => b.c - a.c)[0]?.name || '';
  const used = new Set();
  const items = entries.slice().sort((a, b) => (a.values.date || '9').localeCompare(b.values.date || '9')).map((e) => {
    const s = parseSeriesField(e.values.series);
    const n = s?.n && s.name.toLowerCase() === name.toLowerCase() && !used.has(s.n) ? s.n : null;
    if (n) used.add(n);
    return { id: e.id, n };
  });
  let next = 1;
  for (const it of items) if (!it.n) { while (used.has(next)) next++; it.n = next; used.add(next); }
  return { name, items: items.sort((a, b) => a.n - b.n) };
}

/** Numbers from a known list of the series, when it contains at least two of the picked books (or the only one). */
export function matchSeries(cycle, entries) {
  const nums = new Map();
  for (const e of entries) {
    const b = cycle?.books[bestMatch(cycle.books, e.values)];
    if (b) nums.set(e.id, b.n);
  }
  return nums.size >= Math.min(2, entries.length) ? nums : null;
}
