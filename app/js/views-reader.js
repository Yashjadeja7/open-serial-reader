// Reading a chapter (app-maker steps 4–6): warnings first, safe text, author notes, audio extras,
// read-aloud, reading position, "read" marks, share links, and every unlock option for locked chapters.

import { h, clear, domainOf, toast } from './dom.js';
import { state, now, link, go, message, updateLibrary, updateSettings, saveLocalState, getNovel, metaEntries, placeOf, isUnchecked, UNCHECKED_WARNING } from './app.js';
import * as L from './library.js';
import { kindWords, ratingInfo, textDirection, entryLabel, labelAbove, inReadingOrder, neighbours, nextAfterDeleted, isLocked, comicLayout, unknownAccess, readElsewhere, notePosition, recapFor, upNext, nextToCome, minutesFor, wordsPerMinute } from './novel.js';
import { enhanceChapter } from './views-marks.js';
import { reviewsSection } from './views-reviews.js';
import * as M from './marks.js';
import { loadChapterText, loadPictureList, textMark } from './service.js';
import { createPictureLoader, place as pictureElement, keepSpace } from './picture-loader.js';
import { picturesOf, pageDirection } from './lib/pictures.js';
import { toNetwork } from './net.js';
import { buildText, buildNote, speakableText } from './text-view.js';
import { stats as textStats } from './lib/serial-markdown.js';
import { shareLink, quoteAllowed } from './lib/share.js';
import { unlockOptions } from './lib/offers.js';
import { describeOption, formatDate, guessCurrency } from './money.js';
import { Reader, speechAvailable, textRange, hasSentences, markSentence, sleepState, setSleep, listenOnInto, takeListenOn, afterChapter, canMarkSentences } from './speech.js';
import { findAll } from './find.js';
import { openListenSheet, mediaControls, mediaState } from './views-listen.js';
import { startCounting } from './views-stats.js';
import { translateTool } from './views-translate.js';
import { loadingView, problemView, adultGate, share, REMOVED_WORDS } from './view-parts.js';
import { openSheet, closeSheet, sheetOptions, sheetOpen } from './sheet.js';
import { readingControls } from './views-display.js';
import { createPager } from './pager.js';
import { createComicPager } from './comic-pager.js';
import { followedNote, savedNote } from './views-saved.js';
import { nextWords, scheduleWords, whenWords, mayTranslate } from './author-says.js';
import { saveNext } from './offline.js';
import { keyAction, shortcutList } from './reader-keys.js';
import { watchSwipes } from './gestures.js';
import { createAutoScroll, scrollMover, pageTurner, fasterSpeed, slowerSpeed, msPerPage } from './autoscroll.js';
import { canConnect, startTrip, restoreButton } from './views-connect.js';
import { commentsPanel } from './views-comments.js';
import { icon } from './icons.js';
import { tint } from './covers.js';
import { canFullScreen, isFullScreen, toggleFullScreen, canKeepScreenOn, keepScreenOn } from './screen.js';

let active = null; // cleanup for the chapter on screen
let latest = 0; // counts drawings, so a slow one stops when a newer one has begun

export function leaveReader() {
  if (active) active();
  active = null;
}

// given: the novel as it was just loaded, when the chapter is drawn a second time.
export async function renderReader(root, params, given = null) {
  leaveReader();
  const run = ++latest;
  const left = () => !root.isConnected || run !== latest; // the reader has gone elsewhere meanwhile
  const address = params.a;
  if (!given) loadingView(root, 'reading');
  const want = params.first ? { withArchives: true } : { need: params.e };

  // What's on this device shows at once. Meanwhile the author's site is asked; the chapter is drawn again
  // only if something about it changed (its text, its lock, the chapter after it).
  let shown = null; // { entry, prev, next } once known
  let busy = () => false; // reading aloud, or scrolling by itself: don't interrupt
  let keepPlace = null; // once the text is on the screen
  let news = null;
  const redrawIfNeeded = () => {
    if (!news || !shown || left() || news.error || busy()) return;
    const entry = news.entries.all.find((e) => e.id === shown.entry.id);
    const around = entry ? neighbours(news.entries.chapters, entry.id, entry) : {};
    if (entry && what(entry) === what(shown.entry) && (around.prev || {}).id === (shown.prev || {}).id && (around.next || {}).id === (shown.next || {}).id && news.gone === shown.gone) return;
    const e = shown.entry.id;
    if (keepPlace) keepPlace();
    renderReader(root, keepPlace ? { a: address, e, ok: params.ok } : { ...params, e, first: undefined }, news);
  };
  const what = (e) => [textMark(e), e.contentAddress, e.access, e.title, e.pictureList && e.pictureList.hash].join('|');
  const onFresh = (loaded) => ((news = loaded), redrawIfNeeded());

  let loaded = given || (await getNovel(address, { ...want, onFresh }));
  if (left()) return;
  const find = () => (params.first ? loaded.entries.chapters[0] : loaded.entries.all.find((e) => e.id === params.e));
  // Not in the saved copy: a chapter that came out since, or a link the reader just opened.
  if (loaded.saved && !given && !find()) {
    loaded = await getNovel(address, { ...want, fresh: true });
    if (left()) return;
  }
  if (loaded.error) return problemView(root, loaded.error);
  if (ratingInfo(loaded.data.rating).adult && !state.settings.showAdult) return adultGate(root, () => renderReader(root, params));
  const entry = find();
  if (loaded.gone && !entry) return go('novel', { a: address });
  const words = kindWords(loaded.data.kind);
  if (!entry || (entry.type && !['chapter', 'extra', 'notice'].includes(entry.type))) {
    // The chapter was deleted while being read: move to the next one by number (core 3.2.4).
    // The number comes from the saved reading position (readers 3.4), or else from what this app saw before.
    const saved = placeOf(address);
    const fromPlace = saved && saved.entry === params.e ? saved.number : undefined;
    const old = fromPlace ?? (metaEntries(address).find((e) => e.id === params.e) || {}).number;
    const next = nextAfterDeleted(loaded.entries.chapters, old);
    if (next && params.e) {
      clear(root, h('div', { class: 'banner' }, h('p', {}, `That ${words.one} is no longer available. Taking you to the next one.`)));
      setTimeout(() => go('read', { a: address, e: next.id }), 1500);
      return;
    }
    return problemView(root, 'not-found');
  }

  const d = loaded.data;
  const dir = textDirection(d);
  const { prev, next } = neighbours(loaded.entries.chapters, entry.id, entry);
  shown = { entry, prev, next, gone: loaded.gone };
  const shell = readerShell({ address, d, entry, words, prev, next, loaded, root, preview: loaded.preview });
  const page = shell.page;
  page.setAttribute('dir', dir);
  if (d.language) page.setAttribute('lang', d.language);

  const minutes = (count) => minutesFor(count, d.language);
  const header = h(
    'header',
    { class: 'reader-head' },
    labelAbove(entry, words) ? h('p', { class: 'eyebrow' }, labelAbove(entry, words)) : null,
    h('h1', {}, entry.title),
    h(
      'p',
      { class: 'meta' },
      entry.word_count && !comicLayout(d) ? `${minutes(entry.word_count)} min · ` : '',
      formatDate(entry.published),
      entry.draft ? [' ', h('span', { class: 'tag draft' }, 'Draft: not published yet')] : null,
      entry.removed ? h('span', { class: 'tag removed' }, 'Removed by the author') : null,
    ),
    entry.removed ? h('p', { class: 'note removed-note', role: 'note' }, REMOVED_WORDS) : null,
    entry.revision && entry.revision.major ? h('p', {}, h('span', { class: 'tag new' }, 'Revised'), entry.revision.note ? ` ${entry.revision.note}` : '') : null,
  );

  // Locked: when it's free, and every way to read it now (monetization §3).
  if (!entry.contentAddress) {
    page.append(header, lockedPanel(address, d, entry, words, loaded.privateCopy && loaded.privateCopy.data && loaded.privateCopy.data.reader), navRow(address, prev, next, words));
    redrawIfNeeded();
    return;
  }

  // Warnings for this chapter come before the text (core 6.3).
  const warnings = Array.isArray(entry.warnings) ? entry.warnings : [];
  if (warnings.length && !params.ok) {
    page.append(header, h('div', { class: 'card' }, h('h2', {}, 'Before you read'), h('p', {}, `This ${words.one} has ${warnings.join(', ')}.`), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => go('read', { ...params, ok: '1' }) }, 'Continue to the text'), h('a', { class: 'button', href: link('novel', { a: address }) }, 'Go back'))));
    return;
  }

  if (!given) page.append(header, h('div', { class: 'skeleton' }, ...Array.from({ length: 8 }, (_, i) => h('div', { class: `sk sk-line${i % 3 === 2 ? ' short' : ''}` }))));
  const listSoon = loadPictureList(entry, { novel: address });
  const got = await loadChapterText(entry, { novel: address });
  if (left()) return;
  // The saved list may be older than the chapter online: ask once what's true now.
  if (got.error && loaded.saved && !given) {
    const now = await getNovel(address, { ...want, fresh: true });
    if (left()) return;
    if (!now.error && now.entries.all.some((e) => e.id === entry.id)) return renderReader(root, { ...params, e: entry.id, first: undefined }, now);
  }
  if (got.error) {
    clear(page, header, h('p', { class: 'problem', role: 'alert' }, message(got.error)), navRow(address, prev, next, words));
    return;
  }

  // What the picture list knows (sizes, words, fingerprints). Without an answer soon, the chapter opens
  // without it. A list from before the last change doesn't fit a text from after it.
  let listed = await Promise.race([listSoon, new Promise((ok) => setTimeout(ok, 5000, null))]);
  if (left()) return;
  const listAltered = Boolean(listed && listed.altered);
  if (listed && listed.old && !got.fromCache) listed = null;
  const pictures = comicLayout(d) || listed ? picturesOf(got.text, entry.contentAddress, listed && listed.list, listed && listed.address) : [];
  if (loaded.preview) for (const p of pictures) delete p.hash; // the author, looking at pictures that aren't out yet
  // A comic: a strip's pictures touch, and it is always scrolled. One with pages is turned (comic-pager.js),
  // unless the reader would rather scroll. With pictures turned off, it's a text.
  const comic = state.settings.pictures && pictures.length > 0 ? comicLayout(d) : null;
  const paged = comic === 'pages' && state.settings.comicPages !== 'scroll';
  const strip = Boolean(comic) && !paged;
  const turn = comic === 'pages' ? pageDirection(d, dir) : dir; // which way pages and chapters turn

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const textOpts = { chapterAddress: entry.contentAddress, imageSrc: toNetwork, pictures: state.settings.pictures, holdAnimated: reduce };
  const known = new Map(pictures.map((p) => [p.paragraph, p]));
  const later = (p) => Boolean(comic || p.hash);
  const blocks = buildText(document, got.text, { ...textOpts, known, later });
  const text = h('div', { class: `chapter-text${strip ? ' strip' : ''}${strip && comic === 'pages' ? ' strip-pages' : ''}` }, blocks);
  for (const img of text.querySelectorAll('img[width]')) keepSpace(img);
  if (comic) shell.asComic({ pages: comic === 'pages', lettersToo: blocks.filter((b) => b.tagName !== 'HR').length > 2 * pictures.length });
  let loader = null; // brings a comic's pictures, once the reader's place is on screen
  text.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-src]');
    if (!b) return;
    const block = b.closest('[data-paragraph]');
    const p = block && known.get(Number(block.dataset.paragraph));
    if (!p || !later(p) || !loader) return b.parentElement.replaceChildren(h('img', { src: b.dataset.src, alt: b.dataset.alt }));
    const img = pictureElement(p, block.dataset.paragraph);
    block.replaceWith(img);
    loader.add(img, p);
  });

  const notes = (Array.isArray(entry.extras?.notes) ? entry.extras.notes : []).filter((n) => n && typeof n.text === 'string');
  const noteBox = (n) => h('details', { class: 'author-note fold-note', open: true }, h('summary', {}, "Author's note"), h('div', { class: 'note-text' }, buildNote(document, n.text, textOpts)));
  const notesBefore = notes.filter((n) => notePosition(n.position) === 'before').map(noteBox);
  const notesAfter = notes.filter((n) => notePosition(n.position) === 'after').map(noteBox);
  const voiceNotes = (Array.isArray(entry.extras?.voice_notes) ? entry.extras.voice_notes : []).filter((v) => v && v.url);
  const voiceBox = (pos) => voiceNotes.filter((v) => notePosition(v.position) === pos).map((v) => audioPlayer(v.url, entry.source, `${v.title || 'Voice note'}${v.by ? ' · ' + v.by : ''}`));

  // Read-aloud goes sentence by sentence to the end of the chapter (speech.js), marking the sentence
  // being read, and can go on into the next chapter (views-listen.js).
  let auto = null; // scrolling by itself (set up once the text is on screen)
  let stopMedia = null; // the lock-screen / media-keys controls, while listening
  const speaker = new Reader({
    onState: (s) => {
      speechBar.dataset.state = s === 'done' || s === 'slept' ? 'stopped' : s;
      mediaState(s);
      if (s === 'playing' && auto) auto.stop(); // one hands-free mode at a time
      if (s === 'playing' && !stopMedia) stopMedia = mediaControls({ d, entry, label: entryLabel(entry, words), cover: coverAddress(d, loaded.fetchedAddress), actions: mediaActions });
      if (s === 'slept') toast('The sleep timer stopped reading aloud.');
      if (s === 'done') endOfChapter();
    },
    reveal: (el) => revealSpoken(el, 0),
    onPiece: (el, piece) => {
      if (!el || !piece || !hasSentences(el)) return markSentence(null);
      const range = textRange(el, piece.start, piece.end);
      markSentence(range);
      // A long paragraph: keep the sentence itself in view.
      const r = range && range.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (r && box.height) revealSpoken(el, Math.min(1, Math.max(0, (r.top - box.top) / box.height)), r);
    },
  });
  function speakItems() {
    const head = [...page.querySelectorAll('.reader-head .eyebrow, .reader-head h1')];
    const els = [...page.querySelectorAll('.chapter-text [data-paragraph]')];
    if (!state.settings.readNotesAloud) return head.concat(els);
    return head.concat([...page.querySelectorAll('.notes-before .note-text > *')], els, [...page.querySelectorAll('.notes-after .note-text > *')]);
  }
  // Starts at the paragraph at the top of the screen (or page), or at the title when going on from
  // the last chapter, and keeps going to the end of the chapter.
  function startListening({ fromTop = false } = {}) {
    const list = speakItems();
    let from = 0;
    if (!fromTop) {
      const top = pager ? pager.topBlock(list) : null;
      from = pager ? Math.max(0, top ? list.indexOf(top.el) : 0) : Math.max(0, list.findIndex((el) => el.getBoundingClientRect().bottom > topOffset()));
    }
    const lang = (text.hasAttribute('data-translated') && text.querySelector('[lang]')?.getAttribute('lang')) || d.language; // a translation is read in its own language
    speaker.start(list, { from, voiceName: state.settings.voice, lang, rate: state.settings.rate });
  }
  function toggleListening() {
    if (!speechAvailable()) return;
    const st = speaker.state;
    if (st === 'playing') speaker.pause();
    else if (st === 'paused') speaker.resume();
    else startListening();
  }
  // The end of the chapter: on into the next one, if the reader wants that and it can be read now.
  function endOfChapter() {
    const why = afterChapter({ next, settings: state.settings, sleep: sleepState() });
    if (why === 'sleep') setSleep('off');
    if (why === 'next') {
      listenOnInto(address, next.id);
      go('read', { a: address, e: next.id });
    } else if (why === 'locked') toast(`The next ${words.one} is locked, so reading aloud stopped.`);
    else if (why === 'warnings') toast(`The next ${words.one} has content warnings, so reading aloud stopped there.`);
  }
  const listenTo = (target) => {
    if (!target) return;
    listenOnInto(address, target.id);
    go('read', { a: address, e: target.id });
  };
  const mediaActions = {
    play: () => (speaker.state === 'paused' ? speaker.resume() : speaker.state === 'stopped' ? startListening() : null),
    pause: () => speaker.pause(),
    stop: () => speaker.stop(),
    nexttrack: next && next.contentAddress ? () => listenTo(next) : null,
    previoustrack: prev && prev.contentAddress ? () => listenTo(prev) : null,
    seekforward: () => speaker.skip(1),
    seekbackward: () => speaker.skip(-1),
  };
  // Keeps the spot being read on screen without jumping for every sentence: only when it's out of view.
  function revealSpoken(el, within, rect) {
    if (pager) return pager.reveal(el, within);
    const r = rect || el.getBoundingClientRect();
    const bottomBar = document.body.classList.contains('bars-hidden') ? 0 : document.querySelector('.reader-bottom')?.offsetHeight || 0;
    const inView = r.top >= topOffset() && r.bottom <= window.innerHeight - bottomBar - 8;
    if (inView) return true;
    const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    if (!rect && r.height < window.innerHeight * 0.6) el.scrollIntoView({ block: 'center', behavior: smooth });
    else window.scrollTo({ top: window.scrollY + r.top - window.innerHeight * 0.3, behavior: smooth });
    return true;
  }
  const speechBar = speechControls(speaker, startListening, () => openListenSheet({ speaker, lang: d.language, words }));

  const narration = entry.extras && entry.extras.narration;
  const end = h('div', { class: 'end-marker', 'aria-hidden': 'true' });
  const changedBox = h('div', { class: 'changed-marks' });
  let marks = null; // highlights, bookmarks, notes and glossary taps (views-marks.js)

  // "Previously…" for a reader back after a break: the summaries of the last few chapters (readers 13.3).
  const lastVisit = (placeOf(address) || {}).updated;
  const recap = recapFor(loaded.entries.chapters, entry.id, lastVisit, now());
  const recapBox = recap.length
    ? h('details', { class: 'card recap', open: true }, h('summary', {}, 'Previously…'), h('ul', { class: 'list' }, recap.map((c) => h('li', {}, h('strong', {}, entryLabel(c, words), ': '), c.summary))))
    : null;

  // Machine translation on this device, where the browser can (views-translate.js).
  // Not offered when the author asked reading apps not to translate the story. (Reading aloud always is.)
  const translation = !mayTranslate(d) ? null : translateTool({ address, d, textEl: text, words, topBlock: () => text.querySelector(`[data-paragraph="${topSpot().paragraph}"]`), relayout: () => pager && pager.layout(), restored: () => marks && marks.repaint() });

  // "Up next" at the end of the chapter: one tap on, the way to unlock, or all caught up.
  const nextCard = upNextCard({ address, d, entry, next, words, chapters: loaded.entries.chapters, complete: loaded.archivesLoaded, entries: loaded.entries.all, preview: loaded.preview });

  // The author's comments, with counts beside paragraphs (community §2). None if the novel has none.
  // A chapter the author removed is no longer public: no comments or reviews there (monetization 6.9).
  const comments = entry.removed ? null : commentsPanel({ address, d, entry, textEl: text, reveal: (el) => reveal(el), relayout: () => pager && pager.layout() });

  clear(
    page,
    header,
    recapBox,
    h(
      'div',
      { class: 'reader-tools' },
      narration && narration.url ? audioPlayer(narration.url, entry.source, `Recorded reading${narration.by ? ' by ' + narration.by : ''}`) : narration ? h('p', { class: 'muted small' }, 'A recorded reading comes with unlocking.') : null,
      isUnchecked(address) ? h('p', { class: 'warning small', role: 'note' }, UNCHECKED_WARNING) : got.fromCache && !loaded.preview ? h('p', { class: 'muted small' }, 'Reading the copy saved on this device.') : null,
      translation ? translation.button : null,
    ),
    translation ? translation.banner : null,
    listAltered ? h('p', { class: 'warning small', role: 'note' }, "These pictures couldn't be checked: the file that says how they should look isn't the one the author published. They may be changing it right now.") : null,
    h('div', { class: 'notes-before' }, notesBefore, voiceBox('before')),
    text,
    end,
    changedBox,
    h('div', { class: 'notes-after' }, notesAfter, voiceBox('after')),
    nextCard.el,
    comments ? comments.el : null,
    entry.removed ? null : reviewsSection(d, loaded.fetchedAddress, loaded.entries.chapters, words, { entryId: entry.id }),
    navRow(address, prev, next, words),
  );
  const autoButton = h('button', { type: 'button', class: 'auto-button', 'aria-pressed': 'false', 'aria-label': 'Scroll by itself', title: 'Scroll by itself (A)', onclick: () => (closeSheet(), toggleAuto()) }, icon('scroll'), 'Scroll by itself');
  const shareSpot = () => share(shareLink({ ...d, self: loaded.fetchedAddress }, { entry: entry.id, paragraph: topSpot().paragraph }), entry.title);
  const shareEntry = () => share(shareLink({ ...d, self: loaded.fetchedAddress }, { entry: entry.id }), entry.title);
  shell.fillBottom({ speechBar, addBookmark: () => marks && marks.addBookmark(), addNote: () => marks && marks.addNote(), autoButton, shareSpot, shareEntry });
  marks = enhanceChapter({ textEl: text, address, entry, novel: d, fetchedAddress: loaded.fetchedAddress, rtl: dir === 'rtl', chapters: loaded.entries.chapters, changedBox, onChange: () => shell.drawMarks(() => marks), reveal, topParagraph: () => topSpot().paragraph, position: () => fraction(), commentOn: comments && comments.openParagraph });

  // Page-turn mode (Aa → Reading → Turn pages): pager.js lays the chapter out as pages.
  let pager = null;
  let timer = null; // saving the place a moment after the reader stops moving
  let current = { paragraph: 1, within: 0 }; // kept up to date, so a change of text size keeps the place
  if (paged || (state.settings.layout === 'pages' && !strip)) {
    document.documentElement.classList.add('paged');
    document.body.classList.add('paged');
    const phone = () => matchMedia('(max-width: 48rem)').matches;
    if (phone()) document.body.classList.add('bars-hidden');
    const shapes = new Map(pictures.map((p) => [String(p.paragraph), p]));
    const comicOptions = {
      text,
      end,
      direction: turn,
      textDirection: dir,
      // A sheet of its own for what comes first, only when there is something to read on it.
      front: Boolean(recapBox || listAltered || narration || notesBefore.length || voiceNotes.some((v) => notePosition(v.position) === 'before') || isUnchecked(address)),
      twoPages: () => state.settings.comicPages !== 'one',
      // A picture's real shape counts, once it's there; until then, the one the list says.
      shapeOf: (el) => {
        const p = shapes.get(el.dataset.paragraph);
        return p ? { width: el.naturalWidth || p.width, height: el.naturalHeight || p.height, page: p.page } : null;
      },
    };
    if (paged) document.body.classList.add('comic-paged');
    pager = (paged ? createComicPager : createPager)(page, {
      ...(paged ? comicOptions : { dir }),
      onChange: (n, of, label) => {
        if (paged) shell.setPageNumber(label);
        else shell.setPageNumber(of > 1 ? `${n + 1} of ${of}` : '');
        if (!pager) return; // still being set up
        if (phone() && !shell.keepBars()) document.body.classList.add('bars-hidden');
        updateBars();
        clearTimeout(timer);
        timer = setTimeout(savePosition, 500);
        current = topSpot();
      },
      onEdge: (way) => {
        if (way === 'next' && next) go('read', { a: address, e: next.id });
        if (way === 'prev' && prev) go('read', { a: address, e: prev.id, at: 'end' });
      },
      onMiddleTap: () => document.body.classList.toggle('bars-hidden'),
      shouldIgnoreTap: () => shell.keepBars(),
    });
    pager.keepOnResize(() => {
      const el = text.querySelector(`[data-paragraph="${current.paragraph}"]`);
      return el && { el, within: current.within };
    });
  }

  // ---------- hands-free and keys: scrolling by itself, swipes, shortcuts, screen on ----------
  const linePx = () => parseFloat(getComputedStyle(text).lineHeight) || 28;
  const speed = () => state.settings.autoScrollSpeed;
  const speedWords = () => (pager ? `A page every ${Math.round(msPerPage(speed(), page.clientHeight / linePx()) / 1000)} s` : `${speed()} lines a minute`);
  const speedText = h('span', { class: 'auto-speed', 'aria-live': 'polite' });
  const pauseButton = h('button', { type: 'button', class: 'auto-pause', onclick: () => (auto.state === 'running' ? auto.pause() : auto.resume()) });
  const autoBar = h(
    'div',
    { class: 'autoscroll-bar', role: 'group', 'aria-label': 'Scrolling by itself', hidden: true, 'data-ui': '' },
    h('button', { type: 'button', 'aria-label': 'Slower', title: 'Slower (−)', onclick: () => changeSpeed(slowerSpeed) }, icon('minus')),
    speedText,
    h('button', { type: 'button', 'aria-label': 'Faster', title: 'Faster (+)', onclick: () => changeSpeed(fasterSpeed) }, icon('plus')),
    pauseButton,
    h('button', { type: 'button', 'aria-label': 'Stop scrolling by itself', title: 'Stop', onclick: () => auto.stop() }, icon('x')),
  );
  root.append(autoBar);
  auto = createAutoScroll({
    tick: pager
      ? pageTurner({ speed, pageLines: () => page.clientHeight / linePx(), turn: () => pager.page < pager.pages - 1 && pager.next() })
      : scrollMover({ speed, linePx, atEnd: () => end.getBoundingClientRect().top < window.innerHeight - 48 || window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2 }),
    onState: (s) => {
      autoBar.hidden = s === 'stopped';
      autoButton.setAttribute('aria-pressed', String(s !== 'stopped'));
      clear(pauseButton, icon(s === 'paused' ? 'play' : 'pause', 'solid'));
      pauseButton.setAttribute('aria-label', s === 'paused' ? 'Go on' : 'Pause');
      speedText.textContent = speedWords();
      if (s === 'running') {
        document.body.classList.add('bars-hidden');
        userMoved = true;
      }
      if (s === 'stopped') document.body.classList.remove('bars-hidden');
    },
  });
  function toggleAuto() {
    if (auto.state === 'stopped') {
      speaker.stop();
      auto.start();
    } else auto.stop();
  }
  function changeSpeed(change) {
    updateSettings({ autoScrollSpeed: change(speed()) });
    speedText.textContent = speedWords();
  }
  // A finger on the screen holds it still; it goes on a moment after the finger lifts.
  let held = false;
  let resumeTimer = null;
  const hold = (ev) => {
    if (ev.target.closest && ev.target.closest('.autoscroll-bar')) return;
    clearTimeout(resumeTimer);
    if (auto.state === 'running') {
      auto.pause();
      held = true;
    }
    if (ev.type === 'wheel') letGo();
  };
  const letGo = () => {
    if (!held) return;
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => {
      held = false;
      auto.resume();
    }, 1500);
  };
  window.addEventListener('touchstart', hold, { passive: true });
  window.addEventListener('touchend', letGo, { passive: true });
  window.addEventListener('wheel', hold, { passive: true });

  // Scroll mode: a sideways swipe goes to the next or previous chapter (pages: pager.js turns pages).
  const goNext = () => next && go('read', { a: address, e: next.id });
  const goPrev = () => prev && go('read', { a: address, e: prev.id });
  const stopSwipes = pager ? () => {} : watchSwipes(page, { rtl: turn === 'rtl', onSwipe: (way) => (way === 'next' ? goNext() : goPrev()) });

  // Down (or up) a screen, keeping two lines from the last screen.
  function scrollScreen(way) {
    const bars = document.body.classList.contains('bars-hidden') ? 0 : (document.querySelector('.reader-bar')?.offsetHeight || 0) + (document.querySelector('.reader-bottom')?.offsetHeight || 0);
    window.scrollBy({ top: way * Math.max(80, window.innerHeight - bars - 2 * linePx()), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  const ACTIONS = {
    forward: () => (pager ? pager.next() : goNext()),
    back: () => (pager ? pager.prev() : goPrev()),
    'screen-forward': () => (pager ? pager.next() : scrollScreen(1)),
    'screen-back': () => (pager ? pager.prev() : scrollScreen(-1)),
    bookmark: () => marks.addBookmark(),
    listen: speechAvailable() ? toggleListening : null,
    autoscroll: toggleAuto,
    faster: () => (auto.state !== 'stopped' ? changeSpeed(fasterSpeed) : paged && pager.zoomBy(1.5)),
    slower: () => (auto.state !== 'stopped' ? changeSpeed(slowerSpeed) : paged && pager.zoomBy(1 / 1.5)),
    fullscreen: canFullScreen() ? toggleFullScreen : null,
    contents: () => shell.openContents(),
    shortcuts: () => showShortcuts(words),
  };
  const onKey = (ev) => {
    const run = ACTIONS[keyAction(ev, { rtl: turn === 'rtl' })];
    if (!run) return;
    ev.preventDefault();
    run();
  };
  document.addEventListener('keydown', onKey);

  // Keep the screen on while reading (Settings), longer while reading aloud or scrolling by itself.
  let screenKeeper = null;
  const keepScreen = () => {
    if (screenKeeper) screenKeeper.stop();
    screenKeeper = state.settings.keepScreenOn && canKeepScreenOn() ? keepScreenOn({ busy: () => auto.state === 'running' || speechBar.dataset.state === 'playing' }) : null;
  };
  keepScreen();

  // Pictures keep their space while loading: the one the list says, or else 4:3. Then they take their real
  // shape, and nothing jumps: the reader stays on the same paragraph.
  let userMoved = false;
  let anchorTarget = null;
  const settle = (img) => {
    const before = img.getBoundingClientRect();
    if (paged) {
      img.setAttribute('data-loaded', '');
      const [w, hi] = [Number(img.getAttribute('width')), Number(img.getAttribute('height'))];
      if (!w || !hi || Math.abs(w * img.naturalHeight - hi * img.naturalWidth) > img.naturalWidth) pager.layout(); // not the shape the list says
      return;
    }
    if (img.naturalWidth) img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
    img.setAttribute('data-loaded', '');
    const grew = img.getBoundingClientRect().height - before.height;
    if (Math.abs(grew) < 0.5) return;
    if (pager) pager.layout();
    if (anchorTarget && !userMoved) restoreAnchor(anchorTarget);
    else if (!pager && before.bottom <= topOffset() && !CSS.supports('overflow-anchor', 'auto')) window.scrollBy({ top: grew, behavior: 'instant' }); // other browsers do this themselves
  };
  loader = pictures.some(later) && state.settings.pictures ? createPictureLoader({ root: pager ? page : null, rtl: turn === 'rtl', mark: textMark(entry), onShown: settle }) : null;
  for (const img of text.querySelectorAll('img:not([data-later])')) {
    if (img.complete) settle(img);
    else img.addEventListener('load', () => settle(img), { once: true });
  }

  // ---------- reading position (readers 3.4), progress bar, minutes left ----------
  const totalWords = entry.word_count || textStats(got.text).words;
  const paragraphs = () => text.querySelectorAll('[data-paragraph]');
  function fraction() {
    if (pager) return pager.fraction();
    const rect = text.getBoundingClientRect();
    const total = rect.height - window.innerHeight * 0.5;
    return total <= 0 ? 1 : Math.min(1, Math.max(0, -rect.top / total));
  }
  // The paragraph at the top of the screen (or page), and how far into it the reader is (0–1).
  function topSpot() {
    if (!pager) return scrollTopParagraph(text);
    const top = pager.topBlock(paragraphs());
    return top ? { paragraph: Number(top.el.dataset.paragraph), within: top.within } : { paragraph: 1, within: 0 };
  }
  // Show an element: scroll to it, or turn to its page.
  function reveal(el, within = 0) {
    if (pager) return pager.reveal(el, within);
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return true;
  }
  // Reading time and words for "Your reading" (views-stats.js).
  const counting = startCounting({ address, entry, totalWords, busy: () => auto.state === 'running' || speaker.state === 'playing' });
  const savePosition = () => {
    const position = fraction();
    counting.progress(position);
    const t = now();
    // In the Library whether or not the reader follows this novel, so Home, the backup and their account
    // have it. A preview from a writing desk isn't theirs to keep: its place stays on this device.
    if (loaded.preview) state.local.places[address] = L.makeProgress({ entry: entry.id, position, number: entry.number, now: t });
    else updateLibrary((lib) => L.setProgress(lib, address, { entry: entry.id, position, number: entry.number, now: t, title: d.title }));
    // The exact paragraph, and how far into it, so the place comes back precisely on this device.
    state.local.anchors = { ...(state.local.anchors || {}), [address]: { entry: entry.id, ...topSpot() } };
    saveLocalState();
  };
  function restoreAnchor(a) {
    const el = text.querySelector(`[data-paragraph="${a.paragraph}"]`);
    if (!el) return false;
    if (pager) return pager.reveal(el, a.within || 0);
    const rect = el.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + rect.top + (a.within || 0) * rect.height - topOffset(), behavior: 'instant' });
    return true;
  }
  function updateBars() {
    shell.setProgress(fraction(), comic ? null : totalWords);
  }

  let lastY = window.scrollY;
  let ticking = false;
  const onScroll = () => {
    clearTimeout(timer);
    timer = setTimeout(savePosition, 800);
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      updateBars();
      current = topSpot();
      // Slim bars hide while reading down and come back when scrolling up.
      const y = window.scrollY;
      if (!shell.keepBars() && y > lastY + 6 && y > 160) document.body.classList.add('bars-hidden');
      else if (y < lastY - 6 || y < 80) document.body.classList.remove('bars-hidden');
      lastY = y;
    });
  };
  const markMoved = () => (userMoved = true);
  const MOVES = ['wheel', 'touchmove', 'keydown', 'mousedown'];
  // A tap on the text (not a selection, highlight or name) shows or hides the bars. (Pages: pager.js.)
  const onTap = (ev) => {
    if (pager || ev.target.closest('button, a, [data-ui]')) return;
    setTimeout(() => {
      const sel = getSelection();
      if (sheetOpen() || (sel && !sel.isCollapsed)) return;
      document.body.classList.toggle('bars-hidden');
    }, 0);
  };
  text.addEventListener('click', onTap);

  // Changing the look keeps the same paragraph on screen; switching scroll and pages redraws the chapter.
  const LOOK = new Set(['font', 'textSize', 'lineHeight', 'width', 'paragraphs', 'justify']);
  const onSettings = (ev) => {
    if (ev.detail.includes('keepScreenOn')) keepScreen();
    if (ev.detail.includes('comicPages') && paged && state.settings.comicPages !== 'scroll') return pager.layout(); // one or two
    if (ev.detail.includes('layout') || (ev.detail.includes('comicPages') && comic === 'pages')) {
      savePosition();
      renderReader(root, { a: address, e: entry.id, ok: params.ok });
      return;
    }
    if (!ev.detail.some((k) => LOOK.has(k))) return;
    const keep = current;
    requestAnimationFrame(() => {
      if (pager) pager.layout();
      restoreAnchor(keep);
      updateBars();
    });
  };
  window.addEventListener('osr-settings', onSettings);

  // Finished = the end of the text came into view.
  const observer = new IntersectionObserver((items) => {
    if (!items.some((i) => i.isIntersecting)) return;
    if (loaded.preview) return; // the author looking at their own story
    counting.finished();
    const f = L.findFollow(state.lib, address);
    const before = Boolean(f && L.isRead(f, entry));
    if (!before) updateLibrary((lib) => L.markRead(lib, address, entry, loaded.entries.chapters, { now: now(), title: d.title, complete: loaded.archivesLoaded }), { reason: 'finished' });
    nextCard.finished(!before);
  }, { rootMargin: '100000px 0px 0px 0px' }); // or was passed in one jump (above the screen counts too)

  // Where to start: a mark, a shared paragraph, the end (coming back from the next chapter), the exact
  // saved paragraph, or the saved fraction.
  const place = placeOf(address);
  const anchor = state.local.anchors && state.local.anchors[address];
  requestAnimationFrame(() => {
    const target = params.p && text.querySelector(`[data-paragraph="${Number(params.p)}"]`);
    if (params.mark && marks.jumpTo(params.mark)) {
      // opened from "My highlights and notes": show that mark
    } else if (target) {
      target.classList.add('highlight');
      // From "Find in this novel": mark the words found, too.
      if (params.q && canMarkSentences()) {
        const hit = findAll(speakableText(target), params.q)[0];
        const range = hit && textRange(target, hit.start, hit.end);
        if (range) CSS.highlights.set('osr-found', new Highlight(range));
      }
      reveal(target);
    } else if (params.at === 'end') {
      if (pager) pager.last();
      else window.scrollTo(0, window.scrollY + text.getBoundingClientRect().bottom - window.innerHeight * 0.6);
    } else if (anchor && anchor.entry === entry.id && place && place.entry === entry.id) {
      anchorTarget = anchor;
      restoreAnchor(anchor);
    } else if (place && place.entry === entry.id && place.position > 0) {
      if (pager) pager.toFraction(place.position);
      else {
        const rect = text.getBoundingClientRect();
        window.scrollTo(0, window.scrollY + rect.top + place.position * (rect.height - window.innerHeight * 0.5));
      }
    } else if (pager) pager.first();
    else window.scrollTo(0, 0);
    lastY = window.scrollY;
    current = topSpot();
    updateBars();
    savePosition();
    // From here on the pictures come, the ones on screen first.
    if (loader) for (const img of text.querySelectorAll('img[data-later]')) loader.add(img, known.get(Number(img.dataset.paragraph)));
    if (!pager) window.addEventListener('scroll', onScroll, { passive: true });
    for (const ev of MOVES) window.addEventListener(ev, markMoved, { passive: true });
    observer.observe(end);
    nextTimer = setTimeout(() => saveNext(address, next), 1500);
    if (takeListenOn(address, entry.id) && speechAvailable()) startListening({ fromTop: true });
  });

  busy = () => speechBar.dataset.state !== 'stopped' || auto.state !== 'stopped';
  keepPlace = savePosition;
  redrawIfNeeded();

  let nextTimer;
  active = () => {
    clearTimeout(timer);
    clearTimeout(nextTimer);
    clearTimeout(resumeTimer);
    auto.stop();
    autoBar.remove();
    if (screenKeeper) screenKeeper.stop();
    stopSwipes();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('touchstart', hold);
    window.removeEventListener('touchend', letGo);
    window.removeEventListener('wheel', hold);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('osr-settings', onSettings);
    for (const ev of MOVES) window.removeEventListener(ev, markMoved);
    observer.disconnect();
    if (loader) loader.stop();
    counting.stop();
    if (translation) translation.stop();
    speaker.stop();
    if (canMarkSentences()) CSS.highlights.delete('osr-found');
    if (stopMedia) stopMedia();
    marks.cleanup();
    if (pager) pager.destroy();
    shell.cleanup();
  };
}

const topOffset = () => (document.body.classList.contains('bars-hidden') ? 16 : (document.querySelector('.reader-bar')?.offsetHeight || 56) + 12);

// Scroll mode: the first paragraph at the top of the screen, and how far into it the reader is (0–1).
function scrollTopParagraph(text) {
  const line = topOffset();
  for (const el of text.querySelectorAll('[data-paragraph]')) {
    const r = el.getBoundingClientRect();
    if (r.bottom > line) return { paragraph: Number(el.dataset.paragraph), within: r.height ? Math.min(1, Math.max(0, (line - r.top) / r.height)) : 0 };
  }
  return { paragraph: 1, within: 0 };
}

// The distraction-free frame around a chapter: slim top bar, progress line, bottom controls,
// and the chapters / highlights panels (side columns on wide screens, drawers on small ones).
function readerShell({ address, d, entry, words, prev, next, loaded, root, preview }) {
  document.body.classList.add('reading');
  document.body.classList.remove('bars-hidden');
  const fill = h('span');
  const progress = h('div', { class: 'read-progress', role: 'progressbar', 'aria-label': `Progress through this ${words.one}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, fill);
  const minutesEl = h('span', { class: 'minutes-left', 'aria-live': 'off' });
  const backdrop = h('div', { class: 'panel-backdrop', hidden: true, onclick: () => closePanels() });

  const panelHead = (title, panel) => h('div', { class: 'panel-head' }, h('h2', {}, title), h('button', { type: 'button', class: 'icon-button panel-close', 'aria-label': 'Close', onclick: () => closePanels() }, icon('x')));

  // Chapters panel: made when it's opened, around the chapter on screen. A novel can have thousands.
  const contents = h('div', {});
  const toc = h('aside', { class: 'side-panel toc', 'aria-label': words.Many }, panelHead(words.Many), h('p', { class: 'small' }, h('a', { href: link('novel', { a: address }) }, d.title)), contents);
  async function openContents() {
    if (!contents.childNodes.length) {
      if (!loaded.archivesLoaded) {
        clear(contents, h('p', { class: 'muted small' }, 'Opening…'));
        const whole = await getNovel(address, { withArchives: true });
        if (!whole.error) loaded = whole;
      }
      clear(contents, chapterList({ address, d, entry, words, chapters: inReadingOrder(loaded.entries) }));
    }
    openPanel(toc);
  }

  // Highlights and notes panel (filled once the chapter's marks are known)
  const marksBody = h('div', {});
  const marksPanel = h('aside', { class: 'side-panel marks-panel', 'aria-label': 'Your highlights and notes' }, panelHead('Your marks'), marksBody);

  let opener = null; // focus goes back here when a panel closes
  function openPanel(p) {
    closePanels();
    opener = document.activeElement;
    p.classList.add('open');
    backdrop.hidden = false;
    document.body.classList.remove('bars-hidden');
    const here = p.querySelector('[aria-current="true"]');
    if (here) p.scrollTop += here.getBoundingClientRect().top - p.getBoundingClientRect().top - p.clientHeight / 2;
    // The panel can take the focus once it has begun to slide in (it's hidden until then).
    requestAnimationFrame(() => requestAnimationFrame(() => (here || p.querySelector('a, button')).focus({ preventScroll: true })));
  }
  function closePanels() {
    const inside = [toc, marksPanel].some((p) => p.contains(document.activeElement));
    toc.classList.remove('open');
    marksPanel.classList.remove('open');
    backdrop.hidden = true;
    if (inside) (opener && opener.isConnected && opener !== document.body ? opener : document.getElementById('main')).focus({ preventScroll: true });
    opener = null;
  }

  // Full screen hides the browser's own bars too (where the browser allows it; not on iPhone).
  const fullButton = canFullScreen() ? h('button', { type: 'button', class: 'icon-button full-toggle only-wide', title: 'Full screen (F)', onclick: () => toggleFullScreen() }, icon('expand')) : null;
  const onFullScreen = () => {
    if (!fullButton) return;
    clear(fullButton, icon(isFullScreen() ? 'shrink' : 'expand'));
    fullButton.setAttribute('aria-label', isFullScreen() ? 'Leave full screen' : 'Full screen');
  };
  onFullScreen();
  document.addEventListener('fullscreenchange', onFullScreen);

  const bar = h(
    'header',
    { class: 'reader-bar' },
    h('a', { class: 'button icon-button', href: link('novel', { a: address }), 'aria-label': `Back to ${d.title}` }, icon('back')),
    h('a', { class: 'bar-title', href: link('novel', { a: address }) }, h('strong', {}, d.title), h('span', {}, preview ? h('b', { class: 'preview-word' }, 'Preview · ') : null, entryLabel(entry, words), minutesEl)),
    fullButton,
    h('button', { type: 'button', class: 'icon-button panel-toggle', 'aria-label': words.Many, title: `${words.Many} (T)`, onclick: () => openContents() }, icon('list')),
  );

  let comic = false; // only pictures: nothing about letters
  let comicWithPages = false;
  const display = h('button', { type: 'button', class: 'aa-button', 'aria-label': 'Text and display', title: 'Text and display', onclick: () => openSheet(comic ? 'Display' : 'Text and display', sheetOptions({ class: 'display-sheet' }), readingControls({ comic, pages: comicWithPages })) }, 'Aa');
  const bottom = h('nav', { class: 'reader-bottom', 'aria-label': 'Reading controls' });
  const navLink = (target, label, arrow, cls) =>
    target
      ? h('a', { class: `button ${cls}`, href: link('read', { a: address, e: target.id }), 'aria-label': `${label}: ${target.title}`, title: `${label}: ${target.title}` }, icon(arrow))
      : h('span', { class: `button ${cls}`, 'aria-disabled': 'true', 'aria-label': `No ${label.toLowerCase()} ${words.one}` }, icon(arrow));

  // The chapter goes in .flow; in page-turn mode pager.js lays it out as pages.
  const pageFoot = h('div', { class: 'page-foot', 'aria-hidden': 'true' });
  const layout = h('div', { class: 'reader-layout' }, toc, h('article', { class: 'reader' }, h('div', { class: 'flow' })), marksPanel);
  clear(root, progress, bar, layout, pageFoot, bottom, backdrop);

  const onKey = (ev) => {
    if (ev.key === 'Escape') closePanels();
  };
  document.addEventListener('keydown', onKey);

  return {
    page: layout.querySelector('.flow'),
    // pages: it can be turned or scrolled. lettersToo: there is more text than pictures, so how letters look still matters.
    asComic({ pages, lettersToo }) {
      comicWithPages = pages;
      if (lettersToo) return;
      comic = true;
      display.setAttribute('aria-label', 'Display');
      display.title = 'Display';
      clear(display, icon('sun'));
    },
    setPageNumber(words) {
      pageFoot.textContent = words;
    },
    openContents,
    fillBottom({ speechBar, addBookmark, addNote, autoButton, shareSpot, shareEntry }) {
      const row = (name, words2, onclick) => h('button', { type: 'button', onclick }, icon(name), words2);
      const then = (fn) => () => (closeSheet(), fn());
      const more = () =>
        openSheet(
          'More',
          h(
            'div',
            { class: 'menu more-menu' },
            row('pen', 'Add a note', then(addNote)),
            row('highlighter', 'Your highlights and notes', then(() => openPanel(marksPanel))),
            autoButton,
            canFullScreen() ? row(isFullScreen() ? 'shrink' : 'expand', isFullScreen() ? 'Leave full screen' : 'Full screen', then(toggleFullScreen)) : null,
            row('share', `Share this ${words.one}`, then(shareEntry)),
            row('link', 'Share this spot', then(shareSpot)),
          ),
          h('p', { class: 'muted small' }, 'Select any words to highlight, comment or share them.'),
        );
      const control = (cls, name, label, onclick, title) => h('button', { type: 'button', class: cls, 'aria-label': label, title: title || label, onclick }, icon(name));
      clear(
        bottom,
        navLink(prev, 'Previous', 'left', 'nav-prev'),
        h(
          'div',
          { class: 'bottom-group' },
          display,
          speechBar,
          control('quiet-while-speaking', 'bookmark', 'Bookmark this spot', addBookmark, 'Bookmark this spot (B)'),
          control('quiet-while-speaking', 'more', 'More', more),
        ),
        navLink(next, 'Next', 'right', 'nav-next'),
      );
    },
    drawMarks(getMarks) {
      const list = M.annotationsFor(state.lib, address, entry.id).filter((a) => M.shownAs(a));
      const KIND = { highlight: 'Highlight', bookmark: 'Bookmark', note: 'Note' };
      clear(
        marksBody,
        list.length
          ? h(
              'ul',
              { class: 'panel-marks' },
              list.map((a) =>
                h(
                  'li',
                  {},
                  h(
                    'button',
                    { type: 'button', class: M.shownAs(a) === 'highlight' ? `mark-${M.colorOf(a)}` : '', onclick: () => { closePanels(); const m = getMarks(); if (m) m.jumpTo(a.id); } },
                    h('span', { class: 't' }, KIND[M.shownAs(a)]),
                    a.quote ? h('span', { class: 'q' }, a.quote.exact) : M.shownAs(a) === 'bookmark' ? h('span', { class: 'q' }, `${Math.round((a.position || 0) * 100)}% through`) : null,
                    a.note ? h('span', { class: 'n' }, a.note) : null,
                  ),
                ),
              ),
            )
          : h('p', { class: 'muted small' }, `Nothing marked in this ${words.one} yet. Select words to highlight them, or bookmark your spot.`),
        h('p', { class: 'small' }, h('a', { href: link('marks', { a: address }) }, 'All marks in this novel')),
      );
    },
    setProgress(f, totalWords) {
      fill.style.width = `${Math.round(f * 1000) / 10}%`;
      progress.setAttribute('aria-valuenow', String(Math.round(f * 100)));
      if (totalWords === null) {
        minutesEl.textContent = f >= 0.995 ? ' · Finished' : ` · ${Math.round(f * 100)}%`; // a comic: nobody knows how long a picture takes
        return;
      }
      const left = Math.round((totalWords * (1 - f)) / wordsPerMinute(d.language));
      minutesEl.textContent = f >= 0.995 ? ' · Finished' : left < 1 ? ' · Less than a minute left' : ` · ${left} min left`;
    },
    keepBars: () => sheetOpen() || toc.classList.contains('open') || marksPanel.classList.contains('open'),
    cleanup() {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullScreen);
      document.body.classList.remove('reading', 'bars-hidden', 'paged');
      document.documentElement.classList.remove('paged');
      document.body.classList.remove('comic-paged');
    },
  };
}

// The chapters around the one on screen, with buttons for the ones before and after.
const LIST_STEP = 100;
function chapterList({ address, d, entry, words, chapters }) {
  const follow = L.findFollow(state.lib, address);
  const at = Math.max(0, chapters.findIndex((c) => c.id === entry.id));
  let from = Math.max(0, at - LIST_STEP);
  let to = Math.min(chapters.length, at + LIST_STEP);
  const list = h('ol', { class: 'toc-list' });
  const row = (c) => {
    const read = follow && L.isRead(follow, c);
    return h(
      'li',
      { class: read ? 'read' : '' },
      h('a', { href: link('read', { a: address, e: c.id }), 'aria-current': c.id === entry.id ? 'true' : null }, h('span', { class: 'num' }, c.label ? '' : typeof c.number === 'number' ? String(c.number) : ''), h('span', { class: 't' }, c.label ? `${c.label}: ${c.title}` : c.title, c.removed ? h('span', { class: 'muted small' }, ' (removed by the author)') : null), isLocked(c) && !c.contentAddress ? h('span', { role: 'img', 'aria-label': 'Locked' }, icon('lock')) : read ? h('span', { class: 'read-mark', role: 'img', 'aria-label': 'Read' }, icon('check')) : null),
    );
  };
  const draw = () => {
    const items = [];
    if (from > 0) items.push(more(`Earlier ${words.many}`, () => (from = Math.max(0, from - LIST_STEP))));
    let volume = from > 0 ? chapters[from - 1].volume : null;
    for (const c of chapters.slice(from, to)) {
      if (c.volume && c.volume !== volume) {
        volume = c.volume;
        const v = (d.volumes || []).find((x) => x.id === c.volume);
        if (v) items.push(h('li', { class: 'vol' }, v.title));
      }
      items.push(row(c));
    }
    if (to < chapters.length) items.push(more(`Later ${words.many}`, () => (to = Math.min(chapters.length, to + LIST_STEP))));
    clear(list, items);
  };
  // The list stays where it is on the screen while it grows.
  const more = (label, grow) =>
    h('li', {}, h('button', {
      type: 'button',
      class: 'toc-more',
      onclick: () => {
        const panel = list.closest('.side-panel');
        const first = list.querySelector('a');
        const before = first.getBoundingClientRect().top;
        const href = first.getAttribute('href');
        grow();
        draw();
        const same = [...list.querySelectorAll('a')].find((a) => a.getAttribute('href') === href);
        if (panel && same) panel.scrollTop += same.getBoundingClientRect().top - before;
      },
    }, label));
  draw();
  return list;
}

function audioPlayer(url, base, label) {
  let address;
  try {
    address = new URL(url, base).href;
  } catch {
    return null;
  }
  if (!/^https?:/.test(address)) return null;
  const status = h('span', { class: 'muted small' });
  const audio = h('audio', { controls: true, preload: 'none', src: toNetwork(address), onerror: () => clear(status, " This recording couldn't be loaded.") });
  return h('div', { class: 'audio' }, h('p', { class: 'small' }, label), audio, status);
}

function speechControls(speaker, start, options) {
  if (!speechAvailable()) return h('button', { type: 'button', disabled: true, title: "This browser can't read aloud", 'aria-label': "This browser can't read aloud" }, icon('headphones'));
  const btn = (cls, onclick, name, label, solid) => h('button', { type: 'button', class: cls, onclick, 'aria-label': label, title: label }, icon(name, solid ? 'solid' : ''));
  return h(
    'div',
    { class: 'speech', 'data-state': 'stopped', role: 'group', 'aria-label': 'Read aloud' },
    btn('when-stopped', () => start(), 'headphones', 'Listen'),
    btn('when-playing', () => speaker.pause(), 'pause', 'Pause', true),
    btn('when-paused', () => speaker.resume(), 'play', 'Resume', true),
    btn('when-active', () => speaker.stop(), 'stop', 'Stop', true),
    btn('when-active listen-more', options, 'sliders', 'Listening options'),
  );
}

// The novel's cover, for the lock screen while listening.
function coverAddress(d, base) {
  if (typeof d.cover !== 'string') return null;
  try {
    const u = new URL(d.cover, base);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

// The "?" sheet: every keyboard shortcut.
function showShortcuts(words) {
  openSheet(
    'Keyboard shortcuts',
    h('dl', { class: 'shortcut-list' }, shortcutList(words).map(([keys, what]) => [h('dt', {}, keys.split(' ').map((k) => h('kbd', {}, k))), h('dd', {}, what)])),
  );
}

// The card at the end of a chapter. finished() is called once the end of the text has been seen.
function upNextCard({ address, d, entry, next, words, chapters, complete, entries, preview }) {
  const status = h('p', { class: 'up-next-done', 'aria-live': 'polite' });
  const what = upNext(next, d.language);
  const elsewhere = next && readElsewhere(next, d);
  const followRow = h('div', {});
  const noteRow = h('div', {}); // said once: where it's saved, and "want a message when…?" (views-saved.js)
  const drawFollow = () => {
    if (preview || L.isFollowing(state.lib, address)) return clear(followRow);
    clear(
      followRow,
      h('button', {
        type: 'button',
        onclick: () => {
          const t = now();
          updateLibrary((lib) => L.markRead(L.follow(lib, address, { title: d.title, now: t }), address, entry, chapters, { now: t, complete }), { reason: 'finished' });
          const note = followedNote(nextToCome(d, chapters, words));
          if (note) clear(noteRow, note);
          else toast('In your Library.');
          drawFollow();
          card.finished(true);
        },
      }, icon('plus'), `Follow for new ${words.many}`),
    );
  };
  drawFollow();
  const back = h('a', { class: 'up-next-back small', href: link('novel', { a: address }) }, `Back to ${d.title}`);
  let body;
  if (what.kind === 'caught-up') {
    const ended = d.status === 'completed';
    const soon = ended ? null : nextWords(d, { one: words.one, have: entries.map((e) => e.id) }) || scheduleWords(d);
    body = [h('h2', {}, ended ? 'The end' : "You're all caught up"), h('p', { class: 'muted' }, ended ? `You finished ${d.title}.` : soon || (L.isFollowing(state.lib, address) ? `New ${words.many} will show up in your Library.` : `This is the latest ${words.one}.`))];
  } else {
    body = [
      h('p', { class: 'up-next-label' }, ['Up next', labelAbove(next, words)].filter(Boolean).join(' · ')),
      h('h2', {}, next.title),
      what.minutes ? h('p', { class: 'muted' }, `${what.minutes} min read`) : null,
      h('a', { class: 'button primary up-next-go', href: link('read', { a: address, e: next.id }), rel: 'next' }, what.kind === 'read' ? 'Keep reading' : elsewhere ? 'See where to read it' : [icon('lock'), Date.parse(next.free_on) > Date.now() ? `Free on ${formatDate(next.free_on)}, or unlock it` : 'See how to unlock it'], what.kind === 'read' ? icon('forward') : null),
    ];
  }
  const el = h('section', { class: 'up-next tone', 'aria-label': what.kind === 'caught-up' ? 'All caught up' : 'Up next' }, status, body, followRow, noteRow, back);
  tint(el, coverAddress(d, address), d.title || '');
  const card = {
    el,
    // justNow: marked read on this visit (else it was read before).
    finished(justNow) {
      const f = L.findFollow(state.lib, address);
      if (f && L.isRead(f, entry)) clear(status, icon('check'), justNow ? `${entryLabel(entry, words)} done` : 'You’ve read this');
      if (justNow && !noteRow.firstChild) clear(noteRow, savedNote('finished'));
    },
  };
  return card;
}

function navRow(address, prev, next, words) {
  return h(
    'nav',
    { class: 'chapter-nav', 'aria-label': words.Many },
    prev ? h('a', { class: 'button', href: link('read', { a: address, e: prev.id }), rel: 'prev' }, icon('left'), 'Previous') : h('span'),
    h('a', { href: link('novel', { a: address }) }, `All ${words.many}`),
    next ? h('a', { class: 'button', href: link('read', { a: address, e: next.id }), rel: 'next' }, 'Next', icon('right')) : h('span'),
  );
}

// What each way of unlocking does at the author's site (connect.js), and the words on its button.
const TRIP = {
  chapter: (entry) => ({ action: 'unlock', entry: entry.id, label: 'Buy this one' }),
  subscription: (entry, o) => ({ action: 'unlock', entry: entry.id, offer: o.id, label: 'Join' }),
  pass: (entry, o) => ({ action: 'unlock', entry: entry.id, offer: o.id, label: 'Get it' }),
  bundle: (entry, o) => ({ action: 'unlock', entry: entry.id, offer: o.id, label: 'Buy the set' }),
  book: (entry, o) => ({ action: 'unlock', entry: entry.id, offer: o.id, label: 'Buy the book' }),
  wait: (entry, o) => ({ action: 'unlock', entry: entry.id, offer: o.id, label: 'Read it free' }),
};

// A locked chapter: when it's free for everyone, the simplest way to read it now, then the other ways.
// reader: what the author's site says about this reader, if they have a personal copy.
function lockedPanel(address, d, entry, words, reader) {
  const locale = navigator.language;
  const guess = guessCurrency(locale);
  const prefs = { locale, currency: state.settings.currency || guess.currency, region: guess.region };
  const connect = canConnect(address, d);
  const freeOn = Date.parse(entry.free_on) > Date.now() ? formatDate(entry.free_on, locale) : null;
  const waitUntil = reader && Date.parse(reader.wait_until) > Date.now() ? reader.wait_until : null;
  const options = (unknownAccess(entry) ? [] : unlockOptions(d, entry))
    .filter((o) => !(o.route === 'free_on' && freeOn))
    .map((o) => ({ o, words: describeOption(o, prefs) }))
    .filter((x) => x.words);
  for (const x of options) if (x.o.route === 'wait' && waitUntil) x.words.detail = `Your next one: ${whenWords(waitUntil)}`;
  // A free one right now first; else just this chapter; else whatever the author listed first.
  const best = options.find((x) => x.o.route === 'wait' && !waitUntil) || options.find((x) => x.o.route === 'chapter') || options[0];
  const rest = options.filter((x) => x !== best);
  const buy = (o, main) => {
    const make = connect && TRIP[o.route];
    if (!make || (o.offer && !o.offer.id) || (o.route === 'wait' && waitUntil)) return null;
    const { label, ...what } = make(entry, o.offer || {});
    return h('button', { type: 'button', class: main ? 'primary' : null, onclick: () => startTrip(address, d, what) }, label);
  };
  const gift = (o) => (connect && o.offer && o.offer.giftable && o.offer.id ? h('button', { type: 'button', class: 'gift-button', onclick: () => startTrip(address, d, { action: 'gift', offer: o.offer.id }) }, icon('gift'), 'Give as a gift') : null);
  const row = ({ o, words: w }, main) => {
    const actions = [buy(o, main), main ? null : gift(o)].filter(Boolean);
    return h(
      'li',
      { class: 'option' },
      h('span', { class: 'option-title' }, w.title),
      w.price ? h('span', { class: 'price' }, w.price) : null,
      w.detail ? h('span', { class: 'muted small option-detail' }, w.detail) : null,
      w.gift && !connect ? h('span', { class: 'tag' }, 'Can be a gift') : null,
      actions.length ? h('span', { class: 'option-actions' }, actions) : null,
    );
  };
  const elsewhere = best ? null : readElsewhere(entry, d);
  const signIn = options.some(({ o }) => o.route === 'wait') ? ' Free chapters need a sign-in there.' : '';
  const panel = h(
    'section',
    { class: 'locked-panel tone' },
    elsewhere ? null : icon('lock'),
    h('h2', {}, freeOn ? `Free for everyone on ${freeOn}` : elsewhere ? `This ${words.one} is on the author’s website` : `This ${words.one} is locked`),
    entry.summary ? h('p', { class: 'summary-teaser' }, entry.summary) : null,
    best
      ? [
          freeOn ? h('p', { class: 'locked-now' }, 'Or read it now:') : null,
          h('ul', { class: 'unlock-options' }, row(best, true)),
          rest.length ? h('details', { class: 'fold other-ways' }, h('summary', {}, 'Other ways'), h('ul', { class: 'unlock-options' }, rest.map((x) => row(x, false)))) : null,
          connect ? h('p', { class: 'muted small' }, `You pay on the author’s own site (${domainOf(address)}), then come straight back here.${signIn}`) : h('p', { class: 'muted small' }, 'You unlock it on the author’s own site.'),
        ]
      : elsewhere
        ? h('p', {}, h('a', { class: 'button primary', href: elsewhere, target: '_blank', rel: 'noopener' }, `Read it on ${domainOf(elsewhere)}`))
        : freeOn ? null : h('p', {}, 'There’s no way to unlock this one yet.'),
    elsewhere && !connect ? null : h(
      'p',
      { class: 'small locked-more' },
      connect ? [h('span', {}, 'Bought it before? '), restoreButton(address, d, 'Restore access')] : 'Already unlocked it? ',
      h('a', { href: link('open') }, connect ? 'Paste an unlock or gift link' : 'Paste the unlock link you were given'),
    ),
  );
  return tint(panel, coverAddress(d, address), d.title || '');
}

export { quoteAllowed };
