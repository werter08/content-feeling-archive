// Fiction / non-fiction for imported books: the AI proposes, the user confirms.
// Only titles, authors and genres are sent: never scores, notes or quotes.
import { getCatalog, scoreFields } from './catalogs.js';

export const KIND_SYSTEM = `You sort books into fiction and non-fiction.
Non-fiction: science, history, psychology, self-help, business, textbooks, programming, biographies, philosophy essays.
Fiction: novels, stories, fairy tales, plays, poems, myths retold as stories.
Reply with ONE JSON object only: {"nonfiction": [numbers of the non-fiction books]}. If unsure, leave the number out.`;

/** Books still without a type. Ones already rated by a fiction-only score (plot, hero…) are clearly fiction. */
export function unsorted(entries) {
  const only = scoreFields(getCatalog('books')).filter((f) => f.only === 'fiction');
  return entries.filter((e) => !e.values.kind && !only.some((f) => e.values[f.key]));
}

export const kindPrompt = (entries) => entries
  .map(({ values: v }, i) => `${i + 1}. ${[v.title, v.author, v.genre].filter(Boolean).join(' · ').slice(0, 300)}`).join('\n');

/** Ids of the books the model called non-fiction; numbers it made up are ignored. */
export function parseKinds(text, entries) {
  const s = String(text).indexOf('{'), e = String(text).lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('ответ ИИ не похож на JSON');
  const list = JSON.parse(String(text).slice(s, e + 1)).nonfiction;
  if (!Array.isArray(list)) throw new Error('ответ ИИ не похож на JSON');
  return new Set(list.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= entries.length).map((n) => entries[n - 1].id));
}
