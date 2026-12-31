// A comic with pages (spec drafts D10). Every picture is a page; where the screen is wider than tall, two
// go side by side, as sheetsOf in lib/pictures.js says. Each such view is a sheet as big as the reading
// area, and the sheets lie next to each other in a box that shows only one. They turn the way the comic
// says (page_direction), while the text stays as it is.
//
// Taps: the outer parts of the screen turn pages, the middle shows or hides the bars. Twice in the middle:
// zoom in there, and out again. Two fingers zoom too; a zoomed page moves with one finger.
//
// It has the same functions as pager.js, so the reading view (views-reader.js) can use either.

import { h } from './dom.js';
import { sheetsOf } from './lib/pictures.js';

const TAP_EDGE = 0.3; // the outer 30% on each side turns pages
const TWICE = 280; // ms between two taps that count as one double tap
const MAX_ZOOM = 5;
const CONTROLS = 'a, button, input, select, textarea, summary, audio, video, label';

// The sheets for one page at a time: every picture alone, and paragraphs that follow each other together.
export const singles = (items) => sheetsOf(items.map((i) => i && { ...i, page: 'center' }));

// The zoom that keeps the point (x, y) of the box where it is, and the picture over the whole box.
export function zoomAt(view, scale, x, y, box) {
  const s = Math.min(MAX_ZOOM, Math.max(1, scale));
  const k = s / view.scale;
  return keepInside({ scale: s, x: x - (x - view.x) * k, y: y - (y - view.y) * k }, box);
}
export function keepInside(view, box) {
  const hold = (v, size) => Math.min(0, Math.max(size - size * view.scale, v));
  return { scale: view.scale, x: hold(view.x, box.width), y: hold(view.y, box.height) };
}

// The sizes of the pictures on one sheet: the same height, side by side, as big as the box allows.
export function fit(shapes, box) {
  const wide = shapes.reduce((n, s) => n + s.width / s.height, 0);
  const height = Math.min(box.height, box.width / wide);
  return shapes.map((s) => ({ width: (s.width / s.height) * height, height }));
}

// flow: the box, holding what comes before the chapter's text, the text itself, and what comes after.
// front: is what comes before worth a sheet of its own? (If not, it's kept for screen readers.)
// shapeOf(el): { width, height, page } for a picture, null for text.
export function createComicPager(flow, { text, end, front = false, direction = 'ltr', textDirection = 'ltr', shapeOf, twoPages = () => true, onChange = () => {}, onEdge = () => {}, onMiddleTap = () => {}, shouldIgnoreTap = () => false }) {
  const rtl = direction === 'rtl';
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const all = [...flow.childNodes];
  const before = all.slice(0, all.indexOf(text));
  const after = all.slice(all.indexOf(text) + 1);
  const blocks = () => [...text.querySelectorAll('[data-paragraph], hr')];
  const sheet = (cls, ...inside) => h('div', { class: `spread ${cls}`, dir: textDirection }, inside);
  const intro = h('div', { class: front ? 'spread-body' : 'visually-hidden' }, before);
  const first = front ? sheet('spread-words', intro) : null;
  const last = sheet('spread-words', h('div', { class: 'spread-body' }, after));

  let sheets = [];
  let shownAs = ''; // which blocks are together, to see whether anything changed
  let labels = [];
  let page = 0;
  let view = { scale: 1, x: 0, y: 0 };
  const content = () => sheets.slice(first ? 1 : 0, -1);
  const boxOf = () => ({ width: flow.clientWidth, height: flow.clientHeight });

  // Put the blocks on their sheets. Pictures only move, so nothing loads again.
  function build() {
    const list = blocks();
    const shown = list.filter((el) => el.tagName !== 'HR');
    const items = shown.map(shapeOf);
    const box = boxOf();
    const groups = twoPages() && box.width > box.height ? sheetsOf(items, direction) : singles(items);
    const as = JSON.stringify(groups);
    if (as !== shownAs || shown.some((el) => !el.closest('.spread'))) {
      shownAs = as;
      const pictures = items.filter(Boolean).length;
      let n = 0;
      labels = [];
      const made = groups.map((g) => {
        const words = items[g[0]] === null;
        labels.push(words ? '' : `${g.length > 1 ? `${n + 1}–${n + 2}` : n + 1} of ${pictures}`);
        if (!words) n += g.length;
        const els = g.map((i) => shown[i]);
        // A scene break counts only between two paragraphs on the same sheet.
        if (words) for (const hr of list.filter((el) => el.tagName === 'HR')) if (els.includes(prevText(list, hr)) && els.includes(nextText(list, hr))) els.splice(els.indexOf(nextText(list, hr)), 0, hr);
        return words ? sheet('spread-words', h('div', { class: 'spread-body' }, els)) : sheet('spread-pictures', h('div', { class: 'leaves' }, els));
      });
      const off = list.filter((el) => el.tagName === 'HR' && !made.some((s) => s.contains(el)));
      text.replaceChildren(...made, h('div', { hidden: true }, off));
      if (!first && made.length) made[0].prepend(intro);
      if (made.length) made[made.length - 1].append(end);
      flow.replaceChildren(...[first, text, last].filter(Boolean));
      sheets = [first, ...made, last].filter(Boolean);
    }
    for (const s of sheets) {
      const leaves = [...s.querySelectorAll('.leaves > [data-paragraph]')];
      if (!leaves.length) continue;
      const shapes = leaves.map((el) => { const p = shapeOf(el); return p && p.width && p.height ? p : { width: 2, height: 3 }; });
      fit(shapes, box).forEach((size, i) => Object.assign(leaves[i].style, { width: `${size.width}px`, height: `${size.height}px`, aspectRatio: 'auto' }));
    }
  }
  const beside = (way) => (list, hr) => { for (let i = list.indexOf(hr) + way; list[i]; i += way) if (list[i].tagName !== 'HR') return list[i]; return null; };
  const prevText = beside(-1);
  const nextText = beside(1);

  function layout() {
    const keep = sheets.length ? spot() : null;
    build();
    if (keep) page = Math.max(0, keep.edge === 'front' ? 0 : keep.edge === 'back' ? sheets.length - 1 : sheets.findIndex((s) => s.contains(keep.el)));
    page = Math.min(page, sheets.length - 1);
    view = keepInside(view, boxOf());
    draw();
    place(false);
  }
  const spot = () => (first && page === 0 ? { edge: 'front' } : page === sheets.length - 1 ? { edge: 'back' } : { el: sheets[page].querySelector('[data-paragraph]') });

  let turning = false; // our own animation is running: a pause in it isn't somebody else's scrolling
  const left = (n) => (rtl ? -1 : 1) * n * flow.clientWidth;
  function place(animate) {
    turning = animate && !reduce();
    flow.scrollTo({ left: left(page), behavior: animate && !reduce() ? 'smooth' : 'instant' });
    const at = page - (first ? 1 : 0);
    onChange(page, sheets.length, labels[at] || '');
  }
  function goTo(n, animate = true) {
    const target = Math.max(0, Math.min(sheets.length - 1, n));
    if (target === page && Math.abs(flow.scrollLeft - left(page)) < 2) return false;
    if (target !== page) unzoom();
    page = target;
    sheets[page].scrollTop = 0;
    place(animate);
    return true;
  }
  const next = () => (page >= sheets.length - 1 ? (onEdge('next'), false) : goTo(page + 1));
  const prev = () => (page <= 0 ? (onEdge('prev'), false) : goTo(page - 1));

  function reveal(el, within = 0) {
    const n = sheets.findIndex((s) => s.contains(el));
    if (n < 0) return false;
    goTo(n, false);
    const s = sheets[n];
    if (s.scrollHeight > s.clientHeight + 1) {
      const r = el.getBoundingClientRect();
      const at = r.top + within * r.height - s.getBoundingClientRect().top;
      if (at < 0 || at > s.clientHeight * 0.8) s.scrollTop += at - s.clientHeight * 0.2;
    }
    return true;
  }
  // The first of these blocks on this sheet that the reader can still see.
  function topBlock(list) {
    const els = [...list];
    const top = flow.getBoundingClientRect().top;
    const el = els.find((e) => sheets[page].contains(e) && !intro.contains(e) && e.getBoundingClientRect().bottom > top + 1);
    if (el) return { el, within: 0 };
    return els.length ? { el: page === sheets.length - 1 ? els[els.length - 1] : els[0], within: 0 } : null;
  }

  // ---------- zoom ----------
  const leaves = () => sheets[page] && sheets[page].querySelector('.leaves');
  function draw() {
    const el = leaves();
    if (el) el.style.transform = view.scale > 1 ? `translate(${view.x}px, ${view.y}px) scale(${view.scale})` : '';
    flow.classList.toggle('zoomed', view.scale > 1);
  }
  function setView(v) {
    if (!leaves()) return;
    view = v.scale < 1.02 ? { scale: 1, x: 0, y: 0 } : v;
    draw();
  }
  function unzoom() {
    view = { scale: 1, x: 0, y: 0 };
    draw();
  }
  const inBox = (ev) => { const b = flow.getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top }; };
  const zoomBy = (factor, at = { x: flow.clientWidth / 2, y: flow.clientHeight / 2 }) => setView(zoomAt(view, view.scale * factor, at.x, at.y, boxOf()));

  // ---------- fingers and the mouse ----------
  const down = new Map(); // pointers on the screen
  let move = null; // what one finger is doing: { way: null | 'turn' | 'pan' | 'no', … }
  let pinch = null;
  let tapped = null; // the first of what may be two taps

  function startPinch() {
    const [a, b] = [...down.values()];
    pinch = { far: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, view };
    if (move && move.way === 'turn') place(true);
    move = null;
  }
  const onDown = (ev) => {
    if (ev.target.closest(CONTROLS) || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    down.set(ev.pointerId, inBox(ev));
    if (down.size === 2 && leaves()) return startPinch();
    if (down.size > 1) return;
    const p = inBox(ev);
    move = { id: ev.pointerId, x: p.x, y: p.y, at: Date.now(), from: flow.scrollLeft, view, way: null, mouse: ev.pointerType === 'mouse' };
  };
  const onMove = (ev) => {
    if (!down.has(ev.pointerId)) return;
    const p = inBox(ev);
    down.set(ev.pointerId, p);
    if (pinch && down.size >= 2) {
      const [a, b] = [...down.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = zoomAt(pinch.view, (pinch.view.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.far, pinch.x, pinch.y, boxOf());
      return setView(keepInside({ ...z, x: z.x + mid.x - pinch.x, y: z.y + mid.y - pinch.y }, boxOf()));
    }
    if (!move || move.id !== ev.pointerId) return;
    const dx = p.x - move.x;
    const dy = p.y - move.y;
    if (!move.way) {
      if (Math.hypot(dx, dy) < 8) return;
      if (view.scale > 1) move.way = 'pan';
      else move.way = !move.mouse && Math.abs(dx) > Math.abs(dy) ? 'turn' : 'no';
      if (move.way !== 'no') flow.setPointerCapture(ev.pointerId);
    }
    if (move.way === 'pan') setView(keepInside({ scale: view.scale, x: move.view.x + dx, y: move.view.y + dy }, boxOf()));
    if (move.way === 'turn') flow.scrollLeft = move.from - dx;
  };
  const onUp = (ev) => {
    if (!down.delete(ev.pointerId)) return;
    if (pinch) {
      if (down.size < 2) pinch = null;
      return; // the other finger lifts without a tap
    }
    if (!move || move.id !== ev.pointerId) return;
    const m = move;
    move = null;
    const p = inBox(ev);
    const ms = Date.now() - m.at;
    if (ev.type === 'pointercancel') return m.way === 'turn' ? place(true) : undefined;
    if (m.way === 'turn') {
      const dx = p.x - m.x;
      const far = Math.abs(dx) > flow.clientWidth * 0.25 || (Math.abs(dx) > 30 && Math.abs(dx) / ms > 0.35);
      if (!far) return place(true);
      const turned = dx < 0 !== rtl ? next() : prev();
      if (!turned) place(true); // the first or last page: back where it was
      return;
    }
    const sel = getSelection();
    if (m.way || ms > 500 || (sel && !sel.isCollapsed) || shouldIgnoreTap()) return;
    tap(p);
  };
  function tap(p) {
    if (tapped && Date.now() - tapped.at < TWICE && Math.hypot(p.x - tapped.x, p.y - tapped.y) < 40) {
      clearTimeout(tapped.timer);
      tapped = null;
      return view.scale > 1 ? unzoom() : setView(zoomAt(view, 2.5, p.x, p.y, boxOf()));
    }
    const share = p.x / flow.clientWidth;
    if (view.scale === 1 && share < TAP_EDGE) return (rtl ? next : prev)();
    if (view.scale === 1 && share > 1 - TAP_EDGE) return (rtl ? prev : next)();
    const once = { ...p, at: Date.now() };
    once.timer = setTimeout(() => {
      tapped = null;
      onMiddleTap();
    }, leaves() ? TWICE : 0);
    tapped = once;
  }

  let wheelUntil = 0;
  const onWheel = (ev) => {
    const at = inBox(ev);
    if (ev.ctrlKey && leaves()) {
      ev.preventDefault();
      return zoomBy(Math.exp(-ev.deltaY / 150), at);
    }
    if (view.scale > 1) {
      ev.preventDefault();
      return setView(keepInside({ scale: view.scale, x: view.x - ev.deltaX, y: view.y - ev.deltaY }, boxOf()));
    }
    const s = sheets[page];
    const down1 = ev.deltaY > 0;
    // A long sheet scrolls first, and turns at its end.
    if (Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) && s.scrollHeight > s.clientHeight + 1 && (down1 ? s.scrollTop + s.clientHeight < s.scrollHeight - 1 : s.scrollTop > 0)) return void (wheelUntil = Date.now() + 450);
    ev.preventDefault();
    if (Date.now() < wheelUntil || (Math.abs(ev.deltaY) < 4 && Math.abs(ev.deltaX) < 4)) return;
    wheelUntil = Date.now() + 450;
    const d = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : rtl ? -ev.deltaX : ev.deltaX;
    if (d > 0) next();
    else prev();
  };

  // Something else scrolled the box (the focus moved to a link on another sheet): show that sheet whole.
  let settle = null;
  const onScroll = () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (move || Math.abs(flow.scrollLeft - left(page)) < 2) return void (turning = false);
      if (turning) return place(false); // it got stuck on the way: be there now
      const n = Math.round(Math.abs(flow.scrollLeft) / flow.clientWidth);
      if (n !== page) unzoom();
      page = Math.max(0, Math.min(sheets.length - 1, n));
      place(false);
    }, 160);
  };

  let resizeTimer = null;
  const observer = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 60);
  });

  flow.classList.add('comic-pages');
  flow.dir = direction;
  text.classList.add('in-sheets');
  build();
  place(false);
  observer.observe(flow);
  const LISTEN = [['pointerdown', onDown], ['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp], ['scroll', onScroll, { passive: true }], ['wheel', onWheel, { passive: false }], ['dragstart', (ev) => ev.preventDefault()]];
  for (const [name, fn, opts] of LISTEN) flow.addEventListener(name, fn, opts);

  return {
    next,
    prev,
    goTo,
    reveal,
    topBlock,
    layout,
    zoomBy,
    get zoomed() {
      return view.scale > 1;
    },
    first: () => goTo(0, false),
    last: () => goTo(sheets.length - 2, false), // the last page of the chapter, not what comes after it
    get page() {
      return page;
    },
    get pages() {
      return sheets.length;
    },
    // How far through the chapter's own pages.
    fraction() {
      const n = content().length;
      const at = page - (first ? 1 : 0);
      return n <= 1 || at >= n ? 1 : Math.max(0, at) / (n - 1);
    },
    toFraction: (f) => goTo((first ? 1 : 0) + Math.round(f * (content().length - 1)), false),
    keepOnResize() {}, // layout() stays on the same page by itself
    destroy() {
      observer.disconnect();
      clearTimeout(settle);
      clearTimeout(resizeTimer);
      if (tapped) clearTimeout(tapped.timer);
      for (const [name, fn] of LISTEN) flow.removeEventListener(name, fn);
      flow.classList.remove('comic-pages', 'zoomed');
      flow.removeAttribute('dir');
    },
  };
}
