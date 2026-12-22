// Covers and book cards, the same everywhere: a picture if the story has one (and pictures are on),
// else a drawn cover. If the picture can't be loaded, the drawn one takes its place.

import { h } from './dom.js';
import { state, link, metaEntries } from './app.js';
import * as L from './library.js';
import { toNetwork } from './net.js';
import { keptPicture } from './pictures.js';
import { drawnCover, applyTone } from './art.js';

export function coverImage(src, title, { alt = '', cls = 'cover', eager = false } = {}) {
  if (!src || !state.settings.pictures) return drawnCover(title, cls);
  const img = h('img', { class: cls, src: toNetwork(src), alt, loading: eager ? null : 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  // pictures.js tries the copy on this device first; when that fails too, draw one.
  img.addEventListener('error', () => {
    if (img.src.startsWith('data:')) return img.replaceWith(drawnCover(title, cls));
    setTimeout(() => img.isConnected && !img.src.startsWith('data:') && !(img.complete && img.naturalWidth) && img.replaceWith(drawnCover(title, cls)), 1500);
  });
  return img;
}

// Gives an element the story's own colour.
export const tint = (el, src, title) => applyTone(el, src && state.settings.pictures ? toNetwork(src) : null, title, () => keptPicture(src));

export const novelTitle = (address) => (state.local.meta[address] || {}).title || (L.findFollow(state.lib, address) || {}).title || address;

// A followed (or opened) novel, from what this device remembers about it.
export function rememberedCover(address, options) {
  const m = state.local.meta[address] || {};
  return coverImage(m.cover, novelTitle(address), { alt: m.cover_alt || '', ...options });
}

// How much of a novel the reader has finished, as a whole percentage (null if unknown).
export function novelProgress(f) {
  const chapters = metaEntries(f.novel).filter((e) => e.type !== 'notice' && !e.removed);
  if (!chapters.length) return null;
  return Math.round((chapters.filter((e) => L.isRead(f, e)).length / chapters.length) * 100);
}

// A story in a rail or grid: the cover, then only its title and who wrote it.
// item: { novel, title, authors, cover, sponsored }. rank: its place in a ranked list.
export function bookCard(item, { rank } = {}) {
  const title = item.title || 'Untitled';
  return h(
    'a',
    { class: 'book', href: link('open', { link: item.novel }) },
    rank ? h('span', { class: 'rank', 'aria-label': `Number ${rank}` }, String(rank)) : null,
    // Paid placements are always labelled (8-discovery 8.3).
    h('span', { class: 'book-cover' }, coverImage(item.cover, title), item.sponsored ? h('span', { class: 'tag draft on-cover' }, 'Sponsored') : null),
    h('span', { class: 'book-text' }, h('strong', {}, title), item.authors && item.authors.length ? h('span', { class: 'by' }, item.authors.join(', ')) : null),
  );
}

export const rail = (items, cls = '') => h('div', { class: `rail ${cls}` }, items.map((i, n) => bookCard(i, cls === 'ranked' ? { rank: n + 1 } : {})));

export const sectionHead = (title, more) => h('div', { class: 'section-head' }, h('h2', {}, title), more || null);
