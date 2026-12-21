// CSV import/export in the Google Sheets layout. Pure module.
import { LIMITS, ValidationError, average, formatAvg, formatDate, normalize } from './catalogs.js';

/** RFC 4180 parser: quoted fields, escaped quotes, newlines inside quotes, BOM. */
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const quote = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const norm = (s) => s.trim().split(/\s+/).join(' ').toLowerCase();

/**
 * Converts CSV text to normalized value maps. Unknown columns are ignored;
 * invalid cells are skipped and reported in warnings.
 */
export function importCSV(c, text) {
  const table = parseCSV(text);
  if (!table.length) throw new Error('Пустой файл');
  const byLabel = new Map(c.fields.map((fl) => [norm(fl.label), fl.key]));
  const cols = table[0].map((h) => byLabel.get(norm(h)) || null);
  if (!cols.some(Boolean)) throw new Error(`Это не похоже на таблицу «${c.title}»: не найдено ни одной знакомой колонки`);
  if (table.length - 1 > LIMITS.rows) throw new Error(`Больше ${LIMITS.rows} строк`);

  const rows = [], warnings = [];
  table.slice(1).forEach((rec, i) => {
    const raw = {};
    rec.forEach((cell, j) => { if (cols[j]) raw[cols[j]] = cell; });
    let vals;
    try {
      vals = normalize(c, raw);
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      for (const [k, p] of Object.entries(e.problems)) {
        warnings.push(`строка ${i + 2}, ${k}: ${p}`);
        delete raw[k];
      }
      vals = normalize(c, raw);
    }
    if (!Object.keys(vals).length) return;
    if (!vals.title) { warnings.push(`строка ${i + 2}: нет названия, пропущена`); return; }
    rows.push(vals);
  });
  return { rows, warnings };
}

/** Renders rows with the sheet headers; the average is recomputed. */
export function exportCSV(c, rows) {
  const lines = [c.fields.map((fl) => quote(fl.label)).join(',')];
  for (const v of rows) {
    lines.push(c.fields.map((fl) => {
      if (fl.type === 'avg') return quote(formatAvg(average(c, v)));
      if (fl.type === 'date') return quote(formatDate(c, v[fl.key]));
      return quote(v[fl.key] || '');
    }).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
