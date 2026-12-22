// Swipes. In scroll mode a sideways swipe on the chapter goes to the next or previous chapter; in
// page-turn mode pager.js uses the same rule for pages. Vertical scrolling, selecting text, sideways
// scrolling boxes, zoomed-in pages and the screen edges (the browser's own "back" swipe) are left alone.

// Which way a finished touch went: 'next', 'prev' or null (not a swipe).
// dx, dy: how far the finger moved (px); ms: how long it took. Right-to-left novels go the other way.
export function swipeWay({ dx, dy, ms }, { rtl = false, min = 80, ratio = 2.5, within = 700 } = {}) {
  if (!(ms <= within) || Math.abs(dx) < min || Math.abs(dx) < ratio * Math.abs(dy)) return null;
  return dx < 0 !== rtl ? 'next' : 'prev';
}

// Does something between the touched element and `stop` scroll sideways (a wide table, a code block)?
function scrollsSideways(target, stop) {
  for (let n = target; n && n !== stop && n.nodeType === 1; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return true;
  }
  return false;
}

// Watch an element for chapter swipes. Returns a function that stops watching.
export function watchSwipes(el, { onSwipe, rtl = false, edge = 24 } = {}) {
  let start = null;
  const zoomed = () => window.visualViewport && window.visualViewport.scale > 1.01;
  const begin = (ev) => {
    start = null;
    if (ev.touches.length !== 1 || zoomed()) return;
    const t = ev.touches[0];
    if (t.clientX < edge || t.clientX > window.innerWidth - edge) return;
    if (ev.target.closest('a, button, input, select, textarea, audio, video, summary, [data-ui]') || scrollsSideways(ev.target, el)) return;
    start = { x: t.clientX, y: t.clientY, at: Date.now() };
  };
  const end = (ev) => {
    if (!start || ev.touches.length) return (start = null);
    const t = ev.changedTouches[0];
    const way = swipeWay({ dx: t.clientX - start.x, dy: t.clientY - start.y, ms: Date.now() - start.at }, { rtl });
    start = null;
    const sel = getSelection();
    if (way && !(sel && !sel.isCollapsed)) onSwipe(way);
  };
  const cancel = () => (start = null);
  el.addEventListener('touchstart', begin, { passive: true });
  el.addEventListener('touchend', end, { passive: true });
  el.addEventListener('touchcancel', cancel, { passive: true });
  return () => {
    el.removeEventListener('touchstart', begin);
    el.removeEventListener('touchend', end);
    el.removeEventListener('touchcancel', cancel);
  };
}
