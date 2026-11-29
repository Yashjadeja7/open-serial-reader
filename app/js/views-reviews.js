// Reviews on screen (community §3): on the novel page (whole-novel reviews and their average) and at the
// end of a chapter (that chapter's reviews). The author's replies show under the review they answer.

import { h, clear } from './dom.js';
import { state } from './app.js';
import { loadProvider, reviewsFor, novelReviews, chapterReviews, average } from './reviews.js';
import { buildBlocks } from './text-view.js';
import { parseInline } from './lib/serial-markdown.js';
import { formatDate } from './money.js';
import { entryLabel } from './novel.js';

let providers = null;
async function knownProviders() {
  if (!providers) {
    const bases = (state.config && Array.isArray(state.config.providers) && state.config.providers) || [];
    providers = (await Promise.all(bases.map((b) => loadProvider(b)))).filter(Boolean);
  }
  return providers;
}

// Review text uses inline styles only (community 3.2.1): no links, headings or pictures.
const inlineText = (text) => buildBlocks(document, String(text).split(/\n\s*\n/).filter((p) => p.trim()).map((p) => ({ type: 'paragraph', children: parseInline(p.replace(/\s*\n\s*/g, ' ')) })));
const starsText = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

function reviewCard(r, replies, chapters, words) {
  const reply = replies.get(r.id);
  const readTo = r.read_up_to && chapters.find((c) => c.id === r.read_up_to);
  const body = h('div', { class: 'review-text' }, inlineText(r.text || ''));
  const content = [r.title ? h('strong', { class: 'review-title' }, r.title) : null, body];
  // Spoilers stay hidden until tapped (community 3.2.6).
  const hidden = r.spoiler ? h('button', { type: 'button', class: 'link-button', onclick: (ev) => ev.currentTarget.replaceWith(...content) }, 'Contains spoilers: tap to show') : null;
  return h(
    'li',
    { class: 'review card' },
    h('div', { class: 'review-head' }, h('span', { class: 'stars', 'aria-label': `${r.rating} out of 5 stars` }, starsText(r.rating)), h('span', { class: 'muted small' }, `${(r.reviewer && r.reviewer.name) || 'A reader'} · ${formatDate(r.published)}${r.edited ? ' · edited' : ''}`)),
    h('p', { class: 'muted small' }, r.verified_reader ? h('span', { class: 'signed' }, '✓ Read it ') : null, readTo ? `Had read to ${entryLabel(readTo, words)}` : null),
    hidden || content,
    reply ? h('div', { class: 'author-reply' }, h('span', { class: 'tag new' }, "Author's reply"), h('div', { class: 'review-text' }, inlineText(reply.text)), h('span', { class: 'muted small' }, formatDate(reply.published))) : null,
  );
}

// opts: { entryId } for one chapter's reviews; otherwise the whole novel's.
export function reviewsSection(novel, novelAddress, chapters, words, { entryId } = {}) {
  const box = h('section', { class: 'reviews', hidden: true });
  (async () => {
    const list = await knownProviders();
    if (!list.length) return;
    const { reviews, replies } = await reviewsFor(list, novel, novelAddress);
    const shown = entryId ? chapterReviews(reviews, entryId) : novelReviews(reviews);
    if (!shown.length) return;
    const avg = entryId ? null : average(reviews);
    clear(
      box,
      h('h2', {}, entryId ? `Reviews of this ${words.one}` : 'Reviews'),
      avg ? h('p', { class: 'review-summary' }, h('span', { class: 'stars big' }, `★ ${avg.stars}`), h('span', { class: 'muted' }, ` from ${avg.count} review${avg.count === 1 ? '' : 's'}`)) : null,
      h('ul', { class: 'review-list' }, shown.map((r) => reviewCard(r, replies, chapters, words))),
    );
    box.hidden = false;
  })();
  return box;
}
