// Smart import: any table (CSV/TSV/semicolon), JSON, or a plain list of titles.
// Known sheet headers map directly; otherwise the AI maps columns (it sees only the
// header and 5 sample rows) or, for free text, extracts entries in chunks.
// Every value still goes through normalize(), so nothing invalid gets saved.
import { LIMITS, ValidationError, normalize, parseDate } from './catalogs.js';

const MAX_TEXT = 200_000;
const CHUNK_LINES = 60;

/** Parses delimited text with quotes; the delimiter is sniffed from the first lines. */
export function parseDelimited(text) {
  const s = String(text).replace(/^\uFEFF/, '');
  const head = s.split(/\r?\n/).slice(0, 5).join('\n');
  const delim = [',', ';', '\t', '|'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Table from JSON: an array of objects (or {items:[...]}) becomes header + rows. */
function jsonTable(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const arr = Array.isArray(data) ? data : Object.values(data || {}).find(Array.isArray);
  if (!arr?.length || typeof arr[0] !== 'object') return null;
  const headers = [...new Set(arr.flatMap((o) => Object.keys(o || {})))];
  return [headers, ...arr.map((o) => headers.map((h) => (o?.[h] == null ? '' : typeof o[h] === 'object' ? JSON.stringify(o[h]) : String(o[h]))))];
}

const norm = (s) => String(s).trim().split(/\s+/).join(' ').toLowerCase();

/**
 * Decides what the input is. Returns
 *   { kind: 'table', table, mapping }  mapping[i] = field key | null (from known headers)
 *   { kind: 'list', lines }            free text, one item per line
 */
export function analyze(c, text) {
  text = String(text || '').trim();
  if (!text) throw new Error('Пустой файл');
  if (text.length > MAX_TEXT) throw new Error('Файл слишком большой (больше 200 000 символов)');
  const table = jsonTable(text) || parseDelimited(text);
  const isTable = table.length >= 2 && table[0].length >= 2 && table.slice(0, 6).every((r) => r.length >= 2);
  if (!isTable) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return { kind: 'list', lines };
  }
  if (table.length - 1 > LIMITS.rows) throw new Error(`Больше ${LIMITS.rows} строк`);
  const byLabel = new Map();
  for (const f of c.fields) {
    if (f.type === 'avg') continue;
    byLabel.set(norm(f.label), f.key);
    if (f.short) byLabel.set(norm(f.short), f.key);
    byLabel.set(norm(f.key), f.key);
  }
  const mapping = table[0].map((h) => byLabel.get(norm(h)) || null);
  return { kind: 'table', table, mapping, exact: mapping.filter(Boolean).length >= Math.min(3, table[0].length) && mapping.includes('title') };
}

const fieldList = (c) => c.fields.filter((f) => f.type !== 'avg')
  .map((f) => `- ${f.key}: ${f.label}${f.options ? ` (one of: ${f.options.join(', ')})` : ''}${f.type === 'score' ? ' (score)' : ''}`).join('\n');

export const MAP_SYSTEM = `You map the columns of a user's spreadsheet to the fields of a media catalog.
Answer with JSON only.`;

export function mapPrompt(c, table) {
  const sample = table.slice(0, 6).map((r) => r.map((x) => String(x).slice(0, 80)));
  return [
    `Catalog: ${c.aiKind}.`, 'Fields:', fieldList(c), '',
    'Spreadsheet header and up to 5 rows (JSON):', JSON.stringify(sample), '',
    'Return {"mapping": {"<column index>": "<field key or null>"}, "scoreMax": 5|10|100, "dateOrder": "dmy"|"mdy"|"ymd", "statusMap": {"<value seen in the file>": "<allowed status>"}}.',
    'Map a column only when you are confident. Each field key at most once. scoreMax is the top of the rating scale used in score columns.',
  ].join('\n');
}

export function parseMapAnswer(text, c, width) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('ИИ ответил не в том формате, попробуй ещё раз');
  const raw = JSON.parse(text.slice(s, e + 1));
  const keys = new Set(c.fields.filter((f) => f.type !== 'avg').map((f) => f.key));
  const used = new Set();
  const mapping = Array(width).fill(null);
  for (const [i, k] of Object.entries(raw.mapping || {})) {
    const idx = Number(i);
    if (Number.isInteger(idx) && idx >= 0 && idx < width && keys.has(k) && !used.has(k)) { mapping[idx] = k; used.add(k); }
  }
  const scoreMax = [5, 10, 100].includes(Number(raw.scoreMax)) ? Number(raw.scoreMax) : 10;
  const dateOrder = ['dmy', 'mdy', 'ymd'].includes(raw.dateOrder) ? raw.dateOrder : 'dmy';
  const statusMap = raw.statusMap && typeof raw.statusMap === 'object' ? raw.statusMap : {};
  return { mapping, scoreMax, dateOrder, statusMap };
}

function convertCell(f, v, opts) {
  v = String(v ?? '').trim();
  if (!v) return '';
  if (f.type === 'score') {
    const n = Number(v.replace(',', '.').replace(/\/.*$/, ''));
    if (!Number.isFinite(n)) return v;
    const max = opts.scoreMax || 10;
    return String(Math.min(10, Math.max(1, Math.round((n / max) * 10))));
  }
  if (f.type === 'date') {
    const m = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (m && opts.dateOrder === 'mdy') return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    return parseDate(v) || v;
  }
  if (f.type === 'year') return (v.match(/\d{4}/) || [v])[0];
  if (f.key === 'status') return opts.statusMap?.[v] || v;
  return v;
}

/** Applies a column mapping to every row; bad cells are dropped and reported. */
export function applyMapping(c, table, mapping, opts = {}) {
  const rows = [], warnings = [];
  table.slice(1).forEach((rec, i) => {
    const raw = {};
    rec.forEach((cell, j) => {
      const f = c.fields.find((x) => x.key === mapping[j]);
      if (f) raw[f.key] = convertCell(f, cell, opts);
    });
    const vals = safeNormalize(c, raw, `строка ${i + 2}`, warnings);
    if (vals) rows.push(vals);
  });
  return { rows, warnings };
}

function safeNormalize(c, raw, where, warnings) {
  let vals;
  try {
    vals = normalize(c, raw);
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    for (const [k, p] of Object.entries(e.problems)) { warnings.push(`${where}, ${k}: ${p}`); delete raw[k]; }
    vals = normalize(c, raw);
  }
  if (!vals.title) { if (Object.keys(vals).length) warnings.push(`${where}: нет названия, пропущена`); return null; }
  return vals;
}

export const LIST_SYSTEM = `You turn a user's free-form list into catalog entries.
Every line is usually one work, maybe with a score, year, date, status or a comment.
Answer with JSON only. Never invent works that are not in the text.`;

export function listPrompt(c, lines) {
  return [
    `Catalog: ${c.aiKind}.`, 'Fields:', fieldList(c), '',
    'Text:', lines.join('\n'), '',
    'Return {"items": [ {field key: value, ...} ]}, one object per work, keeping the user\'s titles as written.',
    'Scores must be converted to a 1–10 scale. A comment goes to "notes". Dates as YYYY-MM-DD.',
  ].join('\n');
}

/** Free text -> entries, calling the model once per chunk of lines. */
export async function importList(c, lines, generate, onProgress = () => {}) {
  const rows = [], warnings = [];
  const chunks = [];
  for (let i = 0; i < lines.length; i += CHUNK_LINES) chunks.push(lines.slice(i, i + CHUNK_LINES));
  for (const [n, chunk] of chunks.entries()) {
    onProgress(n + 1, chunks.length);
    const text = await generate(LIST_SYSTEM, listPrompt(c, chunk), { temperature: 0 });
    let items;
    try {
      const s = text.indexOf('{'), e = text.lastIndexOf('}');
      items = JSON.parse(text.slice(s, e + 1)).items;
    } catch {
      warnings.push(`часть ${n + 1}: ИИ ответил не в том формате`);
      continue;
    }
    for (const [j, it] of (Array.isArray(items) ? items : []).entries()) {
      if (!it || typeof it !== 'object') continue;
      const raw = {};
      for (const f of c.fields) if (f.type !== 'avg' && it[f.key] != null) raw[f.key] = convertCell(f, it[f.key], { scoreMax: 10 });
      const vals = safeNormalize(c, raw, `часть ${n + 1}, запись ${j + 1}`, warnings);
      if (vals) rows.push(vals);
    }
  }
  return { rows, warnings };
}
