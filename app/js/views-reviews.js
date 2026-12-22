// Reviews on screen (community §3): on the novel page (whole-novel reviews and their average) and at the
// end of a chapter (that chapter's reviews). The author's replies show under the review they answer.
// A reader signed in to an account (views-account.js) can write, change and delete their own review here;
// it is saved at their account service, the only place the account's key is sent.

import { icon } from './icons.js';
import { h, clear, toast } from './dom.js';
import { state } from './app.js';
import * as L from './library.js';
import { loadProvider, reviewsFor, novelReviews, chapterReviews, average } from './reviews.js';
import { reviewRequest, reviewBody, accountProblem } from './account.js';
import { canReview, loadSession, sessionForRequest, forceRefresh } from './views-account.js';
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
  // The reader's own account service shows its reviews too.
  const s = loadSession();
  const own = s && s.provider.reviews ? { name: s.provider.name, reviews: s.provider.reviews } : null;
  return own && !providers.some((p) => p.reviews === own.reviews) ? [...providers, own] : providers;
}

// Reviews written, changed or deleted during this visit (id -> review, or null once deleted), so the
// screen shows them straight away.
const recent = new Map();
const withRecent = (reviews) => {
  const out = reviews.filter((r) => !recent.has(r.id)).concat([...recent.values()].filter(Boolean));
  return out.sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0));
};
const isMine = (r, s) => Boolean(s && s.user && r.reviewer && r.reviewer.id === s.user.sub && r.id.startsWith(s.provider.reviews.replace(/\/?$/, '/')));

// How far the reader has read: the last chapter finished, or the one they're in.
function furthestRead(chapters, novelAddress, entryId) {
  const f = L.findFollow(state.lib, novelAddress);
  let best = entryId ? chapters.findIndex((c) => c.id === entryId) : -1;
  if (f) chapters.forEach((c, i) => (i > best && (L.isRead(f, c) || (f.progress && f.progress.entry === c.id)) ? (best = i) : null));
  return best >= 0 ? chapters[best] : null;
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
    h('p', { class: 'muted small' }, r.verified_reader ? h('span', { class: 'signed' }, icon('check'), ' Read it ') : null, readTo ? `Had read to ${entryLabel(readTo, words)}` : null),
    hidden || content,
    reply ? h('div', { class: 'author-reply' }, h('span', { class: 'tag new' }, "Author's reply"), h('div', { class: 'review-text' }, inlineText(reply.text)), h('span', { class: 'muted small' }, formatDate(reply.published))) : null,
  );
}

// opts: { entryId } for one chapter's reviews; otherwise the whole novel's.
export function reviewsSection(novel, novelAddress, chapters, words, { entryId } = {}) {
  const box = h('section', { class: 'reviews', hidden: true });
  const ctx = { novel, novelAddress, chapters, words, entryId };
  const draw = async () => {
    const list = await knownProviders();
    const session = canReview();
    const { reviews, replies } = list.length ? await reviewsFor(list, novel, novelAddress) : { reviews: [], replies: new Map() };
    const all = withRecent(reviews);
    const shown = entryId ? chapterReviews(all, entryId) : novelReviews(all);
    if (!shown.length && !session) return;
    const mine = session ? shown.find((r) => isMine(r, session)) : null;
    const avg = entryId ? null : average(all);
    clear(
      box,
      h('h2', {}, entryId ? `Reviews of this ${words.one}` : 'Reviews'),
      avg ? h('p', { class: 'review-summary' }, h('span', { class: 'stars big' }, String(avg.stars)), h('span', { class: 'muted' }, ` from ${avg.count} review${avg.count === 1 ? '' : 's'}`)) : null,
      session ? myReview(ctx, mine, replies, draw) : h('p', { class: 'muted small' }, 'To write a review, sign in to a reader account in Settings.'),
      h('ul', { class: 'review-list' }, shown.filter((r) => r !== mine).map((r) => reviewCard(r, replies, chapters, words))),
    );
    box.hidden = false;
  };
  draw();
  return box;
}

// The reader's own review with Change and Delete, or a "Write a review" button.
function myReview(ctx, mine, replies, redraw) {
  const what = ctx.entryId ? `this ${ctx.words.one}` : 'this story';
  const holder = h('div', { class: 'my-review' });
  const closed = () =>
    clear(
      holder,
      mine
        ? [
            h('h3', {}, 'Your review'),
            h('ul', { class: 'review-list' }, reviewCard(mine, replies, ctx.chapters, ctx.words)),
            h('div', { class: 'button-row' }, h('button', { type: 'button', onclick: () => open() }, 'Change it'), h('button', { type: 'button', onclick: () => remove() }, 'Delete')),
          ]
        : h('button', { type: 'button', class: 'primary', onclick: () => open() }, `Review ${what}`),
    );
  const remove = async () => {
    if (!confirm('Delete your review? This can’t be undone.')) return;
    const r = await send((s) => reviewRequest(s, mine.id, { method: 'DELETE' }));
    if (r.error) return toast(problemWords(r));
    recent.set(mine.id, null);
    toast('Your review was deleted.');
    redraw();
  };
  const open = () => clear(holder, reviewForm(ctx, mine, { cancel: closed, saved: redraw }));
  closed();
  return holder;
}

// Sends one request with a fresh sign-in; signs in again once if the access ran out.
async function send(request) {
  let s = await sessionForRequest();
  if (!s) return { error: (loadSession() || {}).problem || 'signed-out' };
  let r = await request(s);
  if (r.error === 'signin') {
    s = await forceRefresh();
    r = s ? await request(s) : { error: 'signed-out' };
  }
  return r;
}

const problemWords = (r) =>
  r.error === 'too-new'
    ? 'New accounts can write reviews after a short wait (usually a day). Please try again later.'
    : r.error === 'refused'
      ? r.said || "Your account service didn't accept this review."
      : accountProblem(r.error);

function reviewForm(ctx, mine, { cancel, saved }) {
  let rating = mine ? mine.rating : 0;
  const stars = [];
  const paint = () => stars.forEach((st, i) => st.classList.toggle('on', i < rating));
  const picker = h(
    'fieldset',
    { class: 'star-pick' },
    h('legend', {}, 'Your rating'),
    [1, 2, 3, 4, 5].map((n) => {
      const star = h('span', { 'aria-hidden': 'true' }, '★');
      stars.push(star);
      return h('label', {}, h('input', { type: 'radio', name: 'rating', value: String(n), class: 'visually-hidden', checked: n === rating, onchange: () => ((rating = n), paint()) }), star, h('span', { class: 'visually-hidden' }, `${n} star${n === 1 ? '' : 's'}`));
    }),
  );
  paint();
  const title = h('input', { type: 'text', name: 'title', maxlength: '200', value: (mine && mine.title) || '' });
  const text = h('textarea', { name: 'text', rows: '5', maxlength: '20000' }, (mine && mine.text) || '');
  const spoiler = h('input', { type: 'checkbox', name: 'spoiler', checked: Boolean(mine && mine.spoiler) });
  const readTo = furthestRead(ctx.chapters, ctx.novelAddress, ctx.entryId);
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });
  const button = h('button', { type: 'submit', class: 'primary' }, mine ? 'Save changes' : 'Post review');

  const submit = async (ev) => {
    ev.preventDefault();
    if (!rating) return clear(status, h('span', { class: 'problem' }, 'Pick from 1 to 5 stars first.'));
    button.disabled = true;
    clear(status, h('span', { class: 'spinner', 'aria-hidden': 'true' }), mine ? ' Saving…' : ' Posting…');
    const body = reviewBody({ novel: ctx.novelAddress, novelId: ctx.novel.id, entry: ctx.entryId, rating, title: title.value, text: text.value, spoiler: spoiler.checked, readUpTo: readTo && readTo.id });
    let target = mine;
    let r = await send((s) => (target ? reviewRequest(s, target.id, { method: 'PUT', body }) : reviewRequest(s, s.provider.reviews, { method: 'POST', body })));
    if (r.error === 'already') {
      // Written before on another device: change that one instead (one review per reader).
      const got = await send((s) => reviewRequest(s, r.existing, {}));
      target = got.ok && got.data && Array.isArray(got.data.items) ? got.data.items[0] : null;
      r = target ? await send((s) => reviewRequest(s, target.id, { method: 'PUT', body })) : { error: 'refused' };
    }
    button.disabled = false;
    if (r.error) return clear(status, h('span', { class: 'problem' }, problemWords(r)));
    if (r.data && typeof r.data.id === 'string') recent.set(r.data.id, r.data);
    toast(target ? 'Your review was updated.' : 'Thanks! Your review is posted.');
    saved();
  };

  return h(
    'form',
    { class: 'review-form form', onsubmit: submit },
    h('h3', {}, mine ? 'Change your review' : ctx.entryId ? `Review this ${ctx.words.one}` : 'Write a review'),
    picker,
    h('label', {}, 'Headline (optional) ', title),
    h('label', {}, 'What did you think? (optional) ', text),
    h('label', { class: 'check' }, spoiler, 'It gives away what happens'),
    h('p', { class: 'muted small' }, readTo ? `It will say you had read to ${entryLabel(readTo, ctx.words)}. ` : null, 'Your name from your reader account shows with it.'),
    h('div', { class: 'button-row' }, button, h('button', { type: 'button', onclick: () => cancel() }, 'Cancel')),
    status,
  );
}
