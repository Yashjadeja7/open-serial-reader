// Comments under a chapter (and on the novel page), counts beside paragraphs, and posting, liking,
// reporting and deleting with the author's site's own sign-in (community §2; comments.js does the
// careful parts). A novel without comments gets no comment section at all (2.2).

import { icon } from './icons.js';
import { h, clear, toast, domainOf, externalLink } from './dom.js';
import { toNetwork } from './net.js';
import { openSheet, closeSheet } from './sheet.js';
import { buildComment } from './text-view.js';
import * as C from './comments.js';
import { tokenFor, forgetToken, connectAddresses } from './connect.js';
import { startTrip } from './views-connect.js';

const DRAFT_KEY = 'osr.commentDraft';
const FIRST_THREADS = 20;
const storageOf = (kind) => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};
const device = () => storageOf('localStorage');
const tab = () => storageOf('sessionStorage');

function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 60)) return 'just now';
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (s < 86400 * 30) return rtf.format(-Math.round(s / 86400), 'day');
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// opts: { address, d, entry (null for the whole novel), textEl (the chapter text, for counts beside
// paragraphs), reveal(el) (show a paragraph), relayout() (pages mode: lay the pages out again) }.
// Returns { el, openParagraph(n) } or null when the novel has no comments.
export function commentsPanel({ address, d, entry = null, textEl = null, reveal = null, relayout = null }) {
  const info = C.commentsFor(d, entry, address);
  if (!info) return null;
  const el = h('section', { class: 'comments', 'aria-label': 'Comments' });
  if (!info.api) {
    clear(
      el,
      h('h2', {}, 'Comments'),
      h('p', { class: 'muted' }, entry ? 'Readers talk about this chapter on the author’s site.' : 'Readers talk about this novel on the author’s site.'),
      h('p', {}, externalLink(info.page, 'Read and join the conversation')),
    );
    return { el, openParagraph: null };
  }

  const api = info.api;
  const connect = connectAddresses(d, address);
  const postable = C.canPostAt(api, connect);
  const revision = entry && entry.revision && Number.isInteger(entry.revision.number) ? entry.revision.number : 1;
  const paragraphCount = () => (textEl ? textEl.querySelectorAll('[data-paragraph]').length : 0);
  const where = { revision, paragraphs: paragraphCount() || Infinity };
  const opts = { toNetwork };
  const mine = C.loadMine(device(), api);
  const keepMine = () => device() && C.saveMine(device(), api, mine);
  const token = () => tokenFor(device(), api);
  let items = [];
  let next = null;
  let loading = true;
  let failed = null;
  let showing = FIRST_THREADS;
  let replyTo = null; // the thread whose reply box is open

  // A comment the reader started before signing in comes back after the trip.
  const draftOf = () => {
    try {
      const dr = JSON.parse(tab().getItem(DRAFT_KEY));
      if (dr && dr.api === api && dr.entry === (entry ? entry.id : '')) {
        tab().removeItem(DRAFT_KEY);
        return dr;
      }
    } catch {
      /* none */
    }
    return null;
  };
  let draft = draftOf();

  function signIn(keep) {
    if (keep && keep.text && tab()) tab().setItem(DRAFT_KEY, JSON.stringify({ api, entry: entry ? entry.id : '', ...keep }));
    startTrip(address, d, { action: 'signin', back: location.hash });
  }

  function signInBox(keep, why = 'to comment') {
    if (!postable) {
      return info.page
        ? h('p', { class: 'small' }, 'To comment, use the author’s site: ', externalLink(info.page, 'join the conversation'))
        : h('p', { class: 'muted small' }, 'This novel’s site doesn’t take comments from apps.');
    }
    return h(
      'div',
      { class: 'signin-box' },
      h('button', { type: 'button', class: 'primary', onclick: () => signIn(keep) }, why ? `Sign in ${why}` : 'Sign in'),
      h('p', { class: 'muted small' }, `You sign in on the author’s site (${domainOf(api)}). The sign-in stays on this device and is only ever used there.`),
    );
  }

  function needSignIn(why) {
    openSheet('Sign in first', h('p', {}, `Sign in on the author’s site ${why}.`), signInBox(null, ''));
  }

  // The box for writing. what: { paragraph, parent, placeholder, text, onDone, onCancel }. Readers who
  // aren't signed in can write first: "Sign in and post" keeps the words for after the trip.
  function composer(what = {}) {
    if (!postable) return signInBox(null);
    let paragraph = what.paragraph || null;
    const area = h('textarea', { rows: 3, maxlength: C.MAX_TEXT, 'aria-label': what.parent ? 'Your reply' : 'Your comment', placeholder: what.placeholder || 'Add a comment…' });
    if (what.text) area.value = what.text;
    const count = h('span', { class: 'muted small count' });
    const spoiler = h('input', { type: 'checkbox' });
    const status = h('p', { class: 'problem small', role: 'alert', hidden: true });
    const chip = h('span', { class: 'chip', hidden: !paragraph }, paragraph ? `About paragraph ${paragraph}` : '', h('button', { type: 'button', class: 'chip-x', 'aria-label': 'Comment on the whole chapter instead', onclick: () => ((paragraph = null), (chip.hidden = true)) }, icon('x')));
    const post = h('button', { type: 'submit', class: 'primary' });
    const note = h('p', { class: 'muted small' });
    const label = () => {
      const signedIn = Boolean(token());
      post.textContent = signedIn ? (what.parent ? 'Reply' : 'Post') : 'Sign in and post';
      note.textContent = signedIn ? 'Use **bold**, *italic* or ++underline++. Links aren’t allowed.' : `You sign in on the author’s site (${domainOf(api)}). The sign-in stays on this device and is only ever used there.`;
    };
    label();
    const keep = () => ({ text: area.value, paragraph, parent: what.parent || null });
    const say = (words) => {
      status.textContent = words;
      status.hidden = false;
    };
    area.addEventListener('input', () => {
      const n = [...area.value].length;
      count.textContent = n > C.MAX_TEXT - 500 ? `${(C.MAX_TEXT - n).toLocaleString()} characters left` : '';
    });
    return h(
      'form',
      {
        class: 'comment-form',
        onsubmit: async (ev) => {
          ev.preventDefault();
          status.hidden = true;
          const checked = C.checkText(area.value);
          if (checked.error) return say(checked.error);
          if (!token()) return signIn(keep());
          post.disabled = true;
          const got = await C.postComment(api, { entry: entry && entry.id, paragraph, revision, parent: what.parent, text: area.value, spoiler: spoiler.checked }, { ...opts, token: token() });
          post.disabled = false;
          if (got.error === 'signin') {
            forgetToken(device(), api);
            label();
            return say(C.problemWords('signin'));
          }
          if (got.error) return say(C.problemWords(got.error, got.said));
          mine.mine.add(got.comment.id);
          keepMine();
          items.push(got.comment);
          area.value = '';
          spoiler.checked = false;
          toast(what.parent ? 'Reply posted' : 'Comment posted');
          if (what.onDone) what.onDone();
          draw();
          paintCounts();
        },
      },
      chip,
      area,
      h('div', { class: 'comment-form-row' }, h('label', { class: 'small' }, spoiler, ' Spoiler (hidden until tapped)'), count),
      note,
      status,
      h('div', { class: 'button-row' }, post, what.onCancel ? h('button', { type: 'button', onclick: what.onCancel }, 'Cancel') : null),
    );
  }

  // ----- one comment -----

  function commentEl(c, { reply = false, root = c } = {}) {
    const supporter = c.author.label || (c.author.level ? `Supporter level ${c.author.level}` : null);
    const body = h('div', { class: 'comment-text' });
    if (c.deleted) body.append(h('p', { class: 'muted' }, 'Comment removed'));
    else if (c.spoiler) {
      const show = h('button', { type: 'button', class: 'spoiler-button', onclick: () => clear(body, buildComment(document, c.text)) }, 'Spoiler: tap to show');
      body.append(show);
    } else body.append(...buildComment(document, c.text));
    const onPara = entry && C.onParagraph(c, where);
    const paraEl = onPara && textEl ? textEl.querySelector(`[data-paragraph="${c.paragraph}"]`) : null;
    return h(
      'article',
      { class: `comment${c.author.isAuthor ? ' by-author' : ''}${c.deleted ? ' removed' : ''}${reply ? ' reply' : ''}`, 'data-comment': c.id },
      h(
        'header',
        { class: 'comment-head' },
        h('strong', { class: 'comment-name' }, c.author.name),
        c.author.isAuthor ? h('span', { class: 'tag author-tag' }, 'Author') : null,
        supporter && !c.author.isAuthor ? h('span', { class: 'tag supporter-tag' }, supporter) : null,
        mine.mine.has(c.id) ? h('span', { class: 'tag' }, 'You') : null,
        h('time', { class: 'muted small', datetime: c.published, title: new Date(c.published).toLocaleString() }, ago(c.published)),
        c.edited ? h('span', { class: 'muted small' }, ' · edited') : null,
      ),
      paraEl && reveal ? h('button', { type: 'button', class: 'link-button small para-link', onclick: () => reveal(paraEl) }, `About paragraph ${c.paragraph}`) : entry && c.paragraph && !c.parent && !onPara ? h('p', { class: 'muted small' }, `About paragraph ${c.paragraph} of an earlier version`) : null,
      body,
      c.deleted ? null : actions(c, root),
    );
  }

  function actions(c, root) {
    const liked = mine.liked.has(c.id);
    const likeButton = h(
      'button',
      {
        type: 'button',
        class: 'comment-action',
        'aria-pressed': liked ? 'true' : 'false',
        'aria-label': `${liked ? 'Unlike' : 'Like'} (${c.likes} ${c.likes === 1 ? 'like' : 'likes'})`,
        onclick: async () => {
          if (!token()) return needSignIn('to like comments');
          const want = !mine.liked.has(c.id);
          const got = await C.setLike(api, c.id, want, { ...opts, token: token() });
          if (got.error === 'signin') {
            forgetToken(device(), api);
            return needSignIn('again to like comments');
          }
          if (got.error) return toast(C.problemWords(got.error, got.said));
          if (got.liked) mine.liked.add(c.id);
          else mine.liked.delete(c.id);
          keepMine();
          if (got.likes !== null) c.likes = got.likes;
          draw();
        },
      },
      icon('heart', liked ? 'solid' : ''),
      c.likes ? ` ${c.likes}` : '',
    );
    return h(
      'footer',
      { class: 'comment-actions' },
      likeButton,
      h('button', { type: 'button', class: 'comment-action', onclick: () => ((replyTo = root.id), draw(), focusReply()) }, 'Reply'),
      h('button', { type: 'button', class: 'comment-action', onclick: () => reportSheet(c) }, 'Report'),
      mine.mine.has(c.id) ? h('button', { type: 'button', class: 'comment-action', onclick: () => remove(c) }, 'Delete') : null,
    );
  }

  function focusReply() {
    const a = el.querySelector('.reply-slot textarea, .reply-slot button');
    if (a) a.focus();
  }

  function reportSheet(c) {
    if (!token()) return needSignIn('to report a comment');
    const reasons = [
      ['spam', 'Spam or advertising'],
      ['abuse', 'Rude, hateful or bullying'],
      ['spoiler', 'A spoiler without a warning'],
      ['other', 'Something else'],
    ];
    const send = async (reason) => {
      const got = await C.reportComment(api, c.id, reason, { ...opts, token: token() });
      closeSheet();
      if (got.error === 'signin') {
        forgetToken(device(), api);
        return needSignIn('again to report');
      }
      toast(got.error ? C.problemWords(got.error, got.said) : 'Thanks. The author and their site will take a look.');
    };
    openSheet('Report this comment', h('p', {}, 'What’s wrong with it?'), h('div', { class: 'report-reasons' }, reasons.map(([k, label]) => h('button', { type: 'button', onclick: () => send(k) }, label))));
  }

  async function remove(c) {
    if (!confirm('Delete your comment? This can’t be undone.')) return;
    const got = await C.deleteComment(api, c.id, { ...opts, token: token() });
    if (got.error === 'signin') {
      forgetToken(device(), api);
      return needSignIn('again to delete your comment');
    }
    if (got.error) return toast(C.problemWords(got.error, got.said));
    mine.mine.delete(c.id);
    keepMine();
    const hasReplies = items.some((x) => x.parent === c.id && !x.deleted);
    items = hasReplies ? items.map((x) => (x.id === c.id ? { ...x, deleted: true, text: '', author: { name: '[removed]' } } : x)) : items.filter((x) => x.id !== c.id);
    toast('Comment deleted');
    draw();
    paintCounts();
  }

  // One reply box at a time, kept while the list redraws (likes, more comments) so words aren't lost.
  let reply = null;
  function replyBox(c) {
    if (!reply || reply.id !== c.id) {
      const restored = draft && draft.parent === c.id ? draft.text : '';
      reply = { id: c.id, el: composer({ parent: c.id, text: restored, placeholder: `Reply to ${c.author.name}…`, onDone: () => ((replyTo = null), (reply = null)), onCancel: () => ((replyTo = null), (reply = null), draw()) }) };
    }
    return reply.el;
  }

  function threadEl(t) {
    return h(
      'li',
      { class: 'thread' },
      commentEl(t.comment),
      t.replies.length ? h('ul', { class: 'replies' }, t.replies.map((r) => h('li', {}, commentEl(r, { reply: true, root: t.comment })))) : null,
      replyTo === t.comment.id ? h('div', { class: 'reply-slot' }, replyBox(t.comment)) : null,
    );
  }

  // ----- the whole section -----

  let main = null;
  const mainBox = () => main || (main = composer({ placeholder: entry ? 'What did you think of this chapter?' : 'Say something about this novel…', text: draft && !draft.parent ? draft.text : '', paragraph: draft && !draft.parent ? draft.paragraph : null }));

  function draw() {
    const all = C.threads(items);
    const visible = items.filter((c) => !c.deleted).length;
    clear(
      el,
      h('h2', {}, 'Comments', visible ? h('span', { class: 'muted count-badge' }, ` ${visible}${next ? '+' : ''}`) : null),
      mainBox(),
      loading && !items.length ? h('p', { class: 'muted waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Loading comments…') : null,
      failed && !items.length ? h('p', { class: 'muted' }, 'Comments couldn’t be loaded right now. ', h('button', { type: 'button', class: 'link-button', onclick: () => load() }, 'Try again')) : null,
      !loading && !failed && !items.length ? h('p', { class: 'muted' }, entry ? 'No comments yet. Be the first!' : 'No comments on the novel yet.') : null,
      all.length ? h('ul', { class: 'comment-list' }, all.slice(0, showing).map(threadEl)) : null,
      all.length > showing || next
        ? h('button', { type: 'button', class: 'more-comments', disabled: loading, onclick: () => (all.length > showing ? ((showing += FIRST_THREADS), draw()) : load(true)) }, loading ? 'Loading…' : 'Show more comments')
        : null,
    );
  }

  async function load(more = false) {
    loading = true;
    failed = null;
    draw();
    const got = await C.loadPage(api, { entry: entry && entry.id, after: more ? next : null, ...opts });
    loading = false;
    if (got.error) failed = got.error;
    else {
      const have = new Set(items.map((c) => c.id));
      const fresh = got.items.filter((c) => !have.has(c.id));
      items = items.concat(fresh);
      // A site that hands back the same page again has nothing more to give.
      next = more && (!fresh.length || got.next === next) ? null : got.next;
      if (more) showing += FIRST_THREADS;
    }
    if (draft && draft.parent && items.some((c) => c.id === draft.parent)) replyTo = C.threads(items).find((t) => t.comment.id === draft.parent || t.replies.some((r) => r.id === draft.parent))?.comment.id || null;
    draw();
    paintCounts();
  }

  // ----- counts beside paragraphs (2.4) -----

  function paintCounts() {
    if (!textEl || !entry) return;
    for (const b of textEl.querySelectorAll('[data-ui="comment-count"]')) b.remove();
    where.paragraphs = paragraphCount() || Infinity;
    for (const [n, count] of C.paragraphCounts(items, where)) {
      const p = textEl.querySelector(`[data-paragraph="${n}"]`);
      if (!p || !/^(P|BLOCKQUOTE|H1|H2|H3)$/.test(p.tagName)) continue;
      p.append(h('button', { type: 'button', class: 'para-comments', 'data-ui': 'comment-count', 'aria-label': `${count} ${count === 1 ? 'comment' : 'comments'} on this paragraph`, onclick: () => openParagraph(n) }, icon('comment'), ` ${count}`));
    }
    if (relayout) relayout();
  }

  function openParagraph(n) {
    const list = C.threads(items).filter((t) => C.onParagraph(t.comment, where) && t.comment.paragraph === n);
    openSheet(
      `Paragraph ${n}`,
      list.length ? h('ul', { class: 'comment-list' }, list.map(threadEl)) : h('p', { class: 'muted' }, 'No comments on this paragraph yet.'),
      composer({ paragraph: n, placeholder: 'Comment on this paragraph…', onDone: () => closeSheet() }),
    );
  }

  draw();
  load();
  // A reply the reader started before signing in: open its box again once the comments are in.
  return { el, openParagraph };
}
