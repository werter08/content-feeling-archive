// Archive search: exact text first; when that finds nothing, a wrong keyboard
// layout ("l.yf" -> "дюна") and small typos ("голодныи егры") are forgiven.
const FIELDS = ['title', 'titleEn', 'makerEn', 'genre', 'author', 'developer', 'director', 'creator', 'notes', 'series', 'platform'];
const FUZZY = ['title', 'titleEn', 'makerEn', 'author', 'developer', 'director', 'creator', 'series'];
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`", RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
const swapLayout = (s) => [...s].map((c) => { const e = EN.indexOf(c), r = RU.indexOf(c); return e >= 0 ? RU[e] : r >= 0 ? EN[r] : c; }).join('');
const words = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Edit distance (swapped neighbours count as one), capped: returns max + 1 when larger. */
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(p[j] + 1, cur[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], p2[j - 2] + 1);
    }
    if (Math.min(...cur) > max) return max + 1;
    p2 = p; p = cur;
  }
  return p[b.length];
}

const slack = (w) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);
const near = (w, list) => list.some((x) => x.startsWith(w) || (slack(w) && (distance(w, x, slack(w)) <= slack(w) || (x.length > w.length && distance(w, x.slice(0, w.length), slack(w)) <= slack(w)))));

/** -> { list, fuzzy }: fuzzy is true when only similar entries were found. */
export function searchEntries(entries, query) {
  const q = norm(query).trim();
  if (!q) return { list: entries, fuzzy: false };
  const has = (s) => entries.filter((e) => FIELDS.some((k) => norm(e.values[k]).includes(s)));
  const exact = has(q);
  if (exact.length) return { list: exact, fuzzy: false };
  const swapped = norm(swapLayout(q));
  const other = swapped !== q && swapped.length > 1 ? has(swapped) : [];
  if (other.length) return { list: other, fuzzy: true };
  for (const s of new Set([q, swapped])) {
    const ws = words(s);
    if (!ws.length) continue;
    const list = entries.filter((e) => { const all = FUZZY.flatMap((k) => words(e.values[k])); return ws.every((w) => near(w, all)); });
    if (list.length) return { list, fuzzy: true };
  }
  return { list: [], fuzzy: false };
}
