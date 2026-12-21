// Full backup: every catalog with scores and notes, plus saved quotes, in one JSON file. Pure module.
// The account (email, username, public flag) is never included.
import { CATALOGS, ValidationError, getCatalog, normalize } from './catalogs.js';
import { cleanGoals, cleanList, cleanRefs, refOf } from './lists.js';
import { cleanQuote, normTitle, quoteId } from './readera.js';

const APP = 'content-archive';
export const VERSION = 1;
export const REMIND_DAYS = 30;
const ID = /^[\w-]{1,128}$/;

/** Own lists, favourites and goals; everything is validated, broken parts are dropped. */
function cleanExtras(x) {
  const lists = (Array.isArray(x?.lists) ? x.lists : []).slice(0, 200).map((l) => { const c = cleanList(l); return c && ID.test(l.id || '') ? { id: l.id, ...c } : null; }).filter(Boolean);
  return { lists, pins: cleanRefs(x?.pins, 5), goals: cleanGoals(x?.goals) };
}

/** data: { catalogId: [{ id, values, createdAt, quotes? }] } */
export function buildBackup(data, now = Date.now(), extras = {}) {
  const catalogs = {};
  for (const c of CATALOGS) {
    catalogs[c.id] = (data[c.id] || []).map((e) => ({
      id: e.id, values: e.values, createdAt: e.createdAt,
      ...(e.quotes?.length ? { quotes: e.quotes.map(({ text, page, pos, src, at }) => ({ text, page, pos, src, at })) } : {}),
    }));
  }
  return JSON.stringify({ app: APP, version: VERSION, at: new Date(now).toISOString(), catalogs, ...cleanExtras(extras) }, null, 1);
}

export function countBackup(b) {
  let entries = 0, quotes = 0;
  for (const list of Object.values(b.catalogs)) for (const e of list) { entries++; quotes += e.quotes?.length || 0; }
  return { entries, quotes };
}

/** Drops invalid fields instead of refusing the whole entry. */
function lenient(c, raw) {
  const v = Object.fromEntries(Object.entries(raw || {}).filter(([, x]) => typeof x === 'string'));
  try { return normalize(c, v); } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    for (const k of Object.keys(e.problems)) delete v[k];
    return normalize(c, v);
  }
}

/** File text -> checked backup. The file is untrusted: everything is validated again. */
export function parseBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('Это не резервная копия архива'); }
  if (d?.app !== APP || typeof d.catalogs !== 'object' || !d.catalogs) throw new Error('Это не резервная копия архива');
  if (!(d.version <= VERSION)) throw new Error('Копия сделана в более новой версии');
  const catalogs = {};
  for (const [id, list] of Object.entries(d.catalogs)) {
    const c = getCatalog(id);
    if (!c || !Array.isArray(list)) continue;
    const seen = new Set();
    catalogs[id] = [];
    for (const e of list) {
      if (!ID.test(e?.id || '') || seen.has(e.id)) continue;
      const values = lenient(c, e.values);
      if (!values.title) continue;
      seen.add(e.id);
      const quotes = new Map();
      for (const q of Array.isArray(e.quotes) ? e.quotes : []) {
        const t = cleanQuote(typeof q?.text === 'string' ? q.text : '');
        if (!t) continue;
        quotes.set(quoteId(t), {
          qid: quoteId(t), text: t, src: q.src === 'readera' ? 'readera' : 'manual', at: Number(q.at) > 0 ? Math.round(Number(q.at)) : Date.now(),
          page: Number.isInteger(q.page) && q.page > 0 && q.page < 100000 ? q.page : null,
          pos: Number.isFinite(q.pos) && q.pos >= 0 && q.pos <= 1 ? q.pos : null,
        });
      }
      catalogs[id].push({ id: e.id, values, quotes: [...quotes.values()] });
    }
  }
  return { at: Date.parse(d.at) || null, catalogs, ...cleanExtras(d) };
}

const same = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => a[x] === b[x]); };

/**
 * What a restore would write. Nothing is ever deleted: missing entries and quotes come back;
 * entries that still exist change only with overwrite.
 * Lists come back when missing; favourites and goals only where there are none now.
 * quoteIds: Map entryId -> Set of quote ids already saved.
 */
export function planRestore(backup, current, quoteIds = new Map(), overwrite = false, extras = {}) {
  const plan = { catalogs: {}, add: 0, update: 0, quotes: 0, lists: [], pins: null, goals: null };
  const moved = new Map(); // entries that exist under another id now
  for (const [id, list] of Object.entries(backup.catalogs)) {
    const now = current[id] || [];
    const byId = new Map(now.map((e) => [e.id, e]));
    const key = (v) => `${normTitle(v.title)}|${normTitle(v.author)}|${v.year || ''}`;
    const byTitle = new Map(now.map((e) => [key(e.values), e])); // re-imported under a new id
    plan.catalogs[id] = [];
    for (const e of list) {
      const cur = byId.get(e.id) || byTitle.get(key(e.values));
      if (cur && cur.id !== e.id) moved.set(refOf(id, e.id), refOf(id, cur.id));
      const have = cur ? quoteIds.get(cur.id) || new Set() : new Set();
      const quotes = e.quotes.filter((q) => !have.has(q.qid));
      const update = !!cur && overwrite && !same(cur.values, e.values);
      if (cur && !update && !quotes.length) continue;
      if (!cur) plan.add++; else if (update) plan.update++;
      plan.quotes += quotes.length;
      plan.catalogs[id].push({ id: cur ? cur.id : e.id, create: !cur, values: !cur || update ? e.values : null, quotes });
    }
  }
  const fix = (refs) => [...new Set(refs.map((r) => moved.get(r) || r))];
  const now = cleanExtras(extras);
  const ids = new Set(now.lists.map((l) => l.id));
  plan.lists = (backup.lists || []).filter((l) => !ids.has(l.id)).map((l) => ({ ...l, items: fix(l.items) }));
  if (backup.pins?.length && !now.pins.length) plan.pins = fix(backup.pins);
  if (Object.keys(backup.goals || {}).length && !Object.keys(now.goals).length) plan.goals = backup.goals;
  return plan;
}
