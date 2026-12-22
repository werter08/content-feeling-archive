/** Opens a window with the focus on the window itself, so no button starts out ringed. */
export function openSheet(d) {
  d.tabIndex = -1;
  d.showModal();
  d.focus({ preventScroll: true });
}
