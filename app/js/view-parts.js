// Small parts that several screens share: waiting, problems, "for adults only", sharing a link, and a novel
// that moved. They're apart from the screens so that opening a chapter doesn't load the whole Library's code.

import { h, clear, toast } from './dom.js';
import { state, link, message, updateSettings, saveLocalState, moveNovel } from './app.js';
import * as L from './library.js';
import { novelTitle } from './covers.js';
import { icon } from './icons.js';

// Loading skeletons: grey shapes where the content will be, instead of a plain "Loading…".
export function loadingView(root, kind = 'novel') {
  const lines = (n) => Array.from({ length: n }, (_, i) => h('div', { class: `sk sk-line${i % 3 === 2 ? ' short' : ''}` }));
  const shape =
    kind === 'reading'
      ? h('div', { class: 'skeleton reading' }, h('div', { class: 'sk sk-line short' }), h('div', { class: 'sk sk-title' }), ...lines(12))
      : h('div', { class: 'skeleton' }, h('div', { class: 'sk-row' }, h('div', { class: 'sk sk-cover' }), h('div', {}, h('div', { class: 'sk sk-title' }), ...lines(4))), ...lines(6));
  clear(root, h('div', { 'aria-busy': 'true', 'aria-live': 'polite' }, h('span', { class: 'visually-hidden' }, 'Loading'), shape));
}

export function problemView(root, code, extra) {
  const retry = ['fetch-failed', 'network', 'not-found', 'archive-missing', 'seal-broken'].includes(code);
  clear(
    root,
    h(
      'div',
      { class: 'empty' },
      icon('info'),
      h('p', { class: 'problem', role: 'alert' }, message(code)),
      extra || null,
      h('p', { class: 'button-row centred' }, retry ? h('button', { type: 'button', class: 'primary', onclick: () => window.dispatchEvent(new HashChangeEvent('hashchange')) }, 'Try again') : null, h('a', { class: 'button', href: link('library') }, 'Back to your Library')),
    ),
  );
}

// Adult novels (and unknown ratings) stay hidden unless the reader opted in (core 6.2).
export function adultGate(root, onShow) {
  clear(
    root,
    h(
      'div',
      { class: 'empty' },
      icon('lock'),
      h('h1', {}, 'For adults only'),
      h('p', {}, "This story is marked 18+, or has a rating this app doesn't know."),
      h('button', { type: 'button', class: 'primary', onclick: () => { updateSettings({ showAdult: true }); onShow(); } }, 'Show stories for adults'),
      ' ',
      h('a', { class: 'button', href: link('home') }, 'Go back'),
    ),
  );
}

export function share(address, title) {
  // A share link is always the public page plus #entry=…: never a personal link (readers 10.1.2).
  if (navigator.share) navigator.share({ title, url: address }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(address).then(() => toast('Link copied'), () => prompt('Copy this link', address));
  else prompt('Copy this link', address);
}

export const REMOVED_WORDS = 'The author took this out of the story. You keep it because you bought it.';

// ---------- a novel that moved to another address (core 13.2) ----------

export function handleMove(address, moved) {
  if (moved.confirmed) {
    // Confirmed by the author profile: switch the follow, keep progress (core 13.2.1, 13.2.4).
    if (L.findFollow(state.lib, address)) moveNovel(address, moved.to);
    delete state.local.moves[address];
  } else {
    state.local.moves[address] = moved; // ask the reader
  }
  saveLocalState();
}

export function moveBanner(address, redraw) {
  const m = state.local.moves[address];
  if (!m) return null;
  const to = new URL(m.to);
  const host = to.hostname === new URL(address).hostname ? to.hostname + to.pathname.replace(/\/[^/]*$/, '/') : to.hostname;
  return h(
    'div',
    { class: 'banner', role: 'alert' },
    h('p', {}, `"${m.title || novelTitle(address)}" says it moved to ${host}. Follow it there?`),
    h('p', { class: 'muted small' }, "We couldn't confirm this move with the author's profile, so we're asking you first."),
    h('button', { type: 'button', class: 'primary', onclick: () => { moveNovel(address, m.to); delete state.local.moves[address]; saveLocalState(); state.novels.delete(address); redraw(); } }, 'Yes, follow it there'),
    ' ',
    h('button', { type: 'button', onclick: () => { delete state.local.moves[address]; state.local.moveDeclined = { ...(state.local.moveDeclined || {}), [address]: m.to }; saveLocalState(); redraw(); } }, 'No, keep the old address'),
  );
}
