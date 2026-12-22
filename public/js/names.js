// People's names for readers of the English titles.
const MAP = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };

/** Cyrillic to Latin letters, when nobody knows the English spelling. */
export const translit = (s) => String(s || '').replace(/(ый|ий)(?![а-яё])/gi, (m) => (m[0] === m[0].toUpperCase() ? 'Y' : 'y'))
  .replace(/[а-яё]/gi, (ch) => { const l = MAP[ch.toLowerCase()]; return ch === ch.toLowerCase() ? l : l.charAt(0).toUpperCase() + l.slice(1); });

export const makerOf = (v) => v.author || v.developer || v.director || v.creator || '';
export const isCyrillic = (s) => /[а-яё]/i.test(s || '');
export const makerName = (v, lang) => { const m = makerOf(v); return lang === 'en' && isCyrillic(m) ? v.makerEn || translit(m) : m; };
