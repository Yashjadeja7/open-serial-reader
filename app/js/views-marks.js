// Screens for the reader's own marks and shelves:
//   in a chapter: select words to highlight (with a colour and an optional note), bookmark the spot,
//   add a note, tap a highlight to change it, tap a name to see its glossary entry;
//   lists: "My highlights and notes" for one novel or the whole Library;
//   shelves: create, rename, delete, add novels, share as a reading list.
// The rules live in marks.js, text-map.js and novel.js; this file only draws and wires them.

import { icon } from './icons.js';
import { h, clear, toast, didNotLoad } from './dom.js';
import { state, now, link, go, updateLibrary, placeOf, metaEntries } from './app.js';
import * as M from './marks.js';
import { buildTextMap, offsetOf, pointsFor, blockAt } from './text-map.js';
import { visibleTerms, findTermsInText, kindWords, labelAbove } from './novel.js';
import { isRead, findFollow } from './library.js';
import { getFile } from './service.js';
import { parseJson } from './net.js';
import { shareLink, quoteAllowed, LOCKED_QUOTE_LIMIT } from './lib/share.js';
import { openSheet, closeSheet } from './sheet.js';
import { rememberedCover } from './covers.js';

const COLOR_NAMES = { yellow: 'Yellow', green: 'Green', blue: 'Blue', pink: 'Pink', purple: 'Purple' };
const canPaint = () => typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && CSS.highlights;
const PAINT_NAMES = [...M.COLORS.map((c) => 'osr-' + c), 'osr-term', 'osr-flash'];

function share(url, text, title) {
  if (navigator.share) navigator.share({ title, text, url }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(text ? `${text}\n${url}` : url).then(() => toast('Copied'), () => {});
}

const quoteBox = (text) => h('blockquote', { class: 'sheet-quote' }, text.length > 400 ? text.slice(0, 400) + '…' : text);

// ---------- marks inside a chapter ----------

// A quote as a picture, with the share link to its paragraph (readers 10.2; locked chapters: 300
// characters, kept by quote-card.js).
function quotePicture(ctx, entry, words, paragraph) {
  const d = ctx.novel;
  const card = {
    words,
    entry,
    source: [labelAbove(entry, kindWords(d.kind)), entry.title].filter(Boolean).join(': '),
    novel: d.title || 'A novel',
    by: (d.authors || []).map((a) => a && a.name).filter(Boolean).join(', '),
    link: shareLink({ ...d, self: ctx.fetchedAddress }, paragraph ? { entry: entry.id, paragraph } : { entry: entry.id }),
    rtl: ctx.rtl,
  };
  import('./views-quote.js').then((m) => m.openQuoteCard(card), didNotLoad);
}

// The chapter's blocks in order. In a comic with pages they sit on sheets (comic-pager.js).
const blocksOf = (textEl) => [...textEl.querySelectorAll('[data-paragraph], hr')];

// Called by the reading screen once the chapter text is on the page.
// ctx: { textEl, address, entry, novel (data), fetchedAddress, chapters, changedBox, onChange,
//        reveal(el), topParagraph(), position() }
export function enhanceChapter(ctx) {
  const { textEl, address, entry } = ctx;
  let map = buildTextMap(blocksOf(textEl));
  let terms = [];
  let located = [];
  let pending = null; // the selection waiting for a colour

  const revision = (entry.revision && Number.isInteger(entry.revision.number) && entry.revision.number) || 1;
  const mine = () => M.annotationsFor(state.lib, address, entry.id).filter((a) => M.shownAs(a));

  function range(start, end) {
    const p = pointsFor(map, start, end);
    if (!p) return null;
    const r = document.createRange();
    r.setStart(p.startNode, p.startOffset);
    r.setEnd(p.endNode, p.endOffset);
    return r;
  }

  const blockForParagraph = (n) => (n ? textEl.querySelector(`[data-paragraph="${n}"]`) : null);

  function paint() {
    for (const m of textEl.querySelectorAll('[data-ui="mark"]')) m.remove();
    const changedBox = ctx.changedBox;
    clear(changedBox);
    map = buildTextMap(blocksOf(textEl));
    located = [];
    const byColor = Object.fromEntries(M.COLORS.map((c) => [c, []]));
    const changed = [];
    for (const a of mine()) {
      const as = M.shownAs(a);
      if (as === 'highlight') {
        const spot = M.locate(map.text, a);
        if (spot) {
          located.push({ a, ...spot });
          const r = range(spot.start, spot.end);
          if (r) byColor[M.colorOf(a)].push(r);
          if (a.note) addMarker(blockAt(map, spot.end)?.block, a, 'note', 'Your note');
        } else {
          // The words are gone after an edit: keep the mark, show it at its paragraph or at the end (11.1).
          const block = blockForParagraph(a.paragraph);
          if (block) addMarker(block, a, 'info', 'Your highlight: the passage changed');
          else changed.push(a);
        }
      } else if (as === 'bookmark') {
        const block = blockForParagraph(a.paragraph) || blockForParagraph(paragraphAtPosition(a.position));
        addMarker(block, a, 'bookmark', 'Your bookmark');
      } else if (as === 'note') {
        const block = blockForParagraph(a.paragraph);
        if (block) addMarker(block, a, 'note', 'Your note');
        else changed.push(a);
      }
    }
    if (changed.length) {
      changedBox.append(h('h3', {}, 'Your marks on this chapter'), h('ul', { class: 'list' }, changed.map((a) => h('li', {}, h('button', { type: 'button', class: 'link-button', onclick: () => openMarkSheet(a) }, a.quote ? `“${a.quote.exact.slice(0, 80)}”` : (a.note || '').slice(0, 80)), a.type === 'highlight' ? h('span', { class: 'muted small' }, ' (the passage changed)') : null))));
    }
    if (canPaint()) {
      for (const c of M.COLORS) CSS.highlights.set('osr-' + c, new Highlight(...byColor[c]));
      CSS.highlights.set('osr-term', new Highlight(...terms.map((t) => range(t.start, t.end)).filter(Boolean)));
    }
    if (ctx.onChange) ctx.onChange(); // e.g. the side panel listing this chapter's marks
  }

  function paragraphAtPosition(position) {
    if (typeof position !== 'number') return undefined;
    const all = [...textEl.querySelectorAll('[data-paragraph]')];
    return all.length ? Number(all[Math.min(all.length - 1, Math.floor(position * all.length))].dataset.paragraph) : undefined;
  }

  // A picture or scene break can't hold a marker: use the nearest text paragraph after it (or before).
  const holdsText = (el) => el && el.tagName !== 'IMG' && el.tagName !== 'HR' && !el.getAttribute('data-ui');
  function textBlock(block) {
    if (!block || holdsText(block)) return block;
    for (let el = block.nextElementSibling; el; el = el.nextElementSibling) if (holdsText(el)) return el;
    for (let el = block.previousElementSibling; el; el = el.previousElementSibling) if (holdsText(el)) return el;
    return null;
  }

  function addMarker(block, a, name, label) {
    block = textBlock(block);
    const target = block ? (block.tagName === 'BLOCKQUOTE' ? block.lastElementChild || block : block) : null;
    const btn = h('button', { type: 'button', class: 'mark-btn', 'data-ui': 'mark', 'aria-label': label, title: label, onclick: (ev) => { ev.stopPropagation(); openMarkSheet(a); } }, icon(name));
    if (target && target.tagName !== 'IMG' && target.tagName !== 'HR') target.appendChild(btn);
    else ctx.changedBox.appendChild(h('p', {}, btn, ' ', label));
  }

  // ----- creating marks -----

  function save(fields) {
    let made;
    updateLibrary((lib) => {
      const r = M.addAnnotation(lib, { novel: address, entry: entry.id, revision, ...fields }, { now: now() });
      made = r.annotation;
      return r.library;
    });
    paint();
    return made;
  }

  // The reading view says where the reader is (it knows about scrolling and pages).
  const topParagraph = () => ctx.topParagraph();
  const position = () => ctx.position();
  const reveal = (el) => ctx.reveal(el);

  function addBookmark() {
    save({ type: 'bookmark', paragraph: topParagraph(), position: position() });
    toast('Bookmarked');
  }

  function addNote() {
    const paragraph = topParagraph();
    const area = h('textarea', { rows: 4, maxlength: 10000, 'aria-label': 'Your note', placeholder: 'Write your note…' });
    openSheet(
      'Add a note',
      h('p', { class: 'muted small' }, 'Only you can see your notes. They stay in your Library.'),
      area,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => { if (area.value.trim()) { save({ type: 'note', paragraph, note: area.value }); toast('Note saved'); } closeSheet(); } }, 'Save note')),
    );
  }

  function highlightPending(color, note) {
    if (!pending) return;
    const block = blockAt(map, pending.start);
    save({ type: 'highlight', quote: pending, paragraph: block && block.paragraph, color, note });
    pending = null;
    hideBar();
    getSelection().removeAllRanges();
  }

  // ----- the bar that appears when words are selected -----

  const bar = h(
    'div',
    { class: 'select-bar', role: 'toolbar', 'aria-label': 'Highlight', hidden: true },
    M.COLORS.map((c) => h('button', { type: 'button', class: `swatch swatch-${c}`, 'aria-label': COLOR_NAMES[c], title: COLOR_NAMES[c], onpointerdown: (ev) => ev.preventDefault(), onclick: () => highlightPending(c) })),
    h('button', {
      type: 'button',
      onpointerdown: (ev) => ev.preventDefault(),
      onclick: () => {
        const area = h('textarea', { rows: 4, maxlength: 10000, 'aria-label': 'Your note', placeholder: 'Write your note…' });
        const keep = pending;
        openSheet('Highlight with a note', quoteBox(keep.exact), area, h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => { pending = keep; highlightPending('yellow', area.value); closeSheet(); toast('Saved'); } }, 'Save')));
      },
    }, 'Add note'),
    h('button', {
      type: 'button',
      onpointerdown: (ev) => ev.preventDefault(),
      onclick: () => {
        if (!pending) return;
        const keep = pending;
        const block = blockAt(map, keep.start);
        pending = null;
        hideBar();
        getSelection().removeAllRanges();
        quotePicture(ctx, entry, keep.exact, block && block.paragraph);
      },
    }, 'Share'),
    // Comment on the paragraph the words are in (community 2.4), where the novel takes comments.
    ctx.commentOn
      ? h('button', {
          type: 'button',
          onpointerdown: (ev) => ev.preventDefault(),
          onclick: () => {
            const block = pending && blockAt(map, pending.start);
            if (!block || !block.paragraph) return;
            pending = null;
            hideBar();
            getSelection().removeAllRanges();
            ctx.commentOn(block.paragraph);
          },
        }, 'Comment')
      : null,
  );
  document.body.appendChild(bar);
  const hideBar = () => (bar.hidden = true);

  let selTimer = null;
  const onSelection = () => {
    clearTimeout(selTimer);
    selTimer = setTimeout(() => {
      const sel = getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return hideBar();
      if (textEl.hasAttribute('data-translated')) return hideBar(); // marks are on the author's own words
      const r = sel.getRangeAt(0);
      if (!textEl.contains(r.commonAncestorContainer)) return hideBar();
      const q = M.makeQuote(map.text, offsetOf(map, r.startContainer, r.startOffset), offsetOf(map, r.endContainer, r.endOffset));
      if (!q) return hideBar();
      pending = q;
      bar.hidden = false;
    }, 200);
  };
  document.addEventListener('selectionchange', onSelection);

  // ----- tapping a highlight or a name -----

  function pointAt(x, y) {
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      return p && { node: p.offsetNode, offset: p.offset };
    }
    if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(x, y);
      return r && { node: r.startContainer, offset: r.startOffset };
    }
    return null;
  }

  const onClick = (ev) => {
    if (ev.target.closest('button, a, [data-ui]') || textEl.hasAttribute('data-translated')) return;
    const sel = getSelection();
    if (sel && !sel.isCollapsed) return;
    const p = pointAt(ev.clientX, ev.clientY);
    if (!p || !textEl.contains(p.node)) return;
    const at = offsetOf(map, p.node, p.offset);
    const hit = located.find((l) => at >= l.start && at < l.end);
    if (hit) return openMarkSheet(hit.a);
    const term = terms.find((t) => at >= t.start && at < t.end);
    if (term) return openTermSheet(term.term);
  };
  textEl.addEventListener('click', onClick);

  // ----- sheets for one mark or one term -----

  function openMarkSheet(a) {
    const fresh = M.annotationsFor(state.lib, address, entry.id).find((x) => x.id === a.id) || a;
    const as = M.shownAs(fresh);
    const spot = as === 'highlight' ? located.find((l) => l.a.id === fresh.id) : null;
    const area = h('textarea', { rows: 3, maxlength: 10000, 'aria-label': 'Your note', placeholder: as === 'bookmark' ? '' : 'Add a note…' }, fresh.note || '');
    const saveNote = () => {
      updateLibrary((lib) => M.updateAnnotation(lib, fresh.id, { note: area.value }, { now: now() }));
      paint();
      closeSheet();
      toast('Saved');
    };
    const del = () => {
      updateLibrary((lib) => M.deleteAnnotation(lib, fresh.id, { now: now() }));
      paint();
      closeSheet();
      toast('Removed');
    };
    const shareIt = () => {
      // A share link to the paragraph, plus the words: at most 300 characters from a locked chapter (readers 10.2, 11.3).
      let words = fresh.quote ? fresh.quote.exact : '';
      if (words && !quoteAllowed(words, entry)) words = [...words].slice(0, LOCKED_QUOTE_LIMIT - 1).join('') + '…';
      share(shareLink({ ...ctx.novel, self: ctx.fetchedAddress }, { entry: entry.id, paragraph: fresh.paragraph }), words ? `“${words}”` : '', ctx.novel.title);
    };
    const title = as === 'highlight' ? 'Your highlight' : as === 'bookmark' ? 'Your bookmark' : 'Your note';
    openSheet(
      title,
      fresh.quote ? quoteBox(fresh.quote.exact) : null,
      as === 'highlight' && !spot ? h('p', { class: 'warning small' }, 'The passage changed: the author has edited this part since you highlighted it.') : null,
      as === 'highlight'
        ? h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colour' }, M.COLORS.map((c) => h('button', { type: 'button', class: `swatch swatch-${c}`, 'aria-label': COLOR_NAMES[c], 'aria-pressed': M.colorOf(fresh) === c ? 'true' : 'false', onclick: () => { updateLibrary((lib) => M.updateAnnotation(lib, fresh.id, { color: c }, { now: now() })); paint(); openMarkSheet(fresh); } })))
        : null,
      as !== 'bookmark' ? area : null,
      h(
        'div',
        { class: 'actions' },
        as !== 'bookmark' ? h('button', { type: 'button', class: 'primary', onclick: saveNote }, 'Save') : null,
        as === 'highlight' && fresh.quote ? h('button', { type: 'button', onclick: () => quotePicture(ctx, entry, fresh.quote.exact, fresh.paragraph) }, 'Share as a picture') : null,
        as !== 'note' ? h('button', { type: 'button', onclick: shareIt }, as === 'highlight' ? 'Share the link' : 'Share') : null,
        h('button', { type: 'button', onclick: del }, 'Remove'),
      ),
    );
  }

  function openTermSheet(t) {
    const TYPE = { character: 'Character', place: 'Place', thing: 'Thing', group: 'Group' };
    openSheet(
      t.name,
      h('p', { class: 'muted small' }, TYPE[t.type] || 'Term', t.aliases && t.aliases.length ? ` · also called ${t.aliases.join(', ')}` : ''),
      h('p', {}, t.description || ''),
      h('p', { class: 'small' }, h('a', { href: link('novel', { a: address }), onclick: closeSheet }, 'All characters, places and terms')),
    );
  }

  function jumpTo(id) {
    const a = M.annotationsFor(state.lib, address, entry.id).find((x) => x.id === id);
    if (!a) return false;
    const spot = located.find((l) => l.a.id === id);
    const r = spot && range(spot.start, spot.end);
    if (r) {
      const el = r.startContainer.parentElement;
      reveal(el);
      if (canPaint()) {
        CSS.highlights.set('osr-flash', new Highlight(r));
        setTimeout(() => CSS.highlights.delete('osr-flash'), 2500);
      }
      return true;
    }
    const block = blockForParagraph(a.paragraph);
    if (block) {
      reveal(block);
      block.classList.add('highlight');
      return true;
    }
    return false;
  }

  // ----- the glossary: names the reader may tap (readers 13.1) -----

  async function loadTerms() {
    if (!ctx.novel.glossary) return;
    const res = await getFile(new URL(ctx.novel.glossary, ctx.fetchedAddress).href, { keep: { novel: address } });
    const g = res.ok ? parseJson(res.text) : null;
    if (!g || !Array.isArray(g.terms)) return;
    const f = findFollow(state.lib, address);
    const place = placeOf(address);
    const reachedIds = [entry.id, place && place.entry, ...ctx.chapters.filter((c) => f && isRead(f, c)).map((c) => c.id)].filter(Boolean);
    terms = findTermsInText(map.text, visibleTerms(g.terms, ctx.chapters, reachedIds));
    paint();
  }

  paint();
  loadTerms();

  return {
    addBookmark,
    addNote,
    jumpTo,
    repaint: paint, // after the chapter's own words come back (views-translate.js)
    cleanup() {
      document.removeEventListener('selectionchange', onSelection);
      textEl.removeEventListener('click', onClick);
      bar.remove();
      closeSheet();
      if (canPaint()) for (const n of PAINT_NAMES) CSS.highlights.delete(n);
    },
  };
}

// ---------- "My highlights and notes" ----------

function entryName(address, id) {
  const m = state.local.meta[address] || {};
  const e = metaEntries(address).find((x) => x.id === id);
  if (!e) return 'A chapter';
  const words = kindWords(m.kind);
  return [labelAbove(e, words), e.title].filter(Boolean).join(': ');
}

export function renderMarks(root, params) {
  closeSheet();
  const only = params.a || null;
  const all = M.liveAnnotations(state.lib).filter((a) => M.shownAs(a) && (!only || M.annotationsFor(state.lib, only).some((x) => x.id === a.id)));
  const byNovel = new Map();
  for (const a of all.sort((x, y) => Date.parse(y.updated) - Date.parse(x.updated))) {
    const key = findFollow(state.lib, a.novel)?.novel || a.novel;
    if (!byNovel.has(key)) byNovel.set(key, []);
    byNovel.get(key).push(a);
  }
  const title = (n) => (state.local.meta[n] || {}).title || findFollow(state.lib, n)?.title || 'A novel';
  const ICON = { highlight: 'highlighter', bookmark: 'bookmark', note: 'note' };
  clear(
    root,
    h('div', { class: 'page-head' }, h('a', { class: 'back-link', href: only ? link('novel', { a: only }) : '#/you', 'aria-label': only ? `Back to ${title(only)}` : 'Back to You' }, icon('back')), h('h1', {}, 'Highlights and notes')),
    only ? h('p', { class: 'muted' }, title(only), ' · ', h('a', { href: link('marks') }, 'See all')) : null,
    !all.length ? h('div', { class: 'empty' }, icon('highlighter'), h('strong', {}, 'Nothing marked yet'), 'Select any words while you read to highlight them. Only you can see your marks.') : null,
    [...byNovel].map(([novel, items]) =>
      h(
        'section',
        {},
        only ? null : h('h2', {}, h('a', { href: link('novel', { a: novel }) }, title(novel))),
        h(
          'ul',
          { class: 'mark-list' },
          items.map((a) => {
            const as = M.shownAs(a);
            return h(
              'li',
              { class: as === 'highlight' ? `mark-item mark-${M.colorOf(a)}` : 'mark-item' },
              h(
                'a',
                { href: link('read', { a: novel, e: a.entry, mark: a.id }) },
                h('span', { class: 'muted small' }, icon(ICON[as]), ` ${entryName(novel, a.entry)}`),
                a.quote ? h('span', { class: 'mark-quote' }, h('span', {}, a.quote.exact.length > 240 ? a.quote.exact.slice(0, 240) + '…' : a.quote.exact)) : null,
                as === 'bookmark' && typeof a.position === 'number' ? h('span', { class: 'small' }, `${Math.round(a.position * 100)}% through`) : null,
                a.note ? h('span', { class: 'mark-note' }, a.note) : null,
              ),
              h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Remove', title: 'Remove', onclick: () => { updateLibrary((lib) => M.deleteAnnotation(lib, a.id, { now: now() })); renderMarks(root, params); toast('Removed'); } }, icon('trash')),
            );
          }),
        ),
      ),
    ),
  );
}

export const marksCount = (address) => (address ? M.annotationsFor(state.lib, address) : M.liveAnnotations(state.lib)).filter((a) => M.shownAs(a)).length;

// ---------- shelves ----------

function newShelfForm(onMade) {
  const input = h('input', { type: 'text', maxlength: 100, placeholder: 'New shelf name, e.g. Favourites', 'aria-label': 'New shelf name' });
  return h(
    'form',
    {
      class: 'open-box',
      onsubmit: (ev) => {
        ev.preventDefault();
        let made;
        updateLibrary((lib) => {
          const r = M.createShelf(lib, input.value, { now: now() });
          made = r.shelf;
          return r.library;
        });
        if (made) onMade(made);
      },
    },
    input,
    h('button', { type: 'submit' }, 'Add shelf'),
  );
}

// On a novel page: tick the shelves this novel is on.
export function shelfPicker(address, root, redraw) {
  const shelves = M.liveShelves(state.lib);
  const on = new Set(M.shelvesWith(state.lib, address).map((s) => s.id));
  return h(
    'details',
    { class: 'fold shelf-picker' },
    h('summary', {}, on.size ? `On ${on.size} shelf${on.size === 1 ? '' : 'ves'}` : 'Add to a shelf'),
    shelves.length
      ? h('ul', { class: 'list' }, shelves.map((s) => h('li', {}, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on.has(s.id), onchange: (ev) => { const t = now(); updateLibrary((lib) => (ev.target.checked ? M.addToShelf(lib, s.id, address, { now: t }) : M.removeFromShelf(lib, s.id, address, { now: t }))); toast(ev.target.checked ? `Added to ${s.name}` : `Removed from ${s.name}`); } }), s.name))))
      : h('p', { class: 'muted small' }, 'Shelves let you group novels your own way.'),
    newShelfForm((s) => {
      updateLibrary((lib) => M.addToShelf(lib, s.id, address, { now: now() }));
      toast(`Added to ${s.name}`);
      redraw();
    }),
  );
}

// On the Library home.
export function shelvesSection(redraw) {
  const shelves = M.liveShelves(state.lib);
  return h(
    'section',
    {},
    h('div', { class: 'section-head' }, h('h2', {}, 'Shelves')),
    h(
      'div',
      { class: 'chips shelf-chips' },
      shelves.map((s) => h('a', { class: 'chip', href: link('shelf', { id: s.id }) }, icon('library'), s.name, h('span', { class: 'muted' }, String((s.novels || []).length)))),
      h('button', { type: 'button', class: 'chip', onclick: () => openSheet('New shelf', newShelfForm(() => (closeSheet(), redraw()))) }, icon('plus'), 'New shelf'),
    ),
  );
}

export function renderShelf(root, params) {
  const shelf = M.liveShelves(state.lib).find((s) => s.id === params.id);
  if (!shelf) return clear(root, h('p', {}, 'This shelf no longer exists. ', h('a', { href: link('library') }, 'Back to your Library')));
  const title = (n) => (state.local.meta[n] || {}).title || findFollow(state.lib, n)?.title || n;
  const nameInput = h('input', { type: 'text', value: shelf.name, maxlength: 100, 'aria-label': 'Shelf name' });
  const sharePanel = h('div', {});
  clear(
    root,
    h('div', { class: 'page-head' }, h('a', { class: 'back-link', href: link('library'), 'aria-label': 'Back to your Library' }, icon('back')), h('h1', {}, shelf.name)),
    (shelf.novels || []).length
      ? h('ul', { class: 'story-list' }, shelf.novels.map((n) => h('li', {}, h('a', { class: 'story', href: link('novel', { a: n }) }, rememberedCover(n), h('strong', {}, title(n))), h('button', { type: 'button', class: 'icon-button', 'aria-label': `Take ${title(n)} off this shelf`, title: 'Take off this shelf', onclick: () => { updateLibrary((lib) => M.removeFromShelf(lib, shelf.id, n, { now: now() })); renderShelf(root, params); } }, icon('x')))))
      : h('div', { class: 'empty' }, icon('library'), h('strong', {}, 'An empty shelf'), 'Open a story, tap More, then add it here.'),
    h(
      'details',
      { class: 'card' },
      h('summary', {}, 'Change this shelf'),
      h('form', { class: 'open-box', onsubmit: (ev) => { ev.preventDefault(); updateLibrary((lib) => M.renameShelf(lib, shelf.id, nameInput.value, { now: now() })); toast('Renamed'); renderShelf(root, params); } }, nameInput, h('button', { type: 'submit' }, 'Rename')),
      h('p', {}, h('button', { type: 'button', onclick: () => { if (confirm(`Delete the shelf "${shelf.name}"? The novels stay in your Library.`)) { updateLibrary((lib) => M.deleteShelf(lib, shelf.id, { now: now() })); go('library'); } } }, 'Delete shelf')),
    ),
    h('details', { class: 'card' }, h('summary', {}, 'Share this shelf'), h('p', { class: 'muted small' }, 'Makes a reading list anyone can open: the stories only, nothing about your reading.'), h('button', { type: 'button', onclick: () => shareShelf(shelf, title, sharePanel) }, 'Make a reading list'), sharePanel),
  );
}

function shareShelf(shelf, title, panel) {
  const titles = Object.fromEntries((shelf.novels || []).map((n) => [n, title(n)]));
  const list = M.shelfAsReadingList(shelf, titles, { now: now() });
  const file = new Blob([JSON.stringify(list, null, 2) + '\n'], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(file), download: `${shelf.id}.json` });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
  const text = list.items.map((i) => `${i.title || 'A novel'}: ${i.novel}`).join('\n');
  clear(
    panel,
    h('p', { class: 'small' }, 'Saved as a file. Put it on any website and share its link: reader apps open it as a list with "Follow all".'),
    h('p', { class: 'small' }, 'Or copy the list as text:'),
    h('textarea', { rows: Math.min(8, list.items.length + 1), readonly: true, 'aria-label': 'The list as text' }, text),
  );
}
