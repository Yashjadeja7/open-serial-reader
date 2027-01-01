// Turning pages instead of scrolling. The chapter flows into columns exactly one screen wide (CSS
// multi-column), inside a box that hides everything but one column; turning a page slides that box
// sideways by one column. Right-to-left novels turn the other way.
//
// (Comics with pages have a pager of their own: comic-pager.js.)
//
// Taps: left part of the screen = back, right part = forward, middle = show or hide the bars.
// Swipes (gestures.js) and the mouse wheel turn pages too. Keys are handled by the reading view
// (reader-keys.js).

import { swipeWay } from './gestures.js';

const TAP_EDGE = 0.3; // the outer 30% on each side turns pages

export function createPager(flow, { dir = 'ltr', onChange = () => {}, onEdge = () => {}, onMiddleTap = () => {}, shouldIgnoreTap = () => false } = {}) {
  const rtl = dir === 'rtl';
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let page = 0;
  let pages = 1;
  let step = 1;
  let gap = 0;
  let turning = false; // our own animation is running: a pause in it isn't somebody else's scrolling

  function layout() {
    flow.style.width = '';
    const width = Math.floor(flow.getBoundingClientRect().width);
    const height = Math.floor(flow.getBoundingClientRect().height);
    gap = Math.max(24, Math.round(width * 0.08));
    flow.style.width = `${width}px`;
    flow.style.columnWidth = `${width}px`;
    flow.style.columnGap = `${gap}px`;
    flow.style.setProperty('--page-h', `${height}px`);
    step = width + gap;
    pages = Math.max(1, Math.round((flow.scrollWidth + gap) / step));
    page = Math.min(page, pages - 1);
    place(false);
  }

  function place(animate) {
    const left = (rtl ? -1 : 1) * page * step;
    turning = animate && !reduce();
    flow.scrollTo({ left, behavior: animate && !reduce() ? 'smooth' : 'instant' });
    onChange(page, pages);
  }

  function goTo(n, animate = true) {
    const target = Math.max(0, Math.min(pages - 1, n));
    if (target === page && Math.abs(Math.abs(flow.scrollLeft) - page * step) < 2) return false;
    page = target;
    place(animate);
    return true;
  }

  const next = () => (page >= pages - 1 ? (onEdge('next'), false) : goTo(page + 1));
  const prev = () => (page <= 0 ? (onEdge('prev'), false) : goTo(page - 1));

  // Which page a box on screen (one fragment of an element) is on.
  function pageOfRect(rect) {
    const box = flow.getBoundingClientRect();
    const offset = rtl ? box.right - rect.right + Math.abs(flow.scrollLeft) : rect.left - box.left + flow.scrollLeft;
    return Math.max(0, Math.min(pages - 1, Math.floor((offset + 1) / step)));
  }

  // Show an element (and, for one split across pages, the part `within` 0–1 of the way through it).
  function reveal(el, within = 0) {
    const rects = [...el.getClientRects()].filter((r) => r.width || r.height);
    if (!rects.length) return false;
    const total = rects.reduce((n, r) => n + r.height, 0);
    let pick = rects[0];
    let seen = 0;
    for (const r of rects) {
      pick = r;
      if (seen + r.height >= within * total) break;
      seen += r.height;
    }
    goTo(pageOfRect(pick), false);
    return true;
  }

  // The first block that shows on this page, and how far into it the page starts (0–1).
  function topBlock(blocks) {
    for (const el of blocks) {
      const rects = [...el.getClientRects()].filter((r) => r.width || r.height);
      const total = rects.reduce((n, r) => n + r.height, 0);
      let before = 0;
      for (const r of rects) {
        if (pageOfRect(r) === page) return { el, within: total ? before / total : 0 };
        if (pageOfRect(r) > page) break;
        before += r.height;
      }
    }
    return null;
  }

  // Something else scrolled the box (the browser's find, focus moving to a link): settle on a whole page.
  let settle = null;
  const onScroll = () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      const at = Math.abs(flow.scrollLeft) / step;
      if (Math.abs(at - Math.round(at)) < 0.01 && Math.round(at) === page) return void (turning = false);
      if (turning) return place(false); // it got stuck on the way: be there now
      const focus = document.activeElement && flow.contains(document.activeElement) ? document.activeElement : null;
      const r = focus && focus.getClientRects()[0];
      page = r ? pageOfRect(r) : Math.round(at);
      place(false);
    }, 120);
  };

  // Taps and swipes.
  let touch = null;
  let swiped = false; // a swipe also ends with a click: don't turn twice
  const onTouchStart = (ev) => {
    const t = ev.changedTouches[0];
    touch = { x: t.clientX, y: t.clientY, at: Date.now() };
  };
  const onTouchEnd = (ev) => {
    if (!touch) return;
    const t = ev.changedTouches[0];
    const way = swipeWay({ dx: t.clientX - touch.x, dy: t.clientY - touch.y, ms: Date.now() - touch.at }, { rtl, min: 50, ratio: 2 });
    touch = null;
    const sel = getSelection();
    if (!way || (sel && !sel.isCollapsed)) return;
    swiped = true;
    setTimeout(() => (swiped = false), 400);
    if (way === 'next') next();
    else prev();
  };
  const onClick = (ev) => {
    if (swiped || ev.defaultPrevented || ev.target.closest('a, button, input, select, textarea, summary, audio, video, label, [data-ui]')) return;
    const box = flow.getBoundingClientRect();
    const share = (ev.clientX - box.left) / box.width;
    setTimeout(() => {
      const sel = getSelection();
      if ((sel && !sel.isCollapsed) || shouldIgnoreTap()) return;
      if (share < TAP_EDGE) (rtl ? next : prev)();
      else if (share > 1 - TAP_EDGE) (rtl ? prev : next)();
      else onMiddleTap();
    }, 0);
  };
  let wheelUntil = 0;
  const onWheel = (ev) => {
    if (Math.abs(ev.deltaY) < Math.abs(ev.deltaX) * 0.5 && Math.abs(ev.deltaX) < 10) return;
    ev.preventDefault();
    if (Date.now() < wheelUntil) return;
    wheelUntil = Date.now() + 450;
    const d = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : rtl ? -ev.deltaX : ev.deltaX;
    if (d > 0) next();
    else if (d < 0) prev();
  };

  let resizeTimer = null;
  let keepBlock = null;
  const observer = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const keep = keepBlock ? keepBlock() : null;
      layout();
      if (keep) reveal(keep.el, keep.within);
    }, 100);
  });

  flow.classList.add('paged');
  flow.addEventListener('scroll', onScroll, { passive: true });
  flow.addEventListener('touchstart', onTouchStart, { passive: true });
  flow.addEventListener('touchend', onTouchEnd, { passive: true });
  flow.addEventListener('click', onClick);
  flow.addEventListener('wheel', onWheel, { passive: false });
  layout();
  observer.observe(flow);

  return {
    next,
    prev,
    goTo,
    reveal,
    topBlock,
    layout,
    first: () => goTo(0, false),
    last: () => goTo(pages - 1, false),
    get page() {
      return page;
    },
    get pages() {
      return pages;
    },
    fraction: () => (pages <= 1 ? 1 : page / (pages - 1)),
    toFraction: (f) => goTo(Math.round(f * (pages - 1)), false),
    // keep(): the block to stay on when the screen size changes.
    keepOnResize(keep) {
      keepBlock = keep;
    },
    destroy() {
      observer.disconnect();
      clearTimeout(settle);
      clearTimeout(resizeTimer);
      flow.removeEventListener('scroll', onScroll);
      flow.removeEventListener('touchstart', onTouchStart);
      flow.removeEventListener('touchend', onTouchEnd);
      flow.removeEventListener('click', onClick);
      flow.removeEventListener('wheel', onWheel);
      flow.classList.remove('paged');
      for (const p of ['width', 'column-width', 'column-gap', '--page-h']) flow.style.removeProperty(p);
    },
  };
}
