// Scrolling by itself, at a speed the reader picks in lines a minute (so it feels the same at any
// text size). In page-turn mode it turns a page each time a page's worth of lines is due.
// Touching the screen pauses it; it goes on a moment after the finger lifts (views-reader.js).

export const SPEED = { min: 4, max: 60, step: 2, start: 20 }; // lines a minute

export function normalizeSpeed(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return SPEED.start;
  return Math.min(SPEED.max, Math.max(SPEED.min, Math.round(n / SPEED.step) * SPEED.step));
}
export const fasterSpeed = (v) => normalizeSpeed(normalizeSpeed(v) + SPEED.step);
export const slowerSpeed = (v) => normalizeSpeed(normalizeSpeed(v) - SPEED.step);

// How far to scroll in ms milliseconds (px, may be fractional).
export const pixelsFor = (ms, linesPerMinute, linePx) => (ms / 60000) * linesPerMinute * linePx;
// How long one page lasts (ms).
export const msPerPage = (linesPerMinute, pageLines) => (Math.max(1, pageLines) / linesPerMinute) * 60000;

// The running loop. tick(ms) moves things along and returns false at the end of the chapter.
// onState('running' | 'paused' | 'stopped', why) where why is 'end' when the chapter ran out.
export function createAutoScroll({ tick, onState = () => {}, frame = (f) => requestAnimationFrame(f), cancel = (id) => cancelAnimationFrame(id) }) {
  let state = 'stopped';
  let id = 0;
  let last = null;
  const set = (s, why) => {
    state = s;
    onState(s, why);
  };
  const loop = (t) => {
    const ms = last === null ? 0 : Math.min(t - last, 100); // a long gap (a hidden tab) isn't a jump
    last = t;
    if (ms && !tick(ms)) return set('stopped', 'end');
    id = frame(loop);
  };
  const run = () => {
    if (state === 'running') return;
    last = null;
    id = frame(loop);
    set('running');
  };
  return {
    get state() {
      return state;
    },
    start: run,
    resume: () => state === 'paused' && run(),
    pause() {
      if (state !== 'running') return;
      cancel(id);
      set('paused');
    },
    stop() {
      if (state === 'stopped') return;
      cancel(id);
      set('stopped');
    },
  };
}

// Scroll mode: move the page down smoothly, keeping the part of a pixel that's not due yet.
export function scrollMover({ speed, linePx, scrollBy = (px) => window.scrollBy(0, px), atEnd }) {
  let carry = 0;
  return (ms) => {
    if (atEnd()) return false;
    carry += pixelsFor(ms, speed(), linePx());
    const whole = Math.floor(carry);
    if (whole >= 1) {
      carry -= whole;
      scrollBy(whole);
    }
    return true;
  };
}

// Page-turn mode: turn a page when it's due. turn() returns false on the last page.
export function pageTurner({ speed, pageLines, turn }) {
  let waited = 0;
  return (ms) => {
    waited += ms;
    if (waited < msPerPage(speed(), pageLines())) return true;
    waited = 0;
    return turn();
  };
}
