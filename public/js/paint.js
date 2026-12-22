// Fill score bars in one stroke: press on a bar and drag over the others.

/** Points between two pointer positions, close enough that a fast stroke cannot jump over a bar. */
export function between(a, b, gap = 6) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / gap));
  return Array.from({ length: n }, (_, i) => ({ x: a.x + ((b.x - a.x) * (i + 1)) / n, y: a.y + ((b.y - a.y) * (i + 1)) / n }));
}

/**
 * Calls set(button) for every bar button the stroke enters. A plain click stays a click.
 * set() must keep the buttons in the page: a finger stays tied to the element it started on.
 */
export function paintBars(root, selector, set) {
  let from = null, on = false, last = null, block = false;
  const apply = (b) => {
    if (!b || b === last || !root.contains(b)) return;
    last = b;
    set(b);
  };
  const stop = () => { from = last = null; on = false; root.classList.remove('painting'); };
  root.addEventListener('pointerdown', (e) => {
    block = false;
    const b = e.target.closest(selector);
    if (b && e.isPrimary && e.button === 0) from = { x: e.clientX, y: e.clientY, b, id: e.pointerId };
  });
  document.addEventListener('pointermove', (e) => {
    if (!from || e.pointerId !== from.id) return;
    if (!e.buttons) { stop(); return; } // released outside the window
    const at = { x: e.clientX, y: e.clientY };
    if (!on) {
      const dx = Math.abs(at.x - from.x), dy = Math.abs(at.y - from.y);
      // A finger moving up or down scrolls the page; a sideways start fills.
      if (e.pointerType === 'touch' ? dx < 8 || dx < dy : document.elementFromPoint(at.x, at.y)?.closest(selector) === from.b || Math.hypot(dx, dy) < 4) return;
      on = block = true;
      root.classList.add('painting');
      apply(from.b);
    }
    for (const p of between(from, at)) apply(document.elementFromPoint(p.x, p.y)?.closest(selector));
    Object.assign(from, at);
  });
  document.addEventListener('pointerup', stop);
  document.addEventListener('pointercancel', stop);
  // The click that ends a stroke must not switch the last score off again.
  root.addEventListener('click', (e) => { if (block) { block = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
