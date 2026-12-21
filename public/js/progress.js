// "In progress" entries: which status means it, how far along, and the usual next step. Pure module.
import { normalize } from './catalogs.js';

export const PLANNED = 'в планах';
export const DROPPED = 'бросил';
export const ACTIVE = { films: 'смотрю', books: 'читаю', series: 'смотрю', games: 'играю' };
const ACTIVE_SET = new Set(Object.values(ACTIVE));

export const isActive = (v) => ACTIVE_SET.has(v?.status);
/** Really finished: not planned, not in progress, not dropped. */
export const isFinished = (v) => !isActive(v) && v?.status !== PLANNED && v?.status !== DROPPED;

const num = (x) => (Number(x) > 0 ? Number(x) : 0);

/** 0..100 when the total is known, else null. */
export function percent(catId, v) {
  if (catId !== 'books' || !num(v.pages) || !num(v.page)) return null;
  return Math.min(100, Math.round((num(v.page) / num(v.pages)) * 100));
}

/** Values after one step: next episode, another hour. */
export function step(catId, v) {
  if (catId === 'series') return { ...v, season: String(num(v.season) || 1), episode: String(num(v.episode) + 1) };
  if (catId === 'games') return { ...v, hours: String(num(v.hours) + 1) };
  return v;
}

/** Values once finished: final status, date, last page. */
export function finish(c, v, today) {
  const done = c.fields.find((f) => f.key === 'status').options[0];
  const out = { ...v, status: done, date: today };
  if (c.id === 'books' && num(v.pages)) out.page = v.pages;
  return normalize(c, out);
}
