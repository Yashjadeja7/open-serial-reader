// Moving around while reading: keyboard shortcuts (reader-keys.js), swipes (gestures.js),
// scrolling by itself (autoscroll.js) and keeping the screen on (screen.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { keyAction, shortcutList } from '../app/js/reader-keys.js';
import { swipeWay } from '../app/js/gestures.js';
import { SPEED, normalizeSpeed, fasterSpeed, slowerSpeed, pixelsFor, msPerPage, createAutoScroll, scrollMover, pageTurner } from '../app/js/autoscroll.js';
import { shouldKeepOn, keepScreenOn, IDLE_MS } from '../app/js/screen.js';
import { upNext, minutesFor, readElsewhere } from '../app/js/novel.js';

// A stand-in element: tagName, and the CSS selectors it sits inside.
const el = (tagName = 'P', inside = []) => ({ nodeType: 1, tagName, isContentEditable: false, closest: (sel) => (sel.split(',').map((s) => s.trim()).some((s) => inside.includes(s)) ? {} : null) });
const key = (k, extra = {}) => ({ key: k, target: el(), ...extra });

test('arrow keys turn pages or chapters, swapped for right-to-left novels', () => {
  assert.equal(keyAction(key('ArrowRight')), 'forward');
  assert.equal(keyAction(key('ArrowLeft')), 'back');
  assert.equal(keyAction(key('ArrowRight'), { rtl: true }), 'back');
  assert.equal(keyAction(key('ArrowLeft'), { rtl: true }), 'forward');
});

test('space moves a screen, and still presses a focused button', () => {
  assert.equal(keyAction(key(' ')), 'screen-forward');
  assert.equal(keyAction(key(' ', { shiftKey: true })), 'screen-back');
  assert.equal(keyAction(key('PageDown')), 'screen-forward');
  assert.equal(keyAction(key('PageUp')), 'screen-back');
  assert.equal(keyAction(key(' ', { target: el('BUTTON', ['button']) })), null);
  assert.equal(keyAction(key(' ', { target: el('A', ['a']) })), null);
});

test('letters: bookmark, listen, scroll by itself, full screen, chapters, speed, and ? for the list', () => {
  const got = Object.fromEntries(['b', 'L', 'a', 'f', 't', '+', '=', '-', '?'].map((k) => [k, keyAction(key(k))]));
  assert.deepEqual(got, { b: 'bookmark', L: 'listen', a: 'autoscroll', f: 'fullscreen', t: 'contents', '+': 'faster', '=': 'faster', '-': 'slower', '?': 'shortcuts' });
  assert.equal(keyAction(key('x')), null);
  assert.equal(keyAction(key('Enter')), null);
  assert.equal(keyAction(key('Escape')), null, 'Esc is handled by the panels themselves');
});

test('shortcuts stay out of the way: typing, Ctrl/Alt/Cmd, panels, text being composed', () => {
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) assert.equal(keyAction(key('b', { target: el(tag) })), null, tag);
  assert.equal(keyAction(key('b', { target: { ...el('DIV'), isContentEditable: true } })), null);
  for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'isComposing', 'defaultPrevented']) assert.equal(keyAction(key('ArrowRight', { [mod]: true })), null, mod);
  assert.equal(keyAction(key('ArrowRight', { target: el('A', ['.side-panel']) })), null, 'inside the chapter list');
  assert.equal(keyAction(key('b', { target: el('BUTTON', ['.sheet']) })), null, 'inside a sheet');
  assert.equal(keyAction(key('?', { target: el('BUTTON', ['.sheet']) })), 'shortcuts');
  assert.equal(keyAction(key('b', { target: null })), 'bookmark');
  assert.equal(keyAction(null), null);
});

test('the shortcut list uses the novel\'s own words', () => {
  const list = shortcutList({ one: 'episode', Many: 'Episodes' });
  assert.ok(list.some(([, what]) => /next or previous episode/.test(what)));
  assert.ok(list.some(([k, what]) => k.includes('T') && what === 'Episodes'));
  for (const [keys, what] of list) assert.ok(keys.length && what.length);
});

test('a sideways swipe goes to the next or previous chapter; anything else is scrolling', () => {
  assert.equal(swipeWay({ dx: -120, dy: 10, ms: 250 }), 'next');
  assert.equal(swipeWay({ dx: 120, dy: -20, ms: 250 }), 'prev');
  assert.equal(swipeWay({ dx: -120, dy: 10, ms: 250 }, { rtl: true }), 'prev');
  assert.equal(swipeWay({ dx: 120, dy: 0, ms: 250 }, { rtl: true }), 'next');
  assert.equal(swipeWay({ dx: -60, dy: 0, ms: 200 }), null, 'too short');
  assert.equal(swipeWay({ dx: -120, dy: 60, ms: 200 }), null, 'too slanted: scrolling');
  assert.equal(swipeWay({ dx: -200, dy: 0, ms: 1200 }), null, 'too slow: a drag');
  assert.equal(swipeWay({ dx: -60, dy: 10, ms: 200 }, { min: 50, ratio: 2 }), 'next', 'page turns use a lighter touch');
});

test('scrolling by itself: speed in lines a minute, smooth at any text size', () => {
  assert.equal(normalizeSpeed('nonsense'), SPEED.start);
  assert.equal(normalizeSpeed(1), SPEED.min);
  assert.equal(normalizeSpeed(500), SPEED.max);
  assert.equal(normalizeSpeed(21), 22);
  assert.equal(fasterSpeed(20), 22);
  assert.equal(slowerSpeed(SPEED.min), SPEED.min);
  assert.equal(fasterSpeed(SPEED.max), SPEED.max);
  assert.equal(pixelsFor(60000, 20, 30), 600, '20 lines of 30px in a minute');
  assert.equal(msPerPage(20, 25), 75000, 'a 25-line page at 20 lines a minute');

  const moved = [];
  let end = false;
  const tick = scrollMover({ speed: () => 20, linePx: () => 30, scrollBy: (px) => moved.push(px), atEnd: () => end });
  for (let i = 0; i < 60; i++) assert.equal(tick(1000 / 60), true); // one second at 60 frames a second
  assert.equal(moved.reduce((a, b) => a + b, 0), 10, 'whole pixels only, nothing lost');
  end = true;
  assert.equal(tick(16), false, 'stops at the end of the chapter');

  let turns = 0;
  const turn = pageTurner({ speed: () => 30, pageLines: () => 10, turn: () => ++turns < 2 });
  assert.equal(turn(19000), true);
  assert.equal(turns, 0);
  assert.equal(turn(1000), true, 'a 10-line page lasts 20 s at 30 lines a minute');
  assert.equal(turns, 1);
  assert.equal(turn(20000), false, 'no more pages');
});

test('scrolling by itself: start, pause, go on, stop at the end', () => {
  const frames = [];
  const states = [];
  let left = 3;
  const auto = createAutoScroll({ tick: () => --left > 0, onState: (s, why) => states.push(why ? `${s}:${why}` : s), frame: (f) => frames.push(f) && frames.length, cancel: () => frames.splice(0) });
  const step = (t) => frames.shift()(t);
  auto.start();
  assert.equal(auto.state, 'running');
  step(0);
  step(16);
  auto.pause();
  assert.equal(auto.state, 'paused');
  assert.equal(frames.length, 0);
  auto.resume();
  step(1000);
  step(1016);
  step(1032);
  assert.deepEqual(states, ['running', 'paused', 'running', 'stopped:end']);
  auto.resume();
  assert.equal(auto.state, 'stopped', 'only a paused scroll goes on');
});

test('the screen stays on while reading, and may sleep after 10 idle minutes unless busy', async () => {
  assert.equal(shouldKeepOn({ visible: true, busy: false, idleFor: 1000 }), true);
  assert.equal(shouldKeepOn({ visible: true, busy: false, idleFor: IDLE_MS + 1 }), false);
  assert.equal(shouldKeepOn({ visible: true, busy: true, idleFor: IDLE_MS * 5 }), true, 'reading aloud or scrolling');
  assert.equal(shouldKeepOn({ visible: false, busy: true, idleFor: 0 }), false, 'a hidden tab never holds it');

  let t = 0;
  let requests = 0;
  let released = 0;
  const wakeLock = {
    request: async () => {
      requests++;
      const s = new EventTarget();
      s.release = async () => {
        released++;
        s.dispatchEvent(new Event('release'));
      };
      return s;
    },
  };
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const win = new EventTarget();
  const keeper = keepScreenOn({ wakeLock, doc, win, now: () => t, every: 1e9 });
  await keeper.check();
  assert.equal(keeper.held(), true);
  t = IDLE_MS + 1;
  await keeper.check();
  assert.equal(keeper.held(), false, 'idle: let it sleep');
  win.dispatchEvent(new Event('pointerdown'));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(keeper.held(), true, 'a touch brings it back');
  doc.visibilityState = 'hidden';
  await keeper.check();
  assert.equal(keeper.held(), false);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(keeper.held(), true, 'asked again when the tab comes back');
  keeper.stop();
  assert.equal(keeper.held(), false);
  assert.equal(requests, 3);
  assert.equal(released, 3);
});

test('up next: read on (with minutes), unlock first, or all caught up', () => {
  assert.deepEqual(upNext({ id: 'c2', contentAddress: 'https://x.example/c2.md', word_count: 2300 }), { kind: 'read', minutes: 10, words: 2300 });
  assert.deepEqual(upNext({ id: 'c2', contentAddress: 'https://x.example/c2.md' }), { kind: 'read', minutes: null, words: null });
  assert.equal(upNext({ id: 'c3', word_count: 90 }).kind, 'locked');
  assert.equal(upNext({ id: 'c3', word_count: 90 }).minutes, 1, 'never "0 min"');
  assert.deepEqual(upNext(null), { kind: 'caught-up' });
  assert.equal(minutesFor(-5), null);
});

test('Chinese and Japanese: every character counts, and they are read faster', () => {
  assert.equal(minutesFor(4000, 'ja'), 8);
  assert.equal(minutesFor(4000, 'zh-Hant'), 8);
  assert.equal(minutesFor(2300, 'en'), 10);
  assert.equal(minutesFor(2300, 'zha'), 10, 'another language');
  assert.equal(upNext({ id: 'c2', contentAddress: 'https://x.example/c2.md', word_count: 4000 }, 'ja').minutes, 8);
});

test('a chapter whose text is only on the author\'s website says where (monetization 2.3)', () => {
  const page = 'https://tales.example/@rhea/three';
  assert.equal(readElsewhere({ id: 'c3', access: 'locked', page }, {}), page);
  assert.equal(readElsewhere({ id: 'c3', access: 'free', page, contentAddress: 'https://tales.example/three.md' }, {}), null, 'readable here');
  assert.equal(readElsewhere({ id: 'c3', access: 'locked', page, price: [{ amount: 100, currency: 'USD' }] }, {}), null, 'it can be bought in the app');
  for (const bad of [undefined, 7, 'javascript:alert(1)', 'http://tales.example/x', 'three.html', 'https://bank.example@evil.example/']) assert.equal(readElsewhere({ id: 'c3', access: 'locked', page: bad }, {}), null, String(bad));
});
