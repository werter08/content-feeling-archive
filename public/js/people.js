// People page: open archives of other users, with likes. Rendering only;
// app.js passes its helpers in ctx, access is enforced by firestore.rules.
import { CATALOGS } from './catalogs.js';
import { openSheet } from './sheet.js';
import { t } from './i18n.js';
import { cardPoster, primeFirst } from './share.js';

export function likeHTML(ctx, uid, likes, liked, own = false) {
  const n = Math.max(0, Number(likes) || 0);
  if (own) return `<span class="like own" title="${ctx.esc(t('Лайки твоего архива'))}">${ctx.icon('heart')}<b>${n}</b></span>`;
  return `<button type="button" class="like${liked ? ' on' : ''}" data-like="${ctx.esc(uid)}" aria-pressed="${!!liked}" aria-label="${ctx.esc(t('Нравится'))}">${ctx.icon('heart')}<b>${n}</b></button>`;
}

/** Shared by the people page and a visited archive: flips the button at once, puts it back on failure. */
export async function toggleLike(ctx, item) {
  if (item.busy) return;
  item.busy = true;
  const on = !item.liked;
  const flip = (v) => { item.liked = v; item.likes = Math.max(0, item.likes + (v ? 1 : -1)); };
  flip(on);
  ctx.changed();
  try { await ctx.fb().setLike(item.uid, on); } catch (e) {
    flip(!on);
    ctx.toast(t('Ошибка: {e}', { e: e.message }));
  }
  item.busy = false;
  ctx.changed();
}

const REASONS = [['spam', 'Спам или реклама'], ['abuse', 'Оскорбления или угрозы'], ['sexual', 'Непристойное'], ['fake', 'Выдаёт себя за другого'], ['other', 'Другое']];

/** Report / block window, for the people page and a visited archive. */
export function createPersonDialog(ctx) {
  const { $, esc, icon, toast } = ctx;
  let p = null, reason = '';
  const name = () => p.name || `@${p.handle}`;
  const render = () => {
    $('pdTitle').textContent = name();
    $('pdBody').innerHTML = `<h3>${t('Пожаловаться')}</h3>
      <div class="chips" role="radiogroup" aria-label="${esc(t('Причина'))}">${REASONS.map(([k, l]) => `<button type="button" class="chip" role="radio" data-reason="${k}" aria-checked="${reason === k}">${esc(t(l))}</button>`).join('')}</div>
      <div class="set-row"><span></span><button type="button" data-pd="report"${reason ? '' : ' disabled'}>${t('Отправить жалобу')}</button></div>
      <hr>
      <div class="set-row"><span class="muted small">${t('Не увидит архив из своего аккаунта и не сможет ставить лайки')}</span><button type="button" class="danger" data-pd="block">${t('Заблокировать')}</button></div>`;
  };
  const block = async (who, on) => {
    try {
      await ctx.fb().setBlock(who.uid, who.name || `@${who.handle}`, on);
      ctx.blocked(who, on);
      if (on) toast(t('{n}: блокировка включена', { n: who.name || `@${who.handle}` }), () => block(who, false));
    } catch (e) { toast(t('Ошибка: {e}', { e: e.message })); }
  };
  $('personDlg').addEventListener('click', async (ev) => {
    if (ev.target === $('personDlg') || ev.target.closest('#pdClose')) { $('personDlg').close(); return; }
    const r = ev.target.closest('[data-reason]');
    if (r) { reason = r.dataset.reason; render(); $('pdBody').querySelector(`[data-reason=${reason}]`).focus(); return; }
    const b = ev.target.closest('[data-pd]');
    if (!b) return;
    b.disabled = true;
    const who = p;
    if (b.dataset.pd === 'block') { $('personDlg').close(); await block(who, true); return; }
    try {
      await ctx.fb().report(who, reason);
      $('personDlg').close();
      toast(t('Жалоба отправлена'), () => block(who, true), t('Заблокировать'));
    } catch (e) { b.disabled = false; toast(t('Ошибка: {e}', { e: e.message })); }
  });
  return { open(person) { p = person; reason = ''; render(); openSheet($('personDlg')); }, block };
}

export function createPeople(ctx) {
  const { $, esc, icon, posterHTML, cTitle, applyVars, state } = ctx;
  const ui = { sort: 'likes', prime: '', items: null, next: null, err: '', loading: false, job: 0, admin: false, desk: null };
  const hiddenByMe = () => new Set((state.blocks || []).map((b) => b.uid));

  async function load(more = false) {
    if (ui.loading && more) return;
    const job = ++ui.job;
    ui.loading = true; ui.err = '';
    if (!more) { ui.items = null; ui.next = null; }
    render();
    try {
      if (!state.blocks) state.blocks = await ctx.fb().listBlocks().catch(() => null);
      if (!more) loadDesk();
      const r = await ctx.fb().listPeople(ui.sort, more ? ui.next : null, ui.prime);
      if (job !== ui.job) return;
      const have = new Set((ui.items || []).map((p) => p.uid));
      ui.items = [...(ui.items || []), ...r.items.filter((p) => !have.has(p.uid))];
      ui.next = r.next;
    } catch (e) {
      if (job !== ui.job) return;
      ui.err = e.message;
    }
    ui.loading = false;
    render();
  }

  async function loadDesk() {
    ui.admin = await ctx.fb().isAdmin();
    ui.desk = ui.admin ? await ctx.fb().moderationDesk().catch(() => null) : null;
    if (ui.admin) render();
  }

  function deskHTML() {
    const d = ui.desk;
    if (!d || (!d.reports.length && !d.hidden.length)) return '';
    const label = Object.fromEntries(REASONS);
    const nm = (p) => `<a href="#@${encodeURIComponent(p.handle)}"><b>${esc(p.name || `@${p.handle}`)}</b></a>`;
    const why = (list) => [...new Set(list)].map((r) => { const n = list.filter((x) => x === r).length; return esc(t(label[r] || 'Другое')) + (n > 1 ? ` ×${n}` : ''); }).join(', ');
    return `<section class="desk"><h2>${t('Модерация')}</h2><ul>
      ${d.reports.map((p) => `<li data-uid="${esc(p.uid)}">${nm(p)}<span class="muted small">${why(p.reasons)}</span><button type="button" class="sm" data-desk="dismiss">${t('Отклонить')}</button><button type="button" class="sm danger" data-desk="hide">${t('Скрыть архив')}</button></li>`).join('')}
      ${d.hidden.map((p) => `<li data-uid="${esc(p.uid)}">${nm(p)}<span class="muted small">${t('скрыт')}</span><button type="button" class="sm" data-desk="show">${t('Вернуть')}</button></li>`).join('')}</ul></section>`;
  }

  async function deskAct(b) {
    const uid = b.closest('[data-uid]').dataset.uid;
    const p = [...ui.desk.reports, ...ui.desk.hidden].find((x) => x.uid === uid);
    if (b.dataset.desk === 'hide' && !b.dataset.armed) { b.dataset.armed = '1'; b.textContent = t('Точно скрыть?'); return; }
    b.disabled = true;
    try {
      if (b.dataset.desk === 'dismiss') await ctx.fb().dismissReports(uid); else await ctx.fb().moderate(p, b.dataset.desk === 'hide');
      load();
    } catch (e) { b.disabled = false; ctx.toast(t('Ошибка: {e}', { e: e.message })); }
  }

  function cardHTML(p) {
    const own = p.uid === ctx.fb().currentUser()?.uid;
    const top = Array.isArray(p.top) ? p.top.slice(0, 5) : [];
    const counts = primeFirst(CATALOGS, p.prime).filter((c) => p.counts?.[c.id] > 0).map((c) => `${esc(cTitle(c))} <b>${Number(p.counts[c.id])}</b>`);
    const prime = CATALOGS.find((c) => c.id === p.prime);
    return `<li class="person">
      <a href="#@${encodeURIComponent(p.handle)}" class="person-in">
        <span class="trio">${[0, 1, 2].map((i) => (top[i] ? posterHTML({ title: String(top[i].title), poster: cardPoster(String(top[i].poster)) }, { cls: 'mini', ring: false }) : '<i class="slot"></i>')).join('')}</span>
        <span class="person-t"><b>${esc(p.name || `@${p.handle}`)}</b><small>${[p.name && `@${esc(p.handle)}`, own && t('это ты')].filter(Boolean).join(' · ')}</small></span>
        <span class="person-n">${counts.join('<i>·</i>') || t('Пока пусто')}</span>
      </a>
      <div class="person-f">${prime ? `<button type="button" class="prime" data-cat-c="${prime.id}" data-prime="${prime.id}" title="${esc(t('Prime-категория'))}">${esc(cTitle(prime))}</button>` : '<span></span>'}
        ${own || p.moc ? '' : `<button type="button" class="icon-btn person-more" data-more="${esc(p.uid)}" aria-label="${esc(t('Пожаловаться или заблокировать'))}" title="${esc(t('Пожаловаться или заблокировать'))}">${icon('more')}</button>`}${likeHTML(ctx, p.uid, p.likes, p.liked, own)}</div></li>`;
  }

  function render() {
    if (state.page !== 'people') return;
    const listed = state.profile?.access === 'list';
    const seg = [['likes', t('Популярные')], ['new', t('Новые')]].map(([v, l]) => `<button type="button" role="tab" data-psort="${v}" aria-selected="${ui.sort === v}">${l}</button>`).join('');
    const gone = hiddenByMe();
    const items = ui.items?.filter((p) => !gone.has(p.uid));
    const focus = document.activeElement?.closest?.('#people [data-like]')?.dataset.like;
    $('people').innerHTML = `<div class="people-head"><div class="seg" role="tablist" aria-label="${esc(t('Сортировка'))}">${seg}</div>
        <div class="chips" role="group" aria-label="${esc(t('Prime-категория'))}">${[{ id: '' }, ...CATALOGS].map((c) => `<button type="button" class="chip" data-cat-c="${c.id}" data-prime="${c.id}" aria-pressed="${ui.prime === c.id}">${c.id ? `<i class="cdot"></i>${esc(cTitle(c))}` : t('Все')}</button>`).join('')}</div>
        ${listed ? '' : `<button type="button" class="sm" data-people="join">${icon('people')}${t('Показать мой архив')}</button>`}</div>
      ${ui.err ? `<p class="err">${esc(t('Не удалось загрузить: {e}', { e: ui.err }))}</p>` : ''}
      ${deskHTML()}
      ${items?.length ? `<ul class="people">${items.map(cardHTML).join('')}</ul>` : ''}
      ${items && !items.length && !ui.err ? `<div class="empty"><p class="big">${ui.prime ? t('В этой категории пока никого') : t('Пока никто не открыл архив')}</p>${ui.prime ? `<button type="button" data-prime="">${t('Показать всех')}</button>` : ''}</div>` : ''}
      ${ui.loading ? `<p class="muted">${t('Загрузка…')}</p>` : ui.next ? `<button type="button" data-people="more">${t('Показать ещё')}</button>` : ''}`;
    applyVars($('people'));
    if (focus) $('people').querySelector(`[data-like="${CSS.escape(focus)}"]`)?.focus();
  }

  $('people').addEventListener('click', (ev) => {
    const l = ev.target.closest('[data-like]');
    if (l) { const p = ui.items.find((x) => x.uid === l.dataset.like); if (p) toggleLike({ ...ctx, changed: render }, p); return; }
    const m = ev.target.closest('[data-more]');
    if (m) { ctx.person().open(ui.items.find((x) => x.uid === m.dataset.more)); return; }
    const k = ev.target.closest('[data-desk]');
    if (k) { deskAct(k); return; }
    const c = ev.target.closest('[data-prime]');
    if (c) {
      if (c.dataset.prime !== ui.prime) { ui.prime = c.dataset.prime; load(); }
      $('people').querySelector(`.chip[data-prime="${ui.prime}"]`)?.focus();
      return;
    }
    const s = ev.target.closest('[data-psort]');
    if (s && s.dataset.psort !== ui.sort) { ui.sort = s.dataset.psort; load(); return; }
    const b = ev.target.closest('[data-people]');
    if (b?.dataset.people === 'more') load(true);
    if (b?.dataset.people === 'join') ctx.openSettings();
  });

  return {
    render,
    open() { load(); },
  };
}
