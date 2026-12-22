// "About me" pages across all catalogs: year in review, taste profile, all quotes.
// Rendering only; the numbers come from insights.js. app.js passes its helpers in ctx.
import { genreName } from './genres.js';
import { CATALOGS, getCatalog } from './catalogs.js';
import { quoteOfDay, publicScore, tasteProfile, versusPublic, yearReview, yearsOf } from './insights.js';
import { getLang, plural, t } from './i18n.js';
import { goalDone, goalOf } from './lists.js';
import { normTitle } from './readera.js';

export const PAGES = ['year', 'taste', 'lists', 'quotes'];
const MONTHS_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const Q_PAGE = 40;

export function createMe(ctx) {
  const { $, esc, icon, info, state, fmt1, dispScore, posterHTML, showTitle, creatorOf, cTitle, applyVars, todayISO, toast, visibleCats, ratingsFor, label, underCover } = ctx;
  const ui = { year: null, tasteCat: null, versus: {}, quotes: null, qErr: '', q: '', shown: Q_PAGE, shift: 0 };
  const ready = () => visibleCats().every((c) => state.entries[c.id]);
  const loading = () => `<p class="muted">${t('Загрузка…')}</p>`;
  const open = (c, e, inner, cls = '') => `<button type="button" class="${cls}" data-go="${esc(c.id)}:${esc(e.id)}">${inner}</button>`;
  const books = () => state.entries.books || [];

  // ---------- year ----------
  const review = () => {
    const cats = visibleCats();
    const years = yearsOf(Object.fromEntries(cats.map((c) => [c.id, state.entries[c.id] || []])));
    if (!years.includes(ui.year)) ui.year = years[0] ?? new Date().getFullYear();
    return { years, r: yearReview(state.entries, cats, ui.year) };
  };

  // ---------- goals: this year, and the next one in December ----------
  /** One tile per catalog: finished this year, and the goal if there is one. */
  function tilesHTML(year) {
    const now = new Date().getFullYear();
    const can = year === now || year === now + 1;
    const edit = ui.goalEdit === year;
    return `<section class="goals" data-goals="${year}">
      <div class="goal-tiles">${visibleCats().map((c) => {
        const goal = goalOf(state.settings.goals, year, c.id), done = goalDone(state.entries[c.id], year);
        return `<div class="goal" data-cat-c="${c.id}"><span>${esc(cTitle(c))}${goal && done >= goal ? icon('check') : ''}</span>
          <div class="goal-n"><b>${done}</b>${edit ? `<label>${t('из')} <input type="number" inputmode="numeric" min="0" max="999" step="1" data-goal="${c.id}" value="${goal || ''}" placeholder="0" aria-label="${esc(t('Цель на {y}', { y: year }))}: ${esc(cTitle(c))}"></label>` : goal ? `<em>${t('из')} ${goal}</em>` : ''}</div>
          <i class="bar${goal || edit ? '' : ' off'}"><b data-w="${goal ? Math.min(100, Math.round((done / goal) * 100)) : 0}"></b></i></div>`;
      }).join('')}</div>
      ${can ? `<button type="button" class="sm" data-me="goal-edit">${edit ? `${icon('check')}${t('Готово')}` : `${icon('edit')}${esc(t('Цель на {y}', { y: year }))}`}</button>` : ''}</section>`;
  }

  /** Goals of this year, or of the next one in December, when another year is on screen. */
  function otherGoalsHTML(shown) {
    const d = new Date(), y = d.getFullYear();
    return [y, ...(d.getMonth() === 11 ? [y + 1] : [])].filter((x) => x !== shown).map((year) => (ui.goalEdit === year || visibleCats().some((c) => goalOf(state.settings.goals, year, c.id))
      ? `<section class="me-sec"><h2>${year}</h2>${tilesHTML(year)}</section>`
      : `<div class="goals-none" data-goals="${year}"><button type="button" class="sm" data-me="goal-edit">${icon('plus')}${esc(t('Цель на {y}', { y: year }))}</button></div>`)).join('');
  }

  function yearHTML() {
    const { years, r } = review();
    if (!years.length) return `${tilesHTML(new Date().getFullYear())}<div class="empty"><p class="big">${t('Итоги появятся, когда у записей будут даты')}</p></div>`;
    const i = years.indexOf(ui.year);
    const max = Math.max(1, ...r.months);
    const top = r.months.indexOf(Math.max(...r.months));
    const delta = r.prev ? r.total - r.prev : null;
    const quotes = yearQuotes(r);
    const facts = [r.mean != null && [fmt1(r.mean), t('средняя')], delta != null && [(delta > 0 ? '+' : delta < 0 ? '−' : '') + Math.abs(delta), t('к прошлому году')], r.dropped && [r.dropped, t('брошено')]].filter(Boolean);
    return `<div class="yr-head">
        <button type="button" class="icon-btn" data-year="${years[i + 1] ?? ''}" ${years[i + 1] ? '' : 'disabled'} aria-label="${esc(t('Предыдущий год'))}">${icon('left')}</button>
        <b>${ui.year}</b>
        <button type="button" class="icon-btn" data-year="${years[i - 1] ?? ''}" ${years[i - 1] ? '' : 'disabled'} aria-label="${esc(t('Следующий год'))}">${icon('right')}</button>
        <button type="button" data-me="share"${r.total ? '' : ' disabled'}>${icon('share')}${t('Поделиться картинкой')}</button>
      </div>
      ${tilesHTML(ui.year)}
      <section class="panel yr-months"><div class="yr-sum"><p class="yr-total"><b>${r.total}</b> ${t('за год')}</p>${facts.map(([n, l]) => `<p><b>${esc(n)}</b> ${l}</p>`).join('')}</div>
        <div class="mbars">${r.months.map((n, m) => `<div class="m${m === top && n ? ' now' : ''}" title="${esc(t(MONTHS_FULL[m]))}: ${n}"><small class="mn">${n || ''}</small><i data-h="${Math.round((n / max) * 74)}"></i><small>${esc(t(MONTHS_FULL[m]).slice(0, 3))}</small></div>`).join('')}</div></section>
      ${r.best.length ? `<section class="me-sec"><h2>${t('Лучшее за год')}</h2><div class="grid yr-best">${r.best.map((x) => open(x.c, x.e, `${posterHTML(x.e.values, { ring: false })}${underCover(showTitle(x.e.values), cTitle(x.c), '', x.e.values.overall)}`, 'card')).join('')}</div></section>` : ''}
      <div class="me-panels">
        ${r.genres.length ? `<section class="panel"><h2>${t('Жанры года')}</h2>${tallyHTML(r.genres.map(([g, n]) => [genreName(g), n]))}</section>` : ''}
        ${r.authors.length ? `<section class="panel"><h2>${t('Авторы года')}</h2>${tallyHTML(r.authors)}</section>` : ''}
        ${r.worst ? `<section class="panel"><h2>${t('Разочарование года')}</h2>${rowHTML(r.worst.c, r.worst.e, dispScore(r.worst.e.values.overall))}</section>` : ''}
      </div>
      ${quotes.length ? `<section class="me-sec"><h2>${t('Цитаты года')}</h2><ol class="q-list q-cols">${quotes.map((q) => quoteHTML(q)).join('')}</ol></section>` : ''}
      <div class="me-sec">${otherGoalsHTML(ui.year)}</div>`;
  }

  /** One quote from each of the best quoted books of the year. */
  function yearQuotes(r) {
    if (!ui.quotes) return [];
    const done = books().filter((e) => (e.values.date || '').startsWith(`${r.year}-`));
    return done.sort((a, b) => (Number(b.values.overall) || 0) - (Number(a.values.overall) || 0))
      .map((e) => quoteOfDay(ui.quotes.filter((q) => q.entryId === e.id && q.text.length <= 400), String(r.year))).filter(Boolean).slice(0, 3);
  }

  const tallyHTML = (list) => `<ul class="tally">${list.map(([name, n]) => `<li><span>${esc(name)}</span><i><b data-w="${Math.round((n / list[0][1]) * 100)}"></b></i><em>${n}</em></li>`).join('')}</ul>`;
  const rowHTML = (c, e, right, sub = '') => open(c, e, `${posterHTML(e.values, { cls: 'mini', ring: false })}<span class="me-row-t"><b>${esc(showTitle(e.values))}</b><small>${esc(sub || [cTitle(c), creatorOf(e.values)].filter(Boolean).join(' · '))}</small></span><em>${right}</em>`, 'me-row');

  // ---------- taste ----------
  function tasteHTML() {
    const cats = visibleCats();
    if (!cats.some((c) => c.id === ui.tasteCat)) ui.tasteCat = cats.some((c) => c.id === state.cat) ? state.cat : cats[0].id;
    const c = getCatalog(ui.tasteCat);
    const p = tasteProfile(c, state.entries[c.id] || []);
    const strength = (r) => (r >= 0.7 ? t('сильно') : r >= 0.4 ? t('заметно') : r >= 0.15 ? t('слабо') : t('почти нет'));
    const chips = `<div class="seg me-cats" role="tablist" aria-label="${esc(t('Каталоги'))}">${cats.map((x) => `<button type="button" role="tab" data-taste="${x.id}" aria-selected="${x.id === c.id}">${esc(cTitle(x))}</button>`).join('')}</div>`;
    const lead = p.drivers.filter((d) => d.r >= 0.4).slice(0, 2).map((d) => label(d.f));
    if (!p.drivers.length && !p.genres.length) {
      return `${chips}<div class="empty"><p class="big">${t('Пока мало оценок')}</p><p>${t('Нужно хотя бы 5 записей с общей оценкой и оценками по категориям. Сейчас с общей: {n}.', { n: p.rated })}</p></div>`;
    }
    return `${chips}
      <div class="me-panels" data-cat-c="${c.id}">
      ${p.drivers.length ? `<section class="panel"><h2>${t('Что решает твою оценку')} ${info(t('Насколько оценка категории совпадает с общей: если она высокая, высокая и общая. Чем меньше записей, тем грубее вывод.'))}</h2>
        ${lead.length ? `<p class="lead-in">${esc(lead.join(', '))}</p>` : ''}
        <ul class="tally drivers">${p.drivers.map((d, i) => `<li${i < 3 && d.r >= 0.4 ? ' class="hi"' : ''}><span>${esc(label(d.f))}</span><i><b data-w="${Math.max(2, Math.round(d.r * 100))}"></b></i><em>${strength(d.r)}</em></li>`).join('')}</ul></section>` : ''}
      ${p.genres.length ? `<section class="panel"><h2>${t('Жанры по твоим оценкам')}</h2>
        <p class="lead-in">${esc(genreName(p.genres[0].name))}</p>
        <ul class="tally">${p.genres.map((g, i) => `<li${i ? '' : ' class="hi"'}><span>${esc(genreName(g.name))} <small>${g.n}</small></span><i><b data-w="${Math.round(g.mean * 10)}"></b></i><em>${fmt1(g.mean)}</em></li>`).join('')}</ul></section>` : ''}
      </div>
      <section class="panel" id="versus">${versusHTML(c)}</section>`;
  }

  const srcOf = (c) => (c.id === 'books' ? 'Fantlab, Open Library' : c.id === 'series' ? 'IMDb, TVmaze' : 'IMDb');
  function versusHTML(c) {
    const v = ui.versus[c.id];
    const head = `<h2>${t('Ты и большинство')} ${info(t('Сравнение твоей общей оценки со средней оценкой читателей и зрителей: {s}.', { s: srcOf(c) }))}</h2>`;
    if (!v?.res) return `${head}<p class="muted">${t('Сравниваю…')}</p>`;
    const { n, diff, higher, lower } = v.res;
    if (!n) return `${head}<p class="muted">${t('Для этих записей не нашлось чужих оценок')}</p>`;
    const text = Math.abs(diff) < 0.3 ? t('В среднем ты согласен с большинством') : t(diff > 0 ? 'Ты щедрее большинства на {d}' : 'Ты строже большинства на {d}', { d: fmt1(Math.abs(diff)) });
    const col = (title, list) => (list.length ? `<div><h3>${title}</h3>${list.map((r) => rowHTML(c, r.e, `${esc(dispScore(r.e.values.overall))}<small>${esc(r.pub.label)} ${fmt1(r.pub.value)}</small>`)).join('')}</div>` : '');
    return `${head}<p class="lead-in">${text}</p><div class="me-two">${col(t('Тебе понравилось больше'), higher)}${col(t('Тебе понравилось меньше'), lower)}</div>`;
  }

  async function loadVersus(c) {
    const rows = (state.entries[c.id] || []).filter((e) => Number(e.values.overall) && e.values.title);
    const sig = rows.map((e) => `${e.id}${e.values.overall}`).join();
    if (ui.versus[c.id]?.sig === sig) return;
    const job = { sig, res: ui.versus[c.id]?.res };
    ui.versus[c.id] = job;
    const out = [];
    const queue = rows.slice();
    // A few at a time: the sources are free public APIs, and results are cached for 14 days.
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let e = queue.shift(); e; e = queue.shift()) out.push({ e, pub: publicScore(await Promise.resolve(ratingsFor(c.id, e.values)).catch(() => [])) });
    }));
    if (ui.versus[c.id] !== job) return;
    job.res = versusPublic(out);
    if (state.page === 'taste' && ui.tasteCat === c.id && $('versus')) { $('versus').innerHTML = versusHTML(c); applyVars($('versus')); }
  }

  // ---------- quotes ----------
  async function loadQuotes() {
    if (ui.quotes || ui.qLoading || !state.entries.books) return;
    const job = ui.qLoading = {};
    ui.qErr = '';
    try {
      const list = await ctx.fb().listQuotes('books', books().map((e) => e.id));
      if (ui.qLoading !== job) return;
      list.sort((a, b) => (b.at || 0) - (a.at || 0));
      ui.quotes = list;
    } catch (e) { ui.qErr = e.message; }
    if (ui.qLoading === job) ui.qLoading = null;
    if (state.page === 'quotes' || state.page === 'year') render();
  }

  function quoteHTML(q, cls = '') {
    const e = books().find((x) => x.id === q.entryId);
    if (!e) return '';
    return `<li class="q has-src ${cls}" data-mq="${esc(q.entryId)}:${esc(q.id)}"><blockquote>${esc(q.text)}</blockquote>
      <footer><button type="button" class="q-src" data-go="books:${esc(e.id)}">${posterHTML(e.values, { cls: 'mini', ring: false })}<span><b>${esc(showTitle(e.values))}</b><small>${esc([creatorOf(e.values), q.page && t('стр. {n}', { n: q.page })].filter(Boolean).join(' · '))}</small></span></button>
      <span class="q-acts"><button type="button" class="icon-btn" data-me="copy" aria-label="${esc(t('Скопировать'))}" title="${esc(t('Скопировать'))}">${icon('copy')}</button></span></footer></li>`;
  }

  function quotesHTML() {
    if (ui.qErr) return `<p class="err">${esc(t('Не удалось загрузить: {e}', { e: ui.qErr }))}</p>`;
    if (!ui.quotes) return loading();
    if (!ui.quotes.length) return `<div class="empty"><p class="big">${t('Здесь будут цитаты из книг')}</p><p>${t('Добавь их в карточке книги или импортируй из ReadEra.')}</p></div>`;
    const short = ui.quotes.filter((q) => q.text.length <= 400 && books().some((e) => e.id === q.entryId));
    const day = quoteOfDay(short.length ? short : ui.quotes, todayISO(), ui.shift);
    return `<section class="day"><div class="day-h"><span>${ui.shift ? t('Случайная цитата') : t('Цитата дня')}</span><button type="button" class="sm" data-me="another">${icon('refresh')}${t('Другая')}</button></div>
        <ol class="q-list">${quoteHTML(day, 'big')}</ol></section>
      <label class="search me-search">${icon('search')}<input id="mq" type="search" value="${esc(ui.q)}" placeholder="${esc(t('Поиск по цитатам и книгам'))}" aria-label="${esc(t('Поиск по цитатам и книгам'))}" autocomplete="off"></label>
      <div id="mqList">${quoteListHTML()}</div>`;
  }

  function quoteListHTML() {
    const q = normTitle(ui.q);
    const names = new Map(books().map((e) => [e.id, normTitle(`${e.values.title} ${e.values.titleEn || ''} ${e.values.author || ''}`)]));
    const list = ui.quotes.filter((x) => names.has(x.entryId) && (!q || normTitle(x.text).includes(q) || names.get(x.entryId).includes(q)));
    if (!list.length) return `<p class="muted">${t('Ничего не нашлось')}</p>`;
    return `<p class="muted">${list.length} ${plural(list.length, ['цитата', 'цитаты', 'цитат'], ['quote', 'quotes'])}</p>
      <ol class="q-list q-cols">${list.slice(0, ui.shown).map((x) => quoteHTML(x)).join('')}</ol>
      ${list.length > ui.shown ? `<button type="button" class="ghost q-more" data-me="more">${t('Показать ещё')}</button>` : ''}`;
  }

  // ---------- shareable picture ----------
  async function loadImage(url) {
    if (!url) return null;
    return new Promise((res) => {
      const im = new Image();
      const done = (x) => { clearTimeout(timer); res(x); };
      const timer = setTimeout(() => res(null), 6000);
      im.crossOrigin = 'anonymous'; // without CORS the canvas could not be exported: such posters get a drawn cover
      im.referrerPolicy = 'no-referrer';
      im.onload = () => done(im);
      im.onerror = () => done(null);
      im.src = url;
    });
  }

  function wrap(g, text, x, y, width, lh, max) {
    const lines = [''];
    for (const w of text.split(' ')) {
      const next = `${lines.at(-1)} ${w}`.trim();
      if (g.measureText(next).width <= width || !lines.at(-1)) lines[lines.length - 1] = next; else lines.push(w);
    }
    if (lines.length > max) { lines.length = max; lines[max - 1] += '…'; }
    lines.forEach((l, i) => g.fillText(l, x, y + i * lh, width));
  }

  async function yearPicture() {
    const { r } = review();
    const W = 1080, H = 1350, P = 72;
    const accents = { films: '#ff5a5f', books: '#c58cff', series: '#4cc9f0', games: '#ff8a3d' };
    const main = accents[r.byCat.slice().sort((a, b) => b.n - a.n)[0]?.c.id] || '#c58cff';
    const top = r.best.slice(0, 3);
    const [imgs] = await Promise.all([
      Promise.all(top.map((x) => loadImage(ctx.posterURL(x.e.values)))),
      Promise.all(['800 200px Unbounded', '600 40px Unbounded', '500 34px Onest'].map((f) => document.fonts.load(f, 'Aя1'))).catch(() => {}),
    ]);
    const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = cv.getContext('2d');
    g.fillStyle = '#110c16'; g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W, 0, 0, W, 0, 1100);
    glow.addColorStop(0, `${main}88`); glow.addColorStop(1, `${main}00`);
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    g.fillStyle = '#f7f2fb'; g.font = '600 44px Unbounded'; g.fillText(t('Мой {y} год', { y: r.year }), P, 130);
    g.font = '800 230px Unbounded'; g.fillText(String(r.total), P - 8, 350);
    g.fillStyle = '#cfc4db'; g.font = '500 36px Onest';
    g.fillText(r.byCat.map((x) => `${cTitle(x.c)} ${x.n}`).join('   ·   '), P, 415, W - P * 2);
    if (r.mean != null) g.fillText(`${t('средняя общая оценка')} ${fmt1(r.mean)}`, P, 465, W - P * 2);
    const gap = 30, w = (W - P * 2 - gap * 2) / 3, h = w * 1.5, y = 540;
    top.forEach((x, i) => {
      const left = P + i * (w + gap);
      g.save(); g.beginPath(); g.roundRect(left, y, w, h, 26); g.clip();
      const im = imgs[i];
      if (im) {
        const k = Math.max(w / im.width, h / im.height);
        g.drawImage(im, left + (w - im.width * k) / 2, y + (h - im.height * k) / 2, im.width * k, im.height * k);
      } else {
        const hue = ctx.hue(x.e.values.title);
        const bg = g.createLinearGradient(left, y, left + w, y + h);
        bg.addColorStop(0, `hsl(${hue} 60% 42%)`); bg.addColorStop(1, `hsl(${(hue + 40) % 360} 55% 18%)`);
        g.fillStyle = bg; g.fillRect(left, y, w, h);
        g.fillStyle = '#fff'; g.font = '800 32px Unbounded';
        wrap(g, showTitle(x.e.values), left + 24, y + 60, w - 48, 42, 6);
      }
      g.restore();
      g.beginPath(); g.arc(left + w - 46, y + h - 46, 34, 0, 7); g.fillStyle = '#110c16'; g.fill(); g.lineWidth = 5; g.strokeStyle = accents[x.c.id]; g.stroke();
      g.fillStyle = '#fff'; g.font = '600 28px Unbounded'; g.textAlign = 'center'; g.fillText(dispScore(x.e.values.overall), left + w - 46, y + h - 36); g.textAlign = 'left';
    });
    const max = Math.max(1, ...r.months), bw = (W - P * 2 - 11 * 14) / 12, base = 1200;
    r.months.forEach((n, i) => {
      const bh = Math.max(6, (n / max) * 110);
      g.fillStyle = n === max ? main : '#4a3d5c'; g.beginPath(); g.roundRect(P + i * (bw + 14), base - bh, bw, bh, 8); g.fill();
      g.fillStyle = '#a597b5'; g.font = '500 24px Onest'; g.textAlign = 'center'; g.fillText(t(MONTHS_FULL[i])[0].toUpperCase(), P + i * (bw + 14) + bw / 2, base + 34); g.textAlign = 'left';
    });
    g.fillStyle = '#a597b5'; g.font = '500 28px Onest'; g.fillText(t('Архив впечатлений'), P, H - 48);
    return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('canvas'))), 'image/png'));
  }

  async function share(btn) {
    btn.disabled = true;
    btn.classList.add('busy');
    try {
      const blob = await yearPicture();
      const name = `archive-${ui.year}.png`;
      const file = new File([blob], name, { type: 'image/png' });
      if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      ctx.download(blob, name);
    } catch (e) {
      toast(t('Ошибка: {e}', { e: e.message }));
    } finally {
      btn.disabled = false;
      btn.classList.remove('busy');
    }
  }

  // ---------- page ----------
  function render() {
    if (!PAGES.includes(state.page)) return;
    if (state.page === 'lists') { ctx.lists().render(); return; }
    const el = $('meBody');
    if (!ready()) { el.innerHTML = loading(); return; }
    const typing = document.activeElement?.id === 'mq' ? $('mq').selectionStart : null;
    el.innerHTML = { year: yearHTML, taste: tasteHTML, quotes: quotesHTML }[state.page]();
    applyVars(el);
    if (typing != null && $('mq')) { $('mq').focus(); $('mq').setSelectionRange(typing, typing); }
    if (state.page === 'taste') loadVersus(getCatalog(ui.tasteCat));
    else loadQuotes();
  }

  $('meBody').addEventListener('click', async (ev) => {
    const go = ev.target.closest('[data-go]');
    if (go) { const i = go.dataset.go.indexOf(':'); ctx.openFrom(go.dataset.go.slice(0, i), go.dataset.go.slice(i + 1)); return; }
    const y = ev.target.closest('[data-year]');
    if (y) { ui.year = Number(y.dataset.year); render(); return; }
    const c = ev.target.closest('[data-taste]');
    if (c) { ui.tasteCat = c.dataset.taste; render(); return; }
    const b = ev.target.closest('[data-me]');
    if (!b) return;
    if (b.dataset.me === 'goal-edit') {
      const year = Number(b.closest('[data-goals]').dataset.goals);
      ui.goalEdit = ui.goalEdit === year ? null : year;
      render();
      $('meBody').querySelector(ui.goalEdit ? `[data-goals="${year}"] input` : `[data-goals="${year}"] button`)?.focus();
    }
    if (b.dataset.me === 'share') share(b);
    if (b.dataset.me === 'another') { ui.shift++; render(); $('meBody').querySelector('[data-me=another]')?.focus(); }
    if (b.dataset.me === 'more') { ui.shown += Q_PAGE; $('mqList').innerHTML = quoteListHTML(); }
    if (b.dataset.me === 'copy') {
      const [entryId, id] = b.closest('[data-mq]').dataset.mq.split(':');
      const q = ui.quotes.find((x) => x.entryId === entryId && x.id === id);
      try { await navigator.clipboard.writeText(q.text); toast(t('Скопировано')); } catch { toast(t('Не удалось скопировать')); }
    }
  });
  $('meBody').addEventListener('change', (ev) => {
    const cat = ev.target.dataset.goal;
    if (!cat) return;
    const year = ev.target.closest('[data-goals]').dataset.goals;
    const n = goalOf({ [year]: { [cat]: ev.target.value } }, year, cat);
    ev.target.value = n || '';
    const row = ev.target.closest('.goal');
    row.querySelector('.bar b').dataset.w = n ? Math.min(100, Math.round((goalDone(state.entries[cat], year) / n) * 100)) : 0;
    applyVars(row);
    ctx.saveGoal(year, cat, n);
  });
  $('meBody').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.dataset.goal) { ev.target.blur(); $('meBody').querySelector(`[data-goals="${ui.goalEdit}"] button`)?.click(); } });
  $('meBody').addEventListener('input', (ev) => {
    if (ev.target.id !== 'mq') return;
    ui.q = ev.target.value;
    ui.shown = Q_PAGE;
    $('mqList').innerHTML = quoteListHTML();
  });

  return {
    /** Called on every data change; goals being typed are left alone. */
    render() { if (!(state.page === 'year' && $('meBody').querySelector('[data-goal]'))) render(); },
    /** Quotes were added, deleted or imported: load them again next time. */
    quotesChanged() { ui.quotes = null; ui.qLoading = null; if (state.page) render(); },
    reset() { Object.assign(ui, { goalEdit: null, year: null, tasteCat: null, versus: {}, quotes: null, qLoading: null, q: '', shift: 0 }); },
  };
}
