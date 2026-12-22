// Catalog definitions and validation. Pure module: no Firebase, no DOM,
// so it runs in Node tests too.
//
// Column labels of films and books match the Google Sheets headers exactly,
// so CSV moves between the sheet and the app without remapping.

const T = 'text', TA = 'textarea', Y = 'year', N = 'number', D = 'date', S = 'score', SEL = 'select', AVG = 'avg', URL_T = 'url';

const f = (key, label, short, type, group, extra = {}) => ({ key, label, short: short || '', type, group, ...extra });
const ai = (fl) => ({ ...fl, ai: true });
const sel = (fl, ...options) => ({ ...fl, options });

export const FICTION = 'художественная';
export const NONFICTION = 'нон-фикшн';

const TITLE = 'Название';
const OVERALL = 'ОБЩАЯ оценка (1–10)';
const PACE = 'Темп (1 = тянется, 10 = летит)';
const AVG_L = 'Средняя по категориям';
const NOTES = 'Заметки: что понравилось / что нет';

export const LIMITS = { text: 200, textarea: 20000, rows: 10000 };

export const CATALOGS = [
  {
    id: 'films', title: 'Фильмы', singular: 'фильм', dateFormat: 'iso', aiKind: 'фильм',
    fields: [
      f('title', TITLE, '', T, 'basic'),
      ai(f('year', 'Год выхода', 'Год', Y, 'basic')),
      f('date', 'Дата просмотра', 'Посмотрел', D, 'meta'),
      ai(f('genre', 'Жанр / теги', 'Жанр', T, 'basic')),
      sel(f('status', 'Статус (досмотрел / бросил)', 'Статус', SEL, 'meta'), 'досмотрел', 'смотрю', 'бросил', 'в планах'),
      f('overall', OVERALL, 'Общая оценка', S, 'scores'),
      f('plot', 'Сюжет', '', S, 'scores'),
      f('cast', 'Герои / актёры', '', S, 'scores'),
      f('atmosphere', 'Атмосфера', '', S, 'scores'),
      f('pace', PACE, 'Темп', S, 'scores'),
      f('emotions', 'Эмоции (насколько зацепило)', 'Эмоции', S, 'scores'),
      f('humor', 'Юмор', '', S, 'scores'),
      f('romance', 'Романтика', '', S, 'scores'),
      f('visual', 'Визуал и музыка', '', S, 'scores'),
      f('originality', 'Оригинальность', '', S, 'scores'),
      f('more', 'Хочу ещё такое', '', S, 'scores'),
      f('rewatch', 'Пересмотрю бы?', '', S, 'scores'),
      f('avg', AVG_L, 'Средняя', AVG, 'scores'),
      f('where', 'Где смотрел', '', T, 'meta'),
      f('notes', NOTES, 'Заметки', TA, 'notes'),
      f('poster', 'Постер (ссылка)', 'Постер', URL_T, 'poster'),
      f('posterEn', 'Постер EN (ссылка)', 'Постер EN', URL_T, 'poster'),
      ai(f('titleEn', 'Английское название', 'English', T, 'basic')),
      ai(f('director', 'Режиссёр', '', T, 'basic')),
      f('series', 'Франшиза / №', 'Франшиза', T, 'basic'),
      f('makerEn', 'Имя автора EN', '', T, 'poster'),
    ],
  },
  {
    id: 'books', title: 'Книги', singular: 'книгу', dateFormat: 'dmy', aiKind: 'книга',
    fields: [
      f('title', TITLE, '', T, 'basic'),
      ai(f('author', 'Автор', '', T, 'basic')),
      ai(f('series', 'Серия / №', 'Серия', T, 'basic')),
      f('date', 'Дата окончания', 'Дочитал', D, 'meta'),
      ai(f('genre', 'Жанр / теги', 'Жанр', T, 'basic')),
      sel(f('status', 'Статус (дочитал / бросил)', 'Статус', SEL, 'meta'), 'дочитал', 'читаю', 'бросил', 'в планах'),
      f('overall', OVERALL, 'Общая оценка', S, 'scores'),
      f('plot', 'Сюжет', '', S, 'scores', { only: 'fiction' }),
      f('hero', 'Главный герой', '', S, 'scores', { only: 'fiction' }),
      f('growth', 'Прокачка / развитие ГГ', 'Развитие ГГ', S, 'scores', { only: 'fiction' }),
      f('romance', 'Романтическая линия', 'Романтика', S, 'scores', { only: 'fiction' }),
      f('world', 'Мир / магия / система', 'Мир / магия', S, 'scores', { only: 'fiction' }),
      f('pace', PACE, 'Темп', S, 'scores', { only: 'fiction' }),
      f('style', 'Стиль и язык', '', S, 'scores'),
      f('emotions', 'Эмоции (насколько зацепило)', 'Эмоции', S, 'scores', { only: 'fiction' }),
      f('ease', 'Лёгкость чтения', '', S, 'scores'),
      f('humor', 'Юмор', '', S, 'scores', { only: 'fiction' }),
      f('more', 'Хочу продолжение / ещё такое', 'Хочу ещё', S, 'scores', { nonfiction: { label: 'Хочу перечитать / ещё такое' } }),
      f('avg', AVG_L, 'Средняя', AVG, 'scores'),
      sel(f('format', 'Формат (бумага / электронка / аудио)', 'Формат', SEL, 'meta'), 'бумага', 'электронка', 'аудио'),
      f('notes', NOTES, 'Заметки', TA, 'notes'),
      f('poster', 'Постер (ссылка)', 'Постер', URL_T, 'poster'),
      f('posterEn', 'Постер EN (ссылка)', 'Постер EN', URL_T, 'poster'),
      ai(f('titleEn', 'Английское название', 'English', T, 'basic')),
      // New columns go last, so the columns of an existing sheet keep their places.
      ai(sel(f('kind', 'Тип книги', '', SEL, 'kind'), FICTION, NONFICTION)),
      f('useful', 'Польза (могу применить)', 'Польза', S, 'scores', { only: 'nonfiction' }),
      f('novelty', 'Новизна идей', '', S, 'scores', { only: 'nonfiction' }),
      f('depth', 'Глубина', '', S, 'scores', { only: 'nonfiction' }),
      f('evidence', 'Доказательность (факты и источники)', 'Доказательность', S, 'scores', { only: 'nonfiction' }),
      f('examples', 'Примеры и истории', '', S, 'scores', { only: 'nonfiction' }),
      f('structure', 'Структура (легко следить за мыслью)', 'Структура', S, 'scores', { only: 'nonfiction' }),
      f('concise', 'Без воды', '', S, 'scores', { only: 'nonfiction' }),
      f('impact', 'Повлияла на меня', '', S, 'scores', { only: 'nonfiction' }),
      f('page', 'Сейчас на странице', 'Страница', N, 'meta', { when: 'active' }),
      f('pages', 'Страниц всего', '', N, 'meta', { when: 'active' }),
      f('makerEn', 'Имя автора EN', '', T, 'poster'),
    ],
  },
  {
    id: 'series', title: 'Сериалы', singular: 'сериал', dateFormat: 'iso', aiKind: 'телесериал',
    fields: [
      f('title', TITLE, '', T, 'basic'),
      ai(f('year', 'Год выхода', 'Год', Y, 'basic')),
      ai(f('seasonsTotal', 'Сезонов всего', '', N, 'basic')),
      f('seasonsWatched', 'Сезонов просмотрено', '', N, 'meta'),
      f('date', 'Дата окончания', 'Досмотрел', D, 'meta'),
      ai(f('genre', 'Жанр / теги', 'Жанр', T, 'basic')),
      sel(f('status', 'Статус (досмотрел / смотрю / жду сезон / бросил)', 'Статус', SEL, 'meta'), 'досмотрел', 'смотрю', 'жду сезон', 'бросил', 'в планах'),
      f('overall', OVERALL, 'Общая оценка', S, 'scores'),
      f('plot', 'Сюжет', '', S, 'scores'),
      f('cast', 'Герои / актёры', '', S, 'scores'),
      f('atmosphere', 'Атмосфера', '', S, 'scores'),
      f('pace', PACE, 'Темп', S, 'scores'),
      f('emotions', 'Эмоции (насколько зацепило)', 'Эмоции', S, 'scores'),
      f('humor', 'Юмор', '', S, 'scores'),
      f('romance', 'Романтика', '', S, 'scores'),
      f('visual', 'Визуал и музыка', '', S, 'scores'),
      f('originality', 'Оригинальность', '', S, 'scores'),
      f('consistency', 'Ровность сезонов (не сдулся?)', 'Ровность сезонов', S, 'scores'),
      f('more', 'Хочу ещё такое', '', S, 'scores'),
      f('rewatch', 'Пересмотрю бы?', '', S, 'scores'),
      f('avg', AVG_L, 'Средняя', AVG, 'scores'),
      f('where', 'Где смотрел', '', T, 'meta'),
      f('notes', NOTES, 'Заметки', TA, 'notes'),
      f('poster', 'Постер (ссылка)', 'Постер', URL_T, 'poster'),
      f('posterEn', 'Постер EN (ссылка)', 'Постер EN', URL_T, 'poster'),
      ai(f('titleEn', 'Английское название', 'English', T, 'basic')),
      ai(f('creator', 'Создатель', '', T, 'basic')),
      f('season', 'Сейчас на сезоне', 'Сезон', N, 'meta', { when: 'active' }),
      f('episode', 'Сейчас на серии', 'Эпизод', N, 'meta', { when: 'active' }),
      f('makerEn', 'Имя автора EN', '', T, 'poster'),
    ],
  },
  {
    id: 'games', title: 'Игры', singular: 'игру', dateFormat: 'iso', aiKind: 'видеоигра',
    fields: [
      f('title', TITLE, '', T, 'basic'),
      ai(f('year', 'Год выхода', 'Год', Y, 'basic')),
      ai(f('developer', 'Разработчик', '', T, 'basic')),
      ai(f('genre', 'Жанр / теги', 'Жанр', T, 'basic')),
      f('platform', 'Платформа (где играл)', 'Платформа', T, 'meta'),
      f('date', 'Дата прохождения', 'Прошёл', D, 'meta'),
      sel(f('status', 'Статус (прошёл / на 100% / играю / бросил)', 'Статус', SEL, 'meta'), 'прошёл', 'на 100%', 'играю', 'бросил', 'в планах'),
      f('hours', 'Часов наиграно', 'Часы', N, 'meta'),
      f('overall', OVERALL, 'Общая оценка', S, 'scores'),
      f('plot', 'Сюжет', '', S, 'scores'),
      f('gameplay', 'Геймплей', '', S, 'scores'),
      f('heroes', 'Герои', '', S, 'scores'),
      f('world', 'Мир / атмосфера', '', S, 'scores'),
      f('visual', 'Визуал', '', S, 'scores'),
      f('sound', 'Музыка и звук', '', S, 'scores'),
      f('pace', PACE, 'Темп', S, 'scores'),
      f('emotions', 'Эмоции (насколько зацепило)', 'Эмоции', S, 'scores'),
      f('balance', 'Сложность / баланс', '', S, 'scores'),
      f('originality', 'Оригинальность', '', S, 'scores'),
      f('more', 'Хочу ещё такое', '', S, 'scores'),
      f('replay', 'Перепройду бы?', '', S, 'scores'),
      f('avg', AVG_L, 'Средняя', AVG, 'scores'),
      f('notes', NOTES, 'Заметки', TA, 'notes'),
      f('poster', 'Постер (ссылка)', 'Постер', URL_T, 'poster'),
      f('posterEn', 'Постер EN (ссылка)', 'Постер EN', URL_T, 'poster'),
      ai(f('titleEn', 'Английское название', 'English', T, 'basic')),
      f('series', 'Франшиза / №', 'Франшиза', T, 'basic'),
      f('makerEn', 'Имя автора EN', '', T, 'poster'),
    ],
  },
];

export const getCatalog = (id) => CATALOGS.find((c) => c.id === id);
export const field = (c, key) => c.fields.find((x) => x.key === key);
/** 'fiction' (also when not set) or 'nonfiction'. */
export const kindOf = (values) => (values?.kind === NONFICTION ? 'nonfiction' : 'fiction');
/** Score fields of a catalog; with values, only those that apply to this book's type (overall first). */
export function scoreFields(c, values) {
  const all = c.fields.filter((x) => x.type === S);
  if (!values) return all;
  const kind = kindOf(values);
  const mine = all.filter((x) => !x.only || x.only === kind).map((x) => (x[kind] ? { ...x, short: '', ...x[kind] } : x));
  // Non-fiction: its own scores before the shared ones.
  return kind === 'fiction' ? mine : [...mine.filter((x) => x.key === 'overall'), ...mine.filter((x) => x.only), ...mine.filter((x) => !x.only && x.key !== 'overall')];
}

/** Validation error carrying a problem message per field key. */
export class ValidationError extends Error {
  constructor(problems) {
    super('invalid values: ' + Object.entries(problems).map(([k, v]) => `${k}: ${v}`).join('; '));
    this.problems = problems;
  }
}

/** Accepts 2026-12-05 or 5.12.2026 and returns ISO, or null. */
export function parseDate(v) {
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  let y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v))) [, d, mo, y] = m.map(Number);
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function formatDate(c, iso) {
  if (c.dateFormat !== 'dmy' || !iso) return iso || '';
  const [y, m, d] = iso.split('-');
  return d ? `${d}.${m}.${y}` : iso;
}

function normalizeValue(fl, raw) {
  let v = String(raw ?? '').trim();
  if (!v) return '';
  switch (fl.type) {
    case T: case SEL:
      v = v.split(/\s+/).join(' ');
      if ([...v].length > LIMITS.text) throw new Error(`длиннее ${LIMITS.text} символов`);
      if (fl.type === SEL) v = fl.options.find((o) => o.toLowerCase() === v.toLowerCase()) || v;
      if (fl.type === SEL && !fl.options.includes(v)) throw new Error(`допустимо: ${fl.options.join(', ')}`);
      return v;
    case TA:
      v = v.replace(/\r\n/g, '\n');
      if ([...v].length > LIMITS.textarea) throw new Error(`длиннее ${LIMITS.textarea} символов`);
      return v;
    case Y: {
      const y = Number(v);
      if (!/^\d{4}$/.test(v) || y < 1000 || y > 2100) throw new Error('нужен год из 4 цифр');
      return v;
    }
    case N: {
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0 || n > 1e6) throw new Error('нужно неотрицательное число');
      return String(n);
    }
    case D: {
      const d = parseDate(v);
      if (!d) throw new Error('нужна дата вида 2026-12-05 или 05.12.2026');
      return d;
    }
    case S: {
      if (!/^\d{1,2}$/.test(v) || Number(v) < 1 || Number(v) > 10) throw new Error('целое число от 1 до 10');
      return String(Number(v));
    }
    case URL_T: {
      let u;
      try { u = new URL(v); } catch { throw new Error('нужна ссылка https://…'); }
      if (u.protocol !== 'https:' || u.username || u.password) throw new Error('нужна ссылка https://…');
      if (v.length > 1000) throw new Error('слишком длинная ссылка');
      return u.toString();
    }
    default:
      return '';
  }
}

/**
 * Trims and validates values; drops unknown, computed and empty keys.
 * Throws ValidationError listing every bad field.
 */
export function normalize(c, input) {
  const out = {};
  const problems = {};
  for (const [key, raw] of Object.entries(input || {})) {
    const fl = field(c, key);
    if (!fl || fl.type === AVG) continue;
    try {
      const v = normalizeValue(fl, raw);
      if (v) out[key] = v;
    } catch (e) {
      problems[key] = e.message;
    }
  }
  if (Object.keys(problems).length) throw new ValidationError(problems);
  return out;
}

/** Keeps only valid AI-fillable fields; model output is untrusted. */
export function normalizeAI(c, input) {
  const out = {};
  for (const [key, raw] of Object.entries(input || {})) {
    const fl = field(c, key);
    if (!fl?.ai) continue;
    try {
      const v = normalizeValue(fl, raw);
      if (v) out[key] = v;
    } catch { /* drop invalid model output */ }
  }
  return out;
}

/**
 * Mean of all filled 1–10 scores, overall included, rounded to 0.1 —
 * the sheet's "Средняя по категориям" formula. null when nothing is scored.
 */
export function average(c, values) {
  const s = scoreFields(c, values).map((x) => Number(values[x.key])).filter((n) => n >= 1 && n <= 10);
  if (!s.length) return null;
  return Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10;
}

export const formatAvg = (n) => (n == null ? '' : n.toFixed(1).replace('.', ','));
