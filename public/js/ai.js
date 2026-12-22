// AI fill of objective metadata (year, genre, author...).
//
// Prompt building and answer parsing are pure (tested in Node). The actual
// call goes through Firebase AI Logic, so no API key lives in this page.
// Only the title and already-known basic fields are sent: never scores or notes.
import { normalizeAI } from './catalogs.js';
import { findWork, getCycle } from './fantlab.js';
import { findFranchise, partOf } from './franchise.js';
import { findMakerEn, isPageOf } from './posters.js';
import { isCyrillic, makerOf } from './names.js';

const LANG_NAME = { ru: 'Russian', en: 'English' };

export function systemPrompt(lang = 'ru') {
  return `You fill objective metadata for a personal media catalog.
Rules:
- Reply with ONE JSON object only, no prose, no markdown.
- Use only the field keys you are given. Values are strings.
- Write values in ${LANG_NAME[lang] || 'Russian'} (genres in lowercase, comma-separated, 2-5 items).
- titleEn is the official English title (the original title if the work is English-language).
- Identify the work the user most likely means by the title they typed.
- If you are not confident about a value, use an empty string. Never guess years or names.`;
}
export const SYSTEM_PROMPT = systemPrompt('ru');

export function buildPrompt(c, title, known, extract, facts) {
  const lines = [`Тип: ${c.aiKind}`, `Название: ${title}`];
  for (const fl of c.fields) if (fl.ai && known[fl.key]) lines.push(`Уже известно — ${fl.label}: ${known[fl.key]}`);
  lines.push('', 'Заполни поля (key: описание):');
  for (const fl of c.fields) {
    if (!fl.ai) continue;
    let d = fl.label;
    if (fl.type === 'year') d += ' (4 цифры, год первого выхода)';
    if (fl.type === 'select') d += ` (строго одно из: ${fl.options.join(' / ')})`;
    if (fl.type === 'number') d += ' (только число)';
    if (fl.key === 'series') d += ' (формат "Серия #N", пусто если не серия)';
    if (fl.key === 'titleEn') d = 'официальное английское название (оригинальное, если произведение англоязычное)';
    lines.push(`- ${fl.key}: ${d}`);
  }
  if (facts) lines.push('', 'Проверенные данные об этой книге (Fantlab), опирайся на них:', facts);
  if (extract) lines.push('', 'Справка из Википедии (может быть про другое произведение — проверь):', extract);
  return lines.join('\n');
}

/** Tolerates code fences and text around the object; numbers/arrays become strings. */
export function parseAnswer(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('ответ ИИ не похож на JSON');
  const raw = JSON.parse(text.slice(s, e + 1));
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') out[k] = v;
    else if (typeof v === 'number') out[k] = String(Math.round(v));
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === 'string').join(', ');
  }
  return out;
}

/** Best-effort Wikipedia intro for grounding; resolves null on any failure. */
export async function wikipedia(query, lang = 'ru', fetchImpl = fetch) {
  const p = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: query,
    gsrlimit: '1', prop: 'extracts|langlinks', exintro: '1', explaintext: '1', exchars: '1200', lllang: 'en',
  });
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetchImpl(`https://${lang}.wikipedia.org/w/api.php?${p}`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const page = Object.values((await res.json())?.query?.pages || {})[0];
    if (!page?.extract) return null;
    const en = String(page.langlinks?.[0]?.['*'] || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    return { url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`, extract: page.extract, en };
  } catch {
    return null;
  }
}

/** Verified book facts from Fantlab: { values, facts, url } or null. */
export async function bookFacts(title, known, lang = 'ru', fetchImpl = fetch) {
  const w = await findWork({ title, titleEn: known.titleEn, author: known.author }, fetchImpl);
  if (!w) return null;
  const cycle = w.cycle ? await getCycle(w.cycle.id, fetchImpl) : null;
  const n = cycle?.books.find((b) => b.fid === w.id)?.n;
  const cycleName = lang === 'en' ? cycle?.original || cycle?.name : cycle?.name;
  const values = {};
  if (w.year) values.year = String(w.year);
  if (w.english && /[a-z]/i.test(w.original) && !/[а-яё]/i.test(w.original)) values.titleEn = w.original;
  if (w.author && lang !== 'en') values.author = w.author;
  if (cycleName && n) values.series = `${cycleName} #${n}`;
  const facts = [
    `Название: ${w.title}${w.original ? ` (${w.original})` : ''}`,
    w.author && `Автор: ${w.author}`,
    w.year && `Год: ${w.year}`,
    cycleName && n && `Серия: ${cycleName}, книга ${n}`,
    w.description && `Описание: ${w.description}`,
  ].filter(Boolean).join('\n');
  return { values, facts, authorEn: w.authorEn, url: w.url, cycle, n: n || null };
}

/**
 * Suggests values for the catalog's AI fields.
 * `generate(system, prompt)` returns the model's text (injected for testing).
 * Books are looked up on Fantlab first: its facts win over the model's answer.
 */
export async function fill(c, title, known, generate, fetchImpl = fetch, lang = 'ru') {
  title = String(title || '').trim();
  if (!title) throw new Error('Сначала введи название');
  if (title.length > 300) throw new Error('Слишком длинное название');
  const safeKnown = normalizeAI(c, known);
  const book = c.id === 'books' ? await bookFacts(title, safeKnown, lang, fetchImpl).catch(() => null) : null;
  let wiki = null;
  if (!book) {
    wiki = await wikipedia([title, c.aiKind, safeKnown.author].filter(Boolean).join(' '), 'ru', fetchImpl);
    // The search returns something even when there is no article: a page about another work only misleads.
    const page = wiki && decodeURIComponent(wiki.url.split('/wiki/')[1]).replace(/_/g, ' ');
    if (wiki && ![title, safeKnown.titleEn].some((x) => x && (isPageOf(page, x) || (wiki.en && isPageOf(wiki.en, x))))) wiki = null;
  }
  let values;
  try {
    values = normalizeAI(c, parseAnswer(await generate(systemPrompt(lang), buildPrompt(c, title, safeKnown, wiki?.extract, book?.facts))));
  } catch (err) {
    if (!book) throw err; // verified facts are still useful without the model
    values = {};
  }
  // Wikipedia's interlanguage link is the most reliable English title.
  if (wiki?.en && c.fields.some((f) => f.key === 'titleEn')) values.titleEn = normalizeAI(c, { titleEn: wiki.en }).titleEn || values.titleEn;
  if (book) Object.assign(values, normalizeAI(c, book.values));
  const who = makerOf({ ...safeKnown, ...values });
  if (isCyrillic(who)) {
    const makerEn = book?.authorEn || await findMakerEn(c.id, { ...safeKnown, ...values, title }, fetchImpl).catch(() => null);
    if (makerEn) values.makerEn = makerEn;
  }
  // Franchises come from Wikidata only: models tend to invent the numbering.
  if (c.id === 'films' || c.id === 'games') {
    const known = { title, titleEn: values.titleEn || safeKnown.titleEn };
    const fr = await findFranchise(c.id, known, fetchImpl).catch(() => null);
    const part = partOf(fr, known);
    if (part) values.series = `${(lang === 'en' && fr.original) || fr.name} #${part.n}`;
  }
  return { values, source: book?.url || wiki?.url || null, cycle: book?.cycle || null, n: book?.n || null };
}
