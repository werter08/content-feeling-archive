import { CATALOGS, FICTION, NONFICTION, ValidationError, average, field, getCatalog, kindOf, normalize, scoreFields } from './catalogs.js';
import { findFranchise, findSeasons, partOf } from './franchise.js';
import { genresOf } from './insights.js';
import { genreKey, genreName } from './genres.js';
import { isCyrillic, makerName, makerOf } from './names.js';
import { needsTranslation, translateNote } from './translate.js';
import { DROPPED, finish, isActive, isFinished, percent, step } from './progress.js';
import { REMIND_DAYS, buildBackup, countBackup, parseBackup, planRestore } from './backup.js';
import { PAGES, createMe } from './me.js';
import { searchEntries } from './search.js';
import { cleanGoals, cleanRefs, createLists, goalDone, goalOf, refOf } from './lists.js';
import { createPeople, createPersonDialog, likeHTML, toggleLike } from './people.js';
import { accessOf, buildCard, parseLink, countsOf, primeFirst, primeOf } from './share.js';
import { KIND_SYSTEM, kindPrompt, parseKinds, unsorted } from './bookkind.js';
import { exportCSV, importCSV } from './csv.js';
import { fill as aiFill } from './ai.js';
import { bestMatch, exactTitle, wikiQueue, autoPoster, configurePosters, displayURL, findEnglishTitle, findMakerEn, findPoster, findPosters, largeURL, posterOf, safeImageURL, sameTitle } from './posters.js';
import { findWork, getCycle, ownSeriesName, workCovers, queue as fantlabQueue } from './fantlab.js';
import { RATING_TTL, findRatings, ratingKey } from './ratings.js';
import { SERIAL, seriesSystem, SERIES_TTL, findBook, parseSeries, parseSeriesField, seriesKey, seriesPrompt, draftSeries, matchSeries, seriesField } from './series.js';
import { donateLinks, feedbackLink } from './donate.js';
import { openSheet } from './sheet.js';
import { paintBars } from './paint.js';
import { applyStatic, captureStatic, getLang, locale, plural, setLang, t } from './i18n.js';
import { ERAS, MOODS, PLANNED, SERIES_FILTERS, fitsSeriesFilter, seriesIds, buildRecPrompt, parseRecs, recSystem, recToValues, tasteEntries } from './recs.js';
import { MAP_SYSTEM, analyze, applyMapping, importList, mapPrompt, parseMapAnswer } from './smartimport.js';
import { READ as RE_READ, bookValues, cleanQuote, findExisting, normTitle, quoteId, readReadEraBackup } from './readera.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Scores are stored 1–10; a 5-point scale only changes display and input.
const per = () => (state.settings.scale === 5 ? 2 : 1);
const fmt1 = (n) => (n == null ? '—' : (n / per()).toFixed(1).replace('.', ','));
const dispScore = (v) => { const n = Number(v) / per(); return Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','); };
const label = (f) => t(f.short || f.label);
const cTitle = (c) => t(c.title);
const cSingular = (c) => t(c.singular);
const info = (text) => `<span class="info-w"><button type="button" class="info" aria-expanded="false" aria-label="${esc(t('Подробнее'))}">i</button><span class="tip" role="tooltip">${esc(text)}</span></span>`;
const icon = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be unavailable */ } },
};

let fb; // firebase.js module, loaded at boot
const state = {
  cat: null, prime: '', autoCat: null, // autoCat: opened by default, not chosen
  view: 'archive',
  page: null, // year | taste | lists | quotes | people, instead of a catalog view
  status: '',
  genres: [], // genre filter: entries must have all of them
  kind: '', // books: '' | fiction | nonfiction
  entries: {}, // catalog id -> entries (live from Firestore)
  unsub: [],
  editing: null, draft: {}, aiKeys: new Set(), dirty: false,
  detailId: null,
  lists: null, listId: null, // own lists (live) and the open one
  q: { id: null }, // quotes of the open book: { id, list, unsub, all }
  pendingDelete: null,
  mood: store.get('mood', 'similar'),
  recs: {}, // catalog id -> { items, mood, at }
  recsLoading: false,
  settings: { lang: 'auto', titles: '', theme: 'auto', scale: 10, ...store.get('settings', {}) },
  hidden: store.get('hidden', []), // catalogs switched off in settings
  profile: null,
  pub: null, // { uid, base, profile, card } when viewing someone else's archive
  recFilter: {}, // catalog id -> { seeds: [ids], era, wish }
};
/** Title in the language chosen in settings, falling back to the other one. */
const showTitle = (v) => (titlesLang() === 'en' && v.titleEn ? v.titleEn : v.title) || '';
const otherTitle = (v) => {
  const main = showTitle(v);
  const alt = main === v.title ? v.titleEn : v.title;
  return alt && alt.toLowerCase() !== main.toLowerCase() ? alt : '';
};
/** Titles follow the interface language until chosen separately. */
function titlesLang() { return state.settings.titles || getLang(); }
const cat = () => getCatalog(state.cat);
const readOnly = () => !!state.pub;
const hiddenCats = () => (state.pub ? state.pub.profile.hidden || [] : state.hidden);
const visibleCats = () => { const v = CATALOGS.filter((c) => !hiddenCats().includes(c.id)); return primeFirst(v.length ? v : CATALOGS, state.prime); };
/** The main catalog comes first and opens by default; "auto" is known once every catalog is loaded. */
function updatePrime() {
  const picked = (state.pub ? state.pub.profile.settings : state.settings)?.prime || '';
  const ids = CATALOGS.map((c) => c.id).filter((id) => !hiddenCats().includes(id));
  const loaded = ids.every((id) => state.entries[id]);
  if (loaded) state.prime = primeOf(picked, countsOf(state.entries, hiddenCats()), hiddenCats());
  else if (ids.includes(picked)) state.prime = picked;
  else if (!state.pub) state.prime = store.get('prime', '');
  if (loaded && !state.pub) store.set('prime', state.prime);
}
/** Opens the main catalog when the address names none. */
function openDefault() {
  updatePrime();
  selectCat(visibleCats()[0].id, 'archive');
  state.autoCat = state.cat;
}
/** The main catalog became known after the start: move there unless the person already went somewhere. */
function followPrime() {
  const was = state.prime;
  updatePrime();
  if (was === state.prime) return;
  if (state.autoCat && state.autoCat === state.cat && !state.page && state.view === 'archive' && !state.select && !$('q').value && !document.querySelector('dialog[open]')) openDefault();
  else renderTabs();
}
const isPlanned = (e) => e.values.status === PLANNED;
let peopleCtx, personDlg, lists;
let people; // open archives of others (people.js), created at boot
let me; // year / taste / quotes pages (me.js), created at boot

// ---------- shared bits ----------
// Stable hue offset per title so every generated poster keeps its own colour.
function hue(str) {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return Math.round((h % 997) * 137.508) % 360; // golden-angle spread
}

// Applies CSS variables after innerHTML (CSP forbids inline style attributes).
function applyVars(root) {
  for (const el of root.querySelectorAll('[data-w]')) el.style.width = el.dataset.w + '%';
  for (const el of root.querySelectorAll('[data-h]')) el.style.height = el.dataset.h + '%';
  for (const el of root.querySelectorAll('[data-hue]')) el.style.setProperty('--hue', el.dataset.hue);
  for (const el of root.querySelectorAll('[data-p]')) el.style.setProperty('--p', el.dataset.p);
  for (const el of root.querySelectorAll('[data-bg]')) el.style.backgroundImage = `url("${el.dataset.bg.replace(/["\\]/g, '')}")`;
}

/** Poster art: the real image when there is one, a generated cover otherwise. */
function posterHTML(v, { cls = '', ring = true, eager = false, extra = '' } = {}) {
  const full = safeImageURL(posterOf(v));
  const img = /\b(d|rec)-poster\b/.test(cls) ? largeURL(full) : displayURL(full);
  const score = Number(v.overall) || 0;
  return `<div class="poster ${cls}${img ? ' has-img' : ''}" data-hue="${hue(v.title)}">
    ${img ? `<img class="pimg" src="${esc(img)}" data-full="${esc(full)}" alt="" ${eager ? 'fetchpriority="high" ' : 'loading="lazy" '}decoding="async" referrerpolicy="no-referrer">` : ''}
    <span class="ptitle">${esc(showTitle(v))}</span>
    ${ring && score ? `<span class="ring" data-p="${score * 10}" aria-label="${esc(t('Общая оценка {n}', { n: dispScore(score) }))}"><b>${dispScore(score)}</b></span>` : ''}
    ${extra}
  </div>`;
}

function fmtDate(iso) {
  const [y, m, d] = (iso || '').split('-');
  return d ? `${d}.${m}.${y}` : iso || '';
}

function todayISO() {
  const d = new Date(); // local date, not UTC
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const creatorOf = (v) => makerName(v, titlesLang());

// ---------- navigation ----------
function renderTabs() {
  $('tabs').innerHTML = visibleCats().map((c) => {
    const n = state.entries[c.id]?.filter((e) => !isPlanned(e)).length;
    return `<button type="button" role="tab" data-cat="${c.id}" aria-selected="${!state.page && state.view === 'archive' && c.id === state.cat}">${esc(cTitle(c))}${n ? `<span class="n">${n}</span>` : ''}</button>`;
  }).join('');
}

let navReady = false; // true once the first screen is up
function syncHash() {
  const where = state.page ? { year: t('Итоги года'), taste: t('Мой вкус'), lists: t('Списки'), quotes: t('Цитаты'), people: t('Люди') }[state.page] : state.view === 'recs' ? t('Для тебя') : cTitle(cat());
  document.title = `${where} · ${t('Архив впечатлений')}`;
  const h = state.page ? (state.page === 'people' ? 'people' : `me/${state.page}${state.listId ? `/${state.listId}` : ''}`) : (state.pub ? `${state.pub.base}/` : '') + state.cat + (state.view === 'recs' ? '/recs' : '');
  if (location.hash.slice(1) === h) return;
  // Tabs and pages are steps for the Back button; the first screen and closed dialogs are not.
  history[navReady && !history.state?.dlg ? 'pushState' : 'replaceState'](null, '', '#' + h);
}

const filterMem = {};
function selectCat(id, view = state.view) {
  if (!visibleCats().some((c) => c.id === id)) id = visibleCats()[0].id;
  if (readOnly()) view = 'archive';
  if (state.cat !== id) { // every tab keeps its own filters while the app is open
    if (state.cat) filterMem[state.cat] = { status: state.status, kind: state.kind, genres: state.genres, q: $('q').value };
    const f = filterMem[id] || {};
    Object.assign(state, { status: f.status || '', kind: f.kind || '', genres: f.genres || [] });
    $('q').value = f.q || '';
  }
  if (state.select && (state.cat !== id || view !== 'archive')) setSelecting(false);
  state.cat = id;
  document.body.dataset.cat = id;
  $('readeraBtn').hidden = id !== 'books';
  $('kindBtn').hidden = id !== 'books';
  $('serBtn').hidden = !SERIAL[id];
  state.autoCat = null;
  setView(view, true);
}

function setView(view, force) {
  if (!force && view === state.view && !state.page) return;
  state.page = null;
  $('me').hidden = true;
  $('people').hidden = true;
  $('peopleBtn').setAttribute('aria-pressed', 'false');
  $('meSeg').hidden = true;
  $('recCats').hidden = view !== 'recs';
  $('recsNav').setAttribute('aria-pressed', String(view === 'recs'));
  document.body.dataset.view = view;
  $('meBtn').setAttribute('aria-pressed', 'false');
  state.view = view;
  syncHash();
  if (view === 'recs') $('recCats').innerHTML = visibleCats().map((c) => `<button type="button" data-rec-cat="${c.id}" aria-pressed="${c.id === state.cat}" aria-selected="${c.id === state.cat}">${esc(cTitle(c))}</button>`).join('');
  $('archive').hidden = view !== 'archive';
  $('recs').hidden = view !== 'recs';
  $('heroTitle').textContent = view === 'recs' ? t('Для тебя') : cTitle(cat());
  renderTabs();
  if (view === 'archive') renderArchive(); else renderRecs();
}

/** Year in review, taste profile or all quotes: pages over every catalog. */
function openPage(page, listId = null) {
  if (readOnly()) return;
  if (state.select) setSelecting(false);
  const again = state.page === page;
  const ppl = page === 'people';
  state.page = ppl || PAGES.includes(page) ? page : 'year';
  state.listId = state.page === 'lists' ? listId : null;
  syncHash();
  for (const id of ['archive', 'recs', 'recCats']) $(id).hidden = true;
  $('recsNav').setAttribute('aria-pressed', 'false');
  document.body.dataset.view = 'page';
  $('me').hidden = ppl;
  $('meSeg').hidden = ppl;
  $('people').hidden = !ppl;
  $('meBtn').setAttribute('aria-pressed', String(!ppl));
  $('peopleBtn').setAttribute('aria-pressed', String(ppl));
  for (const b of $('meSeg').querySelectorAll('[data-page]')) b.setAttribute('aria-selected', b.dataset.page === state.page);
  $('heroTitle').textContent = { year: t('Итоги года'), taste: t('Мой вкус'), lists: t('Списки'), quotes: t('Цитаты'), people: t('Люди') }[state.page];
  renderTabs();
  if (!ppl) me.render(); else if (again) people.render(); else people.open();
}

/** Opens an entry of any catalog on top of the current page. */
function openFrom(catId, id) {
  if (state.cat !== catId) { state.cat = catId; document.body.dataset.cat = catId; }
  state.status = ''; state.kind = ''; state.genres = []; $('q').value = '';
  openDetail(id);
}

// ---------- in progress ----------
const progressText = (c, v) => {
  if (c.id === 'books' && v.page) return v.pages ? t('стр. {n} из {m}', { n: v.page, m: v.pages }) : t('стр. {n}', { n: v.page });
  if (c.id === 'series' && (v.season || v.episode)) return [v.season && t('сезон {n}', { n: v.season }), v.episode && t('серия {n}', { n: v.episode })].filter(Boolean).join(', ');
  if (c.id === 'games' && v.hours) return t('{n} ч', { n: v.hours });
  return '';
};

function renderNow() {
  const c = cat();
  const list = $('q').value || state.status || state.kind || state.genres.length || state.select ? [] : (state.entries[c.id] || []).filter((e) => isActive(e.values))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  $('nowRow').hidden = !list.length;
  $('nowRow').innerHTML = list.length ? `<h2>${t('Продолжить')}</h2><div class="now-list">${list.map((e) => {
    const v = e.values;
    const p = percent(c.id, v);
    const text = progressText(c, v);
    const acts = readOnly() ? '' : `<div class="now-acts">
      ${c.id === 'books' ? `<label class="now-page"><span>${t('стр.')}</span><input type="number" min="0" max="${esc(v.pages || 99999)}" inputmode="numeric" data-now-page value="${esc(v.page || '')}" aria-label="${esc(t('Сейчас на странице'))}">${v.pages ? `<span>/ ${esc(v.pages)}</span>` : ''}</label>` : ''}
      ${c.id === 'series' || c.id === 'games' ? `<button type="button" class="sm" data-now="step">${c.id === 'series' ? t('+1 серия') : t('+1 час')}</button>` : ''}
      <button type="button" class="sm" data-now="done">${icon('check')}${esc(t('Готово'))}</button></div>`;
    return `<article class="now-card" data-id="${esc(e.id)}"><button type="button" class="now-open" data-now="open">${posterHTML(v, { cls: 'mini', ring: false })}
      <span><b>${esc(showTitle(v))}</b><small>${esc([creatorOf(v), c.id === 'books' ? (p != null ? `${p}%` : '') : text].filter(Boolean).join(' · ') || t(v.status))}</small></span></button>
      ${p != null ? `<i class="now-bar"><b data-w="${p}"></b></i>` : ''}${acts}</article>`;
  }).join('')}</div>` : '';
  applyVars($('nowRow'));
}

async function updateNow(id, make) {
  const c = cat();
  const e = (state.entries[c.id] || []).find((x) => x.id === id);
  if (!e) return null;
  try {
    const values = normalize(c, make(e.values));
    fb.updateEntry(c.id, id, values).catch((err) => toast(t('Не сохранилось: {e}', { e: err.message })));
    return { ...e, values };
  } catch (err) {
    toast(t('Не сохранилось: {e}', { e: Object.values(err.problems || {}).map((x) => t(x)).join('; ') || err.message }));
    return null;
  }
}

// ---------- archive ----------
function withAvg(c, e) { return { ...e, avg: average(c, e.values) }; }

function visibleEntries() {
  const c = cat();
  const num = (v) => (v == null || v === '' ? -1 : Number(v));
  const cmp = {
    date: (a, b) => (b.values.date || '').localeCompare(a.values.date || '') || b.createdAt - a.createdAt,
    overall: (a, b) => num(b.values.overall) - num(a.values.overall),
    avg: (a, b) => num(b.avg) - num(a.avg),
    title: (a, b) => showTitle(a.values).localeCompare(showTitle(b.values), getLang()),
  }[$('sort').value];
  const base = (state.entries[c.id] || [])
    .filter((e) => !(state.pendingDelete?.cat === c.id && state.pendingDelete.ids.includes(e.id)))
    .filter((e) => (state.status ? e.values.status === state.status : true))
    .filter((e) => !state.kind || kindOf(e.values) === state.kind)
    .filter((e) => !state.genres.length || state.genres.every((g) => genresOf(e.values).some((x) => genreKey(x) === g)));
  const found = searchEntries(base, $('q').value);
  state.fuzzy = found.fuzzy;
  return found.list
    .map((e) => withAvg(c, e))
    .sort(cmp);
}

// ---------- custom dropdowns (status filter, sort) ----------
// A pill button + popover list. Every option is always listed (empty ones dimmed),
// so the control never changes shape when data changes.
const statusTone = (o) => (!o ? 'all' : o === PLANNED ? 'plan' : o === DROPPED ? 'drop' : isActive({ status: o }) ? 'go' : 'done');

function ddHTML(name, label, opts, value, lead = '', multi = null) {
  const cur = multi ? { ...opts[0], text: multi.text } : opts.find((o) => o.v === value) || opts[0];
  const bare = ['status', 'kind'].includes(name) && !value; // an idle filter shows its name, not "everything"
  const sel = (o) => (multi ? (o.v ? multi.values.includes(o.v) : !multi.values.length) : o.v === cur.v);
  const on = name !== 'sort' && (multi ? multi.values.length > 0 : !!value); // sorting is not a filter
  return `<button type="button" class="dd-btn${on ? ' set clr' : ''}" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}: ${esc(cur.text)}">
      ${bare ? '' : lead || (cur.tone ? `<i class="dot ${cur.tone}"></i>` : '')}<span class="dd-t">${esc(bare ? label : cur.text)}</span>${cur.n != null && !bare ? `<span class="dd-n">${cur.n}</span>` : ''}${icon('down', 'ic dd-chev')}
    </button>${on ? `<button type="button" class="dd-x" aria-label="${esc(t('Убрать фильтр {f}', { f: cur.text }))}" title="${esc(t('Убрать фильтр'))}">${icon('x')}</button>` : ''}
    <div class="dd-pop" role="listbox" aria-label="${esc(label)}"${multi ? ' aria-multiselectable="true"' : ''} hidden>
      <div class="dd-h">${esc(label)}</div>
      ${opts.map((o) => `<button type="button" role="option" class="dd-o${o.n === 0 ? ' empty' : ''}" data-v="${esc(o.v)}" aria-selected="${sel(o)}">
        ${multi && o.v ? '<i class="box"></i>' : ''}${o.tone ? `<i class="dot ${o.tone}"></i>` : ''}<span>${esc(o.text)}</span>${o.n != null ? `<em>${o.n}</em>` : ''}${multi && o.v ? '' : icon('check', 'ic dd-ok')}</button>`).join('')}
      ${multi ? `<p class="dd-foot">${esc(t('Можно выбрать несколько: должны выполняться все'))}</p>` : ''}
    </div>`;
}

/** Genres of what is on screen, so every choice in the menu leads to something. */
function renderGenreDd(all) {
  const has = all.some((e) => e.values.genre);
  if (!has) state.genres = [];
  $('genreDd').hidden = !has;
  if (!has) return;
  const n = new Map(); // key -> count
  const name = new Map(); // key -> the usual spelling in the archive
  const uses = new Map();
  for (const e of all) for (const g of genresOf(e.values)) uses.set(g, (uses.get(g) || 0) + 1);
  for (const [g] of [...uses].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)) { const k = genreKey(g); if (!name.has(k)) name.set(k, genreName(g)); }
  for (const e of visibleEntries()) for (const k of new Set(genresOf(e.values).map(genreKey))) n.set(k, (n.get(k) || 0) + 1);
  for (const g of state.genres) if (!n.has(g)) n.set(g, 0);
  const on = (g) => state.genres.includes(g);
  const nm = (g) => name.get(g) || g;
  state.genreNames = name;
  const opts = [...n].sort((a, b) => on(b[0]) - on(a[0]) || b[1] - a[1] || nm(a[0]).localeCompare(nm(b[0]))).slice(0, 60);
  const text = !state.genres.length ? t('Жанр') : state.genres.length === 1 ? nm(state.genres[0]) : `${nm(state.genres[0])} +${state.genres.length - 1}`;
  $('genreDd').innerHTML = ddHTML('genre', t('Жанр'), [{ v: '', text: t('Любой жанр') }, ...opts.map(([g, k]) => ({ v: g, text: nm(g), n: k }))], '', icon('tag', 'ic dd-lead'), { values: state.genres, text });
  $('genreDd').querySelector('.dd-btn').classList.toggle('set', state.genres.length > 0);
}

function filterByGenre(g) {
  $('detail').close();
  selectCat(state.cat, 'archive');
  Object.assign(state, { status: '', kind: '', genres: [genreKey(g)] });
  $('q').value = '';
  renderArchive();
  $('genreDd').scrollIntoView({ block: 'center' });
}

function renderStatusChips() {
  const c = cat();
  const all = state.entries[c.id] || [];
  const opts = field(c, 'status')?.options || [];
  const count = (o) => all.filter((e) => e.values.status === o).length;
  $('statusDd').innerHTML = ddHTML('status', t('Статус'),
    [{ v: '', text: t('Все'), n: all.length, tone: 'all' }, ...opts.map((o) => ({ v: o, text: t(o), n: count(o), tone: statusTone(o) }))], state.status);
  // Type filter appears once there is something to tell apart.
  const nf = c.id === 'books' ? all.filter((e) => kindOf(e.values) === 'nonfiction').length : 0;
  if (!nf || nf === all.length) state.kind = '';
  $('kindDd').hidden = !nf || nf === all.length;
  if (!$('kindDd').hidden) {
    $('kindDd').innerHTML = ddHTML('kind', t('Тип книги'), [{ v: '', text: t('Любой тип'), n: all.length },
      { v: 'fiction', text: t('Художественные'), n: all.length - nf }, { v: 'nonfiction', text: t('Нон-фикшн'), n: nf }], state.kind, icon('book', 'ic dd-lead'));
    $('kindDd').querySelector('.dd-btn').classList.toggle('set', !!state.kind);
  }
  renderGenreDd(all);
  $('sortDd').innerHTML = ddHTML('sort', t('Сортировка'),
    [...$('sort').options].map((o) => ({ v: o.value, text: o.textContent })), $('sort').value, icon('sort', 'ic dd-lead'));
}

function closeDd(except) {
  for (const d of document.querySelectorAll('.dd.open')) {
    if (d === except) continue;
    d.classList.remove('open');
    d.querySelector('.dd-btn').setAttribute('aria-expanded', 'false');
    d.querySelector('.dd-pop').hidden = true;
  }
}
function openDd(d) {
  closeDd(d);
  d.classList.add('open');
  d.querySelector('.dd-btn').setAttribute('aria-expanded', 'true');
  const pop = d.querySelector('.dd-pop');
  pop.hidden = false;
  // Open towards the side with room (right-aligned near the viewport edge).
  d.classList.toggle('right', d.getBoundingClientRect().left + pop.offsetWidth > innerWidth - 12);
  (pop.querySelector('[aria-selected="true"]') || pop.querySelector('.dd-o'))?.focus();
}
/** The cross on an active filter button. */
function clearDd(d) {
  closeDd();
  const k = d.dataset.dd;
  if (k === 'status' || k === 'kind') state[k] = '';
  else if (k === 'genre') state.genres = [];
  else {
    Object.assign(recFilter(), { era: { era: '' }, reckind: { kind: '' }, series: { series: [] } }[k]);
    saveRecFilter();
    renderRecFilters();
  }
  if (!d.closest('.rec-filters')) renderArchive();
  d.querySelector('.dd-btn')?.focus({ preventScroll: true });
}

function pickDd(d, v) {
  if (d.dataset.dd === 'genre') {
    // Multi-select like the series filter: stays open, "any" clears.
    const top = d.querySelector('.dd-pop').scrollTop;
    state.genres = !v ? [] : state.genres.includes(v) ? state.genres.filter((x) => x !== v) : [...state.genres, v];
    renderArchive();
    $('genreDd').querySelector('.dd-pop').classList.add('still'); // reopened after a pick: no entrance animation
    openDd($('genreDd'));
    $('genreDd').querySelector(`.dd-o[data-v="${CSS.escape(v)}"]`)?.focus({ preventScroll: true });
    $('genreDd').querySelector('.dd-pop').scrollTop = v && state.genres.includes(v) ? 0 : top;
    return;
  }
  if (d.dataset.dd !== 'series') closeDd();
  if (d.dataset.dd === 'series') {
    // Multi-select: toggle and keep the menu open; "any" clears.
    const f = recFilter();
    const ids = seriesIds(f.series);
    f.series = !v ? [] : ids.includes(v) ? ids.filter((x) => x !== v) : v === 'single' ? ['single'] : [...ids.filter((x) => x !== 'single'), v];
    saveRecFilter();
    renderRecFilters();
    openDd($('serDd'));
    $('serDd').querySelector(`.dd-o[data-v="${CSS.escape(v)}"]`)?.focus();
    return;
  }
  if (d.dataset.dd === 'era' || d.dataset.dd === 'reckind') {
    recFilter()[d.dataset.dd === 'era' ? 'era' : 'kind'] = v;
    saveRecFilter();
    renderRecFilters();
    d.querySelector('.dd-btn')?.focus();
    return;
  }
  if (d.dataset.dd === 'status') state.status = v;
  else if (d.dataset.dd === 'kind') state.kind = v;
  else { $('sort').value = v; store.set('sort', v); }
  renderArchive();
  d.querySelector('.dd-btn')?.focus();
}

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

function renderStats() {
  const c = cat();
  const all = (state.entries[c.id] || []).map((e) => withAvg(c, e));
  const done = all.filter((e) => !isPlanned(e));
  const planned = all.length - done.length;
  const overall = done.map((e) => Number(e.values.overall)).filter((n) => n >= 1);
  const mean = overall.length ? overall.reduce((a, b) => a + b, 0) / overall.length : null;
  const year = String(new Date().getFullYear());
  const months = Array(12).fill(0);
  for (const e of done) if (!isActive(e.values) && (e.values.date || '').startsWith(year)) months[Number(e.values.date.slice(5, 7)) - 1]++;
  const thisYear = months.reduce((a, b) => a + b, 0);
  const goal = readOnly() ? 0 : goalOf(state.settings.goals, year, c.id);
  const reached = goalDone(all, year);
  $('stats').hidden = !all.length;
  const count = goal ? `<b>${esc(t('{n} из {m}', { n: reached, m: goal }))}</b>` : `<b>${thisYear}</b>`;
  const yearText = `${count} ${esc(t('за {y} год', { y: year }))}`;
  $('stats').innerHTML = `${readOnly() ? `<span>${yearText}</span>` : `<button type="button" data-year-page title="${esc(t('Мой год'))}">${yearText}</button>`}
    ${mean != null ? `<span>${esc(t('средняя'))} <b>${fmt1(mean)}</b></span>` : ''}
    ${planned ? `<span>${esc(t('в планах'))} <b>${planned}</b></span>` : ''}`;
}

/** Everything about an entry sits under its cover; the art itself stays clean. */
function underCover(title, meta, note, score, scoreText = dispScore(score)) {
  return `<span class="cinfo"><span class="ctext"><span class="ctitle">${esc(title)}</span>${meta ? `<span class="cmeta">${esc(meta)}</span>` : ''}${note ? `<span class="cnote">${esc(note.replace(/(\d+) (из|of) (\d+)$/, '$1\u00a0$2\u00a0$3'))}</span>` : ''}</span>${Number(score) ? `<span class="ring in" data-p="${Number(score) * 10}" aria-label="${esc(t('Общая оценка {n}', { n: scoreText }))}"><b>${esc(scoreText)}</b></span>` : ''}</span>`;
}

function cardHTML(c, e, eager = false) {
  const v = e.values;
  // Status is worth a line only when it is not simply "finished".
  const note = isPlanned(e) || v.status === 'бросил' ? t(v.status) : isActive(v) ? progressText(c, v) || t(v.status)
    : !Number(v.overall) ? (readOnly() ? t('без оценки') : t('Поставить оценку')) : /\p{L}/u.test(v.series || '') ? v.series : ''; // a bare "1-2" says nothing on a card
  const meta = creatorOf(v) || [v.year, genreName(v.genre?.split(',')[0] || '')].filter(Boolean).join(', ');
  const cls = (v.status === 'бросил' ? ' dropped' : isPlanned(e) ? ' planned' : '') + (state.select?.has(e.id) ? ' sel' : '');
  return `<button type="button" class="card${cls}" data-id="${esc(e.id)}"${state.select ? ` aria-pressed="${state.select.has(e.id)}"` : ''}>
    ${posterHTML(v, { eager, extra:
      state.select ? `<span class="cbox" aria-hidden="true">${icon('check')}</span>` : '', ring: false })}
    ${underCover(showTitle(v), meta, note, v.overall)}
  </button>`;
}

// "One per series" view: books of the same series collapse into one stacked card,
// placed where the series' first book would be in the current sort.
function groupBySeries(list) {
  const groups = new Map();
  const out = [];
  for (const e of list) {
    const ser = parseSeriesField(e.values.series);
    if (!ser) { out.push(e); continue; }
    const key = ser.name.toLowerCase().replace(/ё/g, 'е');
    let g = groups.get(key);
    if (!g) { g = { group: true, key, name: ser.name, items: [] }; groups.set(key, g); out.push(g); }
    g.items.push({ e, n: ser.n });
  }
  return out.map((x) => (x.group && x.items.length === 1 ? x.items[0].e : x));
}

function seriesCardHTML(c, g, eager) {
  const read = g.items.filter(({ e }) => isFinished(e.values));
  const byN = g.items.slice().sort((a, b) => (a.n ?? 99) - (b.n ?? 99));
  // Cover and title: the book read most recently (by date, then last edited), else the first of the series.
  const recent = (x) => `${x.e.values.date || ''}|${String(x.e.updatedAt || 0).padStart(15, '0')}`;
  const lead = (read.length ? read.slice().sort((a, b) => recent(b).localeCompare(recent(a)))[0] : byN[0]).e;
  const scores = read.map(({ e }) => Number(e.values.overall)).filter(Boolean);
  const mean = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  const cached = cachedSeries(c.id, lead.values);
  const total = cached?.planned || cached?.books?.length;
  return `<button type="button" class="card stack" data-id="${esc(lead.id)}" data-series="${esc(g.key)}">
    ${posterHTML(lead.values, { eager, ring: false })}
    ${underCover(showTitle(lead.values), creatorOf(lead.values), `${g.name}, ${total >= read.length ? t('{n} из {m}', { n: read.length, m: total }) : `${g.items.length} ${plural(g.items.length, SERIAL[c.id].ru, SERIAL[c.id].en)}`}`, mean ? Math.round(mean) : 0)}
  </button>`;
}

/** How many entries passed the filters, and one button to drop them all. */
function foundHTML(n, total) {
  const chip = (k, text) => `<button type="button" class="chip on" data-unf="${esc(k)}" aria-label="${esc(t('Убрать фильтр {f}', { f: text }))}">${esc(text)}${icon('x')}</button>`;
  // Single filters are removed on their own buttons; chips only tell several genres apart.
  const chips = state.genres.length > 1 ? state.genres.map((g) => chip(`genre:${g}`, state.genreNames?.get(g) || g)) : [];
  return `<span>${esc(state.fuzzy && n ? t('Точного совпадения нет, похожее: {n}', { n }) : t('Найдено: {n} из {m}', { n, m: total }))}</span>${chips.join('')}
    <button type="button" class="sm" data-unf="all">${icon('x')}${t('Сбросить')}</button>
    ${state.status === PLANNED && n > 1 ? `<button type="button" class="sm" data-unf="random">${icon('dice')}${t('Случайное')}</button>` : ''}`;
}

function dropFilter(k) {
  if (k === 'all') { resetFilters(); return; }
  if (k === 'random') { randomPlanned(visibleEntries()); return; }
  if (k.startsWith('genre:')) state.genres = state.genres.filter((g) => g !== k.slice(6));
  renderArchive();
}

function randomPlanned(list) {
  const l = list.filter(isPlanned);
  const rest = l.length > 1 ? l.filter((e) => e.id !== state.lastRandom) : l;
  const e = rest[Math.floor(Math.random() * rest.length)];
  if (e) { state.lastRandom = e.id; openDetail(e.id); }
}

function emptyHTML(c) {
  const q = $('q').value.trim();
  if (q) { // a way forward instead of a dead end
    const else_ = visibleCats().filter((x) => x.id !== c.id).map((x) => [x, searchEntries(state.entries[x.id] || [], q).list.length]).filter(([, n]) => n);
    return `<p class="big">${t('Ничего не нашлось')}</p><div class="chips mid">${else_.map(([x, n]) => `<button type="button" class="chip" data-else="${x.id}">${esc(cTitle(x))} ${n}</button>`).join('')}</div>
      ${readOnly() ? '' : `<button type="button" class="primary" data-act="add-q">${icon('plus')}${esc(t('Добавить «{q}»', { q: q.slice(0, 40) }))}</button>`}`;
  }
  const filtered = $('q').value || state.status || state.kind || state.genres.length;
  if (filtered) return `<p class="big">${t('Ничего не нашлось')}</p><button type="button" class="sm" data-act="reset">${t('Сбросить фильтры')}</button>`;
  return `<p class="big">${esc(t('Здесь будут твои {what}', { what: t(c.title.toLowerCase()) }))}</p>
    <button type="button" class="primary" data-act="add">${icon('plus')}${esc(t('Добавить {what}', { what: cSingular(c) }))}</button>`;
}

function renderArchive() {
  const c = cat();
  $('addLabel').textContent = t('Добавить {what}', { what: cSingular(c) });
  if (!state.entries[c.id]) {
    $('stats').innerHTML = '';
    $('nowRow').hidden = true;
    $('found').hidden = true;
    $('list').innerHTML = Array.from({ length: 6 }, () => '<div class="card skel"><div class="poster"></div><span class="sk-line"></span></div>').join('');
    $('empty').hidden = true;
    return;
  }
  renderStatusChips();
  renderStats();
  renderNow();
  const list = visibleEntries();
  const grouping = !!SERIAL[c.id] && state.settings.groupSeries && !state.select;
  $('groupSeg').hidden = !SERIAL[c.id] || (c.id !== 'books' || readOnly()) && !(state.entries[c.id] || []).some((e) => e.values.series);
  $('groupSeg').setAttribute('aria-checked', String(grouping));
  $('list').innerHTML = (grouping ? groupBySeries(list) : list).map((e, i) => (e.group ? seriesCardHTML(c, e, i < 8) : cardHTML(c, e, i < 8))).join('');
  applyVars($('list'));
  const total = (state.entries[c.id] || []).length;
  const narrowed = $('q').value.trim() || state.status || state.kind || state.genres.length;
  $('found').hidden = !narrowed;
  if (narrowed) $('found').innerHTML = foundHTML(list.length, total);
  $('randomBtn').hidden = readOnly() || (state.entries[c.id] || []).filter(isPlanned).length < 2;
  $('empty').hidden = list.length > 0;
  if (!list.length) $('empty').innerHTML = emptyHTML(c);
}

function render() {
  renderTabs();
  renderBackupBar();
  if (state.page === 'people') { /* has its own data */ } else if (state.page) me.render();
  else if (state.view === 'archive') renderArchive(); else renderRecs();
  if ($('detail').open) renderDetail();
}

// ---------- detail (read view) ----------
function detailList() { return visibleEntries(); }

// The cover flies from its card into the detail window and back on closing.
// Done by hand on a copy above everything: the view transition API leaves the cover blank in Safari.
let morphing = null; // promise while a cover is in the air
let landCover = null; // finishes the flight at once
function fly(src, start, target) {
  landCover?.();
  const end = target?.getBoundingClientRect();
  if (!start?.width || !end?.width) return;
  const box = document.createElement('div');
  box.className = 'flyer';
  box.popover = 'manual';
  const copy = src.cloneNode(true);
  copy.style.visibility = '';
  for (const x of copy.querySelectorAll(copy.classList.contains('has-img') ? ':scope > :not(img)' : ':scope > :not(.ptitle)')) x.remove();
  box.append(copy);
  Object.assign(box.style, { left: `${end.left}px`, top: `${end.top}px`, width: `${end.width}px`, height: `${end.height}px` });
  document.body.append(box);
  box.showPopover();
  target.style.visibility = 'hidden';
  let done;
  morphing = new Promise((r) => { done = r; });
  const land = () => {
    if (landCover !== land) return;
    landCover = null;
    morphing = null;
    clearTimeout(timer);
    target.style.visibility = '';
    box.remove();
    done();
  };
  landCover = land;
  const timer = setTimeout(land, 600); // in case the animation never reports its end
  box.animate([{ transform: `translate(${start.left - end.left}px,${start.top - end.top}px) scale(${start.width / end.width},${start.height / end.height})` }, { transform: 'none' }],
    { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' }).onfinish = land;
}
const canFly = () => 'popover' in HTMLElement.prototype && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches;
const detailCover = () => $('dBody').querySelector('.sw-slide.cur .d-poster') || $('dBody').querySelector('.d-poster');
const inView = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; };

/** Focus goes to the window itself, so no button lights up before the keyboard is used. */
function openDetail(id, from = null) {
  landCover?.();
  const start = from && canFly() && inView(from) ? from.getBoundingClientRect() : null;
  state.detailId = id;
  state.swPos = null;
  $('detail').classList.toggle('fade', !!start);
  let ready;
  if (start) morphing = new Promise((r) => { ready = r; }); // the series carousel waits: it replaces the cover
  renderDetail();
  if (!$('detail').open) openSheet($('detail'));
  $('dBody').scrollTop = 0;
  if (!start) return;
  morphing = null;
  fly(from, start, detailCover());
  if (morphing) morphing.then(ready); else ready();
}

function closeDetail() {
  if (!$('detail').open) return;
  landCover?.();
  const to = [...$('list').querySelectorAll('.card[data-id]')].find((x) => x.dataset.id === state.detailId)?.querySelector('.poster');
  const from = detailCover();
  const start = to && from && canFly() && !state.page && inView(from) && inView(to) ? from.getBoundingClientRect() : null;
  $('detail').close();
  if (start) fly(from, start, to);
}

function renderDetail() {
  const c = cat();
  const e = (state.entries[c.id] || []).find((x) => x.id === state.detailId);
  if (!e) { $('detail').close(); return; }
  const v = e.values;
  const avg = average(c, v);
  const img = displayURL(posterOf(v));
  $('dBackdrop').dataset.bg = img || '';
  $('dBackdrop').style.backgroundImage = img ? `url("${img.replace(/["\\]/g, '')}")` : '';
  $('dBackdrop').dataset.hue = hue(v.title);
  $('dBackdrop').style.setProperty('--hue', hue(v.title));
  const list = detailList();
  const i = list.findIndex((x) => x.id === e.id);
  for (const [id, x, word] of [['dPrev', i > 0 ? list[i - 1] : null, 'Предыдущая'], ['dNext', i >= 0 ? list[i + 1] : null, 'Следующая']]) {
    const name = x ? showTitle(x.values) : '';
    $(id).disabled = !x;
    $(id).hidden = !x;
    $(id).querySelector('span').textContent = name;
    $(id).setAttribute('aria-label', name ? `${t(word)}: ${name}` : t(word));
  }

  const scores = scoreFields(c, v).filter((f) => f.key !== 'overall' && v[f.key]);
  const top = new Set(scores.slice().sort((a, b) => v[b.key] - v[a.key]).slice(0, 3).map((f) => f.key));
  const facts = c.fields.filter((f) => f.group === 'meta' && !f.when && !['status', 'date'].includes(f.key) && v[f.key])
    .map((f) => `<div><dt>${esc(label(f))}</dt><dd>${esc(f.type === 'select' ? t(v[f.key]) : v[f.key])}</dd></div>`).join('');
  const dateF = field(c, 'date');
  const genres = (v.genre || '').split(',').map((g) => g.trim()).filter(Boolean);
  const ser = hasSeries(c, v);
  const swipe = ser || !!SERIAL[c.id]; // films and games: a franchise may turn up even when the field is empty
  // One quiet meta line; series details live under the cover when there is a carousel.
  const sub = [otherTitle(v), creatorOf(v), v.year, ser ? '' : v.series].filter(Boolean);
  const kicker = [v.status && t(v.status), isActive(v) && progressText(c, v), v.date && dateF && fmtDate(v.date), kindOf(v) === 'nonfiction' && t(NONFICTION)].filter(Boolean).join(' · ');

  $('dBody').innerHTML = `
    <div class="d-hero">
      ${swipe ? `<div class="d-media" id="dMedia">${posterHTML(v, { cls: 'd-poster', ring: false, eager: true })}${ser ? `<p class="sw-cap"><span class="muted">${t('Загружаю серию…')}</span></p>` : ''}</div>` : posterHTML(v, { cls: 'd-poster', ring: false, eager: true })}
      <div class="d-info">
        ${kicker ? `<p class="d-kicker"><i class="dot ${statusTone(v.status || '')}"></i>${esc(kicker)}</p>` : ''}
        <h2 id="dTitle">${esc(showTitle(v))}</h2>
        ${sub.length ? `<p class="d-sub">${sub.map(esc).join(' · ')}</p>` : ''}
        ${genres.length ? `<p class="d-tags">${genres.slice(0, 5).map((g) => `<button type="button" data-genre="${esc(g.toLowerCase())}" title="${esc(t('Показать все с этим жанром'))}">${esc(genreName(g))}</button>`).join('')}</p>` : ''}
        <div class="d-score">
          <div class="ring big${v.overall ? '' : ' none'}" data-p="${(Number(v.overall) || 0) * 10}"><b>${v.overall ? esc(dispScore(v.overall)) : '—'}</b></div>
          <div class="d-score-t"><b>${v.overall ? t('Моя оценка') : t('Пока без оценки')}</b><span>${avg != null ? t('средняя по категориям {n}', { n: fmt1(avg) }) : t('оцени, как ощущалось')}</span></div>
          <div class="ext-rates" data-rates="${esc(c.id)}" hidden></div>
        </div>
        ${!v.overall && !readOnly() && isFinished(v) ? `<div class="quick" role="group" aria-label="${esc(t('Общая оценка'))}">${Array.from({ length: 10 / per() }, (_, k) => `<button type="button" data-rate="${(k + 1) * per()}">${k + 1}</button>`).join('')}</div>` : ''}
        ${readOnly() ? '' : `<div class="d-actions">
          <button type="button" class="primary" data-act="edit">${icon('edit')}${scores.length || v.overall ? t('Редактировать') : t('Оценить')}</button>
          <button type="button" data-act="to-list">${icon('list')}${t('В список')}</button>
          <button type="button" class="pin-btn" data-act="pin" aria-pressed="${lists.isPinned(refOf(c.id, e.id))}" >${icon('star')}${t('В избранное')}</button>
        </div>`}
      </div>
    </div>
    <div class="d-cols"><div>${scores.length ? `<section class="d-sec"><h3>${t('Как ощущалось')}</h3><div class="d-bars">${scores.map((f) => `
      <div class="d-bar${top.has(f.key) ? ' hi' : ''}"><span>${esc(t(f.label).replace(/\s*\(.*\)$/, ''))}</span><i><b data-w="${Number(v[f.key]) * 10}"></b></i><em>${esc(dispScore(v[f.key]))}</em></div>`).join('')}
    </div></section>` : ''}
    ${c.id === 'series' ? '<section class="d-sec" id="dSeasons" hidden></section>' : ''}
    ${facts ? `<section class="d-sec"><h3>${t('Детали')}</h3><dl class="d-facts">${facts}</dl></section>` : ''}</div>
    <div>${v.notes ? `<section class="d-sec"><h3>${t('Заметки')}</h3><p class="d-notes">${esc(v.notes)}</p>${canTranslate(v) ? `<button type="button" class="tr-btn" data-act="tr-notes">${icon('lang')}<span>${t('Перевести')}</span></button>` : ''}</section>` : ''}
    ${c.id === 'books' ? '<section class="d-sec d-quotes" id="dQuotes" hidden></section>' : ''}</div></div>`;
  applyVars($('dBody'));
  if (c.id === 'books') { watchDetailQuotes(e); renderQuotes(); } else stopQuotes();
  if (swipe) { if (morphing) morphing.then(() => mountSeries(e)); else mountSeries(e); }
  if (c.id === 'series') mountSeasons(e);
  fillRatings($('dBody').querySelector('[data-rates]'), c.id, v);
}

// ---------- translating someone else's notes ----------
// Signed-in readers only: every request spends the shared free AI limit.
const canTranslate = (v) => readOnly() && !!fb?.currentUser?.() && needsTranslation(v.notes, getLang());
const translated = new Map(); // note -> translation, until the page is closed

async function toggleTranslation(btn) {
  const p = btn.previousElementSibling, text = btn.querySelector('span');
  const v = (state.entries[state.cat] || []).find((e) => e.id === state.detailId)?.values;
  if (!v?.notes) return;
  if (btn.dataset.on) { delete btn.dataset.on; p.textContent = v.notes; text.textContent = t('Перевести'); return; }
  const key = `${getLang()}:${v.notes}`;
  btn.disabled = true;
  text.textContent = t('Перевожу…');
  try {
    if (!translated.has(key)) translated.set(key, await translateNote(v.notes, getLang(), fb.generate));
    if (!btn.isConnected) return;
    p.textContent = translated.get(key);
    btn.dataset.on = '1';
    text.textContent = t('Показать оригинал');
  } catch (err) {
    text.textContent = t('Перевести');
    toast(aiError(err));
  } finally {
    btn.disabled = false;
  }
}

// ---------- quotes (ReadEra import or pasted by hand) ----------
const Q_SHOW = 5;

function stopQuotes() {
  state.q.unsub?.();
  state.q = { id: null };
}

function watchDetailQuotes(e) {
  if (state.q.id === e.id && state.q.unsub) return;
  stopQuotes();
  const q = { id: e.id, list: null, all: false };
  state.q = q;
  const done = (list) => {
    if (state.q !== q) return;
    if (q.list && q.list.length !== list.length) me.quotesChanged();
    q.list = list;
    renderQuotes();
  };
  try {
    q.unsub = fb.watchQuotes('books', e.id, done, () => done([]), state.pub?.uid);
  } catch { q.list = []; }
}

const quoteMeta = (q) => [q.page && t('стр. {n}', { n: q.page }), q.src === 'readera' ? 'ReadEra' : '', q.at && fmtDate(new Date(q.at).toISOString().slice(0, 10))]
  .filter(Boolean).map(esc).join(' · ');

function renderQuotes() {
  const el = $('dQuotes');
  if (!el) return;
  const { list } = state.q;
  const ro = readOnly();
  if (ro && !list?.length) { el.hidden = true; return; }
  el.hidden = false;
  const draft = $('qText')?.value || '';
  const page = $('qPage')?.value || '';
  const focused = document.activeElement?.id;
  const shown = list ? (state.q.all ? list : list.slice(0, Q_SHOW)) : [];
  el.innerHTML = `<h3>${t('Цитаты')}${list?.length ? ` <span class="q-count">${list.length}</span>` : ''}</h3>
    ${ro ? '' : `<form class="q-add" id="qForm">
      <textarea id="qText" rows="2" maxlength="5000" placeholder="${esc(t('Вставь цитату из книги…'))}" aria-label="${esc(t('Новая цитата'))}"></textarea>
      <div class="q-add-row"><input id="qPage" type="number" min="1" max="99999" inputmode="numeric" placeholder="${esc(t('стр.'))}" aria-label="${esc(t('Страница'))}">
      <button type="submit" class="primary">${icon('plus')}${t('Добавить')}</button></div>
    </form>`}
    ${list == null ? `<p class="muted small">${t('Загружаю цитаты…')}</p>` : list.length ? `<ol class="q-list">${shown.map((q) => `<li class="q" data-qid="${esc(q.id)}">
      <blockquote>${esc(q.text)}</blockquote>
      <footer><span>${quoteMeta(q)}</span><span class="q-acts">
        <button type="button" class="icon-btn" data-act="q-copy" aria-label="${esc(t('Скопировать'))}" title="${esc(t('Скопировать'))}">${icon('copy')}</button>
        ${ro ? '' : `<button type="button" class="icon-btn" data-act="q-del" aria-label="${esc(t('Удалить цитату'))}" title="${esc(t('Удалить цитату'))}">${icon('trash')}</button>`}
      </span></footer></li>`).join('')}</ol>` : ''}
    ${list && list.length > Q_SHOW && !state.q.all ? `<button type="button" class="ghost q-more" data-act="q-all">${t('Показать все {n}', { n: list.length })}</button>` : ''}`;
  if ($('qText')) { $('qText').value = draft; $('qPage').value = page; if (focused === 'qText' || focused === 'qPage') $(focused).focus(); }
}

async function addQuoteFromForm(ev) {
  ev.preventDefault();
  const text = cleanQuote($('qText').value);
  if (!text) { $('qText').focus(); return; }
  const qid = quoteId(text);
  if (state.q.list?.some((q) => q.id === qid)) { toast(t('Эта цитата уже сохранена')); return; }
  const page = parseInt($('qPage').value, 10);
  const id = state.q.id;
  $('qText').value = '';
  $('qPage').value = '';
  try {
    await fb.addQuote('books', id, qid, { text, page: page > 0 && page < 100000 ? page : null, at: Date.now(), src: 'manual' });
  } catch (err) {
    toast(t('Не сохранилось: {e}', { e: err.message }));
  }
}

async function quoteAction(act, li) {
  const q = state.q.list?.find((x) => x.id === li?.dataset.qid);
  if (!q) return;
  if (act === 'q-copy') {
    try { await navigator.clipboard.writeText(q.text); toast(t('Скопировано')); } catch { toast(t('Не удалось скопировать')); }
    return;
  }
  const id = state.q.id;
  try {
    await fb.deleteQuote('books', id, q.id);
    toast(t('Цитата удалена'), () => fb.addQuote('books', id, q.id, q).catch((err) => toast(t('Не сохранилось: {e}', { e: err.message }))));
  } catch (err) {
    toast(t('Не удалось удалить: {e}', { e: err.message }));
  }
}

// ---------- public ratings (IMDb / TVmaze / Open Library) ----------
const ratingMem = new Map();
function ratingsFor(catId, values) {
  const key = ratingKey(catId, values);
  if (ratingMem.has(key)) return ratingMem.get(key);
  const cached = store.get(key, null);
  if (cached && Date.now() - cached.at < RATING_TTL) { ratingMem.set(key, cached.list); return cached.list; }
  const failed = fantlabQueue.failed;
  const job = findRatings(catId, values, { omdbKey: fb?.omdbKey || '' }).then((list) => {
    if (fantlabQueue.failed === failed) store.set(key, { at: Date.now(), list }); // never remember a failed lookup as "no rating"
    ratingMem.set(key, list);
    return list;
  });
  ratingMem.set(key, job);
  job.catch(() => ratingMem.delete(key));
  return job;
}

const fmtVotes = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

async function fillRatings(el, catId, values) {
  if (!el || !values?.title) return;
  let list;
  try { list = await ratingsFor(catId, values); } catch { return; }
  if (!el.isConnected || !list?.length) return;
  const num = (x) => String(x).replace('.', getLang() === 'ru' ? ',' : '.');
  el.innerHTML = list.filter((r) => Number.isFinite(r.value)).map((r) => `<span class="rate rate-${r.src}" title="${esc(r.label + (r.count ? ` · ${t('{n} оценок', { n: fmtVotes(r.count) })}` : ''))}">
    <b>${esc(num(r.value))}${r.unit ? esc(r.unit) : r.max === 5 ? '<small>/5</small>' : r.max === 100 ? '<small>/100</small>' : ''}</b><span>${esc(r.label)}</span></span>`).join('');
  el.hidden = !el.innerHTML.trim();
}

// ---------- book series carousel ----------
// The detail poster becomes a swipeable strip of the whole series, ending with a
// card that says how many books there are and whether the series is finished.
const seriesMem = new Map(); // cache key -> data | Promise
/** "Dune #2" on a card already titled "Dune: Part Two" is just "#2". */
function serChip(v) {
  const s = parseSeriesField(v.series);
  const low = (x) => String(x || '').toLowerCase().replace(/ё/g, 'е');
  return s?.n && [v.title, v.titleEn].some((x) => low(x).startsWith(low(s.name))) ? `#${s.n}` : v.series;
}
const hasSeries = (c, v) => !!SERIAL[c.id] && !!parseSeriesField(v.series);

// Real series data from Fantlab when it knows the book; the AI only as a fallback.
async function fantlabSeries(v, lang) {
  const w = await findWork(v);
  if (!w?.cycle) return null;
  const data = await getCycle(w.cycle.id);
  if (!data) return null;
  if (lang === 'en') {
    data.name = data.original || data.name;
    for (const b of data.books) if (b.original) [b.title, b.original] = [b.original, b.title];
  }
  await Promise.all(data.books.map(async (b) => {
    const cv = await workCovers({ fid: b.fid }).catch(() => null);
    b.poster = cv?.ru || cv?.en || '';
    b.posterEn = cv?.en && cv.en !== b.poster ? cv.en : '';
  }));
  return data;
}

// Franchises are stored once and found by any of their titles, so swiping between parts is instant.
const frPointer = (catId, title) => `frp:${getLang()}:${catId}:${String(title || '').toLowerCase()}`;
const frStore = (catId, id) => `fr:${getLang()}:${catId}:${id}`;
const fresh = (x) => x && Date.now() - x.at < (x.id === null ? 24 * 3600 * 1000 : SERIES_TTL); // "none" is rechecked daily

function cachedSeries(catId, v) {
  if (catId !== 'books') {
    const ptr = store.get(frPointer(catId, v.title), null);
    if (fresh(ptr)) return ptr.id ? store.get(frStore(catId, ptr.id), null) : null;
  }
  return parseSeriesField(v.series) ? store.get(`${seriesKey(v, getLang())}:${catId === 'books' ? 'v2' : catId}`, null) : null;
}

const withPosters = (catId, books, author) => Promise.all(books.map(async (b) => {
  const p = await findPosters(catId, { title: b.title, titleEn: b.original, author, year: b.year ? String(b.year) : '' }).catch(() => ({}));
  b.poster = p.poster || '';
  b.posterEn = p.posterEn || '';
}));

async function loadFranchise(catId, v) {
  const ptr = store.get(frPointer(catId, v.title), null);
  if (fresh(ptr)) return ptr.id ? store.get(frStore(catId, ptr.id), null) : null;
  const data = await findFranchise(catId, v);
  const at = Date.now();
  if (!data || !partOf(data, v)) { store.set(frPointer(catId, v.title), { id: null, at }); return null; }
  const failed = wikiQueue.failed;
  await withPosters(catId, data.books);
  if (getLang() === 'en') {
    data.name = data.original || data.name;
    for (const b of data.books) if (b.original) [b.title, b.original] = [b.original, b.title];
  }
  data.at = at;
  if (wikiQueue.failed !== failed) return data; // some covers could not be looked up: show it, don't remember it
  store.set(frStore(catId, data.id), data);
  for (const x of [v.title, ...data.books.flatMap((b) => [b.title, b.original])]) if (x) store.set(frPointer(catId, x), { id: data.id, at });
  return data;
}

async function loadSeries(catId, v) {
  const book = catId === 'books';
  const key = book || v.series ? `${seriesKey(v, getLang())}:${book ? 'v2' : catId}` : frPointer(catId, v.title);
  const memKey = book ? key : `${key}|${v.title}`;
  if (seriesMem.has(memKey)) return seriesMem.get(memKey);
  const job = (async () => {
    let data = book ? null : await loadFranchise(catId, v).catch(() => null);
    if (data) return data;
    if (!parseSeriesField(v.series)) return null; // nobody says it is part of anything
    const cached = store.get(key, null);
    if (fresh(cached)) return cached;
    if (book) data = await fantlabSeries(v, getLang()).catch(() => null);
    if (!data) {
      if (readOnly()) return null; // visitors of a shared archive don't spend the AI quota
      data = parseSeries(await fb.generate(seriesSystem(catId), seriesPrompt(v, getLang(), catId), { temperature: 0 }));
      await withPosters(catId, data.books, v.author);
    }
    data.at = Date.now();
    store.set(key, data);
    return data;
  })();
  seriesMem.set(memKey, job);
  job.catch(() => seriesMem.delete(memKey));
  return job;
}

/** The archive entry for a part of a series, if any. */
const ownedBook = (books, i) => (state.entries[state.cat] || []).find((x) => bestMatch(books, x.values) === i);

async function mountSeries(e) {
  const id = e.id;
  const catId = state.cat;
  const W = SERIAL[catId];
  let data;
  try { data = await loadSeries(catId, e.values); } catch (err) { data = null; console.warn('series', err); }
  const box = $('dMedia');
  if (!box || state.detailId !== id || state.cat !== catId) return;
  if (!data) { box.querySelector('.sw-cap')?.remove(); return; }
  const v = e.values;
  let cur = findBook(data, v);
  const books = data.books.map((b, i) => ({ ...b, own: ownedBook(data.books, i) }));
  if (cur >= 0) books[cur].own = e;
  const total = data.planned || books.length;
  const isRead = (x) => x && isFinished(x.values);
  const readN = books.filter((b) => isRead(b.own)).length;

  const statusText = data.status === 'finished' ? t('Серия завершена') : data.status === 'ongoing' ? t('Серия продолжается') : t('Статус серии неизвестен');
  const slides = books.map((b, i) => {
    const pv = b.own ? b.own.values : { title: b.title, titleEn: b.original, poster: b.poster, posterEn: b.posterEn };
    const mark = i !== cur && isRead(b.own) ? `<span class="sw-done" title="${esc(t(W.mark))}">${icon('check')}</span>` : '';
    return `<div class="sw-slide${i === cur ? ' cur' : ''}${b.own ? ' own' : ''}" data-i="${i}">${posterHTML(pv, { cls: 'd-poster', ring: false, eager: Math.abs(i - Math.max(cur, 0)) <= 1, extra: `<span class="sw-n">${b.n}</span>${mark}` })}</div>`;
  });
  slides.push(`<div class="sw-slide sw-end" data-i="${books.length}"><div class="poster d-poster sw-status ${data.status}">
    <b>${total}</b><span>${esc(plural(total, W.ru, W.en))} ${t('в серии')}</span>
    ${data.status === 'open' ? '' : `<em>${esc(statusText)}</em>`}
    <div class="sw-read"><i class="bar"><b data-w="${Math.round((readN / total) * 100)}"></b></i><span>${esc(t(W.done, { n: readN }))}</span></div>
    ${data.status === 'ongoing' && data.planned && data.planned > books.length ? `<small>${esc(t('вышло {n} из {m}', { n: books.length, m: data.planned }))}</small>` : data.status === 'ongoing' ? `<small>${esc(t('вышло {n}', { n: books.length }))}</small>` : ''}
  </div></div>`);
  box.innerHTML = `<div class="sw" id="dSw" tabindex="0" aria-label="${esc(t('Вся серия'))}">${slides.join('')}</div>
    <button type="button" class="sw-arrow prev" data-sw="-1" aria-label="${esc(t('Назад'))}">${icon('left')}</button>
    <button type="button" class="sw-arrow next" data-sw="1" aria-label="${esc(t('Дальше'))}">${icon('right')}</button>
    <div class="sw-dots">${slides.map((_, i) => `<i data-dot="${i}"${i === books.length ? ' class="end"' : ''}></i>`).join('')}</div>
    <div class="sw-cap" id="swCap"></div>`;
  applyVars(box);
  const sw = $('dSw');
  const cap = (i) => {
    state.swPos = { id, i }; // re-renders (e.g. after «В планы») keep the position
    box.querySelectorAll('[data-dot]').forEach((d) => d.classList.toggle('on', Number(d.dataset.dot) === i));
    box.querySelector('.prev').disabled = i <= 0;
    box.querySelector('.next').disabled = i >= books.length;
    const b = books[i];
    $('swCap').classList.remove('other');
    if (!b) { $('swCap').innerHTML = `<span class="muted">${t('Серия')}</span><b>${esc(data.name || parseSeriesField(v.series)?.name || '')}</b>`; return; }
    const progress = `${esc(t(W.doneOf, { n: readN, m: books.length }))}`;
    if (b.own === e) { $('swCap').innerHTML = `<span class="muted">${esc(t(W.nth, { n: b.n, m: total }))} · ${progress}</span>`; return; }
    const action = b.own ? `<button type="button" class="sm" data-sw-open="${esc(b.own.id)}">${t('Открыть')}</button>`
      : readOnly() ? '' : `<button type="button" class="sm" data-sw-add="${i}">${icon('bookmark')}${t('В планы')}</button>`;
    $('swCap').innerHTML = `<span class="muted">${esc(t(W.nth, { n: b.n, m: total }))}${b.year ? ` · ${b.year}` : ''}</span>
      <b>${esc(b.own ? showTitle(b.own.values) : (titlesLang() === 'en' && b.original) || b.title)}</b>${action}`;
    $('swCap').classList.toggle('other', true);
  };
  // Slide width can be 0 while the dialog is still opening: never derive a position from that.
  const slideW = () => sw.firstElementChild?.getBoundingClientRect().width || 0;
  const last = books.length;
  const idx = () => { const w = slideW(); return w > 10 ? Math.min(last, Math.max(0, Math.round(sw.scrollLeft / w))) : -1; };
  const goTo = (i, smooth = true) => { const w = slideW(); if (w > 10) sw.scrollTo({ left: Math.min(last, Math.max(0, i)) * w, behavior: smooth ? 'smooth' : 'instant' }); };
  let raf = 0;
  let settle = 0;
  sw.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { const i = idx(); if (i >= 0) cap(i); });
    // Once the swipe settles on another book from the archive, the whole card switches to it.
    clearTimeout(settle);
    settle = setTimeout(() => {
      const i = idx();
      const own = books[i]?.own;
      if (i < 0 || !own || own === e || state.detailId !== id) return;
      state.detailId = own.id;
      state.swPos = { id: own.id, i };
      renderDetail();
    }, 220);
  }, { passive: true });
  box.addEventListener('click', async (ev) => {
    const go = ev.target.closest('[data-sw]');
    if (go) goTo(idx() + Number(go.dataset.sw));
    const dot = ev.target.closest('[data-dot]');
    if (dot) goTo(Number(dot.dataset.dot));
    const open = ev.target.closest('[data-sw-open]');
    if (open) openDetail(open.dataset.swOpen);
    const add = ev.target.closest('[data-sw-add]');
    if (add) {
      const b = books[Number(add.dataset.swAdd)];
      add.disabled = true;
      try {
        const vals = normalize(getCatalog(catId), { title: b.title, titleEn: b.original, ...(catId === 'books' ? { author: v.author || '' } : { year: b.year ? String(b.year) : '' }), series: `${parseSeriesField(v.series)?.name || data.name} #${b.n}`, poster: b.poster || '', posterEn: b.posterEn || '', status: PLANNED });
        await fb.createEntry(catId, vals);
        toast(t('«{t}» в планах', { t: b.title }));
      } catch (err) {
        add.disabled = false;
        toast(t('Не добавилось: {e}', { e: err.problems ? Object.values(err.problems).map((x) => t(x)).join('; ') : err.message }));
      }
    }
  });
  sw.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    ev.stopPropagation(); // arrows scroll the series, not the archive
    ev.preventDefault();
    goTo(idx() + (ev.key === 'ArrowRight' ? 1 : -1));
  });
  const start = state.swPos?.id === id ? Math.min(state.swPos.i, books.length) : Math.max(cur, 0);
  cap(start);
  // Position once the slides have a real width (the dialog may still be animating open).
  const place = (tries = 0) => { if (slideW() > 10) goTo(start, false); else if (tries < 30) requestAnimationFrame(() => place(tries + 1)); };
  place();
}

// ---------- seasons of a TV show (TVmaze) ----------
const SEASON_TTL = 3 * 24 * 3600 * 1000; // new episodes are announced often
const seasonMem = new Map();
function seasonsFor(v) {
  const key = `seasons:${String(v.titleEn || v.title).toLowerCase()}`;
  if (!seasonMem.has(key)) {
    const cached = store.get(key, null);
    const job = cached && Date.now() - cached.at < SEASON_TTL ? Promise.resolve(cached.data)
      : findSeasons(v).then((data) => { if (data) store.set(key, { at: Date.now(), data }); else seasonMem.delete(key); return data; });
    seasonMem.set(key, job);
    job.catch(() => seasonMem.delete(key));
  }
  return seasonMem.get(key);
}

/** Seasons seen: the number saved, or all aired ones when the show is marked as finished. */
const seenSeasons = (v, aired) => (v.seasonsWatched ? Number(v.seasonsWatched) : v.status === 'досмотрел' ? aired : isActive(v) && Number(v.season) > 1 ? Number(v.season) - 1 : 0);

async function mountSeasons(e) {
  const d = await seasonsFor(e.values).catch(() => null);
  const el = $('dSeasons');
  if (!d || !el || state.detailId !== e.id) return;
  const v = e.values;
  const aired = d.seasons.filter((s) => s.aired).length;
  const seen = Math.min(seenSeasons(v, aired), d.seasons.length);
  const state_ = d.ended ? t('Сериал завершён') : d.next ? t('следующая серия {d}', { d: fmtDate(d.next.date) }) : t('Сериал продолжается');
  el.hidden = false;
  el.innerHTML = `<h3>${t('Сезоны')}</h3>
    <p class="ss-sum"><b>${esc(t('просмотрено {n} из {m}', { n: Math.min(seen, aired), m: aired }))}</b><span class="ser-tag ${d.ended ? 'done' : 'go'}">${esc(state_)}</span></p>
    <div class="ss" tabindex="0" aria-label="${esc(t('Сезоны'))}">${d.seasons.map((s) => {
      const on = s.n <= seen;
      const now = isActive(v) && Number(v.season) === s.n;
      const inner = `${posterHTML({ title: showTitle(v), poster: s.image || posterOf(v) }, { cls: 'ss-p', ring: false, extra: `<span class="sw-n">${s.n}</span>${on ? `<span class="sw-done">${icon('check')}</span>` : ''}` })}
        <b>${esc(t('Сезон {n}', { n: s.n }))}</b><small>${esc([s.aired || !s.year ? s.year : t('выйдет в {y}', { y: s.year }), now && v.episode ? t('серия {n}', { n: v.episode }) + (s.episodes ? ` / ${s.episodes}` : '') : s.episodes && `${s.episodes} ${plural(s.episodes, ['серия', 'серии', 'серий'], ['episode', 'episodes'])}`, !s.aired && !s.year && t('анонсирован')].filter(Boolean).join(' · '))}</small>`;
      const cls = `ss-i${on ? ' on' : ''}${now ? ' now-s' : ''}${s.aired ? '' : ' soon'}`;
      return readOnly() || !s.aired ? `<div class="${cls}">${inner}</div>` : `<button type="button" class="${cls}" data-season="${s.n}" aria-pressed="${on}" title="${esc(t('Отметить просмотренным до этого сезона'))}">${inner}</button>`;
    }).join('')}</div>`;
  applyVars(el);
  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-season]');
    if (!b) return;
    const n = Number(b.dataset.season);
    const values = { ...v, seasonsWatched: String(n === seen ? n - 1 : n) };
    if (!v.seasonsTotal) values.seasonsTotal = String(aired);
    try { await fb.updateEntry('series', e.id, normalize(getCatalog('series'), values)); } catch (err) { toast(t('Не сохранилось: {e}', { e: err.message })); }
  };
}

function stepDetail(d) {
  const list = detailList();
  const i = list.findIndex((x) => x.id === state.detailId);
  const next = list[i + d];
  if (next) openDetail(next.id);
}

// ---------- editor ----------
function fieldHTML(f) {
  const v = state.draft[f.key] ?? '';
  const id = `f_${f.key}`;
  let input;
  if (f.type === 'select') {
    input = `<select id="${id}" data-k="${f.key}"><option value="">—</option>${f.options.map((o) => `<option value="${esc(o)}"${o === v ? ' selected' : ''}>${esc(t(o))}</option>`).join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea id="${id}" data-k="${f.key}" placeholder="${esc(t('Что понравилось, что нет, о чём думал после'))}">${esc(v)}</textarea>`;
  } else {
    const t = { date: 'date', year: 'number', number: 'number' }[f.type] || 'text';
    const extra = f.type === 'year' ? ' min="1000" max="2100" inputmode="numeric"' : f.type === 'number' ? ' min="0" step="any" inputmode="decimal"' : '';
    input = `<input id="${id}" data-k="${f.key}" type="${t}" value="${esc(v)}"${extra}>`;
  }
  const wide = f.key === 'genre' || f.type === 'textarea';
  return `<label class="fld${wide ? ' wide' : ''}${state.aiKeys.has(f.key) ? ' ai-filled' : ''}" data-fk="${f.key}"><span>${esc(t(f.label))}</span>${input}</label>`;
}

function scoreRowHTML(f) {
  const v = Math.round((Number(state.draft[f.key]) || 0) / per());
  const dots = Array.from({ length: 10 / per() }, (_, i) => {
    const n = i + 1;
    const cls = n === v ? 'cur' : n < v ? 'on' : '';
    return `<button type="button" class="${cls}" data-score="${f.key}" data-n="${n}" aria-pressed="${n === v}" aria-label="${esc(label(f))}: ${n}">${n}</button>`;
  }).join('');
  return `<div class="srow${f.key === 'overall' ? ' overall' : ''}${per() === 2 ? ' five' : ''}"><span class="sl" title="${esc(t(f.label))}">${esc(label(f))}</span><div class="dots" role="group" aria-label="${esc(t(f.label))}">${dots}</div>${f.key === 'overall' ? '' : `<b class="sv" aria-hidden="true">${v || '—'}</b>`}</div>`;
}

/** Book type switch and the scores that apply to it. Scores of the other type stay in the draft. */
function renderScores() {
  const c = cat();
  const kf = field(c, 'kind');
  $('gKind').hidden = !kf;
  $('gKind').innerHTML = kf ? `<div class="seg wide kind-seg${state.aiKeys.has('kind') ? ' ai-filled' : ''}" role="radiogroup" aria-label="${esc(t('Тип книги'))}">${[[FICTION, 'fiction', t('Художественная')], [NONFICTION, 'nonfiction', t('Нон-фикшн')]]
    .map(([v, k, l]) => { const on = kindOf(state.draft) === k; return `<button type="button" role="radio" data-kind="${esc(v)}" aria-checked="${on}" aria-selected="${on}">${esc(l)}</button>`; }).join('')}</div>` : '';
  $('gScores').innerHTML = scoreFields(c, state.draft).map(scoreRowHTML).join('');
}

/** Details; where-I-am fields only show for something in progress. */
function renderMeta() {
  $('gMeta').innerHTML = cat().fields.filter((f) => f.group === 'meta' && (!f.when || isActive(state.draft))).map(fieldHTML).join('');
}

/** The date means "finished": drop today's default when the entry isn't finished, bring it back when it is. */
function statusChanged(prev) {
  const v = state.draft;
  const open = isActive(v) || v.status === PLANNED;
  if (open && !state.editing && v.date === todayISO()) v.date = '';
  if (!open && !v.date && (isActive({ status: prev }) || prev === PLANNED)) v.date = todayISO();
  renderMeta();
  $('f_status')?.focus();
}

function renderEditor() {
  const c = cat();
  const by = (g) => c.fields.filter((f) => f.group === g && f.type !== 'avg' && f.key !== 'title');
  $('f_title').value = state.draft.title || '';
  $('f_title').closest('.fld').classList.remove('bad');
  const basic = by('basic');
  const en = basic.find((f) => f.key === 'titleEn');
  // The English title lives under the main title as one compact block, not as a second big field.
  $('gTitleEn').innerHTML = en ? `<label class="fld en-fld${state.aiKeys.has('titleEn') ? ' ai-filled' : ''}" data-fk="titleEn"><span class="en-tag">EN</span>
    <input id="f_titleEn" data-k="titleEn" type="text" value="${esc(state.draft.titleEn ?? '')}" placeholder="${esc(t('Английское название'))}" aria-label="${esc(t('Английское название'))}" autocomplete="off"></label>` : '';
  $('gBasic').innerHTML = basic.filter((f) => f !== en).map(fieldHTML).join('');
  renderMeta();
  $('gNotes').innerHTML = by('notes').map(fieldHTML).join('');
  renderScores();
  $('f_poster').closest('.fld').classList.remove('bad');
  renderPoster();
  updateAvg();
}

function renderPoster() {
  const box = $('edPoster');
  const full = safeImageURL(state.draft.poster);
  const img = displayURL(full);
  const name = showTitle(state.draft) || t('Без названия');
  box.classList.toggle('has-img', !!img);
  box.style.setProperty('--hue', hue(state.draft.title || ''));
  box.innerHTML = img
    ? `<img class="pimg" src="${esc(img)}" data-full="${esc(full)}" alt="${esc(t('Постер: {t}', { t: name }))}" referrerpolicy="no-referrer">`
    : `<span class="ptitle">${esc(name)}</span>`;
  $('f_poster').value = state.draft.poster || '';
  $('posterClear').hidden = !state.draft.poster;
}

function setDirty(d) {
  state.dirty = d;
  if (d) { clearTimeout(draftTimer); draftTimer = setTimeout(keepDraft, 600); }
  if (!d) $('dirtyBar').hidden = true;
}

async function lookupPoster(manual) {
  if (!state.draft.title) { if (manual) $('aiMsg').textContent = t('Сначала введи название'); return; }
  const session = state.session;
  $('posterBtn').disabled = true;
  $('edPoster').classList.add('loading');
  try {
    const { poster: url, posterEn } = await findPosters(state.cat, state.draft);
    if (session !== state.session) return; // editor moved on
    if (url) { state.draft.poster = url; state.draft.posterEn = posterEn || ''; setDirty(true); renderPoster(); }
    else if (manual) $('aiMsg').textContent = t('Постер не нашёлся. Вставь ссылку на картинку вручную.');
  } finally {
    $('posterBtn').disabled = false;
    $('edPoster').classList.remove('loading');
  }
}

function updateAvg() {
  const a = average(cat(), state.draft);
  $('edAvg').textContent = fmt1(a);
  $('edAvg').parentElement.hidden = a == null;
}

function openEditor(entry, preset) {
  const c = cat();
  state.session = Symbol('editor');
  state.editing = entry;
  state.draft = entry ? { ...entry.values } : { ...(preset || {}) };
  if (!entry && !preset) {
    state.draft.date = todayISO();
    const st = field(c, 'status');
    if (st) state.draft.status = st.options[0];
  }
  state.aiKeys = new Set();
  setDirty(false);
  $('edTitle').textContent = entry ? t('Редактирование') : t('Новая запись · {c}', { c: cTitle(c) });
  $('delBtn').hidden = !entry;
  $('delBtn').textContent = t('Удалить');
  delete $('delBtn').dataset.armed;
  $('formMsg').textContent = '';
  $('aiMsg').textContent = '';
  // An existing entry opens on its scores; the book data waits behind one button.
  $('edTop').classList.toggle('brief', !!entry);
  $('edSumT').textContent = showTitle(state.draft) || '';
  $('edSumS').textContent = [creatorOf(state.draft), state.draft.year, state.draft.series].filter(Boolean).join(', ');
  renderEditor();
  openSheet($('editor'));
  $('editor').querySelector('.ed-body').scrollTop = 0;
  offerDraft();
  checkDup();
  if (!entry) $('f_title').focus();
}

function closeEditor(force) {
  if (!force && state.dirty) {
    $('dirtyBar').hidden = false;
    $('formMsg').textContent = '';
    $('saveBtn').focus();
    return;
  }
  setDirty(false);
  dropDraft();
  state.session = null;
  $('editor').close();
}

async function save(ev) {
  ev.preventDefault();
  const c = cat();
  for (const el of document.querySelectorAll('.fld.bad')) el.classList.remove('bad');
  $('formMsg').textContent = '';
  let values;
  try {
    values = normalize(c, state.draft);
    if (!values.title) throw new ValidationError({ title: t('нужно название') });
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err;
    const keys = Object.keys(err.problems);
    if (keys.some((k) => $('edTop').querySelector(`[data-fk="${CSS.escape(k)}"]`))) $('edTop').classList.remove('brief');
    for (const k of keys) document.querySelector(`#form [data-fk="${CSS.escape(k)}"]`)?.classList.add('bad');
    document.querySelector(`#form [data-fk="${CSS.escape(keys[0])}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    $('formMsg').textContent = Object.entries(err.problems).map(([k, p]) => `${label(field(c, k))}: ${t(p)}`).join('; ');
    return;
  }
  $('saveBtn').disabled = true;
  const editing = state.editing;
  try {
    // Offline writes resolve once synced; the local cache shows them at once.
    const op = editing ? fb.updateEntry(c.id, editing.id, values) : fb.createEntry(c.id, values);
    closeEditor(true);
    if (!editing) toast(t('«{t}» добавлено', { t: showTitle(values) }));
    const id = await op;
    if (!editing && id) flashCard(c.id, id);
  } catch (err) {
    toast(t('Не сохранилось: {e}', { e: err.message }));
  } finally {
    $('saveBtn').disabled = false;
  }
}

async function runAI() {
  const c = cat();
  const known = {};
  for (const f of c.fields) if (f.ai && state.draft[f.key]) known[f.key] = state.draft[f.key];
  const session = state.session;
  $('aiBtn').disabled = true;
  $('aiBtn').classList.add('busy');
  $('aiMsg').textContent = t('Ищу данные и спрашиваю ИИ…');
  try {
    const posterJob = state.draft.poster ? null : lookupPoster(false);
    const res = await aiFill(c, state.draft.title, known, fb.generate, fetch, getLang());
    await posterJob;
    if (session !== state.session) return;
    // Same series as a book already in the archive: keep the name the user has there.
    const mine = res.cycle && res.n ? ownSeriesName(res.cycle, state.entries.books || []) : null;
    if (mine) res.values.series = `${mine} #${res.n}`;
    // Already rated as a novel: don't let the AI hide those scores.
    if (scoreFields(c).some((f) => f.only === 'fiction' && state.draft[f.key])) delete res.values.kind;
    const filled = [];
    for (const [k, v] of Object.entries(res.values)) {
      if (state.draft[k]) continue; // never overwrite what the user typed
      state.draft[k] = v;
      state.aiKeys.add(k);
      filled.push(k);
    }
    if (filled.length) setDirty(true);
    renderEditor();
    $('aiMsg').textContent = filled.length
      ? t('Заполнено: {f}. Проверь перед сохранением.', { f: filled.map((k) => label(field(c, k))).join(', ') })
      : t('Нечего добавить: пустых полей, которые ИИ знает наверняка, не нашлось.');
    if (res.source?.startsWith('https://')) {
      const a = document.createElement('a');
      a.href = res.source; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = t(' Источник');
      $('aiMsg').append(a);
    }
  } catch (err) {
    $('aiMsg').textContent = aiError(err);
  } finally {
    $('aiBtn').disabled = false;
    $('aiBtn').classList.remove('busy');
  }
}

function aiError(err) {
  const m = String(err?.message || err);
  if (/429|quota|RESOURCE_EXHAUSTED/i.test(m)) return t('Бесплатный лимит ИИ на минуту исчерпан. Попробуй чуть позже.');
  if (/network|fetch|offline/i.test(m) && !navigator.onLine) return t('Нет интернета: ИИ недоступен.');
  return t('ИИ не ответил: {e}', { e: t(m) });
}

// Delete is deferred 5 s so it can be undone from the toast.
function requestDelete() {
  const btn = $('delBtn');
  if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = t('Точно удалить?'); return; }
  const entry = state.editing;
  closeEditor(true);
  if ($('detail').open) $('detail').close();
  if (state.pendingDelete) commitDelete();
  state.pendingDelete = { cat: state.cat, ids: [entry.id], timer: setTimeout(commitDelete, 5000) };
  toast(t('«{t}» удалено', { t: showTitle(entry.values) }), undoDelete);
  render();
}

async function commitDelete() {
  const p = state.pendingDelete;
  if (!p) return;
  clearTimeout(p.timer);
  state.pendingDelete = null;
  $('toast').hidden = true;
  const failed = [];
  for (let i = 0; i < p.ids.length; i += 8) {
    const res = await Promise.allSettled(p.ids.slice(i, i + 8).map((id) => fb.deleteEntry(p.cat, id)));
    res.forEach((r) => { if (r.status === 'rejected') failed.push(r.reason); });
  }
  if (failed.length) {
    toast(t('Не удалось удалить: {e}', { e: failed[0]?.message || '' }));
    render();
  }
}

// ---------- multi-select ----------
// state.select: Set of entry ids while selecting, else null.
function setSelecting(on) {
  if (on && readOnly()) return;
  state.select = on ? new Set() : null;
  state.selLast = null;
  document.body.classList.toggle('selecting', !!on);
  $('selBtn').setAttribute('aria-pressed', String(!!on));
  $('selBar').hidden = !on;
  delete $('selDel').dataset.armed;
  renderArchive();
  renderSelBar();
}

function renderSelBar() {
  if (!state.select) return;
  const vis = visibleEntries();
  const n = state.select.size;
  const all = vis.length > 0 && vis.every((e) => state.select.has(e.id));
  $('selCount').textContent = n ? t('Выбрано: {n}', { n }) : t('Нажми на карточки');
  const narrow = matchMedia('(max-width: 620px)').matches;
  $('selAll').textContent = all ? t('Снять все') : narrow ? t('Все ({n})', { n: vis.length }) : t('Выбрать все ({n})', { n: vis.length });
  $('selAll').disabled = !vis.length;
  $('selDel').disabled = !n;
  $('selSer').hidden = !SERIAL[state.cat];
  $('selSer').disabled = !n;
  $('selList').disabled = !n;
  $('selDel').querySelector('span').textContent = $('selDel').dataset.armed ? t('Точно удалить {n}?', { n }) : t('Удалить');
}

function toggleSelect(id, range) {
  const vis = visibleEntries().map((e) => e.id);
  const ids = range && state.selLast && vis.includes(state.selLast)
    ? (() => { const [a, b] = [vis.indexOf(state.selLast), vis.indexOf(id)].sort((x, y) => x - y); return vis.slice(a, b + 1); })()
    : [id];
  const on = !state.select.has(id);
  for (const x of ids) { if (on) state.select.add(x); else state.select.delete(x); }
  state.selLast = id;
  delete $('selDel').dataset.armed;
  for (const x of ids) document.querySelector(`#list .card[data-id="${CSS.escape(x)}"]`)?.classList.toggle('sel', on);
  renderSelBar();
}

function deleteSelected() {
  const btn = $('selDel');
  if (!btn.dataset.armed) { btn.dataset.armed = '1'; renderSelBar(); return; }
  const ids = [...state.select];
  if (!ids.length) return;
  if (state.pendingDelete) commitDelete();
  state.pendingDelete = { cat: state.cat, ids, timer: setTimeout(commitDelete, 7000) };
  setSelecting(false);
  toast(t('Удалено записей: {n}', { n: ids.length }), undoDelete);
  render();
}

// ---------- picked books -> one series ----------
const mk = { cat: 'books', items: [], touched: false, job: null };

function openMakeSeries() {
  const books = (state.entries[state.cat] || []).filter((e) => state.select?.has(e.id));
  if (!books.length) return;
  const d = draftSeries(books);
  Object.assign(mk, { cat: state.cat, items: d.items, touched: false, job: {} });
  $('mkName').value = d.name;
  $('mkMsg').textContent = '';
  $('mkSave').disabled = false;
  $('mkClear').hidden = !books.some((e) => e.values.series);
  // Series already in the archive, to add books to one of them.
  const names = new Map();
  for (const e of state.entries[mk.cat]) { const s = parseSeriesField(e.values.series); if (s) names.set(s.name.toLowerCase(), s.name); }
  $('mkNames').innerHTML = [...names.values()].slice(0, 8).map((n) => `<button type="button" class="chip" data-mk-name="${esc(n)}">${esc(n)}</button>`).join('');
  renderMakeSeries();
  openSheet($('mkSeries'));
  if (!d.name) { $('mkName').focus(); }
  suggestSeries(books, !d.name);
}

function renderMakeSeries() {
  $('mkList').innerHTML = mk.items.map((it) => {
    const e = state.entries[mk.cat].find((x) => x.id === it.id);
    return e ? `<li class="mk-row"><input type="number" min="1" max="999" inputmode="numeric" value="${it.n || ''}" data-mk="${esc(it.id)}" aria-label="${esc(t('Номер в серии: {t}', { t: showTitle(e.values) }))}">
      ${posterHTML(e.values, { cls: 'mini', ring: false })}<span class="re-main"><b>${esc(showTitle(e.values))}</b><small>${esc([creatorOf(e.values), e.values.year].filter(Boolean).join(' · ') || (mk.cat === 'books' ? t('без автора') : ''))}</small></span></li>` : '';
  }).join('');
  applyVars($('mkList'));
}

/** Real name and order from Fantlab, unless the user has already started typing. */
async function suggestSeries(books, wantName) {
  const job = mk.job;
  const alive = () => mk.job === job && !mk.touched && $('mkSeries').open;
  $('mkMsg').textContent = t('Ищу серию…');
  let found = null;
  for (const e of books.slice(0, 3)) {
    let cycle;
    if (mk.cat === 'books') {
      const w = await findWork(e.values).catch(() => null);
      if (!alive()) break;
      cycle = w?.cycle ? await getCycle(w.cycle.id).catch(() => null) : null;
    } else cycle = await findFranchise(mk.cat, e.values).catch(() => null);
    const nums = matchSeries(cycle, books);
    if (nums) { found = { cycle, nums }; break; }
  }
  if (mk.job !== job) return;
  $('mkMsg').textContent = '';
  if (!found || !alive()) return;
  if (wantName) $('mkName').value = ownSeriesName(found.cycle, state.entries[mk.cat]) || (getLang() === 'en' && found.cycle.original) || found.cycle.name;
  // Known numbers first; books Fantlab doesn't list keep going after them.
  let next = Math.max(...found.nums.values());
  mk.items = mk.items.map((it) => ({ id: it.id, n: found.nums.get(it.id) || ++next })).sort((a, b) => a.n - b.n);
  renderMakeSeries();
}

async function saveSeries(clear = false) {
  const name = seriesField($('mkName').value);
  if (!clear && !name) { $('mkMsg').textContent = t('Нужно название серии'); $('mkName').focus(); return; }
  const nums = mk.items.map((it) => it.n).filter(Boolean);
  if (!clear && nums.some((n) => !Number.isInteger(n) || n < 1 || n > 999)) { $('mkMsg').textContent = t('Номер: целое число от 1 до 999'); return; }
  if (!clear && new Set(nums).size < nums.length) { $('mkMsg').textContent = t('У двух книг один номер'); return; }
  const c = getCatalog(mk.cat);
  const before = [];
  const jobs = [];
  for (const it of mk.items) {
    const e = state.entries[mk.cat].find((x) => x.id === it.id);
    if (!e) continue;
    before.push([e.id, e.values.series || '']);
    jobs.push(fb.updateEntry(c.id, e.id, normalize(c, { ...e.values, series: clear ? '' : seriesField(name, it.n) })));
  }
  const grouped = state.settings.groupSeries;
  if (!clear) { state.settings.groupSeries = true; syncSettings(); } // so they show as one card
  mk.job = null;
  $('mkSeries').close();
  setSelecting(false);
  const fail = (err) => toast(t('Не сохранилось: {e}', { e: err.message }));
  Promise.all(jobs).catch(fail);
  toast(clear ? t('Убрано из серии: {n}', { n: jobs.length }) : t('Серия «{s}» собрана: {n}', { s: name, n: jobs.length }), () => {
    state.settings.groupSeries = grouped;
    syncSettings();
    Promise.all(before.map(([id, series]) => {
      const e = state.entries[c.id].find((x) => x.id === id);
      return e && fb.updateEntry(c.id, id, normalize(c, { ...e.values, series }));
    })).catch(fail);
    renderArchive();
  });
}

function undoDelete() {
  const p = state.pendingDelete;
  if (!p) return;
  clearTimeout(p.timer);
  state.pendingDelete = null;
  $('toast').hidden = true;
  render();
}

let toastTimer;
let toastAction = null;
function toast(text, action, actionLabel = t('Отменить')) {
  // An open window makes everything outside it unclickable, so the message moves into it.
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append($('toast'));
  $('toastText').textContent = text;
  toastAction = action || null;
  $('toastBtn').hidden = !action;
  $('toastBtn').textContent = actionLabel;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}

// ---------- recommendations ----------
const rejectedKey = () => `rejected:${state.cat}`;
const recsKey = () => `recs:${state.cat}`;

function renderMoodChips() {
  $('moodChips').innerHTML = MOODS.map((m) =>
    `<button type="button" role="radio" class="chip" data-mood="${m.id}" aria-checked="${state.mood === m.id}">${esc(t(m.label))}</button>`).join('');
}

function recFilter() {
  const id = state.cat;
  state.recFilter[id] ||= { seeds: [], era: '', wish: '', kind: '', series: [], ...store.get(`recFilter:${id}`, {}) };
  state.recFilter[id].series = seriesIds(state.recFilter[id].series);
  return state.recFilter[id];
}
function saveRecFilter() { store.set(`recFilter:${state.cat}`, recFilter()); }

function renderRecFilters() {
  const f = recFilter();
  const entries = state.entries[state.cat] || [];
  f.seeds = f.seeds.filter((id) => entries.some((e) => e.id === id));
  $('seedChips').innerHTML = f.seeds.map((id) => {
    const e = entries.find((x) => x.id === id);
    return `<span class="seed">${posterHTML(e.values, { cls: 'mini', ring: false })}<span>${esc(showTitle(e.values))}</span><button type="button" class="seed-x" data-unseed="${esc(id)}" aria-label="${esc(t('Убрать'))}">${icon('x')}</button></span>`;
  }).join('');
  applyVars($('seedChips'));
  $('eraDd').innerHTML = ddHTML('era', t('Годы выхода'), ERAS.map((x) => ({ v: x.id, text: t(x.label) })), f.era, icon('calendar', 'ic dd-lead'));
  $('eraDd').querySelector('.dd-btn').classList.toggle('set', !!f.era);
  $('serDd').hidden = state.cat !== 'books';
  $('recKindDd').hidden = state.cat !== 'books';
  if (state.cat === 'books') {
    $('recKindDd').innerHTML = ddHTML('reckind', t('Тип книги'), [{ v: '', text: t('Любой тип') }, { v: 'fiction', text: t('Художественные') }, { v: 'nonfiction', text: t('Нон-фикшн') }], f.kind || '', icon('book', 'ic dd-lead'));
    $('recKindDd').querySelector('.dd-btn').classList.toggle('set', !!f.kind);
  }
  if (state.cat === 'books') {
    const ids = seriesIds(f.series);
    const text = !ids.length ? t('Любые серии') : ids.length === 1 ? t(SERIES_FILTERS.find((x) => x.id === ids[0]).label)
      : ids.map((id) => t({ single: 'отдельные', short: 'до 3 книг', finished: 'закончены' }[id])).join(' · ');
    $('serDd').innerHTML = ddHTML('series', t('Серии'), SERIES_FILTERS.map((x) => ({ v: x.id, text: t(x.label) })), '', icon('stack', 'ic dd-lead'), { values: ids, text });
    $('serDd').querySelector('.dd-btn').classList.toggle('set', ids.length > 0);
  }
  if (document.activeElement !== $('wishIn')) $('wishIn').value = f.wish;
  renderRecReset();
}
const recFiltered = (f) => !!(f.seeds.length || f.era || f.kind || f.series.length || f.wish.trim());
function renderRecReset() { $('recReset').hidden = !recFiltered(recFilter()); }
function resetRecFilters() {
  const id = state.cat;
  const was = structuredClone(recFilter());
  const put = (f) => { state.recFilter[id] = f; store.set(`recFilter:${id}`, f); if (state.cat === id) { $('wishIn').value = f.wish; renderRecFilters(); } };
  put({ seeds: [], era: '', wish: '', kind: '', series: [] });
  toast(t('Фильтры сброшены'), () => put(was));
}

function openSeedPicker() {
  const f = recFilter();
  const entries = (state.entries[state.cat] || []).filter((e) => !isPlanned(e)).map((e) => withAvg(cat(), e))
    .sort((a, b) => (Number(b.values.overall) || 0) - (Number(a.values.overall) || 0));
  $('seedGrid').innerHTML = entries.map((e) => `<button type="button" class="card seed-card" data-seed="${esc(e.id)}" aria-pressed="${f.seeds.includes(e.id)}">
    ${posterHTML(e.values, { ring: false, extra: `<span class="seed-check">${icon('check')}</span>` })}${underCover(showTitle(e.values), '', '', e.values.overall)}</button>`).join('');
  applyVars($('seedGrid'));
  $('seedCount').textContent = t('Выбрано: {n} из 5', { n: f.seeds.length });
  openSheet($('seedPicker'));
}

// Bumped when poster matching improves: cached picks get their posters looked up again.
const POSTER_V = 2;
async function refreshRecPosters(catId) {
  const r = state.recs[catId];
  if (!r?.items?.length || r.pv === POSTER_V) return;
  const key = `recs:${catId}`;
  r.pv = POSTER_V;
  await Promise.all(r.items.map(async (it) => {
    it.poster = (await findPoster(catId, { title: it.title, titleEn: it.original, author: catId === 'books' ? it.creator : '' })) || '';
  }));
  store.set(key, r);
  if (state.cat === catId && state.view === 'recs') renderRecs();
}

const FIND_NEXT = { films: 'Найти следующий фильм', books: 'Найти следующую книгу', series: 'Найти следующий сериал', games: 'Найти следующую игру' };
function renderRecs() {
  const c = cat();
  renderMoodChips();
  renderRecFilters();
  const entries = state.entries[c.id] || [];
  const taste = tasteEntries(c, entries);
  $('recsBtn').disabled = state.recsLoading || !taste.length;
  if (!state.recs[c.id]) { state.recs[c.id] = store.get(recsKey(), null); refreshRecPosters(c.id); }
  const r = state.recs[c.id];
  $('recsBtn').hidden = !state.recsLoading && !r?.items?.length; // the big button below does it
  if (state.recsLoading) return; // skeleton already shown
  if (!taste.length) {
    $('recsBody').innerHTML = `<div class="empty"><p class="big">${t('Сначала пара записей')}</p><button type="button" class="primary" data-act="to-archive">${t('Открыть архив')}</button></div>`;
    return;
  }
  if (!r?.items?.length) {
    $('recsBody').innerHTML = `<div class="recs-intro">
      <div class="orb" aria-hidden="true">${icon('spark', 'ic big')}</div>
      <p class="big">${t('Подборка под твой вкус')}</p>
      <button type="button" class="primary big-btn glow rec-find" data-act="regen">${icon('spark')}${t(FIND_NEXT[c.id])}</button>
    </div>`;
    return;
  }
  const owned = new Set(entries.map((e) => e.values.title.toLowerCase()));
  const [hero, ...rest] = r.items;
  const mood = MOODS.find((m) => m.id === r.mood);
  $('recsBody').innerHTML = `
    ${recHeroHTML(c, hero, owned)}
    <div class="recs-meta"><span>${esc(t(mood?.label || ''))} · ${new Date(r.at).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })}</span>
      <span class="recs-acts"><button type="button" class="ghost sm" data-act="clear-recs">${icon('x')}${t('Очистить')}</button>
      <button type="button" class="ghost sm" data-act="regen">${icon('refresh')}${t('Ещё вариантов')}</button></span></div>
    <div class="grid recs-grid">${rest.map((x, i) => recCardHTML(x, i + 1, owned)).join('')}</div>`;
  applyVars($('recsBody'));
  fillRatings($('recsBody').querySelector('.rec-hero [data-rates]'), c.id, { title: hero.title, titleEn: hero.original, author: c.id === 'books' ? hero.creator : '' });
}

function recActions(r, i, owned) {
  const added = owned.has(r.title.toLowerCase());
  return `<button type="button" class="${added ? 'done' : 'primary'}" data-rec-add="${i}"${added ? ' disabled' : ''}>${icon(added ? 'check' : 'bookmark')}${added ? t('В планах') : t('В планы')}</button>
    <button type="button" class="ghost" data-rec-no="${i}" aria-label="${esc(t('Не интересно: {t}', { t: r.title }))}">${t('Не то')}</button>`;
}

const recTitle = (r) => showTitle({ title: r.title, titleEn: r.original });
const recAlt = (r) => otherTitle({ title: r.title, titleEn: r.original });

// "Серия «Эмпирей» · книга 1 из 5" / short "1 из 5" for the poster chip.
function recSeriesText(s, long) {
  const pos = s.n && s.total ? t('книга {n} из {m}', { n: s.n, m: s.total }) : s.n ? t('книга {n}', { n: s.n }) : s.total ? plural(s.total, ['{n} книга', '{n} книги', '{n} книг'], ['{n} book', '{n} books']).replace('{n}', s.total) : '';
  return long ? [t('Серия «{s}»', { s: s.name }), pos].filter(Boolean).join(' · ') : pos;
}
const recSeriesShort = (s) => (s.n && s.total ? t('{n} из {m}', { n: s.n, m: s.total }) : s.total ? t('{n} кн.', { n: s.total }) : t('Серия'));
const serStatusTag = (s) => (s.finished === true ? `<span class="ser-tag done">${t('закончена')}</span>` : s.finished === false ? `<span class="ser-tag go">${t('продолжается')}</span>` : '');

function recHeroHTML(c, r, owned) {
  const img = displayURL(r.poster);
  const sub = [recAlt(r), r.year, r.creator].filter(Boolean);
  return `<article class="rec-hero" data-hue="${hue(r.title)}">
    <div class="rec-bg"${img ? ` data-bg="${esc(img)}"` : ''} aria-hidden="true"></div>
    ${posterHTML({ title: r.title, titleEn: r.original, poster: r.poster }, { cls: 'rec-poster', ring: false, eager: true })}
    <div class="rec-info">
      <span class="match" data-p="${r.match}">${t('{n}% совпадение', { n: `<b>${r.match}</b>` }).replace('</b>%', '%</b>')}</span>
      <h2>${esc(recTitle(r))}</h2>
      ${sub.length ? `<p class="d-sub">${sub.map(esc).join(' · ')}</p>` : ''}
      ${r.series ? `<p class="rec-ser">${icon('stack')}<span>${esc(recSeriesText(r.series, true))}</span>${serStatusTag(r.series)}</p>` : ''}
      ${r.genre ? `<div class="d-genres">${r.genre.split(',').map((g) => `<span>${esc(genreName(g.trim()))}</span>`).join('')}</div>` : ''}
      <div class="ext-rates" data-rates="${esc(c.id)}" hidden></div>
      <p class="why"><small>${t('Почему тебе')}</small>${esc(r.why)}</p>
      <div class="d-actions">${recActions(r, 0, owned)}</div>
    </div>
  </article>`;
}

function recCardHTML(r, i, owned) {
  return `<article class="rec-card">
    <button type="button" class="rec-open" data-rec-feature="${i}" aria-label="${esc(t('Подробнее: {t}', { t: recTitle(r) }))}">
      ${posterHTML({ title: r.title, titleEn: r.original, poster: r.poster }, { ring: false })}
    </button>
    <span class="ctitle">${esc(recTitle(r))}</span>
    <span class="cmeta">${esc(r.creator || r.year || '')}</span>
    <span class="cnote">${esc([t('{n}% совпадение', { n: r.match }), r.series && recSeriesShort(r.series)].filter(Boolean).join(', '))}</span>
    <p class="why-s">${esc(r.why)}</p>
    <div class="rec-actions">${recActions(r, i, owned)}</div>
  </article>`;
}

function recsSkeleton() {
  return `<div class="rec-hero skel"><div class="poster rec-poster"></div><div class="rec-info"><span class="sk-line w40"></span><span class="sk-line w80 tall"></span><span class="sk-line w60"></span><span class="sk-line"></span><span class="sk-line"></span><p class="muted" id="recsStep">${t('Изучаю твои оценки…')}</p></div></div>
    <div class="grid recs-grid">${Array.from({ length: 4 }, () => '<div class="card skel"><div class="poster"></div><span class="sk-line"></span><span class="sk-line w60"></span></div>').join('')}</div>`;
}

async function generateRecs() {
  const c = cat();
  const catId = c.id;
  const entries = state.entries[catId] || [];
  const rejected = store.get(rejectedKey(), []);
  state.recsLoading = true;
  $('recsBtn').disabled = true;
  $('recsBtn').classList.add('busy');
  $('recsBody').innerHTML = recsSkeleton();
  const steps = ['Изучаю твои оценки…', 'Ищу, что совпадает по ощущениям…', 'Отсеиваю то, что уже есть в архиве…'].map((x) => t(x));
  let si = 0;
  const ticker = setInterval(() => { const el = $('recsStep'); if (el) el.textContent = steps[++si % steps.length]; }, 1800);
  try {
    const f = recFilter();
    const filters = { seeds: f.seeds.map((id) => entries.find((e) => e.id === id)).filter(Boolean), era: f.era, wish: f.wish, series: catId === 'books' ? f.series : '', kind: catId === 'books' ? f.kind : '' };
    const text = await fb.generate(recSystem(getLang()), buildRecPrompt(c, entries, state.mood, rejected, getLang(), filters), { temperature: 0.9 });
    const items = parseRecs(text, entries.flatMap((e) => [e.values.title, e.values.titleEn]).filter(Boolean), rejected)
      .filter((it) => fitsSeriesFilter(it, filters.series))
      .filter((it) => !filters.kind || it.nonfiction == null || it.nonfiction === (filters.kind === 'nonfiction'));
    if (!items.length) throw new Error(t('ИИ не нашёл ничего нового, попробуй другое настроение'));
    clearInterval(ticker);
    const el = $('recsStep'); if (el) el.textContent = t('Подбираю постеры…');
    // Posters in parallel; each lookup is best-effort.
    await Promise.all(items.map(async (it) => {
      const author = catId === 'books' ? it.creator : '';
      it.poster = (await findPoster(catId, { title: it.title, titleEn: it.original, author })) || '';
    }));
    // Same poster as an archive entry = same work under another title: drop it.
    const ownedPosters = new Set(entries.map((e) => e.values.poster).filter(Boolean));
    const fresh = items.filter((it) => !it.poster || !ownedPosters.has(it.poster));
    if (!fresh.length) throw new Error(t('ИИ не нашёл ничего нового, попробуй другое настроение'));
    const r = { items: fresh, mood: state.mood, at: Date.now(), pv: POSTER_V };
    state.recs[catId] = r;
    store.set(`recs:${catId}`, r);
  } catch (err) {
    clearInterval(ticker);
    state.recsLoading = false;
    if (state.cat === catId && state.view === 'recs') {
      $('recsBody').innerHTML = `<div class="empty"><p class="big">${t('Не получилось')}</p><p>${esc(aiError(err))}</p><button type="button" class="primary" data-act="regen">${t('Попробовать снова')}</button></div>`;
      $('recsBtn').disabled = false;
    }
    $('recsBtn').classList.remove('busy');
    return;
  } finally {
    clearInterval(ticker);
  }
  state.recsLoading = false;
  $('recsBtn').classList.remove('busy');
  if (state.cat === catId && state.view === 'recs') renderRecs();
}

async function addRec(i) {
  const c = cat();
  const r = state.recs[c.id]?.items?.[i];
  if (!r) return;
  try {
    const values = normalize(c, recToValues(c, r));
    await fb.createEntry(c.id, values);
    toast(t('«{t}» в планах', { t: recTitle(r) }));
  } catch (err) {
    toast(t('Не добавилось: {e}', { e: err.problems ? Object.values(err.problems).map((x) => t(x)).join('; ') : err.message }));
  }
}

function rejectRec(i) {
  const c = cat();
  const r = state.recs[c.id];
  const item = r?.items?.[i];
  if (!item) return;
  const rejected = store.get(rejectedKey(), []);
  store.set(rejectedKey(), [...new Set([...rejected, item.title])].slice(-200));
  r.items.splice(i, 1);
  store.set(recsKey(), r);
  renderRecs();
  toast(t('Больше не предложу «{t}»', { t: recTitle(item) }));
}

function featureRec(i) {
  const r = state.recs[state.cat];
  if (!r?.items?.[i]) return;
  const [it] = r.items.splice(i, 1);
  r.items.unshift(it);
  store.set(recsKey(), r);
  renderRecs();
  $('recsBody').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- posters for existing entries ----------
// Finds missing covers and, for covers that came from automatic lookup, adds the
// other-language edition (Fantlab / OMDb). Covers pasted by hand are never replaced.
const CHECKED_KEY = 'postersChecked:v2';
async function bulkPosters() {
  const c = cat();
  const checked = new Set(store.get(CHECKED_KEY, []));
  const todo = (state.entries[c.id] || []).filter((e) => !e.values.poster
    || (!e.values.posterEn && autoPoster(e.values.poster) && !checked.has(e.id)));
  if (!todo.length) { $('postersMsg').textContent = t('Обложки уже у всех записей.'); return; }
  $('postersBtn').disabled = true;
  let found = 0;
  try {
    for (const [i, e] of todo.entries()) {
      $('postersMsg').textContent = t('Ищу {i} из {n}…', { i: i + 1, n: todo.length });
      const v = e.values;
      const { poster, posterEn } = await findPosters(c.id, v);
      checked.add(e.id);
      const next = { ...v, poster: !v.poster || autoPoster(v.poster) ? poster || v.poster || '' : v.poster, posterEn: posterEn || v.posterEn || '' };
      if (!next.poster) delete next.poster;
      if (!next.posterEn || next.posterEn === next.poster) delete next.posterEn;
      if (next.poster === v.poster && next.posterEn === v.posterEn) continue;
      await fb.updateEntry(c.id, e.id, next);
      found++;
    }
    store.set(CHECKED_KEY, [...checked].slice(-3000));
    $('postersMsg').textContent = t('Обновлено обложек: {f} из {n}.', { f: found, n: todo.length });
  } catch (err) {
    $('postersMsg').textContent = t('Ошибка: {e}', { e: err.message });
  } finally {
    $('postersBtn').disabled = false;
  }
}

// ---------- fiction / non-fiction for the whole archive ----------
const kinds = { list: [], nf: new Set() };

async function sortKinds() {
  const list = unsorted(state.entries.books || []);
  if (!list.length) { $('postersMsg').textContent = t('Тип уже есть у всех книг.'); return; }
  $('kindBtn').disabled = true;
  $('postersMsg').textContent = t('ИИ определяет тип книг…');
  try {
    const nf = new Set();
    for (let i = 0; i < list.length; i += 80) {
      const part = list.slice(i, i + 80);
      for (const id of parseKinds(await fb.generate(KIND_SYSTEM, kindPrompt(part), { temperature: 0 }), part)) nf.add(id);
    }
    kinds.nf = nf;
    kinds.list = [...list.filter((e) => nf.has(e.id)), ...list.filter((e) => !nf.has(e.id))]; // guesses first
    $('postersMsg').textContent = '';
    document.querySelector('details.io').open = false;
    $('kindList').innerHTML = kinds.list.map((e) => `<li><label class="re-row${nf.has(e.id) ? ' on' : ''}">
      <input type="checkbox" data-kid="${esc(e.id)}"${nf.has(e.id) ? ' checked' : ''}><span class="box" aria-hidden="true">${icon('check')}</span>
      ${posterHTML(e.values, { cls: 'mini', ring: false })}
      <span class="re-main"><b>${esc(showTitle(e.values))}</b><small>${esc([e.values.author, e.values.genre].filter(Boolean).join(' · ') || t('без автора'))}</small></span></label></li>`).join('');
    applyVars($('kindList'));
    kindSummary();
    $('kindSave').disabled = false;
    openSheet($('kinds'));
  } catch (err) {
    $('postersMsg').textContent = aiError(err);
  } finally {
    $('kindBtn').disabled = false;
  }
}

function kindSummary() {
  $('kindMsg').textContent = t('Нон-фикшн: {n} · художественных: {m}', { n: kinds.nf.size, m: kinds.list.length - kinds.nf.size });
}

async function saveKinds() {
  $('kindSave').disabled = true;
  try {
    for (let i = 0; i < kinds.list.length; i += 10) {
      await Promise.all(kinds.list.slice(i, i + 10).map(({ id }) => {
        const e = (state.entries.books || []).find((x) => x.id === id); // current values, not the ones from when the list opened
        return e && fb.updateEntry('books', id, { ...e.values, kind: kinds.nf.has(id) ? NONFICTION : FICTION });
      }));
    }
    $('kinds').close();
    toast(t('Тип сохранён у книг: {n}', { n: kinds.list.length }));
  } catch (err) {
    $('kindMsg').textContent = t('Ошибка: {e}', { e: err.message });
    $('kindSave').disabled = false;
  }
}

/** Fills the empty series field of every entry from Fantlab or Wikidata. */
async function bulkSeries() {
  const c = cat();
  const todo = (state.entries[c.id] || []).filter((e) => !e.values.series);
  if (!todo.length) { $('postersMsg').textContent = t('Серия уже указана у всех записей.'); return; }
  $('serBtn').disabled = true;
  let found = 0;
  try {
    for (const [i, { id }] of todo.entries()) {
      $('postersMsg').textContent = t('Ищу {i} из {n}…', { i: i + 1, n: todo.length });
      const cur = () => (state.entries[c.id] || []).find((x) => x.id === id);
      const v = cur()?.values;
      if (!v) continue;
      let name = '', n = null;
      if (c.id === 'books') {
        const w = await findWork(v).catch(() => null);
        const cycle = w?.cycle ? await getCycle(w.cycle.id).catch(() => null) : null;
        n = cycle?.books.length > 1 ? cycle.books.find((b) => b.fid === w.id)?.n : null;
        if (n) name = ownSeriesName(cycle, state.entries.books) || (getLang() === 'en' && cycle.original) || cycle.name;
      } else {
        const fr = await findFranchise(c.id, v).catch(() => null);
        n = partOf(fr, v)?.n;
        if (n) name = ownSeriesName(fr, state.entries[c.id]) || (getLang() === 'en' && fr.original) || fr.name;
      }
      const now = cur()?.values; // may have changed while we were looking
      if (!name || !now || now.series) continue;
      await fb.updateEntry(c.id, id, normalize(c, { ...now, series: seriesField(name, n) }));
      found++;
    }
    $('postersMsg').textContent = t('Найдено: {f} из {n}.', { f: found, n: todo.length });
  } catch (err) {
    $('postersMsg').textContent = t('Ошибка: {e}', { e: err.message });
  } finally {
    $('serBtn').disabled = false;
  }
}

async function bulkEnglish() {
  const c = cat();
  const noName = (v) => !v.makerEn && isCyrillic(makerOf(v));
  const todo = (state.entries[c.id] || []).filter((e) => !e.values.titleEn || noName(e.values));
  if (!todo.length) { $('postersMsg').textContent = t('У всех записей уже есть английские названия и имена.'); return; }
  $('enBtn').disabled = true;
  let found = 0;
  const names = new Map(); // one lookup per person
  try {
    for (const [i, e] of todo.entries()) {
      $('postersMsg').textContent = t('Ищу {i} из {n}…', { i: i + 1, n: todo.length });
      const titleEn = e.values.titleEn || await findEnglishTitle(c.id, e.values);
      const who = makerOf(e.values);
      if (noName(e.values) && !names.has(who)) names.set(who, await findMakerEn(c.id, e.values));
      const makerEn = e.values.makerEn || names.get(who);
      if ((titleEn || '') === (e.values.titleEn || '') && (makerEn || '') === (e.values.makerEn || '')) continue;
      await fb.updateEntry(c.id, e.id, normalize(c, { ...e.values, titleEn: titleEn || '', makerEn: makerEn || '' }));
      found++;
    }
    $('postersMsg').textContent = t('Найдено: {f} из {n}.', { f: found, n: todo.length }) + (found < todo.length ? t(' Остальные можно вписать вручную.') : '');
  } catch (err) {
    $('postersMsg').textContent = t('Ошибка: {e}', { e: err.message });
  } finally {
    $('enBtn').disabled = false;
  }
}

// ---------- settings ----------
function applyTheme() {
  const th = state.settings.theme;
  if (th === 'dark' || th === 'light') document.documentElement.dataset.theme = th;
  else delete document.documentElement.dataset.theme;
}

function segHTML(name, value, opts) {
  return `<div class="seg wide" role="radiogroup">${opts.map(([v, l]) =>
    `<button type="button" role="radio" data-set="${name}" data-val="${v}" aria-checked="${value === v}" aria-selected="${value === v}">${esc(l)}</button>`).join('')}</div>`;
}

async function cacheInfo() {
  try {
    const c = await caches.open('posters-v1');
    const keys = await c.keys();
    const est = await navigator.storage?.estimate?.();
    const mb = est?.usage ? (est.usage / 1048576).toFixed(1).replace('.', getLang() === 'ru' ? ',' : '.') : '—';
    return t('Сохранено: {n} · {mb} МБ', { n: keys.length, mb });
  } catch {
    return t('Хранилище недоступно в этом браузере');
  }
}

// ---------- who can see the archive ----------
const share = { info: null, rotate: false };
const shareLink = () => (accessOf(state.profile) === 'link'
  ? share.info?.key && `${location.origin}/#l/${fb.currentUser().uid}/${share.info.key}`
  : `${location.origin}/#@${state.profile?.handle}`);

async function loadShare() {
  const mode = accessOf(state.profile);
  share.info = null;
  if (!state.blocks) state.blocks = await fb.listBlocks().catch(() => null);
  if (mode !== 'closed') share.info = await fb.shareInfo(mode).catch(() => null);
  if (mode === accessOf(state.profile) && $('settings').open) renderShare();
}

function renderShare() {
  const box = $('shareBox');
  if (!box) return;
  const mode = accessOf(state.profile);
  const link = mode !== 'closed' && shareLink();
  const n = share.info;
  box.innerHTML = `${segHTML('access', mode, [['closed', t('Закрыт')], ['link', t('По ссылке')], ['list', t('Виден всем')]])}
    ${mode === 'handle' ? `<p class="small">${t('Сейчас открыт всем, кто знает твой ник. Выбери один из вариантов.')}</p>` : ''}
    ${link ? `<div class="set-row link-row"><code>${esc(link)}</code><button type="button" class="sm" data-act="copy-link">${t('Копировать')}</button></div>` : ''}
    ${mode === 'link' && n ? `<div class="set-row"><span class="muted small">${n.guests == null ? '' : esc(t('Открыли ссылку: {n}', { n: n.guests }))}</span><button type="button" class="sm${share.rotate ? ' danger' : ''}" data-act="rotate-link">${icon('refresh')}${share.rotate ? t('Старая перестанет работать. Сменить?') : t('Сменить ссылку')}</button></div>` : ''}
    ${mode === 'list' && n ? `<div class="set-row"><span class="like own">${icon('heart')}<b>${n.likes}</b></span><button type="button" class="sm" data-act="people">${icon('people')}${t('Люди')}</button></div>` : ''}
    ${state.blocks?.length ? `<div class="blocked"><span class="muted small">${t('Заблокированы')}</span>${state.blocks.map((b) => `<button type="button" class="chip" data-unblock="${esc(b.uid)}" aria-label="${esc(t('Разблокировать {n}', { n: b.name }))}">${esc(b.name || '?')}${icon('x')}</button>`).join('')}</div>` : ''}
    <p class="err small" id="shareMsg"></p>`;
}

const myCard = () => buildCard(state.profile || {}, state.entries, state.hidden, state.settings.pins, state.settings.prime);
const cardReady = () => !readOnly() && visibleCats().every((c) => state.entries[c.id]);

async function setAccess(access, undo = false) {
  const was = accessOf(state.profile);
  if (access === was) return;
  if (access === 'list' && !state.profile?.handle) { $('shareMsg').textContent = t('Сначала задай ник'); $('setHandle')?.focus(); return; }
  if (access === 'list' && !cardReady()) { $('shareMsg').textContent = t('Загрузка…'); return; }
  share.rotate = false;
  for (const b of $('shareBox')?.querySelectorAll('[data-set]') || []) b.disabled = true;
  try {
    await fb.setAccess(access, access === 'list' ? myCard() : null);
    state.profile = { ...state.profile, access, public: access === 'list' };
    const back = was === 'handle' ? 'closed' : was;
    if (access !== 'closed' && !undo) toast(access === 'list' ? t('Архив виден всем, вместе с заметками') : t('Архив открыт по ссылке, вместе с заметками'), () => setAccess(back, true));
    else toast({ closed: t('Архив закрыт'), link: t('Архив открыт по ссылке, вместе с заметками'), list: t('Архив виден всем, вместе с заметками') }[access]);
    renderShare();
    loadShare();
  } catch (e) {
    renderShare();
    const msg = access === 'list' && e.code === 'permission-denied' && await fb.amHidden() ? t('Модератор скрыл этот архив из списка') : t('Не сохранилось: {e}', { e: e.message });
    if ($('shareMsg')) $('shareMsg').textContent = msg; else toast(msg);
  }
}

async function rotateLink(b) {
  if (!share.rotate) { share.rotate = true; renderShare(); $('shareBox').querySelector('[data-act=rotate-link]').focus(); return; }
  share.rotate = false;
  b.disabled = true;
  try { await fb.rotateKey(); toast(t('Новая ссылка готова, старая больше не работает')); } catch (e) { toast(t('Не сохранилось: {e}', { e: e.message })); }
  loadShare();
}

// Keeps the people-page card in step with the archive (new entries, hidden catalogs, name).
let cardTimer, cardSent = '';
function syncCard() {
  clearTimeout(cardTimer);
  if (state.profile?.access !== 'list' || !cardReady()) return;
  cardTimer = setTimeout(() => {
    if (state.profile?.access !== 'list' || !cardReady()) return;
    const card = myCard();
    const sig = JSON.stringify(card);
    if (sig === cardSent) return;
    cardSent = sig;
    fb.saveCard(card).catch((e) => { cardSent = ''; console.warn('card', e); });
  }, 1500);
}

function supportHTML() {
  const links = donateLinks(fb?.donate);
  const mail = feedbackLink(fb?.feedback, t('Архив впечатлений: отзыв'));
  return (mail ? `<section class="support">${icon('mail')}<b>${t('Нашли ошибку или есть идея?')}</b><span><a class="btn" href="${esc(mail)}">${t('Написать отзыв')}</a></span></section>` : '')
    + (links.length ? `<section class="support">${icon('heart')}<b>${t('Помоги сделать приложение лучше')}</b><span>${links.map((l) => `<a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${l.name === 'Stripe' ? t('Картой') : esc(l.name)}</a>`).join('')}</span></section>` : '');
}

async function renderSettings() {
  const s = state.settings;
  const user = fb?.currentUser?.();
  const pr = state.profile || {};
  const signedIn = !!user && !readOnly(); // in someone else's archive only device settings
  const tabs = [signedIn && ['profile', t('Профиль')], ['scores', t('Оценки и каталоги')], ['look', t('Вид')], ['data', t('Данные')]].filter(Boolean);
  if (!tabs.some(([id]) => id === state.setTab)) state.setTab = tabs[0][0];
  const pane = (id) => `<div class="set-pane" role="tabpanel" data-pane="${id}"${id === state.setTab ? '' : ' hidden'}>`;
  $('setBody').innerHTML = `<div class="set-nav" role="tablist" aria-label="${esc(t('Разделы настроек'))}">${tabs.map(([id, name]) => `<button type="button" role="tab" data-set-tab="${id}" aria-selected="${id === state.setTab}">${esc(name)}</button>`).join('')}</div>
    ${pane('profile')}
    ${signedIn ? `<section><h3>${t('Профиль')}</h3>
      <div class="fields">
        <label class="fld"><span>${t('Имя')}</span><input id="setName" maxlength="60" value="${esc(pr.name || user.displayName || '')}" autocomplete="nickname"></label>
        <label class="fld"><span>${t('Ник')}</span><span class="at-in"><b>@</b><input id="setHandle" maxlength="24" value="${esc(pr.handle || '')}" placeholder="${esc(t('латиница, цифры и _, от 3 до 24 символов'))}" autocapitalize="off" spellcheck="false"></span></label>
      </div>
      <div class="set-row"><span id="profMsg" class="muted small"></span><button type="button" class="sm" data-act="save-profile">${t('Сохранить')}</button></div></section>
    <section><h3>${t('Кто видит архив')} ${info(t('По ссылке: откроет только тот, у кого есть секретная ссылка, после входа через Google. Виден всем: архив есть в разделе «Люди». Гости видят открытые каталоги целиком, вместе с заметками и цитатами. Скрытые каталоги не видны.'))}</h3><div id="shareBox"></div></section>
    <section><h3>${t('Prime-категория')} ${info(t('Твой главный каталог. Он виден на карточке в «Людях», и по нему тебя можно найти. «Авто» берёт каталог, где больше всего записей.'))}</h3>${segHTML('prime', state.hidden.includes(s.prime) ? '' : s.prime || '', [['', t('Авто')], ...visibleCats().map((c) => [c.id, cTitle(c)])])}</section>` : ''}
    ${signedIn ? `<section><h3>${t('Аккаунт')} ${info(t('Настройки синхронизируются между устройствами.'))}</h3>
      <div class="set-row"><span>${esc(pr.name || user.displayName || '')}<br><span class="muted small">${esc(user.email || '')}</span></span><button type="button" class="sm danger" data-act="sign-out">${t('Выйти')}</button></div></section>` : ''}
    </div>
    ${pane('scores')}
    <section><h3>${t('Шкала оценок')} ${info(t('Оценки хранятся в 10-балльной шкале, поэтому переключать можно в любой момент.'))}</h3>${segHTML('scale', String(s.scale), [['5', t('5 баллов')], ['10', t('10 баллов')]])}</section>
    ${signedIn ? `<section><h3>${t('Каталоги')} ${info(t('Выключи то, чем не пользуешься: вкладка исчезнет, записи сохранятся.'))}</h3>
      <div class="chips">${CATALOGS.map((c) => `<button type="button" class="chip" role="switch" data-cat-toggle="${c.id}" aria-checked="${!state.hidden.includes(c.id)}">${esc(cTitle(c))}</button>`).join('')}</div>
      <p class="err small" id="catMsg"></p></section>` : ''}
    </div>
    ${pane('look')}
    <section><h3>${t('Язык интерфейса')} ${info(t('Жанры и объяснения в подборках пишутся на языке интерфейса.'))}</h3>${segHTML('lang', s.lang, [['auto', t('Как в системе')], ['ru', 'Русский'], ['en', 'English']])}</section>
    <section><h3>${t('Названия на карточках')} ${info(t('Если английского названия нет, покажется русское. В карточке записи видны оба.'))}</h3>${segHTML('titles', titlesLang(), [['ru', t('Русские')], ['en', t('Английские')]])}</section>
    <section><h3>${t('Тема')}</h3>${segHTML('theme', s.theme, [['auto', t('Как в системе')], ['dark', t('Тёмная')], ['light', t('Светлая')]])}</section>
    <section><h3>${t('Горячие клавиши')}</h3>
      <dl class="keys"><div><dt><kbd>/</kbd></dt><dd>${t('поиск')}</dd></div><div><dt><kbd>N</kbd></dt><dd>${t('новая запись')}</dd></div>
      <div><dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>${t('листать карточки')}</dd></div><div><dt><kbd>E</kbd></dt><dd>${t('редактировать')}</dd></div>
      <div><dt><kbd>1</kbd>–<kbd>4</kbd></dt><dd>${t('каталоги')}</dd></div><div><dt><kbd>⌘</kbd> <kbd>S</kbd></dt><dd>${t('сохранить')}</dd></div></dl></section>
    </div>
    ${pane('data')}
    ${signedIn ? `<section><h3>${t('Резервная копия')} ${info(t('Один файл со всеми каталогами, оценками, заметками и цитатами. Восстановление ничего не удаляет.'))}</h3><div id="bkBox">${backupBoxHTML()}</div></section>` : ''}
    <section><h3>${t('Постеры на устройстве')}</h3>
      <div class="set-row"><span id="cacheInfo" class="muted">…</span><button type="button" class="sm" data-act="clear-cache">${t('Очистить')}</button></div></section>
    </div>${supportHTML()}`;
  renderShare();
  $('cacheInfo').textContent = await cacheInfo();
}

// Favourites and goals are written one by one and always follow the server:
// an old tab changing its theme must not bring back old ones.
const saveSettingPart = (settings) => fb.saveProfile({ settings }).catch((e) => toast(t('Не сохранилось: {e}', { e: e.message })));
function savePins(pins) {
  state.settings.pins = cleanRefs(pins, 5);
  store.set('settings', state.settings);
  saveSettingPart({ pins: state.settings.pins });
  extrasChanged();
}
function saveGoal(year, catId, n) {
  const g = state.settings.goals ||= {};
  (g[year] ||= {})[catId] = n;
  store.set('settings', state.settings);
  saveSettingPart({ goals: { [year]: { [catId]: n } } });
}
function extrasChanged() {
  syncCard();
  if (state.page && state.page !== 'people') me.render(); else if (!state.page && state.cat && state.view === 'archive' && state.entries[state.cat]) renderStats();
  const b = $('dBody').querySelector('[data-act=pin]');
  if (b) b.setAttribute('aria-pressed', String(lists.isPinned(refOf(state.cat, state.detailId))));
}

let syncTimer;
function syncSettings() {
  store.set('settings', state.settings);
  store.set('hidden', state.hidden);
  if (!fb?.currentUser?.() || readOnly()) return;
  syncCard();
  clearTimeout(syncTimer);
  const { pins, goals, ...own } = state.settings;
  syncTimer = setTimeout(() => fb.saveProfile({ settings: own, hidden: [...state.hidden] }).catch((e) => console.warn('settings sync', e)), 600);
}

function applySettings() {
  followPrime();
  setLang(state.settings.lang);
  configurePosters({ lang: getLang() });
  applyStatic();
  applyTheme();
  if (!$('app').hidden) renderBackupBar();
  if (!$('app').hidden && state.cat) { if (state.page) openPage(state.page, state.listId); else selectCat(state.cat); if ($('detail').open) renderDetail(); }
}

async function setSetting(name, val) {
  if (name === 'access') { setAccess(val); return; }
  state.settings[name] = name === 'scale' ? Number(val) : val;
  if (name === 'prime') syncCard();
  syncSettings();
  applySettings();
  renderSettings();
}

function toggleCatalog(id) {
  const hidden = new Set(state.hidden);
  if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
  if (hidden.size >= CATALOGS.length) { $('catMsg').textContent = t('Хотя бы один каталог должен остаться'); return; }
  state.hidden = [...hidden];
  syncSettings();
  applySettings();
  renderSettings();
}

async function saveProfileForm() {
  const name = $('setName').value.trim().slice(0, 60);
  const handle = $('setHandle').value.trim().toLowerCase().replace(/^@/, '');
  $('profMsg').textContent = '…';
  try {
    if (handle && handle !== state.profile?.handle) {
      if (!fb.HANDLE_RE.test(handle)) throw new Error(t('Ник: латиница в нижнем регистре, цифры и _, 3–24 символа'));
      await fb.claimHandle(handle, state.profile?.handle);
    }
    await fb.saveProfile({ name });
    $('who').textContent = name;
    $('profMsg').textContent = t('Сохранено');
  } catch (e) {
    $('profMsg').textContent = /handle-taken/.test(e.message) ? t('Этот ник уже занят') : /bad-handle/.test(e.message) ? t('Ник: латиница в нижнем регистре, цифры и _, 3–24 символа') : e.message;
  }
}

// ---------- AI import ----------
const imp = { analysis: null, mapping: [], opts: {}, rows: [], warnings: [] };

function openImporter() {
  $('impStart').hidden = false;
  $('impReview').hidden = true;
  $('impFoot').hidden = true;
  $('impText').value = '';
  $('impFile').value = '';
  openSheet($('importer'));
  $('impText').focus();
}

async function runImportAnalysis() {
  const c = cat();
  let text = $('impText').value;
  const file = $('impFile').files[0];
  if (file) text = await file.text();
  $('impGo').disabled = true;
  $('impGo').classList.add('busy');
  try {
    imp.analysis = analyze(c, text);
    imp.opts = {};
    $('impStart').hidden = true;
    $('impReview').hidden = false;
    $('impFoot').hidden = false;
    if (imp.analysis.kind === 'table') {
      imp.mapping = imp.analysis.mapping.slice();
      if (!imp.analysis.exact) {
        $('impReview').innerHTML = `<p class="muted">${t('ИИ сопоставляет колонки…')}</p>`;
        const ans = await fb.generate(MAP_SYSTEM, mapPrompt(c, imp.analysis.table), { temperature: 0 });
        const m = parseMapAnswer(ans, c, imp.analysis.table[0].length);
        imp.mapping = m.mapping;
        imp.opts = { scoreMax: m.scoreMax, dateOrder: m.dateOrder, statusMap: m.statusMap };
      }
      recomputeImport();
    } else {
      const lines = imp.analysis.lines;
      const res = await importList(c, lines, fb.generate, (i, n) => { $('impReview').innerHTML = `<p class="muted">${t('ИИ разбирает список: часть {i} из {n}…', { i, n })}</p>`; });
      imp.rows = res.rows;
      imp.warnings = res.warnings;
      renderImportReview();
    }
  } catch (e) {
    $('impReview').innerHTML = `<div class="empty"><p>${esc(aiError(e))}</p></div>`;
    $('impSave').disabled = true;
  } finally {
    $('impGo').disabled = false;
    $('impGo').classList.remove('busy');
  }
}

function recomputeImport() {
  const res = applyMapping(cat(), imp.analysis.table, imp.mapping, imp.opts);
  imp.rows = res.rows;
  imp.warnings = res.warnings;
  renderImportReview();
}

function renderImportReview() {
  const c = cat();
  const a = imp.analysis;
  const fields = c.fields.filter((f) => f.type !== 'avg');
  let html = '';
  if (a.kind === 'table') {
    const sample = a.table[1] || [];
    const note = (a.exact ? t('Колонки узнаны по заголовкам.') : t('ИИ сопоставил колонки — проверь и поправь, если нужно.'))
      + (imp.opts.scoreMax && imp.opts.scoreMax !== 10 ? ' ' + t('Шкала оценок в файле: из {n}, переведу в 1–10.', { n: imp.opts.scoreMax }) : '');
    html += `<section><h3>${t('Колонки')} ${info(note)}</h3>
      <div class="map-list">${a.table[0].map((h, i) => `<div class="map-row${imp.mapping[i] ? ' on' : ''}">
        <span class="map-h"><b>${esc(h || '—')}</b><small>${esc(String(sample[i] || '').slice(0, 60))}</small></span>
        <select data-map="${i}"><option value="">${t('не импортировать')}</option>${fields.map((f) => `<option value="${f.key}"${imp.mapping[i] === f.key ? ' selected' : ''}>${esc(t(f.label))}</option>`).join('')}</select>
      </div>`).join('')}</div></section>`;
  }
  const prev = imp.rows.slice(0, 8);
  html += `<section><h3>${t('Предпросмотр')}</h3>${prev.length ? `<div class="imp-prev">${prev.map((v) => `<div class="imp-row">${posterHTML(v, { cls: 'mini', ring: false })}
      <span><b>${esc(showTitle(v))}</b><small>${esc([v.year, creatorOf(v), v.status && t(v.status), v.overall && `★ ${dispScore(v.overall)}`, v.date && fmtDate(v.date)].filter(Boolean).join(' · '))}</small></span></div>`).join('')}</div>`
    : `<p class="err">${t('Ничего не распознано. Проверь текст или поменяй колонки.')}</p>`}
    ${imp.warnings.length ? `<details class="warns"><summary>${t('Пропущено ячеек и строк: {n}', { n: imp.warnings.length })}</summary><p class="muted small">${imp.warnings.slice(0, 30).map(esc).join('<br>')}</p></details>` : ''}</section>`;
  $('impReview').innerHTML = html;
  applyVars($('impReview'));
  $('impMsg').textContent = t('Будет добавлено: {n}', { n: imp.rows.length });
  $('impSave').disabled = !imp.rows.length;
  $('impSave').textContent = t('Импортировать {n}', { n: imp.rows.length });
}

async function saveImport() {
  if (!imp.rows.length) return;
  $('impSave').disabled = true;
  try {
    const n = await fb.importEntries(state.cat, imp.rows, false);
    $('importer').close();
    toast(t('Импортировано: {n}', { n }));
  } catch (e) {
    $('impMsg').textContent = t('Ошибка: {e}', { e: e.message });
    $('impSave').disabled = false;
  }
}

// ---------- ReadEra import ----------
const re = { data: null, sel: new Set(), group: 'all', q: '' };

const reGroups = () => [
  ['all', t('Все'), () => true],
  ['read', t('Прочитанные'), (b) => b.status === RE_READ],
  ['now', t('Читаю сейчас'), (b) => b.reading],
  ['plan', t('Хочу прочитать'), (b) => b.status === PLANNED],
  ['fav', t('Избранные'), (b) => b.fav],
  ['quotes', t('С цитатами'), (b) => b.quotes.length > 0],
  ['started', t('Начатые'), (b) => b.started],
  ...re.data.collections.map((n) => [`c:${n}`, n, (b) => b.colls.includes(n)]),
];

function openReadEra() {
  document.querySelector('details.io').open = false;
  Object.assign(re, { data: null, sel: new Set(), group: 'all', q: '' });
  $('reDrop').hidden = false;
  $('reDrop').classList.remove('busy');
  $('reReview').hidden = true;
  $('reFoot').hidden = true;
  $('reFile').value = '';
  $('reSearch').value = '';
  $('reDropMsg').textContent = t('или перетащи его сюда');
  openSheet($('readera'));
}

async function loadReadEra(file) {
  if (!file) return;
  $('reDrop').classList.add('busy');
  $('reDropMsg').textContent = t('Читаю файл…');
  try {
    re.data = await readReadEraBackup(await file.arrayBuffer());
  } catch {
    $('reDrop').classList.remove('busy');
    $('reDropMsg').textContent = t('Это не похоже на резервную копию ReadEra (.bak).');
    return;
  }
  const entries = state.entries.books || [];
  const known = new Map(); // entry id -> Set of saved quote ids
  for (const [i, b] of re.data.books.entries()) {
    b.i = i;
    b.existing = findExisting(b, entries);
    b.newQuotes = b.quotes;
    if (b.existing) {
      if (!known.has(b.existing.id)) known.set(b.existing.id, await fb.listQuoteIds('books', b.existing.id).catch(() => new Set()));
      const have = known.get(b.existing.id);
      b.newQuotes = b.quotes.filter((q) => !have.has(quoteId(q.text)));
    }
    b.newPage = !!b.existing && b.reading && b.pages > 0 && isActive(b.existing.values) && (Number(b.existing.values.page) || 0) < b.page;
    b.done = !!b.existing && !b.newQuotes.length && !b.newPage; // already in the archive with every quote
  }
  if (!re.data.books.length) {
    $('reDrop').classList.remove('busy');
    $('reDropMsg').textContent = t('В копии нет отмеченных книг или цитат.');
    return;
  }
  $('reDrop').hidden = true;
  $('reReview').hidden = false;
  $('reFoot').hidden = false;
  renderReadEra();
}

function reVisible() {
  const g = reGroups().find((x) => x[0] === re.group) || reGroups()[0];
  const q = normTitle(re.q);
  return re.data.books.filter(g[2]).filter((b) => !q || normTitle(`${b.title} ${b.author} ${b.series}`).includes(q));
}

function reRowHTML(b) {
  const on = re.sel.has(b.i);
  const pv = b.existing ? b.existing.values : { title: b.title };
  const tags = [
    b.status === RE_READ ? `<span class="re-tag"><i class="dot done"></i>${esc(t(RE_READ))}${b.date ? ` · ${esc(fmtDate(b.date))}` : ''}</span>` : '',
    b.status === PLANNED ? `<span class="re-tag"><i class="dot plan"></i>${esc(t(PLANNED))}</span>` : '',
    b.started ? `<span class="re-tag">${esc(t('прочитано {p}%', { p: Math.round(b.progress * 100) }))}</span>` : '',
    b.fav ? `<span class="re-tag fav" title="${esc(t('Избранные'))}">★</span>` : '',
    b.quotes.length ? `<span class="re-tag">${icon('quote')}${b.quotes.length}</span>` : '',
    b.existing ? `<span class="re-tag ex">${b.done ? esc(t('уже в архиве')) : esc([t('в архиве'), b.newQuotes.length && t('+{n} цит.', { n: b.newQuotes.length }), b.newPage && t('стр. {n}', { n: b.page })].filter(Boolean).join(' · '))}</span>` : '',
  ].join('');
  return `<li><label class="re-row${b.done ? ' done' : ''}${on ? ' on' : ''}">
    <input type="checkbox" data-rei="${b.i}"${on ? ' checked' : ''}${b.done ? ' disabled' : ''}>
    <span class="box" aria-hidden="true">${icon('check')}</span>
    ${posterHTML(pv, { cls: 'mini', ring: false })}
    <span class="re-main"><b>${esc(b.existing ? showTitle(b.existing.values) : b.title)}</b><small>${esc([b.author, b.series].filter(Boolean).join(' · ') || t('без автора'))}</small></span>
    <span class="re-tags">${tags}</span>
  </label></li>`;
}

function renderReadEra(withList = true) {
  const books = re.data.books;
  $('reGroups').innerHTML = reGroups().map(([id, name, f]) => {
    const all = books.filter(f);
    if (!all.length) return '';
    const picked = all.filter((b) => re.sel.has(b.i)).length;
    return `<button type="button" class="re-chip${id === re.group ? ' on' : ''}" data-reg="${esc(id)}" aria-pressed="${id === re.group}">${esc(name)}<small>${picked ? `${picked}/` : ''}${all.length}</small></button>`;
  }).join('');
  const list = reVisible();
  const pickable = list.filter((b) => !b.done);
  const allOn = pickable.length > 0 && pickable.every((b) => re.sel.has(b.i));
  $('reAll').textContent = allOn ? t('Снять все') : t('Выбрать все ({n})', { n: pickable.length });
  $('reAll').disabled = !pickable.length;
  if (withList) {
    $('reList').innerHTML = list.map(reRowHTML).join('') || `<li class="re-empty muted">${t('Ничего не найдено')}</li>`;
    applyVars($('reList'));
  }
  reSummary();
}

function reSummary() {
  const sel = re.data.books.filter((b) => re.sel.has(b.i) && !b.done);
  const fresh = sel.filter((b) => !b.existing).length;
  const quotes = sel.reduce((n, b) => n + b.newQuotes.length, 0);
  const merge = sel.length - fresh;
  $('reMsg').textContent = sel.length
    ? [t('Новых книг: {n}', { n: fresh }), t('цитат: {n}', { n: quotes }), merge ? t('в архиве обновится: {n}', { n: merge }) : ''].filter(Boolean).join(' · ')
    : t('Выбери книги или группу');
  $('reSave').disabled = !sel.length;
}

async function saveReadEra() {
  const c = getCatalog('books');
  const items = [];
  for (const b of re.data.books) {
    if (!re.sel.has(b.i) || b.done) continue;
    const quotes = [...new Map(b.newQuotes.map((q) => [quoteId(q.text), { ...q, qid: quoteId(q.text) }])).values()];
    if (b.existing) {
      const values = b.newPage ? normalize(c, { ...b.existing.values, page: String(b.page), pages: String(b.pages) }) : undefined;
      if (quotes.length || values) items.push({ id: b.existing.id, values, quotes });
      continue;
    }
    let values;
    try { values = normalize(c, bookValues(b)); } catch { values = { title: b.title }; }
    if (values.title) items.push({ values, quotes });
  }
  if (!items.length) return;
  $('reSave').disabled = true;
  $('reSave').classList.add('busy');
  $('reMsg').textContent = t('Сохраняю…');
  try {
    await fb.importBooks('books', items);
    me.quotesChanged();
    $('readera').close();
    const nb = items.filter((x) => !x.id).length;
    const nq = items.reduce((n, x) => n + x.quotes.length, 0);
    toast(t('Добавлено книг: {b}, цитат: {q}', { b: nb, q: nq }));
    // New books get covers in the background.
    if (nb && state.cat === 'books') setTimeout(() => bulkPosters(), 800);
  } catch (err) {
    $('reMsg').textContent = t('Ошибка: {e}', { e: err.message });
    $('reSave').disabled = false;
  } finally {
    $('reSave').classList.remove('busy');
  }
}

$('readeraBtn').addEventListener('click', openReadEra);
$('reClose').addEventListener('click', () => $('readera').close());
$('reFile').addEventListener('change', () => loadReadEra($('reFile').files[0]));
$('reDrop').addEventListener('dragover', (e) => { e.preventDefault(); $('reDrop').classList.add('over'); });
$('reDrop').addEventListener('dragleave', () => $('reDrop').classList.remove('over'));
$('reDrop').addEventListener('drop', (e) => { e.preventDefault(); $('reDrop').classList.remove('over'); loadReadEra(e.dataTransfer.files[0]); });
$('reGroups').addEventListener('click', (e) => {
  const b = e.target.closest('[data-reg]');
  if (!b) return;
  re.group = b.dataset.reg;
  renderReadEra();
});
$('reSearch').addEventListener('input', () => { re.q = $('reSearch').value; renderReadEra(); });
$('reAll').addEventListener('click', () => {
  const pickable = reVisible().filter((b) => !b.done);
  const allOn = pickable.every((b) => re.sel.has(b.i));
  for (const b of pickable) { if (allOn) re.sel.delete(b.i); else re.sel.add(b.i); }
  renderReadEra();
});
$('reList').addEventListener('change', (e) => {
  const i = Number(e.target.dataset.rei);
  if (!Number.isInteger(i)) return;
  if (e.target.checked) re.sel.add(i); else re.sel.delete(i);
  e.target.closest('.re-row').classList.toggle('on', e.target.checked);
  renderReadEra(false);
});
$('reSave').addEventListener('click', saveReadEra);

// ---------- CSV ----------
async function doImport() {
  const file = $('importFile').files[0];
  if (!file) return;
  const c = cat();
  $('importMsg').textContent = t('Загружаю…');
  try {
    const { rows, warnings } = importCSV(c, await file.text());
    const n = await fb.importEntries(c.id, rows, $('importReplace').checked);
    $('importMsg').textContent = t('Добавлено: {n}', { n }) + (warnings.length ? t('. Пропущено: {n} — {w}', { n: warnings.length, w: warnings.slice(0, 3).join('; ') }) : '');
  } catch (err) {
    $('importMsg').textContent = t('Ошибка: {e}', { e: err.message });
  } finally {
    $('importFile').value = '';
  }
}

function doExport() {
  const c = cat();
  const rows = (state.entries[c.id] || []).slice()
    .sort((a, b) => (a.values.date || '').localeCompare(b.values.date || ''))
    .map((e) => e.values);
  download(new Blob(['\uFEFF' + exportCSV(c, rows)], { type: 'text/csv;charset=utf-8' }), `archive - ${c.title}.csv`);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- full backup ----------
const bk = { file: null, current: null, ids: null, overwrite: false, msg: '' };
const DAY = 24 * 3600 * 1000;

function renderBackupBar() {
  const n = Object.values(state.entries).reduce((s, l) => s + l.length, 0);
  const at = Number(state.settings.backupAt) || 0;
  // state.profile is set once the synced settings are here, so a copy made on another device counts.
  const due = !readOnly() && !!state.profile && n >= 10 && Date.now() - at > REMIND_DAYS * DAY && Date.now() > store.get('backupSnooze', 0);
  $('backupBar').hidden = !due;
  if (due) $('backupText').textContent = at ? t('Последней копии архива больше месяца') : t('У архива ещё нет резервной копии');
}

async function makeBackup(btn) {
  btn.disabled = true;
  bk.msg = '';
  try {
    const json = buildBackup(await fb.readAll(CATALOGS.map((c) => c.id)), Date.now(), await fb.readExtras());
    download(new Blob([json], { type: 'application/json' }), `archive-backup-${todayISO()}.json`);
    const { entries, quotes } = countBackup(JSON.parse(json));
    state.settings.backupAt = Date.now();
    syncSettings();
    renderBackupBar();
    toast(t('Копия сохранена: записей {n}, цитат {q}', { n: entries, q: quotes }));
  } catch (err) {
    toast(/offline|unavailable/i.test(`${err.code} ${err.message}`) ? t('Нет сети: полную копию сейчас не сделать') : t('Ошибка: {e}', { e: err.message }));
  } finally {
    btn.disabled = false;
    if ($('settings').open) renderSettings();
  }
}

async function openBackup(file) {
  if (!file) return;
  bk.msg = t('Читаю файл…');
  bk.file = null;
  renderBackupBox();
  try {
    if (file.size > 50e6) throw new Error('Это не резервная копия архива');
    const parsed = parseBackup(await file.text());
    // Compare with what the server has now, so nothing is added twice.
    bk.current = await fb.readAll(CATALOGS.map((c) => c.id));
    bk.ids = new Map(bk.current.books.map((e) => [e.id, new Set((e.quotes || []).map((q) => q.id))]));
    bk.extras = await fb.readExtras();
    bk.file = parsed;
    bk.overwrite = false;
    bk.msg = '';
  } catch (err) {
    bk.msg = t(err.message);
  }
  renderBackupBox();
}

function backupBoxHTML() {
  const at = Number(state.settings.backupAt) || 0;
  let restore = '';
  if (bk.file) {
    const p = planRestore(bk.file, bk.current, bk.ids, bk.overwrite, bk.extras);
    const nothing = !p.add && !p.update && !p.quotes && !p.lists.length && !p.pins && !p.goals;
    restore = `<div class="bk-plan"><b>${bk.file.at ? t('Копия от {d}', { d: fmtDate(new Date(bk.file.at).toISOString().slice(0, 10)) }) : t('Копия')}</b>
      <span>${nothing ? t('Всё из копии уже есть в архиве') : [p.add && t('вернётся записей: {n}', { n: p.add }), p.update && t('заменится записей: {n}', { n: p.update }), p.quotes && t('вернётся цитат: {n}', { n: p.quotes }), p.lists.length && t('вернётся списков: {n}', { n: p.lists.length }), p.pins && t('вернётся избранное'), p.goals && t('вернутся цели')].filter(Boolean).join(' · ')}</span>
      <label class="check"><input type="checkbox" id="bkOver"${bk.overwrite ? ' checked' : ''}> ${t('заменить изменённые записи версиями из копии')}</label>
      <div class="set-row"><button type="button" class="sm" data-act="bk-cancel">${t('Отмена')}</button><button type="button" class="sm primary" data-act="bk-restore"${nothing ? ' disabled' : ''}>${t('Восстановить')}</button></div></div>`;
  }
  return `<div class="set-row"><span class="muted">${at ? t('Последняя: {d}', { d: fmtDate(new Date(at).toISOString().slice(0, 10)) }) : t('Копий ещё не было')}</span>
      <span class="bk-btns"><label class="btn sm">${t('Восстановить из файла')}<input type="file" id="bkFile" accept=".json,application/json"></label><button type="button" class="sm primary" data-act="bk-save">${t('Скачать копию')}</button></span></div>
    ${bk.msg ? `<p class="muted small">${esc(bk.msg)}</p>` : ''}${restore}`;
}
function renderBackupBox() { if ($('bkBox')) $('bkBox').innerHTML = backupBoxHTML(); }

async function restoreBackup(btn) {
  btn.disabled = true;
  const plan = planRestore(bk.file, bk.current, bk.ids, bk.overwrite, bk.extras);
  try {
    await fb.restore(plan);
    me.quotesChanged();
    Object.assign(bk, { file: null, current: null, ids: null, msg: t('Готово: записей {n}, цитат {q}', { n: plan.add + plan.update, q: plan.quotes }) });
  } catch (err) {
    bk.msg = t('Ошибка: {e}', { e: err.message });
  }
  renderBackupBox();
}

// ---------- auth & data ----------
function stopWatching() {
  state.unsub.forEach((u) => u());
  state.unsub = [];
  state.entries = {};
  state.lists = null;
  state.listId = null;
}

function parseHash() {
  let parts = location.hash.slice(1).split('/');
  let handle = null;
  if (parts[0]?.startsWith('@')) { handle = decodeURIComponent(parts[0].slice(1)).toLowerCase(); parts = parts.slice(1); }
  const link = handle ? null : parseLink(parts);
  if (parts[0] === 'l') parts = parts.slice(3);
  const [c, v, id] = parts;
  const base = handle ? `@${handle}` : link ? `l/${link.uid}/${link.key}` : '';
  return { handle, link, base, listId: id && /^[\w-]{1,128}$/.test(id) ? id : null, page: base ? null : c === 'people' ? 'people' : c === 'me' ? (PAGES.includes(v) ? v : 'year') : null, c: getCatalog(c) ? c : null, v: v === 'recs' ? 'recs' : 'archive' };
}

// The last seen archive, kept on this device: shown at once while Firebase signs in.
let snapTimer;
function saveSnap() {
  clearTimeout(snapTimer);
  const uid = fb.currentUser()?.uid;
  snapTimer = setTimeout(() => {
    if (!uid || state.pub || fb.currentUser()?.uid !== uid || !visibleCats().every((c) => state.entries[c.id])) return;
    try { localStorage.setItem('snap', JSON.stringify({ uid, entries: state.entries })); } catch { localStorage.removeItem('snap'); } // too big: load the usual way
  }, 400);
}

let warm = null; // the snapshot on screen, until sign-in is confirmed
let heldTap = null;
function showSnap() {
  const h = parseHash();
  const snap = store.get('snap', null);
  if (!snap?.uid || !snap.entries || h.base || h.page) return;
  warm = snap;
  state.entries = snap.entries;
  for (const id of ['app', 'tabs', 'account']) $(id).hidden = false;
  $('boot').hidden = true;
  if (h.c) { updatePrime(); selectCat(h.c, 'archive'); } else openDefault();
}
// A tap before Firebase is ready is kept and done right after.
document.addEventListener('click', (e) => {
  if (!warm) return;
  const el = e.target.closest('button, a, summary, [data-id]');
  if (!el) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  heldTap = el;
}, true);

function watchAll(ownerUid) {
  for (const c of CATALOGS) {
    if (ownerUid && hiddenCats().includes(c.id)) continue;
    state.unsub.push(fb.watchEntries(c.id, (entries) => {
      const same = JSON.stringify(state.entries[c.id]) === JSON.stringify(entries); // already on screen from the last visit
      state.entries[c.id] = entries;
      if (!ownerUid) saveSnap();
      if (same) { /* nothing to redraw */ } else if (state.page || c.id === state.cat) render(); else renderTabs();
      followPrime();
      syncCard();
      warmPosters(entries);
    }, (err) => {
      if (c.id === state.cat) $('list').innerHTML = `<p class="err">${esc(t('Не удалось загрузить: {e}', { e: err.message }))}</p>`;
    }, ownerUid));
  }
}

function bootNote(title, text, action) {
  $('app').hidden = true;
  $('boot').hidden = false;
  $('boot').innerHTML = `<span class="empty"><span class="big">${esc(title)}</span>${text ? `<span>${esc(text)}</span>` : ''}${action}</span>`;
}

function renderPubLike() {
  const c = state.pub?.card;
  $('pubLike').innerHTML = c ? likeHTML(peopleCtx, c.uid, c.likes, c.liked, c.uid === fb.currentUser()?.uid) : '';
}

/** Someone's archive, by username or by secret link. */
async function startPublic(hh, user) {
  document.body.classList.add('readonly');
  $('boot').hidden = true;
  $('signin').hidden = true;
  $('account').hidden = !user;
  if (hh.link && !user) {
    // The database checks the link against a signed-in account, so it can be revoked.
    bootNote(t('Архив открыт по секретной ссылке'), t('Войди, чтобы его увидеть.'), `<button type="button" class="primary" data-boot="signin">${t('Войти через Google')}</button>`);
    return;
  }
  let found = null, err = null;
  try { found = hh.link ? await fb.openLink(hh.link) : await fb.resolvePublic(hh.handle); } catch (e) { err = e; }
  if (!found) {
    bootNote(err ? t('Не удалось загрузить: {e}', { e: err.message }) : t('Архив закрыт или не найден'), err ? '' : t('Возможно, владелец закрыл доступ или сменил ссылку.'), `<a class="btn primary" href="#">${user ? t('Мой архив') : t('Войти')}</a>`);
    return;
  }
  state.pub = { uid: found.uid, base: hh.base, profile: found.profile, card: null };
  $('app').hidden = false;
  $('tabs').hidden = false;
  $('pubBar').hidden = false;
  const who = [found.profile.name, found.profile.handle && `@${found.profile.handle}`].filter(Boolean).join(' · ');
  $('pubText').textContent = [who || t('Чужой архив'), t('только просмотр')].join(' · ');
  $('pubMore').hidden = !user || found.uid === user.uid || !!found.card?.moc;
  if (user && hh.handle) fb.getCard(found.uid).then((c) => { if (state.pub?.uid === found.uid) { state.pub.card = c; renderPubLike(); } });
  $('pubMine').textContent = user ? t('Мой архив') : t('Войти');
  watchAll(found.uid);
  const h = parseHash();
  state.prime = '';
  if (h.c) { updatePrime(); selectCat(h.c, 'archive'); } else openDefault();
  navReady = true;
}

// The tour for signed-out visitors, loaded only when they need it.
const WELCOME = './welcome.js';
let tour = null;
async function startTour() {
  const { createWelcome } = await import(WELCOME);
  tour ||= createWelcome({ $, esc, icon, t, applyVars, posterHTML, showTitle, cTitle, label, signIn: () => fb.signIn() });
  return tour;
}
/** Titles rated in the tour go into the archive after sign-in, except those already there. */
async function saveTour() {
  if (!localStorage.getItem('welcome')) return;
  const uid = fb.currentUser()?.uid;
  const { takePending } = await import(WELCOME);
  const list = takePending();
  if (!list.length) return;
  const made = [];
  try {
    const cat = list[0].cat;
    if (!hiddenCats().includes(cat)) selectCat(cat, 'archive');
    const have = await fb.listEntries(cat);
    const names = new Set(have.flatMap((e) => [normTitle(e.values.title), normTitle(e.values.titleEn)]).filter(Boolean));
    for (const { values } of list) {
      if (fb.currentUser()?.uid !== uid) return;
      if (names.has(normTitle(values.title)) || names.has(normTitle(values.titleEn))) continue;
      made.push([cat, await fb.createEntry(cat, normalize(getCatalog(cat), values))]);
    }
    if (made.length) toast(t('Сохранено в архив: {n}', { n: made.length }), () => Promise.all(made.map(([c, id]) => fb.deleteEntry(c, id))).catch((e) => toast(e.message)));
    else toast(t('Это уже есть в твоём архиве'));
  } catch (err) { toast(t('Не удалось сохранить: {e}', { e: err.message })); }
}

function onUser(user) {
  navReady = false;
  const kept = warm && user && user.uid === warm.uid ? warm.entries : null;
  const tap = kept && heldTap;
  warm = heldTap = null;
  stopWatching();
  if (kept) state.entries = kept;
  if (!user) { clearTimeout(snapTimer); localStorage.removeItem('snap'); }
  me.reset();
  state.page = null;
  state.profileUnsub?.();
  const hh = parseHash();
  if (hh.base) { startPublic(hh, user); return; }
  $('boot').hidden = true;
  $('signin').hidden = !!user;
  $('app').hidden = !user;
  $('tabs').hidden = !user;
  $('account').hidden = !user;
  tour?.hide();
  if (!user) { delete document.body.dataset.cat; startTour().then((w) => { if (!$('signin').hidden) w.wall(); }).catch((e) => console.warn('tour', e)); return; }
  $('who').textContent = user.displayName || user.email || '';
  // Profile: name, username, public flag and settings synced across devices.
  let first = true;
  state.profileUnsub = fb.watchProfile((p) => {
    state.profile = p || {};
    state.settings.pins = cleanRefs(p?.settings?.pins, 5);
    state.settings.goals = cleanGoals(p?.settings?.goals);
    if (p?.name) $('who').textContent = p.name;
    if (first && (p?.settings || p?.hidden)) {
      const { pins, goals, ...rest } = p.settings || {};
      const before = JSON.stringify([state.settings, state.hidden]);
      Object.assign(state.settings, rest);
      state.hidden = p.hidden || [];
      store.set('settings', state.settings);
      store.set('hidden', state.hidden);
      if (JSON.stringify([state.settings, state.hidden]) === before) renderBackupBar(); else applySettings();
    } else if (first) syncSettings(); // first device: upload local settings
    first = false;
    extrasChanged();
    if (state.page === 'people') people.render();
    if ($('settings').open) { if (document.activeElement?.closest('.fields')) renderShare(); else renderSettings(); }
  }, (e) => console.warn('profile', e));
  state.unsub.push(fb.watchLists((l) => { state.lists = l; lists.render(); lists.renderPicker(); }, (e) => console.warn('lists', e)));
  watchAll();
  const h = parseHash();
  updatePrime();
  if (!kept) { if (h.c) selectCat(h.c, 'archive'); else openDefault(); } // a fresh start is always the archive
  if (h.page) openPage(h.page, h.listId);
  navReady = true;
  saveTour();
  state.blocks = null;
  setTimeout(remindDraft, 1500);
  if (tap?.isConnected) tap.click();
}

// ---------- events ----------
const toTop = () => scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
const scrollPos = {}; // catalog -> where the user left it

/** A tab always opens the archive. Tapping the tab you are on goes to the top. */
function openTab(id) {
  const inArchive = !state.page && state.view === 'archive';
  if (inArchive && id === state.cat) { toTop(); return; }
  if (inArchive) scrollPos[state.cat] = scrollY;
  const same = id === state.cat;
  selectCat(id, 'archive');
  scrollTo(0, same ? 0 : scrollPos[id] || 0);
}

// Back closes the open window instead of leaving the site.
const dialogs = []; // open ones, oldest first
let dlgEntry = false, ownBack = false;
const noteDialogs = () => {
  if (dialogs.length && !dlgEntry) { history.pushState({ dlg: 1 }, '', location.href); dlgEntry = true; }
  if (!dialogs.length && dlgEntry) { dlgEntry = false; if (history.state?.dlg) { ownBack = true; history.back(); } }
};
new MutationObserver((list) => {
  for (const d of new Set(list.map((m) => m.target))) {
    const i = dialogs.indexOf(d);
    if (d.open && i < 0) dialogs.push(d);
    if (!d.open && i >= 0) dialogs.splice(i, 1);
  }
  if (!ownBack) noteDialogs();
}).observe(document.body, { subtree: true, attributeFilter: ['open'] });
addEventListener('popstate', () => {
  if (ownBack) { ownBack = false; noteDialogs(); return; }
  const d = dialogs.at(-1);
  if (!d || !dlgEntry) return;
  dlgEntry = false;
  if (d === $('editor')) closeEditor(false); else if (d === $('detail')) closeDetail(); else d.close(); // unsaved changes still ask
  if (document.querySelector('dialog[open]')) { history.pushState({ dlg: 1 }, '', location.href); dlgEntry = true; }
});

// Long press (or Cmd/Ctrl+click) on a card starts selecting.
const press = { timer: 0, x: 0, y: 0, swallow: false };
function selectFrom(card) {
  const lead = (state.entries[state.cat] || []).find((e) => e.id === card.dataset.id);
  const ser = card.classList.contains('stack') && parseSeriesField(lead?.values.series)?.name.toLowerCase();
  setSelecting(true);
  if (!lead || !state.select) return;
  const ids = ser ? visibleEntries().filter((e) => parseSeriesField(e.values.series)?.name.toLowerCase() === ser).map((e) => e.id) : [lead.id];
  ids.forEach((id) => toggleSelect(id));
}
$('list').addEventListener('pointerdown', (e) => {
  press.swallow = false;
  clearTimeout(press.timer);
  const card = e.target.closest('.card[data-id]');
  if (!card || e.button !== 0 || state.select || readOnly()) return;
  Object.assign(press, { x: e.clientX, y: e.clientY });
  press.timer = setTimeout(() => {
    press.timer = 0;
    press.swallow = true; // the click that follows the release is not a tap
    navigator.vibrate?.(15);
    selectFrom(card);
  }, 450);
});
const dropPress = () => { clearTimeout(press.timer); press.timer = 0; };
addEventListener('pointermove', (e) => { if (press.timer && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) dropPress(); }, { passive: true });
for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, dropPress);
addEventListener('scroll', dropPress, { passive: true });
$('list').addEventListener('dragstart', (e) => e.preventDefault());
$('list').addEventListener('contextmenu', (e) => { if (press.timer || press.swallow) e.preventDefault(); }); // Android's own long-press menu
$('list').addEventListener('click', (e) => {
  if (press.swallow) { press.swallow = false; e.stopImmediatePropagation(); e.preventDefault(); return; }
  const card = e.target.closest('.card[data-id]');
  if (card && (e.metaKey || e.ctrlKey) && !state.select && !readOnly()) { e.stopImmediatePropagation(); selectFrom(card); }
}, true);

// Extra keys: 1-4 tabs, Cmd/Ctrl+S or Enter saves, Cmd/Ctrl+A and Delete while selecting.
document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if ($('editor').open) {
    if (mod && (e.key === 's' || e.key === 'ы' || e.key === 'Enter')) { e.preventDefault(); if (!$('saveBtn').disabled) $('form').requestSubmit(); }
    return;
  }
  if ($('app').hidden || document.querySelector('dialog[open]') || e.target.matches('input,textarea,select')) return;
  if (state.select) {
    if (mod && (e.key === 'a' || e.key === 'ф')) { e.preventDefault(); if (!$('selAll').disabled) $('selAll').click(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.select.size) { e.preventDefault(); $('selDel').click(); }
    return;
  }
  const c = !mod && !e.altKey && /^[1-4]$/.test(e.key) && visibleCats()[e.key - 1];
  if (c) openTab(c.id);
});
document.querySelector('.logo').addEventListener('click', (e) => { if (readOnly() || $('app').hidden) return; e.preventDefault(); if (state.cat) openTab(state.cat); });
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); }); // hides the phone keyboard

/** One tap on an unrated entry; details can be filled in later. */
async function quickRate(n) {
  const c = cat(), id = state.detailId;
  const put = (val) => { const e = (state.entries[c.id] || []).find((x) => x.id === id); return e && fb.updateEntry(c.id, id, normalize(c, { ...e.values, overall: val })); };
  const fail = (err) => toast(t('Не сохранилось: {e}', { e: err.message }));
  Promise.resolve().then(() => put(n)).catch(fail);
  toast(t('Оценка {n}', { n: dispScore(n) }), () => Promise.resolve().then(() => put('')).catch(fail));
}

// ---------- editor: duplicates and unsaved drafts ----------
function checkDup() {
  const v = state.draft;
  const e = !state.editing && v.title?.trim() && (state.entries[state.cat] || []).find((x) => [x.values.title, x.values.titleEn].some((y) => y && exactTitle(y, v.title)));
  $('dupBar').hidden = !e;
  if (e) $('dupBar').innerHTML = `<span>${esc(t('Уже в архиве: «{t}»', { t: showTitle(e.values) }))}</span><button type="button" class="sm" data-dup="${esc(e.id)}">${t('Открыть')}</button>`;
}
$('dupBar').addEventListener('click', (e) => { const id = e.target.closest('[data-dup]')?.dataset.dup; if (id) { closeEditor(true); openDetail(id); } });
$('f_title').addEventListener('input', () => setTimeout(checkDup, 0)); // after the draft has the new text

const DRAFT = 'edDraft';
let draftTimer;
function keepDraft() {
  clearTimeout(draftTimer);
  if (!state.dirty || !$('editor').open || !state.draft.title?.trim()) return;
  store.set(DRAFT, { user: fb?.currentUser?.()?.uid, cat: state.cat, id: state.editing?.id || null, values: state.draft, at: Date.now() });
}
const dropDraft = () => { clearTimeout(draftTimer); store.set(DRAFT, null); };
/** A draft left by a closed tab or a crash, for this account and at most two weeks old. */
const savedDraft = () => { const d = store.get(DRAFT, null); return d?.values?.title && d.user === fb?.currentUser?.()?.uid && Date.now() - d.at < 14 * DAY && getCatalog(d.cat) ? d : null; };

function offerDraft() {
  const d = savedDraft();
  const same = d && d.cat === state.cat && d.id === (state.editing?.id || null);
  $('draftBar').hidden = !same;
  if (same) $('draftBar').innerHTML = `<span>${esc(t('Несохранённый черновик: «{t}»', { t: d.values.title }))}</span><button type="button" class="sm" data-draft="use">${t('Восстановить')}</button><button type="button" class="icon-btn" data-draft="drop" aria-label="${esc(t('Удалить черновик'))}">${icon('x')}</button>`;
}
function useDraft(d) {
  state.draft = { ...d.values };
  renderEditor();
  setDirty(true);
  $('draftBar').hidden = true;
}
$('draftBar').addEventListener('click', (e) => {
  const k = e.target.closest('[data-draft]')?.dataset.draft;
  const d = savedDraft();
  if (k === 'use' && d) useDraft(d);
  if (k === 'drop') { dropDraft(); $('draftBar').hidden = true; }
});
/** After a reload: one tap back to what was being written. */
function remindDraft() {
  const d = savedDraft();
  if (!d || $('editor').open) return;
  toast(t('Несохранённый черновик: «{t}»', { t: d.values.title }), () => {
    const e = d.id ? (state.entries[d.cat] || []).find((x) => x.id === d.id) : null;
    if (d.id && !e) return;
    selectCat(d.cat, 'archive');
    openEditor(e);
    useDraft(d);
  }, t('Открыть'));
}

// ---------- page-level bits ----------
document.addEventListener('close', (e) => { if (e.target.contains($('toast'))) ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append($('toast')); }, true);
const netState = () => { $('net').hidden = navigator.onLine !== false; };
addEventListener('online', netState);
addEventListener('offline', netState);
netState();
const upState = () => { $('upBtn').hidden = scrollY < 900 || !!state.select || $('app').hidden; };
addEventListener('scroll', upState, { passive: true });
$('upBtn').addEventListener('click', toTop);
$('pubMore').addEventListener('click', () => { const p = state.pub; if (p) personDlg.open({ uid: p.uid, name: p.profile.name || '', handle: p.profile.handle || '' }); });
// A message with a button waits while the pointer or focus is on it.
for (const ev of ['pointerenter', 'focusin']) $('toast').addEventListener(ev, () => clearTimeout(toastTimer));
for (const ev of ['pointerleave', 'focusout']) $('toast').addEventListener(ev, () => { clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500); });

function resetFilters() {
  Object.assign(state, { status: '', kind: '', genres: [] });
  $('q').value = '';
  renderArchive();
}
$('found').addEventListener('click', (e) => { const b = e.target.closest('[data-unf]'); if (b) dropFilter(b.dataset.unf); });
$('randomBtn').addEventListener('click', () => { document.querySelector('details.io').open = false; randomPlanned(state.entries[state.cat] || []); });

/** Shows where a just added entry landed. */
function flashCard(catId, id) {
  if (state.cat !== catId || state.page || state.view !== 'archive' || document.querySelector('dialog[open]')) return;
  const el = document.querySelector(`#list .card[data-id="${CSS.escape(id)}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) openTab(b.dataset.cat); });
$('recsNav').addEventListener('click', () => { scrollTo({ top: 0 }); selectCat(state.cat, 'recs'); });
$('recCats').addEventListener('click', (e) => { const b = e.target.closest('[data-rec-cat]'); if (b) { selectCat(b.dataset.recCat, 'recs'); $('recCats').querySelector('[aria-pressed=true]')?.focus(); } });
$('stats').addEventListener('click', (e) => { if (e.target.closest('[data-year-page]')) openPage('year'); });
$('meBtn').addEventListener('click', () => { if (state.page && state.page !== 'people') selectCat(state.cat); else openPage('year'); });
$('meSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-page]'); if (b) openPage(b.dataset.page); });
$('nowRow').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-now]');
  const id = b?.closest('[data-id]').dataset.id;
  if (!b) return;
  if (b.dataset.now === 'open') { openDetail(id); return; }
  if (b.dataset.now === 'step') { updateNow(id, (v) => step(state.cat, v)); return; }
  const done = await updateNow(id, (v) => finish(cat(), v, todayISO()));
  if (done) openEditor(done); // rate it while it is fresh
});
$('nowRow').addEventListener('change', (e) => {
  if (!e.target.matches('[data-now-page]')) return;
  updateNow(e.target.closest('[data-id]').dataset.id, (v) => ({ ...v, page: e.target.value }));
});

$('list').addEventListener('click', (e) => {
  const card = e.target.closest('.card[data-id]');
  if (!card) return;
  if (state.select && !card.classList.contains('stack')) { toggleSelect(card.dataset.id, e.shiftKey); return; }
  openDetail(card.dataset.id, card.querySelector('.poster'));
});
$('selBtn').addEventListener('click', () => setSelecting(!state.select));
$('selCancel').addEventListener('click', () => setSelecting(false));
$('selAll').addEventListener('click', () => {
  const vis = visibleEntries();
  const all = vis.every((e) => state.select.has(e.id));
  for (const e of vis) { if (all) state.select.delete(e.id); else state.select.add(e.id); }
  delete $('selDel').dataset.armed;
  renderArchive();
  renderSelBar();
});
$('selDel').addEventListener('click', deleteSelected);
$('selSer').addEventListener('click', openMakeSeries);
$('selList').addEventListener('click', () => lists.pick([...state.select].map((id) => refOf(state.cat, id))));
$('mkClose').addEventListener('click', () => $('mkSeries').close());
$('mkSave').addEventListener('click', () => saveSeries());
$('mkClear').addEventListener('click', () => saveSeries(true));
$('mkSeries').addEventListener('input', (e) => {
  mk.touched = true;
  $('mkMsg').textContent = '';
  const it = mk.items.find((x) => x.id === e.target.dataset.mk);
  if (it) it.n = e.target.value === '' ? null : Number(e.target.value);
});
$('mkName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveSeries(); } });
$('mkNames').addEventListener('click', (e) => { const b = e.target.closest('[data-mk-name]'); if (b) { mk.touched = true; $('mkName').value = b.dataset.mkName; $('mkMsg').textContent = ''; } });
$('stats').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openDetail(b.dataset.open); });
for (const d of [$('statusDd'), $('genreDd'), $('kindDd'), $('recKindDd'), $('sortDd'), $('eraDd'), $('serDd')]) {
  d.addEventListener('click', (e) => {
    const o = e.target.closest('.dd-o');
    if (o) { pickDd(d, o.dataset.v); return; }
    if (e.target.closest('.dd-x')) { clearDd(d); return; }
    if (e.target.closest('.dd-btn')) { if (d.classList.contains('open')) closeDd(); else openDd(d); }
  });
  d.addEventListener('keydown', (e) => {
    const opts = [...d.querySelectorAll('.dd-o')];
    const i = opts.indexOf(document.activeElement);
    if (e.key === 'Escape' && d.classList.contains('open')) { e.preventDefault(); e.stopPropagation(); closeDd(); d.querySelector('.dd-btn').focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!d.classList.contains('open')) { openDd(d); return; }
      opts[(i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length]?.focus();
    } else if (e.key === 'Tab' && d.classList.contains('open')) closeDd();
  });
}
document.addEventListener('click', (e) => { if (!e.composedPath().some((x) => x.classList?.contains('dd'))) closeDd(); }); // the clicked option may already be re-rendered
$('q').addEventListener('input', renderArchive);
$('sort').addEventListener('input', renderArchive);
$('addBtn').addEventListener('click', () => openEditor(null));
$('edMore').addEventListener('click', () => { $('edTop').classList.remove('brief'); $('f_title').focus(); });
$('aiBtn').addEventListener('click', () => $('edTop').classList.remove('brief'));
$('empty').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'add') openEditor(null);
  if (act === 'reset') resetFilters();
  if (act === 'add-q') { const q = $('q').value.trim(); openEditor(null); state.draft.title = q; $('f_title').value = q; setDirty(true); checkDup(); }
  const other = e.target.closest('[data-else]')?.dataset.else;
  if (other) { filterMem[other] = { q: $('q').value }; openTab(other); }
});

// detail
$('dClose').addEventListener('click', closeDetail);
$('detail').addEventListener('cancel', (e) => { if (e.target === $('detail')) { e.preventDefault(); closeDetail(); } });
$('dPrev').addEventListener('click', () => stepDetail(-1));
$('dNext').addEventListener('click', () => stepDetail(1));
$('detail').addEventListener('close', stopQuotes);
$('detail').addEventListener('submit', (e) => { if (e.target.id === 'qForm') addQuoteFromForm(e); });
$('detail').addEventListener('keydown', (e) => {
  if (e.target.id === 'qText' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('qForm').requestSubmit(); }
});
$('detail').addEventListener('click', (e) => {
  if (e.target === $('detail')) { closeDetail(); return; } // backdrop click
  const qa = e.target.closest('[data-act^="q-"]');
  if (qa) {
    if (qa.dataset.act === 'q-all') { state.q.all = true; renderQuotes(); } else quoteAction(qa.dataset.act, qa.closest('.q'));
    return;
  }
  const rate = e.target.closest('[data-rate]');
  if (rate) { quickRate(rate.dataset.rate); return; }
  const tr = e.target.closest('[data-act="tr-notes"]');
  if (tr) { toggleTranslation(tr); return; }
  const tag = e.target.closest('[data-genre]');
  if (tag) { filterByGenre(tag.dataset.genre); return; }
  if (e.target.closest('[data-act="to-list"]')) { lists.pick([refOf(state.cat, state.detailId)]); return; }
  if (e.target.closest('[data-act="pin"]')) { lists.togglePin(refOf(state.cat, state.detailId)); return; }
  if (e.target.closest('[data-act="edit"]')) {
    const entry = state.entries[state.cat].find((x) => x.id === state.detailId);
    if (entry) openEditor(entry);
  }
});
$('detail').addEventListener('keydown', (e) => {
  if (e.target.matches('input,textarea,select')) return;
  if (e.key === 'ArrowLeft') stepDetail(-1);
  if (e.key === 'ArrowRight') stepDetail(1);
  if (e.key === 'e' || e.key === 'у') $('detail').querySelector('[data-act="edit"]')?.click();
});

// editor
$('closeBtn').addEventListener('click', () => closeEditor(false));
$('discardBtn').addEventListener('click', () => closeEditor(true));
$('editor').addEventListener('cancel', (e) => { e.preventDefault(); closeEditor(false); });
$('editor').addEventListener('close', () => { if ($('detail').open) renderDetail(); });
$('form').addEventListener('submit', save);
$('aiBtn').addEventListener('click', runAI);
$('f_title').addEventListener('keydown', (e) => {
  // Enter in the title of a new entry = fill with AI (the fastest add flow).
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (state.draft.title) runAI(); }
});
$('posterBtn').addEventListener('click', () => lookupPoster(true));
$('posterClear').addEventListener('click', () => { state.draft.poster = ''; state.draft.posterEn = ''; setDirty(true); renderPoster(); });
$('delBtn').addEventListener('click', requestDelete);
$('form').addEventListener('input', (e) => {
  const k = e.target.dataset.k;
  if (!k) return;
  const prev = state.draft[k];
  state.draft[k] = e.target.value;
  setDirty(true);
  if (k === 'status') { statusChanged(prev); return; }
  if (state.aiKeys.delete(k)) e.target.closest('.fld').classList.remove('ai-filled');
  if (k === 'title' && !state.draft.poster) renderPoster();
  if (['author', 'developer', 'director', 'creator'].includes(k)) state.draft.makerEn = '';
  if (k === 'poster') { state.draft.posterEn = ''; renderPoster(); } // a pasted cover is used in every language
});
$('gKind').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind]');
  if (!b) return;
  state.draft.kind = b.dataset.kind;
  state.aiKeys.delete('kind');
  setDirty(true);
  renderScores();
  updateAvg();
  $('gKind').querySelector('[aria-checked=true]')?.focus();
});
paintBars($('gScores'), '.srow:not(.overall) [data-score]', (b) => {
  const n = Number(b.dataset.n);
  state.draft[b.dataset.score] = String(n * per());
  for (const x of b.parentElement.children) {
    const i = Number(x.dataset.n);
    x.className = i === n ? 'cur' : i < n ? 'on' : '';
    x.setAttribute('aria-pressed', String(i === n));
  }
  b.closest('.srow').querySelector('.sv').textContent = n;
  setDirty(true);
  updateAvg();
});
$('gScores').addEventListener('click', (e) => {
  const b = e.target.closest('[data-score]');
  if (!b) return;
  const k = b.dataset.score;
  const stored = String(Number(b.dataset.n) * per());
  state.draft[k] = Math.round((Number(state.draft[k]) || 0) / per()) === Number(b.dataset.n) ? '' : stored;
  setDirty(true);
  b.closest('.srow').outerHTML = scoreRowHTML(field(cat(), k));
  document.querySelector(`[data-score="${CSS.escape(k)}"][data-n="${b.dataset.n}"]`)?.focus();
  updateAvg();
});

// recommendations
$('moodChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mood]');
  if (!b) return;
  state.mood = b.dataset.mood;
  store.set('mood', state.mood);
  renderMoodChips();
});
$('recsBtn').addEventListener('click', generateRecs);
$('recsBody').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.recAdd) addRec(Number(t.dataset.recAdd));
  else if (t.dataset.recNo) rejectRec(Number(t.dataset.recNo));
  else if (t.dataset.recFeature) featureRec(Number(t.dataset.recFeature));
  else if (t.dataset.act === 'regen') generateRecs();
  else if (t.dataset.act === 'clear-recs') {
    const id = state.cat;
    const prev = state.recs[id];
    state.recs[id] = null;
    store.set(recsKey(), null);
    renderRecs();
    toast(t('Подборка очищена'), () => { state.recs[id] = prev; store.set(`recs:${id}`, prev); if (state.cat === id) renderRecs(); });
  }
  else if (t.dataset.act === 'to-archive') setView('archive');
});

// misc
$('toastBtn').addEventListener('click', () => { const a = toastAction; toastAction = null; $('toast').hidden = true; a?.(); });
$('postersBtn').addEventListener('click', bulkPosters);
$('enBtn').addEventListener('click', bulkEnglish);
$('serBtn').addEventListener('click', bulkSeries);
$('kindBtn').addEventListener('click', sortKinds);
$('kindClose').addEventListener('click', () => $('kinds').close());
$('kindSave').addEventListener('click', saveKinds);
$('kindList').addEventListener('change', (e) => {
  const id = e.target.dataset.kid;
  if (!id) return;
  if (e.target.checked) kinds.nf.add(id); else kinds.nf.delete(id);
  e.target.closest('.re-row').classList.toggle('on', e.target.checked);
  kindSummary();
});
$('smartBtn').addEventListener('click', () => { document.querySelector('details.io').open = false; openImporter(); });
$('impClose').addEventListener('click', () => $('importer').close());
$('impGo').addEventListener('click', runImportAnalysis);
$('impBack').addEventListener('click', () => { $('impStart').hidden = false; $('impReview').hidden = true; $('impFoot').hidden = true; });
$('impSave').addEventListener('click', saveImport);
$('impReview').addEventListener('change', (e) => {
  const i = e.target.dataset.map;
  if (i == null) return;
  const key = e.target.value || null;
  if (key) imp.mapping = imp.mapping.map((k) => (k === key ? null : k)); // each field once
  imp.mapping[Number(i)] = key;
  recomputeImport();
});
$('groupSeg').addEventListener('click', () => {
  if (state.select) setSelecting(false); // selecting always lists books one by one
  state.settings.groupSeries = !state.settings.groupSeries;
  syncSettings();
  renderArchive();
});
$('seedBtn').addEventListener('click', openSeedPicker);
$('seedClose').addEventListener('click', () => $('seedPicker').close());
$('seedDone').addEventListener('click', () => { $('seedPicker').close(); renderRecFilters(); });
$('seedGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-seed]');
  if (!b) return;
  const f = recFilter();
  const id = b.dataset.seed;
  if (f.seeds.includes(id)) f.seeds = f.seeds.filter((x) => x !== id);
  else if (f.seeds.length < 5) f.seeds.push(id);
  b.setAttribute('aria-pressed', f.seeds.includes(id));
  $('seedCount').textContent = t('Выбрано: {n} из 5', { n: f.seeds.length });
  saveRecFilter();
});
$('seedChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unseed]');
  if (!b) return;
  const f = recFilter();
  f.seeds = f.seeds.filter((x) => x !== b.dataset.unseed);
  saveRecFilter();
  renderRecFilters();
});

$('wishIn').addEventListener('input', () => { recFilter().wish = $('wishIn').value; saveRecFilter(); renderRecReset(); });
$('recReset').addEventListener('click', resetRecFilters);
$('settings').addEventListener('change', (e) => {
  if (e.target.id === 'bkFile') openBackup(e.target.files[0]);
  if (e.target.id === 'bkOver') { bk.overwrite = e.target.checked; renderBackupBox(); $('bkOver').focus(); }
});
$('backupNow').addEventListener('click', () => makeBackup($('backupNow')));
$('backupLater').addEventListener('click', () => { store.set('backupSnooze', Date.now() + 7 * DAY); renderBackupBar(); });
function openSettings() {
  Object.assign(bk, { file: null, msg: '' });
  share.rotate = false;
  renderSettings();
  openSheet($('settings'));
  if (!readOnly() && fb?.currentUser?.()) loadShare();
}
$('settingsBtn').addEventListener('click', openSettings);
$('setBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-set-tab]');
  if (!b) return;
  state.setTab = b.dataset.setTab;
  for (const x of $('setBody').querySelectorAll('[data-set-tab]')) x.setAttribute('aria-selected', String(x === b));
  for (const x of $('setBody').querySelectorAll('[data-pane]')) x.hidden = x.dataset.pane !== state.setTab;
});
$('peopleBtn').addEventListener('click', () => {
  if (readOnly()) { location.hash = 'people'; return; } // hashchange reloads into the own app
  if (state.page === 'people') selectCat(state.cat); else openPage('people');
});
$('pubLike').addEventListener('click', (e) => {
  if (e.target.closest('[data-like]') && state.pub?.card) toggleLike({ ...peopleCtx, changed: renderPubLike }, state.pub.card);
});
$('setClose').addEventListener('click', () => $('settings').close());
$('settings').addEventListener('click', async (e) => {
  if (e.target === $('settings')) { $('settings').close(); return; }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.set) setSetting(b.dataset.set, b.dataset.val);
  if (b.dataset.catToggle) toggleCatalog(b.dataset.catToggle);
  if (b.dataset.act === 'save-profile') saveProfileForm();
  if (b.dataset.act === 'copy-link') { navigator.clipboard?.writeText(shareLink()).then(() => toast(t('Ссылка скопирована'))); }
  if (b.dataset.unblock) { const p = state.blocks.find((x) => x.uid === b.dataset.unblock); if (p) personDlg.block({ ...p, handle: '' }, false); }
  if (b.dataset.act === 'rotate-link') rotateLink(b);
  if (b.dataset.act === 'people') { $('settings').close(); openPage('people'); }
  if (b.dataset.act === 'bk-save') makeBackup(b);
  if (b.dataset.act === 'bk-restore') restoreBackup(b);
  if (b.dataset.act === 'bk-cancel') { bk.file = null; renderBackupBox(); }
  if (b.dataset.act === 'sign-out') { $('settings').close(); fb.signOut(); }
  if (b.dataset.act === 'clear-cache') {
    try { await caches.delete('posters-v1'); } catch { /* unavailable */ }
    warmed.clear();
    $('cacheInfo').textContent = t('Очищено');
  }
});
$('importFile').addEventListener('change', doImport);
$('exportBtn').addEventListener('click', doExport);
// Close the "more" popover on outside click or Escape.
document.addEventListener('click', (e) => { const d = document.querySelector('details.io[open]'); if (d && !d.contains(e.target)) d.open = false; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelector('details.io[open]')?.removeAttribute('open');
  if (e.key === 'Escape' && state.select && !document.querySelector('dialog[open]')) setSelecting(false);
  if (document.querySelector('dialog[open]') || e.target.matches('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/' && state.page === 'quotes') { e.preventDefault(); $('mq')?.focus(); return; }
  if (e.key === '/' && !state.page && state.view === 'archive' && !$('app').hidden) { e.preventDefault(); $('q').focus(); }
  if ((e.key === 'n' || e.key === 'т') && !$('app').hidden && !readOnly()) { e.preventDefault(); openEditor(null); }
});
// A broken image falls back to the generated cover.
document.addEventListener('error', (e) => {
  if (!(e.target instanceof HTMLImageElement) || !e.target.classList.contains('pimg')) return;
  const full = e.target.dataset.full;
  if (full && e.target.src !== full) { e.target.src = full; return; } // thumbnail missing: use the original
  e.target.closest('.poster')?.classList.remove('has-img');
  e.target.remove();
}, true);
// ⓘ buttons: one open tip at a time; outside click or Esc closes it.
function closeTips(except) {
  for (const b of document.querySelectorAll('.info[aria-expanded="true"]')) if (b !== except) { b.setAttribute('aria-expanded', 'false'); b.parentElement.classList.remove('open', 'left'); }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.info');
  closeTips(b);
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  const open = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', String(open));
  const w = b.parentElement;
  w.classList.toggle('open', open);
  const box = (b.closest('dialog') || document.body).getBoundingClientRect();
  w.classList.toggle('left', open && b.getBoundingClientRect().left > box.left + box.width / 2);
}, true);
let tipEscAt = 0;
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !document.querySelector('.info-w.open')) return;
  e.preventDefault();
  e.stopPropagation();
  tipEscAt = Date.now();
  closeTips();
}, true);
// Esc on an open tip must not also close the dialog under it.
for (const d of document.querySelectorAll('dialog')) d.addEventListener('cancel', (e) => { if (Date.now() - tipEscAt < 300) e.preventDefault(); });

$('pubMine').addEventListener('click', (e) => { e.preventDefault(); location.hash = ''; location.reload(); });
$('boot').addEventListener('click', (e) => { if (e.target.closest('[data-boot=signin]')) fb.signIn().catch((err) => { if (err.code !== 'auth/popup-closed-by-user') toast(err.message); }); });
$('tryBtn').addEventListener('click', () => startTour().then((w) => w.open()).catch((err) => { $('signinMsg').textContent = err.message; }));
$('signInBtn').addEventListener('click', async () => {
  $('signinMsg').textContent = '';
  try { await fb.signIn(); } catch (err) { if (err.code !== 'auth/popup-closed-by-user') $('signinMsg').textContent = err.message; }
});

addEventListener('hashchange', () => {
  const h = parseHash();
  const inPublic = document.body.classList.contains('readonly');
  if (!!h.base !== inPublic || (h.base && h.base !== state.pub?.base)) { location.reload(); return; } // switch own <-> public
  if ($('app').hidden) return;
  if (h.page) { openPage(h.page, h.listId); return; }
  if (!h.c) return;
  if (h.c !== state.cat) selectCat(h.c, h.v); else setView(h.v);
});
addEventListener('pagehide', () => { if (state.pendingDelete) commitDelete(); keepDraft(); });

// Decorative poster wall for the sign-in screen (genre words, not data).
function renderWall() {
  const words = ['драма', 'фэнтези', 'нуар', 'roguelike', 'комедия', 'триллер', 'аниме', 'детектив', 'хоррор', 'метроидвания', 'роман', 'sci-fi'];
  $('wall').innerHTML = words.map((w, i) => `<div class="poster" data-hue="${(i * 47) % 360}"><span class="ptitle">${esc(t(w))}</span></div>`).join('');
  applyVars($('wall'));
}

// Loads every poster of the catalog in the background so it lands in the
// on-device cache (sw.js): scrolling and opening details are then instant.
const warmed = new Set();
function warmPosters(entries) {
  const urls = entries.map((e) => displayURL(posterOf(e.values))).filter((u) => u && !warmed.has(u));
  if (!urls.length) return;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 300));
  idle(() => {
    let i = 0;
    const next = () => {
      const u = urls[i++];
      if (!u) return;
      warmed.add(u);
      const im = new Image();
      im.referrerPolicy = 'no-referrer';
      im.decoding = 'async';
      im.onload = im.onerror = next; // one at a time, never competing with visible images
      im.src = u;
    };
    for (let k = 0; k < 3; k++) next();
  });
}

// ---------- boot ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('poster cache off:', err));
}
setLang(state.settings.lang);
configurePosters({ lang: getLang() }); // before the saved copy is drawn, or an English page starts with Russian covers
applyTheme();
me = createMe({
  $, esc, icon, info, state, fmt1, dispScore, posterHTML, showTitle, creatorOf, cTitle, applyVars, todayISO, toast, visibleCats, ratingsFor, label, underCover, hue, download, openFrom, saveGoal, lists: () => lists,
  fb: () => fb, posterURL: (v) => displayURL(posterOf(v)),
});
lists = createLists({
  $, esc, icon, info, state, posterHTML, showTitle, creatorOf, cTitle, dispScore, applyVars, toast, visibleCats, savePins,
  fb: () => fb, open: (id) => { openPage('lists', id); scrollTo(0, 0); },
});
peopleCtx = {
  $, esc, icon, state, posterHTML, cTitle, applyVars, toast, openSettings, fb: () => fb, person: () => personDlg,
  blocked(p, on) {
    state.blocks = [...(state.blocks || []).filter((b) => b.uid !== p.uid), ...(on ? [{ uid: p.uid, name: p.name || `@${p.handle}` }] : [])];
    people.render();
    if ($('settings').open) renderShare();
  },
};
personDlg = createPersonDialog(peopleCtx);
people = createPeople(peopleCtx);
captureStatic(document.body);
if ([...$('sort').options].some((o) => o.value === store.get('sort', ''))) $('sort').value = store.get('sort', '');
captureStatic(document.head);
applyStatic();
renderWall();
try { showSnap(); } catch (e) { console.warn('snapshot', e); warm = null; }
try {
  fb = await import('./firebase.js');
  configurePosters({ lang: getLang(), omdbKey: fb.omdbKey });
  fb.onUser(onUser);
} catch (err) {
  console.error(err);
  $('boot').hidden = false;
  $('boot').textContent = /firebase-config/.test(String(err?.message))
    ? t('Нет файла firebase-config.js — скопируй firebase-config.example.js и вставь конфиг проекта.')
    : t('Не удалось подключиться к Firebase: {e}', { e: err.message });
}

// The filter bar gets its backing only while it is stuck over the covers.
addEventListener('scroll', () => document.body.classList.toggle('scrolled', scrollY > 120), { passive: true });
