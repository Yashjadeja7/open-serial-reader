// First lines: a deck of opening sentences, one at a time, with nothing to say whose they are. Swipe
// away the ones that don't pull you in; turn over the ones that do to meet the story.

import { h, clear, toast } from './dom.js';
import { state, now, link, go, updateLibrary, saveLocalState, getNovel } from './app.js';
import * as L from './library.js';
import { loadStories, oneOfEach, shuffled } from './stories.js';
import { listSearch } from './catalogs.js';
import { loadChapterText } from './service.js';
import { isLocked } from './novel.js';
import { buildText, speakableText } from './text-view.js';
import { firstLine } from './first-line.js';
import { coverImage, tint } from './covers.js';
import { icon } from './icons.js';

const DECK = 12;

// The start of a story's first chapter: { chapter, blocks } (its paragraphs as elements), or null if it
// can't be read (locked, gone, or one the author put a warning on).
export async function startOf(item) {
  const loaded = await getNovel(item.novel);
  if (loaded.error || loaded.gone) return null;
  let first = loaded.entries.chapters[0];
  if (loaded.data.archives && loaded.data.archives.length && !loaded.archivesLoaded) {
    const whole = await getNovel(item.novel, { withArchives: true });
    if (!whole.error) first = whole.entries.chapters[0];
  }
  if (!first || isLocked(first) || !first.contentAddress || (first.warnings || []).length) return null;
  const got = await loadChapterText(first, { novel: item.novel });
  if (got.error) return null;
  return { chapter: first, chapters: loaded.entries.chapters, blocks: buildText(document, got.text, { chapterAddress: first.contentAddress, imageSrc: (x) => x, pictures: false }) };
}

// The opening line of a story: worked out once, then remembered on this device.
export async function openingOf(item) {
  const known = (state.local.firstLines = state.local.firstLines || {});
  if (known[item.novel]) return known[item.novel];
  const start = await startOf(item);
  if (!start) return null;
  const line = firstLine(start.blocks.filter((b) => b.tagName === 'P' || b.tagName === 'BLOCKQUOTE').map((b) => speakableText(b)));
  if (!line) return null;
  known[item.novel] = line;
  saveLocalState();
  return line;
}

export async function linesDeck(seed) {
  const index = await loadStories();
  const all = listSearch(index, 'popular', { now: now(), showAdult: state.settings.showAdult, limit: 200 });
  return shuffled(oneOfEach((all && all.items) || []), seed).slice(0, DECK);
}

export async function renderLines(root) {
  document.body.classList.add('lines-open');
  const bars = h('div', { class: 'bars', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'lines-card', 'aria-live': 'polite' });
  const actions = h('div', { class: 'lines-actions' });
  const screen = h('div', { class: 'lines tone' }, h('div', { class: 'lines-top' }, h('h1', { class: 'visually-hidden' }, 'First lines'), bars, h('a', { class: 'button icon-button', href: '#/home', 'aria-label': 'Close' }, icon('x'))), stage, actions);
  tint(screen, null, 'First lines');
  clear(root, screen);
  const here = () => screen.isConnected;

  let deck = await linesDeck();
  let at = -1;
  let turned = false;
  const button = (cls, name, words, onclick) => h('button', { type: 'button', class: cls, onclick }, name ? icon(name) : null, words);
  const deal = () => {
    stage.style.transform = '';
    stage.style.opacity = '';
    stage.style.animation = 'none';
    void stage.offsetWidth; // start the entrance again
    stage.style.animation = '';
  };
  const paintBars = () => clear(bars, deck.map((_, i) => h('i', { class: i <= at ? 'on' : '' })));

  async function next() {
    at++;
    turned = false;
    paintBars();
    const item = deck[at];
    if (!item) return finished();
    clear(actions);
    const slow = setTimeout(() => here() && clear(stage, h('p', { class: 'muted' }, 'Finding a good one…')), 250);
    const line = await openingOf(item).catch(() => null);
    clearTimeout(slow);
    if (!here()) return;
    if (!line) {
      deck.splice(at, 1);
      at--;
      return next();
    }
    if (deck[at + 1]) openingOf(deck[at + 1]).catch(() => null); // the next one is ready when it's wanted
    tint(screen, item.cover, item.title);
    clear(stage, h('blockquote', { class: line.length > 170 ? 'long' : '' }, line));
    deal();
    clear(actions, button('', 'x', 'Skip', () => away(-1)), button('primary', 'refresh', 'Turn it over', reveal));
  }

  function reveal() {
    if (turned || !deck[at]) return;
    turned = true;
    const item = deck[at];
    const saved = () => L.isFollowing(state.lib, item.novel);
    const save = button('', saved() ? 'check' : 'plus', saved() ? 'Saved' : 'Save', () => {
      const t = now();
      if (!saved()) updateLibrary((lib) => L.follow(lib, item.novel, { title: item.title, now: t }));
      clear(save, icon('check'), 'Saved');
      toast(`${item.title} is in your Library.`);
    });
    clear(
      stage,
      h(
        'div',
        { class: 'lines-reveal' },
        h('a', { href: link('novel', { a: item.novel }), 'aria-label': item.title }, coverImage(item.cover, item.title, { eager: true })),
        h('div', {}, h('h1', {}, item.title), h('p', {}, (item.authors || []).join(', ')), h('p', {}, h('a', { href: link('novel', { a: item.novel }) }, 'About this story'))),
      ),
    );
    deal();
    clear(actions, h('a', { class: 'button primary', href: link('read', { a: item.novel, first: '1' }) }, 'Read on', icon('forward')), save, button('', null, 'Next', () => away(-1)));
    actions.querySelector('a').focus({ preventScroll: true });
  }

  function finished() {
    clear(stage, h('blockquote', {}, deck.length ? 'That’s today’s deck.' : 'No stories could be loaded.'), h('p', { class: 'muted' }, deck.length ? 'Shuffle for a new order, or browse everything.' : 'Check your connection, then try again.'));
    deal();
    clear(
      actions,
      button('primary', 'shuffle', deck.length ? 'Shuffle' : 'Try again', async () => {
        deck = await linesDeck((Math.random() * 1e9) | 0);
        at = -1;
        next();
      }),
      h('a', { class: 'button', href: link('discover') }, 'Discover'),
    );
  }

  // Flick a card off to the side, then deal the next.
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function away(way) {
    if (still) return next();
    stage.style.transition = 'transform 0.2s ease-in, opacity 0.2s';
    stage.style.transform = `translateX(${way * 70}vw) rotate(${way * 14}deg)`;
    stage.style.opacity = '0';
    setTimeout(() => {
      stage.style.transition = '';
      if (here()) next();
    }, 190);
  }

  // The card follows the finger: left lets it go, right turns it over.
  let grab = null;
  stage.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('a, button') || !deck[at]) return;
    grab = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  });
  stage.addEventListener('pointermove', (ev) => {
    if (!grab || ev.pointerId !== grab.id) return;
    const dx = ev.clientX - grab.x;
    if (Math.abs(dx) < 8 || Math.abs(ev.clientY - grab.y) > Math.abs(dx)) return;
    stage.setPointerCapture(ev.pointerId);
    stage.style.transform = `translateX(${dx}px) rotate(${dx / 24}deg)`;
  });
  const drop = (ev) => {
    if (!grab || ev.pointerId !== grab.id) return;
    const dx = ev.clientX - grab.x;
    grab = null;
    const far = Math.min(110, innerWidth * 0.24);
    if (ev.type === 'pointerup' && dx < -far) return away(-1);
    if (ev.type === 'pointerup' && dx > far) return turned ? away(1) : (deal(), reveal());
    stage.style.transition = 'transform 0.25s cubic-bezier(0.2, 1.5, 0.4, 1)';
    stage.style.transform = '';
    setTimeout(() => (stage.style.transition = ''), 260);
  };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);

  const onKey = (ev) => {
    if (!here()) return document.removeEventListener('keydown', onKey);
    if (ev.key === 'Escape') go('home');
    else if (ev.key === 'ArrowLeft') away(-1);
    else if (ev.key === 'ArrowRight') turned ? away(1) : reveal();
  };
  document.addEventListener('keydown', onKey);
  next();
}
