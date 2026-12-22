// The tour before sign-in: pick a catalog, tap known titles, rate them, get a first pick.
// Nothing leaves the device until the visitor signs in and saves.
import { CATALOGS, field, getCatalog, normalize } from './catalogs.js';
import { genreKey, genreName } from './genres.js';
import { paintBars } from './paint.js';
import { WORKS, workValues } from './works.js';

export const MAX_PICKS = 3;
const PENDING_TTL = 3600e3; // someone else may use this device tomorrow
// The three scores asked in the tour; the rest wait in the archive.
const ASK = { films: ['plot', 'emotions', 'atmosphere'], books: ['plot', 'emotions', 'world'], series: ['plot', 'emotions', 'atmosphere'], games: ['gameplay', 'emotions', 'world'] };
const KNOWN = { films: 'Что из этого ты смотрел?', books: 'Что из этого ты читал?', series: 'Что из этого ты смотрел?', games: 'Во что из этого ты играл?' };

export const worksOf = (cat) => Object.keys(WORKS).filter((k) => WORKS[k][0] === cat);
const genres = (key) => new Set(WORKS[key][4].split(',').map((g) => genreKey(g.trim())));

/**
 * The next title in the same catalog for these ratings ({ key: { overall } }): liked genres pull, disliked ones push away.
 * Returns { key, from, genre }; from and genre are empty when nothing rated high shares a genre.
 */
export function suggest(cat, ratings) {
  const rated = Object.entries(ratings).filter(([, r]) => r.overall);
  let best = null;
  for (const key of worksOf(cat)) {
    if (ratings[key]) continue;
    const own = genres(key);
    let score = 0, from = '', genre = '', top = 0;
    for (const [k, r] of rated) {
      const shared = WORKS[k][4].split(',').map((g) => g.trim()).filter((g) => own.has(genreKey(g)));
      const pull = (r.overall - 5.5) * shared.length;
      score += pull;
      if (pull > top) { top = pull; from = k; genre = shared[0]; }
    }
    if (!best || score > best.score) best = { key, from, genre, score };
  }
  return best && { key: best.key, from: best.from, genre: best.genre };
}

/** The category with the highest average over the rated titles, or '' when none was scored. */
export function topTaste(cat, ratings) {
  let best = '', max = 0;
  for (const k of ASK[cat]) {
    const n = Object.values(ratings).map((r) => r[k]).filter(Boolean);
    const avg = n.reduce((a, b) => a + b, 0) / n.length;
    if (n.length && avg > max) { max = avg; best = k; }
  }
  return best;
}

/** Rated titles as archive entries. */
export function toEntries(cat, ratings) {
  const c = getCatalog(cat);
  return Object.entries(ratings).filter(([, r]) => r.overall)
    .map(([key, r]) => ({ cat, values: normalize(c, { ...workValues(key), status: field(c, 'status').options[0], ...r }) }));
}

export function keepPending(entries) {
  try { localStorage.setItem('welcome', JSON.stringify({ at: Date.now(), entries })); } catch { /* storage may be unavailable */ }
}
/** Entries waiting for a sign-in; reading them clears them. */
export function takePending(now = Date.now()) {
  try {
    const p = JSON.parse(localStorage.getItem('welcome'));
    localStorage.removeItem('welcome');
    return p && now - p.at < PENDING_TTL && Array.isArray(p.entries) ? p.entries.filter((e) => getCatalog(e?.cat) && e.values?.title) : [];
  } catch { return []; }
}

export function createWelcome({ $, esc, icon, t, applyVars, posterHTML, showTitle, cTitle, label, signIn }) {
  const root = $('welcome');
  const fresh = () => ({ step: 0, cat: '', picks: [], at: 0, ratings: {} });
  let s = fresh();
  const poster = (key, opts) => posterHTML(workValues(key), { ring: false, ...opts });

  const steps = {
    cat: () => `<h1 tabindex="-1">${t('Что ты любишь больше всего?')}</h1>
      <div class="w-cats">${CATALOGS.map((c) => `<button type="button" class="w-cat" data-w-cat="${c.id}">
        <span class="w-fan">${worksOf(c.id).slice(0, 3).map((k) => poster(k, { eager: true })).join('')}</span><b>${esc(cTitle(c))}</b></button>`).join('')}</div>`,
    pick: () => `<h1 tabindex="-1">${t(KNOWN[s.cat])}</h1>
      <div class="w-grid">${worksOf(s.cat).slice(0, 10).map((k) => {
        const n = s.picks.indexOf(k) + 1;
        return `<button type="button" class="w-pick" data-w-pick="${k}" aria-pressed="${!!n}" aria-label="${esc(showTitle(workValues(k)))}">${poster(k, { eager: true })}<span class="w-tick">${icon('check')}</span></button>`;
      }).join('')}</div>`,
    rate: () => {
      const key = s.picks[s.at], v = workValues(key), r = s.ratings[key] || {}, c = getCatalog(s.cat);
      return `<div class="w-rate"><div class="w-art">${poster(key, { cls: 'd-poster', eager: true })}<span class="w-stamp" id="wStamp" ${r.overall ? '' : 'hidden'}>${r.overall || ''}</span></div>
        <div class="w-form"><p class="w-name">${esc(showTitle(v))}</p><h1 tabindex="-1">${t('Как это ощущалось?')}</h1>
          <div class="w-nums" role="group" aria-label="${esc(t('Общая оценка'))}">${numbers('overall', r.overall)}</div>
          <div class="w-more" ${r.overall ? '' : 'inert'}>${ASK[s.cat].map((k) => `<div class="w-row"><span>${esc(label(field(c, k)))}</span><div class="w-bar" role="group" aria-label="${esc(label(field(c, k)))}">${numbers(k, r[k])}</div><b>${r[k] || '–'}</b></div>`).join('')}</div>
        </div></div>`;
    },
    done: () => {
      const rated = s.picks.filter((k) => s.ratings[k]?.overall), next = suggest(s.cat, s.ratings), v = workValues(next.key), taste = topTaste(s.cat, s.ratings);
      return `<h1 tabindex="-1">${t('Твой архив уже начался')}</h1>
        <div class="w-done"><section class="w-mine"><div class="w-shelf">${rated.map((k) => posterHTML({ ...workValues(k), overall: s.ratings[k].overall }, { eager: true })).join('')}</div>
          ${taste ? `<p class="w-taste">${t('Больше всего цепляет')}<b>${esc(label(field(getCatalog(s.cat), taste)))}</b></p>` : ''}</section>
        <section class="w-next">${poster(next.key, { cls: 'rec-poster', eager: true })}<div><p class="w-name">${t('Попробуй дальше')}</p><h2>${esc(showTitle(v))}</h2>
          <p class="w-why">${esc(next.from ? t('Общее с «{t}»: {g}', { t: showTitle(workValues(next.from)), g: genreName(next.genre) }) : t('Кое-что другое, для контраста'))}</p></div></section></div>`;
    },
  };
  const ORDER = ['cat', 'pick', 'rate', 'done'];

  function numbers(k, val) {
    return Array.from({ length: 10 }, (_, i) => `<button type="button" data-w-score="${k}" data-n="${i + 1}" aria-pressed="${val === i + 1}" class="${val > i ? 'on' : ''}" aria-label="${i + 1}">${k === 'overall' ? i + 1 : ''}</button>`).join('');
  }
  const ready = () => ({ cat: true, pick: s.picks.length > 0, rate: !!s.ratings[s.picks[s.at]]?.overall, done: true })[ORDER[s.step]];

  function renderFoot() {
    const name = ORDER[s.step];
    $('wDots').innerHTML = ORDER.map((_, i) => `<i class="${i <= s.step ? 'on' : ''}"></i>`).join('');
    $('wNext').hidden = name === 'cat';
    $('wNext').disabled = !ready();
    $('wNext').textContent = name === 'done' ? t('Сохранить и войти через Google')
      : name === 'pick' ? (s.picks.length ? t('Дальше · {n} из {m}', { n: s.picks.length, m: MAX_PICKS }) : t('Выбери до {m}', { m: MAX_PICKS }))
      : t('Дальше');
  }
  function render(back = false) {
    if (s.cat) document.body.dataset.cat = s.cat; else delete document.body.dataset.cat;
    const body = $('wBody'), name = ORDER[s.step];
    root.dataset.step = name;
    body.className = `w-body${back ? ' back' : ''}${name === 'pick' && s.picks.length >= MAX_PICKS ? ' full' : ''}`;
    body.innerHTML = steps[name]();
    // Restart the entrance even when two steps in a row share a class.
    body.style.animation = 'none'; void body.offsetWidth; body.style.animation = '';
    applyVars(body);
    $('wMsg').textContent = '';
    renderFoot();
    scrollTo(0, 0);
    body.querySelector('h1')?.focus({ preventScroll: true });
  }
  function back() {
    if (ORDER[s.step] === 'rate' && s.at) { s.at--; render(true); return; }
    if (!s.step) { close(); return; }
    s.step--;
    if (ORDER[s.step] === 'cat') s = fresh();
    render(true);
  }
  async function forward() {
    const name = ORDER[s.step];
    if (name === 'done') {
      keepPending(toEntries(s.cat, s.ratings));
      $('wMsg').textContent = '';
      try { await signIn(); } catch (err) { takePending(); if (err.code !== 'auth/popup-closed-by-user') $('wMsg').textContent = err.message; }
      return;
    }
    if (name === 'rate' && s.at < s.picks.length - 1) s.at++; else { s.step++; if (name === 'pick') s.at = 0; }
    render();
  }
  function open() { s = fresh(); $('signin').hidden = true; root.hidden = false; render(); }
  function close() { root.hidden = true; $('signin').hidden = false; delete document.body.dataset.cat; $('tryBtn').focus(); }

  function score(b) {
    const k = b.dataset.wScore, n = Number(b.dataset.n), r = (s.ratings[s.picks[s.at]] ||= {});
    r[k] = n;
    for (const x of b.parentElement.children) { x.classList.toggle('on', Number(x.dataset.n) <= n); x.setAttribute('aria-pressed', String(x === b)); }
    if (k === 'overall') {
      const st = $('wStamp');
      st.hidden = true; void st.offsetWidth; st.hidden = false; // replays the stamp
      st.textContent = n;
      $('wBody').querySelector('.w-more').inert = false;
    } else b.parentElement.nextElementSibling.textContent = n;
    renderFoot();
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'wBack') back();
    else if (b.id === 'wNext') forward();
    else if (b.dataset.wCat) { s.cat = b.dataset.wCat; s.step = 1; render(); }
    else if (b.dataset.wPick) {
      const k = b.dataset.wPick, i = s.picks.indexOf(k);
      if (i >= 0) { s.picks.splice(i, 1); delete s.ratings[k]; } else if (s.picks.length < MAX_PICKS) s.picks.push(k); else return;
      b.setAttribute('aria-pressed', String(i < 0));
      $('wBody').classList.toggle('full', s.picks.length >= MAX_PICKS);
      renderFoot();
    } else if (b.dataset.wScore) score(b);
  });
  paintBars($('wBody'), '.w-bar [data-w-score]', score);

  /** Real posters behind the headline instead of coloured cards. */
  function wall() {
    const cats = CATALOGS.map((c) => worksOf(c.id));
    $('wall').classList.add('live');
    $('wall').innerHTML = cats.map((list, i) => `<div class="w-col">${[0, 1].map(() => list.slice(i, i + 5).map((k) => poster(k, { eager: true })).join('')).join('')}</div>`).join('');
    applyVars($('wall'));
  }
  return { open, wall, hide: () => { root.hidden = true; } };
}
