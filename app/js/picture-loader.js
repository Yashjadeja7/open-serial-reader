// A comic's pictures while it is being read (text-view.js leaves an empty place of the right shape for each):
//   - the ones on screen first, then the next few, so they are there before the reader is
//   - from this device if they were saved, else from the author's site
//   - one with a fingerprint is shown only if it matches (permanence 3.1)
//   - one that can't be shown says so in its place, which stays as big as it was

import { h } from './dom.js';
import { toNetwork } from './net.js';
import { keptPictureOf, fetchPicture } from './service.js';
import { keptPicture, pictureUrl } from './pictures.js';
import { pictureElement } from './text-view.js';
import { wordsOf } from './lib/pictures.js';

const AT_ONCE = 4;
// How far ahead: three screens down (or pages on), one back.
const AHEAD = '100% 300% 300% 300%';

const WHY = {
  altered: "This picture isn't the one the author published, so it isn't shown. They may be changing it right now.",
  failed: "This picture couldn't be loaded.",
};

// One picture's address for <img>: { src, ours (give it back afterwards) } or { error }.
async function sourceOf(picture, mark) {
  const kept = await keptPictureOf(picture, mark);
  if (kept) return { src: pictureUrl(kept, picture.address), ours: true };
  if (!picture.hash) return { src: toNetwork(picture.address) };
  const got = await fetchPicture(picture);
  return got.error ? { error: got.error === 'altered' ? 'altered' : 'failed' } : { src: pictureUrl(got.bytes, picture.address), ours: true };
}

const showIn = (img, src) =>
  new Promise((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });

// root: the element that scrolls, or null for the page. mark: the chapter's (service.js textMark).
// onShown(img): the picture is there and has its real shape.
// rtl: pages turn from right to left, so what comes next is on the left.
export function createPictureLoader({ root = null, mark, rtl = false, onShown = () => {} } = {}) {
  const pictureOf = new Map(); // element -> what the list says about it
  const ours = new Set(); // addresses to give back
  const waiting = new Set();
  const failed = new Set(); // notes in place of pictures that may work later
  let busy = 0;
  let stopped = false;

  const near = new IntersectionObserver((items) => {
    for (const { target, isIntersecting } of items) {
      if (isIntersecting) waiting.add(target);
      else waiting.delete(target); // passed by quickly: it can wait
    }
    pump();
  }, { root, rootMargin: AHEAD });

  // The one on screen, or else the next one down.
  function nextUp() {
    let best = null;
    let least = Infinity;
    for (const img of waiting) {
      const r = img.getBoundingClientRect();
      const on = root ? (rtl ? window.innerWidth - r.right : r.left) : 0; // how far on, in pages
      const far = r.bottom < 0 ? 1e6 - r.bottom : on < -1 ? 1e5 - on : Math.max(0, r.top) + Math.max(0, on);
      if (far < least) [best, least] = [img, far];
    }
    return best;
  }

  function pump() {
    while (!stopped && busy < AT_ONCE && waiting.size) {
      const img = nextUp();
      waiting.delete(img);
      near.unobserve(img);
      busy++;
      load(img).finally(() => {
        busy--;
        pump();
      });
    }
  }

  async function load(img) {
    const picture = pictureOf.get(img);
    const from = await sourceOf(picture, mark).catch(() => ({ error: 'failed' }));
    if (from.ours) ours.add(from.src);
    if (stopped) return giveBack();
    let shown = !from.error && (await showIn(img, from.src));
    if (!shown && !from.error && !from.ours) {
      // Without a fingerprint, an older copy on this device is better than nothing.
      const copy = await keptPicture(picture.address);
      shown = Boolean(copy) && (await showIn(img, copy));
    }
    if (stopped) return;
    if (shown) onShown(img);
    else sayWhy(img, picture, from.error || 'failed');
  }

  function sayWhy(img, picture, reason) {
    const words = wordsOf(picture);
    const note = h(
      'div',
      { class: 'picture-note', 'data-ui': 'picture-note', 'data-alt': picture.alt, 'data-say': img.getAttribute('data-say'), 'data-paragraph': img.getAttribute('data-paragraph') },
      h('p', {}, WHY[reason]),
      h('button', { type: 'button', onclick: () => again(note) }, 'Try again'),
      words ? h('p', { class: 'small' }, words) : null,
    );
    note.style.cssText = img.style.cssText; // as big as the picture
    pictureOf.set(note, picture);
    pictureOf.delete(img);
    if (reason === 'failed') failed.add(note);
    img.replaceWith(note);
  }

  function again(note) {
    if (!note.isConnected) return;
    const picture = pictureOf.get(note);
    const img = place(picture, note.getAttribute('data-paragraph'));
    img.style.cssText = note.style.cssText;
    pictureOf.delete(note);
    failed.delete(note);
    note.replaceWith(img);
    add(img, picture);
  }

  function add(img, picture) {
    pictureOf.set(img, picture);
    near.observe(img);
  }

  const online = () => [...failed].forEach(again);
  window.addEventListener('online', online);
  const giveBack = () => {
    for (const src of ours) URL.revokeObjectURL(src);
    ours.clear();
  };

  return {
    add,
    stop() {
      stopped = true;
      near.disconnect();
      waiting.clear();
      window.removeEventListener('online', online);
      giveBack();
    },
  };
}

// The empty place for one picture.
export function place(picture, paragraph) {
  const img = pictureElement(document, picture);
  img.setAttribute('data-paragraph', paragraph);
  keepSpace(img);
  return img;
}

// Its shape is known before it loads.
export function keepSpace(img) {
  const [w, hi] = [img.getAttribute('width'), img.getAttribute('height')];
  if (w && hi) img.style.aspectRatio = `${w} / ${hi}`;
}
