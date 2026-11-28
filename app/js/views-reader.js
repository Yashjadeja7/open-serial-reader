// Reading a chapter (app-maker steps 4–6): warnings first, safe text, author notes, audio extras,
// read-aloud, reading position, "read" marks, share links, and every unlock option for locked chapters.

import { h, clear } from './dom.js';
import { state, now, link, go, message, updateLibrary, updateSettings, saveLocalState, getNovel } from './app.js';
import * as L from './library.js';
import { kindWords, ratingInfo, textDirection, entryLabel, neighbours, nextAfterDeleted, isLocked, unknownAccess, notePosition } from './novel.js';
import { loadChapterText } from './service.js';
import { toNetwork } from './net.js';
import { buildText, buildNote } from './text-view.js';
import { shareLink, quoteAllowed } from './lib/share.js';
import { unlockOptions } from './lib/offers.js';
import { describeOption, formatDate, guessCurrency } from './money.js';
import { Reader, speechAvailable } from './speech.js';
import { loadingView, problemView, adultGate, share } from './views-novel.js';
import { isUnchecked, UNCHECKED_WARNING } from './bundle-view.js';

let active = null; // cleanup for the chapter on screen

export function leaveReader() {
  if (active) active();
  active = null;
}

export async function renderReader(root, params) {
  leaveReader();
  const address = params.a;
  loadingView(root);
  let loaded = await getNovel(address);
  if (loaded.error) return problemView(root, loaded.error);
  if (loaded.gone) return go('novel', { a: address });
  if (ratingInfo(loaded.data.rating).adult && !state.settings.showAdult) return adultGate(root, () => renderReader(root, params));

  if (params.first && loaded.data.archives && !loaded.archivesLoaded) loaded = await getNovel(address, { withArchives: true });
  let entry = params.first ? loaded.entries.chapters[0] : loaded.entries.all.find((e) => e.id === params.e);
  if (!entry && loaded.data.archives && !loaded.archivesLoaded) {
    loaded = await getNovel(address, { withArchives: true }); // an older chapter: load the archives
    entry = loaded.entries.all.find((e) => e.id === params.e);
  }
  const words = kindWords(loaded.data.kind);
  if (!entry || (entry.type && !['chapter', 'extra', 'notice'].includes(entry.type))) {
    // The chapter was deleted while being read: move to the next one by number (core 3.2.4).
    // The number comes from the saved reading position (readers 3.4), or else from what this app saw before.
    const saved = L.findFollow(state.lib, address)?.progress || state.local.places[address];
    const fromPlace = saved && saved.entry === params.e ? saved.number : undefined;
    const old = fromPlace ?? (((state.local.meta[address] || {}).entries || []).find((e) => e.id === params.e) || {}).number;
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
  const { prev, next } = neighbours(loaded.entries.chapters, entry.id);
  const follow = L.findFollow(state.lib, address);
  const page = h('article', { class: 'reader', dir, lang: d.language || null });

  const header = h(
    'header',
    { class: 'reader-head' },
    h('p', {}, h('a', { href: link('novel', { a: address }) }, '← ', d.title)),
    h('p', { class: 'muted' }, entryLabel(entry, words)),
    h('h1', {}, entry.title),
    h('p', { class: 'muted small' }, formatDate(entry.published), entry.word_count ? ` · ${entry.word_count} words` : '', entry.draft ? h('span', { class: 'tag draft' }, ' Draft: not published yet') : null),
    entry.revision && entry.revision.major ? h('p', { class: 'tag' }, `Revised${entry.revision.note ? ': ' + entry.revision.note : ''}`) : null,
  );

  // Locked: show every way to get it (monetization §3). No payments in this app yet.
  if (!entry.contentAddress) {
    clear(root, page);
    page.append(header, lockedPanel(address, d, entry, words), navRow(address, prev, next, words));
    return;
  }

  // Warnings for this chapter come before the text (core 6.3).
  const warnings = Array.isArray(entry.warnings) ? entry.warnings : [];
  if (warnings.length && !params.ok) {
    clear(root, page);
    page.append(header, h('div', { class: 'card' }, h('h2', {}, 'Before you read'), h('p', {}, `This ${words.one} contains: ${warnings.join(', ')}.`), h('button', { type: 'button', class: 'primary', onclick: () => go('read', { ...params, ok: '1' }) }, 'Continue to the text'), ' ', h('a', { href: link('novel', { a: address }) }, 'Go back')));
    return;
  }

  clear(root, page);
  page.append(header, h('p', { class: 'muted' }, 'Loading…'));
  const got = await loadChapterText(entry);
  if (got.error) {
    clear(page, header, h('p', { class: 'problem', role: 'alert' }, message(got.error)), navRow(address, prev, next, words));
    return;
  }

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const textOpts = { chapterAddress: entry.contentAddress, imageSrc: toNetwork, pictures: state.settings.pictures, holdAnimated: reduce };
  const blocks = buildText(document, got.text, textOpts);
  const text = h('div', { class: 'chapter-text' }, blocks);
  text.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-src]');
    if (b) b.parentElement.replaceChildren(h('img', { src: b.dataset.src, alt: b.dataset.alt }));
  });

  const notes = (Array.isArray(entry.extras?.notes) ? entry.extras.notes : []).filter((n) => n && typeof n.text === 'string');
  const noteBox = (n) => h('details', { class: 'author-note', open: true }, h('summary', {}, "Author's note"), h('div', { class: 'note-text' }, buildNote(document, n.text, textOpts)));
  const notesBefore = notes.filter((n) => notePosition(n.position) === 'before').map(noteBox);
  const notesAfter = notes.filter((n) => notePosition(n.position) === 'after').map(noteBox);
  const voiceNotes = (Array.isArray(entry.extras?.voice_notes) ? entry.extras.voice_notes : []).filter((v) => v && v.url);
  const voiceBox = (pos) => voiceNotes.filter((v) => notePosition(v.position) === pos).map((v) => audioPlayer(v.url, entry.source, `${v.title || 'Voice note'}${v.by ? ' · ' + v.by : ''}`));

  const speaker = new Reader({ onState: (s) => updateSpeechButtons(s) });
  const speechBar = speechControls(speaker, () => speakItems(), d.language);
  function speakItems() {
    const els = [...page.querySelectorAll('.chapter-text > [data-paragraph]')];
    if (!state.settings.readNotesAloud) return els;
    return [...page.querySelectorAll('.note-text > *')].filter((e) => e.closest('.notes-before')).concat(els, [...page.querySelectorAll('.notes-after .note-text > *')]);
  }
  function updateSpeechButtons(s) {
    speechBar.dataset.state = s;
  }

  const narration = entry.extras && entry.extras.narration;
  const end = h('div', { class: 'end-marker', 'aria-hidden': 'true' });
  clear(
    page,
    header,
    h('div', { class: 'reader-tools' }, speechBar, displayPanel(), narration && narration.url ? audioPlayer(narration.url, entry.source, `Recorded reading${narration.by ? ' by ' + narration.by : ''}`) : narration ? h('p', { class: 'muted small' }, 'A recorded reading comes with unlocking.') : null, got.fromCache && isUnchecked(address) ? h('p', { class: 'warning small', role: 'note' }, UNCHECKED_WARNING) : got.fromCache ? h('p', { class: 'muted small' }, 'Reading the copy saved on this device.') : null),
    h('div', { class: 'notes-before' }, notesBefore, voiceBox('before')),
    text,
    end,
    h('div', { class: 'notes-after' }, notesAfter, voiceBox('after')),
    h('div', { class: 'share-row' }, h('button', { type: 'button', onclick: () => share(shareLink({ ...d, self: loaded.fetchedAddress }, { entry: entry.id }), entry.title) }, `Share this ${words.one}`), ' ', h('button', { type: 'button', onclick: () => share(shareLink({ ...d, self: loaded.fetchedAddress }, { entry: entry.id, paragraph: topParagraph(text) }), entry.title) }, 'Share this spot')),
    navRow(address, prev, next, words),
  );

  // ---------- reading position (readers 3.4) ----------
  const followed = () => L.isFollowing(state.lib, address);
  const savePosition = () => {
    const rect = text.getBoundingClientRect();
    const total = rect.height - window.innerHeight * 0.5;
    const position = total <= 0 ? 1 : Math.min(1, Math.max(0, -rect.top / total));
    const t = now();
    if (followed()) updateLibrary((lib) => L.setProgress(lib, address, { entry: entry.id, position, number: entry.number, now: t }));
    else {
      state.local.places[address] = L.makeProgress({ entry: entry.id, position, number: entry.number, now: t });
      saveLocalState();
    }
  };
  let timer = null;
  const onScroll = () => {
    clearTimeout(timer);
    timer = setTimeout(savePosition, 800);
  };

  // Finished = the end of the text came into view.
  const observer = new IntersectionObserver((items) => {
    if (!items.some((i) => i.isIntersecting)) return;
    if (followed()) {
      const f = L.findFollow(state.lib, address);
      if (!L.isRead(f, entry)) updateLibrary((lib) => L.markRead(lib, address, entry, loaded.entries.chapters, { now: now() }));
    }
  });

  // Where to start: a shared paragraph, or the saved place in this chapter.
  const place = (follow && follow.progress) || state.local.places[address];
  requestAnimationFrame(() => {
    const target = params.p && text.querySelector(`[data-paragraph="${Number(params.p)}"]`);
    if (target) {
      target.classList.add('highlight');
      target.scrollIntoView({ block: 'center' });
    } else if (place && place.entry === entry.id && place.position > 0) {
      const rect = text.getBoundingClientRect();
      window.scrollTo(0, window.scrollY + rect.top + place.position * (rect.height - window.innerHeight * 0.5));
    } else window.scrollTo(0, 0);
    savePosition();
    window.addEventListener('scroll', onScroll, { passive: true });
    observer.observe(end);
  });

  active = () => {
    clearTimeout(timer);
    window.removeEventListener('scroll', onScroll);
    observer.disconnect();
    speaker.stop();
  };
}

// "Aa": text size and light/dark, right where the reader is.
function displayPanel() {
  const size = (d) => updateSettings({ textSize: Math.round(Math.min(1.6, Math.max(0.8, state.settings.textSize + d)) * 10) / 10 });
  return h(
    'details',
    { class: 'display-panel' },
    h('summary', { class: 'button', 'aria-label': 'Text size and colours' }, 'Aa'),
    h(
      'div',
      { class: 'display-options' },
      h('button', { type: 'button', onclick: () => size(-0.1), 'aria-label': 'Smaller text' }, 'A−'),
      h('button', { type: 'button', onclick: () => size(0.1), 'aria-label': 'Larger text' }, 'A+'),
      h('button', { type: 'button', onclick: () => updateSettings({ theme: 'light' }) }, 'Light'),
      h('button', { type: 'button', onclick: () => updateSettings({ theme: 'dark' }) }, 'Dark'),
    ),
  );
}

function topParagraph(text) {
  for (const el of text.querySelectorAll('[data-paragraph]')) if (el.getBoundingClientRect().bottom > 80) return Number(el.dataset.paragraph);
  return 1;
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

function speechControls(speaker, items, lang) {
  if (!speechAvailable()) return h('p', { class: 'muted small' }, "This browser can't read aloud.");
  const start = () => {
    const list = items();
    const from = Math.max(0, list.findIndex((el) => el.getBoundingClientRect().bottom > 80));
    speaker.start(list, { from, voiceName: state.settings.voice, lang, rate: state.settings.rate });
  };
  return h(
    'div',
    { class: 'speech', 'data-state': 'stopped', role: 'group', 'aria-label': 'Read aloud' },
    h('button', { type: 'button', class: 'when-stopped', onclick: start }, '▶ Read aloud'),
    h('button', { type: 'button', class: 'when-playing', onclick: () => speaker.pause() }, '❚❚ Pause'),
    h('button', { type: 'button', class: 'when-paused', onclick: () => speaker.resume() }, '▶ Resume'),
    h('button', { type: 'button', class: 'when-active', onclick: () => speaker.stop() }, '■ Stop'),
  );
}

function navRow(address, prev, next, words) {
  return h(
    'nav',
    { class: 'chapter-nav', 'aria-label': words.Many },
    prev ? h('a', { class: 'button', href: link('read', { a: address, e: prev.id }), rel: 'prev' }, '← Previous') : h('span'),
    h('a', { href: link('novel', { a: address }) }, `All ${words.many}`),
    next ? h('a', { class: 'button primary', href: link('read', { a: address, e: next.id }), rel: 'next' }, 'Next →') : h('span'),
  );
}

function lockedPanel(address, d, entry, words) {
  const locale = navigator.language;
  const guess = guessCurrency(locale);
  const prefs = { locale, currency: state.settings.currency || guess.currency, region: guess.region };
  const options = unknownAccess(entry) ? [] : unlockOptions(d, entry).map((o) => describeOption(o, prefs)).filter(Boolean);
  const giftable = options.some((o) => o.gift);
  return h(
    'section',
    { class: 'card locked-panel' },
    h('h2', {}, `🔒 This ${words.one} is locked`),
    options.length
      ? [
          h('p', {}, 'Ways to read it:'),
          h('ul', { class: 'unlock-options' }, options.map((o) => h('li', { class: 'option' }, h('span', { class: 'option-title' }, o.title), o.price ? h('span', { class: 'price' }, o.price) : null, o.detail ? h('span', { class: 'muted small option-detail' }, o.detail) : null, o.gift ? h('span', { class: 'tag' }, 'Can be a gift') : null))),
          h('p', { class: 'muted small' }, "You'll unlock it on the author's own site. Unlocking from inside this app is coming soon."),
          giftable ? h('p', { class: 'muted small' }, 'Someone can also give it to you as a gift.') : null,
        ]
      : h('p', {}, "This app can't unlock this one yet."),
    h('p', { class: 'small' }, 'Already unlocked it? ', h('a', { href: link('open') }, 'Paste the unlock link you were given')),
  );
}

export { quoteAllowed };
