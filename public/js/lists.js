// The user's own lists across all catalogs, favourites and yearly goals.
// Lists are private: users/{uid}/lists/{id} { name, items: ['films:<entryId>', ...], ranked }.
import { getCatalog } from './catalogs.js';
import { isFinished } from './progress.js';
import { searchEntries } from './search.js';
import { openSheet } from './sheet.js';
import { t } from './i18n.js';

export const MAX_ITEMS = 300;
export const MAX_PINS = 5;
const REF = /^(films|books|series|games):[\w-]{1,128}$/;

export const refOf = (catId, id) => `${catId}:${id}`;
export const parseRef = (r) => ({ cat: r.slice(0, r.indexOf(':')), id: r.slice(r.indexOf(':') + 1) });
export const cleanRefs = (list, max = MAX_ITEMS) => [...new Set((Array.isArray(list) ? list : []).filter((r) => typeof r === 'string' && REF.test(r)))].slice(0, max);
/** Untrusted list -> safe list, or null when there is no name. */
export function cleanList(l) {
  const name = String(l?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return name ? { name, items: cleanRefs(l.items), ranked: l.ranked === true } : null;
}
/** Swaps an item with the nearest visible neighbour; items of hidden catalogs keep their place. */
export function moveItem(items, ref, dir, visible = items) {
  const v = items.filter((r) => visible.includes(r));
  const other = v[v.indexOf(ref) + dir];
  if (!v.includes(ref) || !other) return items;
  return items.map((r) => (r === ref ? other : r === other ? ref : r));
}

// ---------- goals: { '2026': { books: 24 } } ----------
export const goalOf = (goals, year, catId) => Math.max(0, Math.min(999, Math.round(Number(goals?.[year]?.[catId]) || 0)));
export const goalDone = (entries, year) => (entries || []).filter((e) => isFinished(e.values) && (e.values.date || '').startsWith(`${year}-`)).length;
export function cleanGoals(g) {
  const out = {};
  for (const [y, m] of Object.entries(g && typeof g === 'object' ? g : {})) {
    if (!/^20\d\d$/.test(y)) continue;
    for (const c of Object.keys(m || {})) if (getCatalog(c) && goalOf(g, y, c)) (out[y] ||= {})[c] = goalOf(g, y, c);
  }
  return out;
}

export function createLists(ctx) {
  const { $, esc, icon, info, state, posterHTML, showTitle, creatorOf, cTitle, dispScore, applyVars, toast, visibleCats } = ctx;
  const ui = { rename: false, q: '', refs: [], armed: false };
  const lists = () => state.lists || [];
  const fail = (e) => toast(t('Не сохранилось: {e}', { e: e.message }));
  // Offline the promise waits for the network while the change is already on screen, so it is never awaited.
  const run = (f) => { Promise.resolve().then(f).catch(fail); };

  /** Reference -> { c, e }, or null when the entry is deleted or its catalog is switched off. */
  const find = (ref) => {
    const { cat, id } = parseRef(ref);
    const c = visibleCats().find((x) => x.id === cat);
    const e = c && (state.entries[cat] || []).find((x) => x.id === id);
    return e && !(state.pendingDelete?.cat === cat && state.pendingDelete.ids.includes(id)) ? { ref, c, e } : null;
  };
  const shown = (l) => l.items.map(find).filter(Boolean);
  const mini = (e) => posterHTML(e.values, { cls: 'mini', ring: false });
  const trio = (rows) => `<span class="trio">${[0, 1, 2].map((i) => (rows[i] ? mini(rows[i].e) : '<i class="slot"></i>')).join('')}</span>`;

  function newForm(ph = t('Новый список')) {
    return `<form class="ls-new" data-ls-form="new"><input type="text" maxlength="60" placeholder="${esc(ph)}" aria-label="${esc(t('Название списка'))}" autocomplete="off"><button type="submit" class="sm primary">${t('Создать')}</button></form>`;
  }

  function overviewHTML() {
    const pins = (state.settings.pins || []).map(find).filter(Boolean);
    return `<section class="panel ls-pins"><h2>${t('Избранное')} <small>${pins.length} / ${MAX_PINS}</small>${info(t('Эти обложки видны на твоей карточке в «Людях», если архив открыт всем. Отметь звёздочкой в карточке записи.'))}</h2>
        <div class="pins">${Array.from({ length: MAX_PINS }, (_, i) => pins[i]).map((x) => (x ? `<div class="pin"><button type="button" class="pin-go" data-go="${esc(x.ref)}" aria-label="${esc(showTitle(x.e.values))}">${posterHTML(x.e.values, { ring: false })}</button><button type="button" class="icon-btn" data-ls="unpin" data-ref="${esc(x.ref)}" aria-label="${esc(t('Убрать из избранного'))}">${icon('x')}</button></div>` : `<i class="slot">${icon('star')}</i>`)).join('')}</div></section>
      <section class="me-sec"><h2>${t('Мои списки')}</h2>
        <ul class="people ls-grid">${lists().map((l) => { const rows = shown(l); return `<li class="person"><button type="button" class="person-in" data-ls="open" data-id="${esc(l.id)}">${trio(rows)}<span class="person-t"><b>${esc(l.name)}</b><small>${esc(t('Записей: {n}', { n: rows.length }))}</small></span></button></li>`; }).join('')}
          <li class="ls-tile">${icon('plus')}<b>${t('Новый список')}</b>${newForm(t('Например, «Топ-10»'))}</li></ul></section>`;
  }

  function foundHTML(l) {
    if (!ui.q.trim()) return '';
    const all = visibleCats().flatMap((c) => (state.entries[c.id] || []).map((e) => ({ c, e, values: e.values, ref: refOf(c.id, e.id) }))).filter((x) => !l.items.includes(x.ref) && find(x.ref));
    const res = searchEntries(all, ui.q).list.slice(0, 6);
    return res.map((x) => `<button type="button" class="me-row" data-ls="add" data-ref="${esc(x.ref)}">${mini(x.e)}<span class="me-row-t"><b>${esc(showTitle(x.values))}</b><small>${esc(cTitle(x.c))}</small></span>${icon('plus')}</button>`).join('') || `<p class="muted">${t('Ничего не нашлось')}</p>`;
  }

  function listHTML(l) {
    const rows = shown(l);
    return `<div class="ls-head"><button type="button" class="icon-btn" data-ls="back" aria-label="${esc(t('Все списки'))}">${icon('left')}</button>
        ${ui.rename ? `<form class="ls-new" data-ls-form="rename"><input type="text" maxlength="60" value="${esc(l.name)}" aria-label="${esc(t('Название списка'))}" autocomplete="off"><button type="submit" class="sm primary">${t('Сохранить')}</button></form>`
          : `<h2>${esc(l.name)}</h2><button type="button" class="icon-btn" data-ls="rename" aria-label="${esc(t('Переименовать'))}" title="${esc(t('Переименовать'))}">${icon('edit')}</button>`}
        <span class="spacer"></span>
        <button type="button" class="sm" data-ls="ranked" aria-pressed="${l.ranked}">${t('Места 1, 2, 3')}</button>
        <button type="button" class="icon-btn" data-ls="delete" aria-label="${esc(t('Удалить список'))}" title="${esc(t('Удалить список'))}">${icon('trash')}</button></div>
      <div class="ls-add"><input type="search" id="lsQ" value="${esc(ui.q)}" placeholder="${esc(t('Добавить из архива'))}" aria-label="${esc(t('Добавить из архива'))}" autocomplete="off"><div id="lsFound">${foundHTML(l)}</div></div>
      <ol class="ls-rows">${rows.map((x, i) => `<li data-ref="${esc(x.ref)}">${l.ranked ? `<span class="ls-n">${i + 1}</span>` : ''}
        <button type="button" class="me-row" data-go="${esc(x.ref)}">${mini(x.e)}<span class="me-row-t"><b>${esc(showTitle(x.e.values))}</b><small>${esc([cTitle(x.c), creatorOf(x.e.values), x.e.values.year].filter(Boolean).join(' · '))}</small></span>${Number(x.e.values.overall) ? `<em>${esc(dispScore(x.e.values.overall))}</em>` : ''}</button>
        <span class="ls-acts"><button type="button" class="icon-btn" data-ls="up"${i ? '' : ' disabled'} aria-label="${esc(t('Выше'))}">${icon('up')}</button><button type="button" class="icon-btn down" data-ls="down"${i < rows.length - 1 ? '' : ' disabled'} aria-label="${esc(t('Ниже'))}">${icon('up')}</button><button type="button" class="icon-btn" data-ls="remove" aria-label="${esc(t('Убрать из списка'))}">${icon('x')}</button></span></li>`).join('')}</ol>
      ${rows.length ? '' : `<p class="muted">${t('Пока пусто')}</p>`}`;
  }

  const current = () => lists().find((l) => l.id === state.listId);
  function render() {
    if (state.page !== 'lists') return;
    const el = $('meBody');
    if (!state.lists || !visibleCats().every((c) => state.entries[c.id])) { el.innerHTML = `<p class="muted">${t('Загрузка…')}</p>`; return; }
    // Live updates must not throw away what is being typed or where the focus was.
    const a = document.activeElement, inEl = el.contains(a);
    const key = inEl && (a.id === 'lsQ' ? '#lsQ' : a.closest('[data-ls-form]') && a.matches('input') ? '.ls-new input' : a.dataset.ls && a.closest('li[data-ref]') ? `li[data-ref="${a.closest('li').dataset.ref}"] [data-ls=${a.dataset.ls}]` : '');
    const typed = inEl && a.matches('input') ? a.value : null;
    const l = current();
    el.innerHTML = l ? listHTML(l) : overviewHTML();
    applyVars(el);
    const back = key && el.querySelector(key);
    if (back) { if (typed != null) back.value = typed; back.focus(); }
  }

  const uniqueName = (name) => !lists().some((l) => l.name.toLowerCase() === name.toLowerCase());
  /** Returns the id of the new list, or null. */
  function create(raw, items = []) {
    const l = cleanList({ name: raw, items });
    if (!l) return null;
    if (!uniqueName(l.name)) { toast(t('Список с таким названием уже есть')); return null; }
    const id = ctx.fb().newListId();
    run(() => ctx.fb().saveList(id, l, true));
    return id;
  }

  $('meBody').addEventListener('submit', (ev) => {
    const f = ev.target.closest('[data-ls-form]');
    if (!f) return;
    ev.preventDefault();
    const input = f.querySelector('input');
    if (f.dataset.lsForm === 'new') { const id = create(input.value); if (id) { input.value = ''; ctx.open(id); } return; }
    const l = current(), c = cleanList({ ...l, name: input.value });
    if (!c) return;
    if (c.name.toLowerCase() !== l.name.toLowerCase() && !uniqueName(c.name)) { toast(t('Список с таким названием уже есть')); return; }
    ui.rename = false;
    input.blur();
    run(() => ctx.fb().saveList(l.id, c));
    render();
  });
  $('meBody').addEventListener('input', (ev) => {
    if (ev.target.id !== 'lsQ') return;
    ui.q = ev.target.value;
    $('lsFound').innerHTML = foundHTML(current());
    applyVars($('lsFound'));
  });
  $('meBody').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ls]');
    if (!b) return;
    const act = b.dataset.ls, l = current(), ref = b.dataset.ref || b.closest('li[data-ref]')?.dataset.ref;
    if (act === 'open') { ui.q = ''; ui.rename = false; ctx.open(b.dataset.id); return; }
    if (act === 'back') { ctx.open(null); return; }
    if (act === 'unpin') { togglePin(ref); return; }
    if (!l) return;
    const save = (patch) => run(() => ctx.fb().saveList(l.id, { ...cleanList(l), ...patch }));
    if (act === 'rename') { ui.rename = true; render(); $('meBody').querySelector('[data-ls-form=rename] input').select(); }
    if (act === 'ranked') save({ ranked: !l.ranked });
    if (act === 'up' || act === 'down') save({ items: moveItem(l.items, ref, act === 'up' ? -1 : 1, shown(l).map((x) => x.ref)) });
    if (act === 'add') { ui.q = ''; $('lsQ').value = ''; change(l, [ref], true); $('lsFound').innerHTML = ''; $('lsQ').focus(); }
    if (act === 'remove') { save({ items: l.items.filter((r) => r !== ref) }); toast(t('Убрано из списка'), () => save({ items: l.items })); }
    if (act === 'delete') {
      const keep = cleanList(l);
      ctx.open(null);
      run(() => ctx.fb().deleteList(l.id));
      toast(t('Список «{n}» удалён', { n: l.name }), () => run(() => ctx.fb().saveList(l.id, keep, true)));
    }
  });

  function change(l, refs, on) {
    if (on && new Set([...l.items, ...refs]).size > MAX_ITEMS) { toast(t('В списке может быть до {n} записей', { n: MAX_ITEMS })); return false; }
    run(() => ctx.fb().changeList(l.id, refs, on));
    return true;
  }

  // ---------- "add to a list" window ----------
  function renderPicker() {
    if (!$('listDlg').open) return;
    const typed = $('ldBody').querySelector('input[type=text]')?.value || '';
    $('ldBody').innerHTML = `<div class="ld-rows">${lists().map((l) => `<label class="check"><input type="checkbox" data-ld="${esc(l.id)}"${ui.refs.every((r) => l.items.includes(r)) ? ' checked' : ''}> <span>${esc(l.name)}</span><small class="muted">${shown(l).length}</small></label>`).join('')}</div>${newForm()}`;
    $('ldBody').querySelector('input[type=text]').value = typed;
  }
  function pick(refs) {
    ui.refs = cleanRefs(refs);
    if (!ui.refs.length) return;
    $('ldTitle').textContent = ui.refs.length > 1 ? t('В список: {n}', { n: ui.refs.length }) : t('В список');
    openSheet($('listDlg'));
    renderPicker();
  }
  $('listDlg').addEventListener('click', (e) => { if (e.target === $('listDlg') || e.target.closest('#ldClose')) $('listDlg').close(); });
  $('ldBody').addEventListener('change', (e) => {
    const l = lists().find((x) => x.id === e.target.dataset.ld);
    if (l && !change(l, ui.refs, e.target.checked)) e.target.checked = false;
  });
  $('ldBody').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    if (create(input.value, ui.refs)) input.value = '';
  });

  // ---------- favourites ----------
  const isPinned = (ref) => (state.settings.pins || []).includes(ref);
  function togglePin(ref) {
    const was = cleanRefs(state.settings.pins);
    // Favourites whose entry is gone must not take up a place.
    const loaded = visibleCats().every((c) => state.entries[c.id]);
    const alive = loaded ? was.filter((r) => find(r) || state.hidden.includes(parseRef(r).cat)) : was;
    if (!was.includes(ref) && alive.length >= MAX_PINS) { toast(t('В избранном уже {n}. Убери одно, чтобы добавить другое', { n: MAX_PINS })); return; }
    ctx.savePins(was.includes(ref) ? alive.filter((r) => r !== ref) : [...alive, ref]);
    if (was.includes(ref)) toast(t('Убрано из избранного'), () => ctx.savePins(was));
  }

  return { render, renderPicker, pick, togglePin, isPinned };
}
