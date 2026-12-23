// Home: straight back into the story you're in the middle of, or one good story at a time if you're new.

import { h, clear } from './dom.js';
import { state, now, link, metaEntries, getNovel } from './app.js';
import * as L from './library.js';
import { byOrder, ratingInfo } from './novel.js';
import { listSearch, topTags } from './catalogs.js';
import { loadStories, shuffled, fitsTime, genreLook, oneOfEach } from './stories.js';
import { linesDeck, openingOf } from './views-lines.js';
import { joinedClubs, clubShelf } from './club-shelves.js';
import { rail, sectionHead, coverImage, rememberedCover, tint, novelTitle, novelProgress } from './covers.js';
import { weekStrip } from './views-stats.js';
import { writingDesk } from './preview.js';
import { icon } from './icons.js';

export const hiddenForRating = (address) => {
  const m = state.local.meta[address];
  return m && ratingInfo(m.rating).adult && !state.settings.showAdult;
};

export function entryName(address, e) {
  const words = (state.local.meta[address] || {}).words || 'Chapters';
  const one = words.replace(/s$/, '');
  if (e.type === 'notice') return 'News';
  return e.label || (typeof e.number === 'number' ? `${one} ${e.number}` : one);
}

// Where "keep reading" goes: the chapter in progress, or the next one once it's finished.
export function whereNext(f) {
  const entries = metaEntries(f.novel);
  let e = entries.find((x) => x.id === f.progress.entry);
  let pct = Math.round((f.progress.position || 0) * 100);
  if (e && L.isRead(f, e) && pct >= 90) {
    const story = entries.filter((x) => x.type !== 'notice').sort(byOrder);
    // The next one in the story (never one the author removed, monetization 6.9).
    const next = story.slice(story.findIndex((x) => x.id === e.id) + 1).find((x) => !x.removed);
    if (next) [e, pct] = [next, 0];
  }
  return { entry: e, pct, id: e ? e.id : f.progress.entry, caughtUp: Boolean(e && pct >= 90 && L.isRead(f, e)) };
}

// The stories being read, latest first, followed or not: only those with something left to read.
export const onTheGo = () => L.continueReading(state.lib).filter((f) => !hiddenForRating(f.novel) && !whereNext(f).caughtUp);

function resumeCard(f) {
  const { entry: e, pct, id } = whereNext(f);
  const whole = novelProgress(f);
  const m = state.local.meta[f.novel] || {};
  const card = h(
    'a',
    { class: 'resume tone', href: link('read', { a: f.novel, e: id }) },
    rememberedCover(f.novel, { eager: true }),
    h(
      'span',
      { class: 'resume-text' },
      h('strong', {}, novelTitle(f.novel)),
      h('span', { class: 'where' }, e ? `${entryName(f.novel, e)}${e.title && e.title !== e.label ? ` · ${e.title}` : ''}` : 'Where you left off'),
      whole !== null ? h('span', { class: 'progress', role: 'img', 'aria-label': `${whole}% of the story read` }, h('span', { style: `width:${Math.max(2, whole)}%` })) : null,
      h('span', { class: 'button primary' }, icon('play', 'solid'), pct ? 'Keep reading' : 'Next chapter'),
    ),
  );
  return tint(card, m.cover, novelTitle(f.novel));
}

// The stories with the most followers, best first; empty unless at least three were really counted.
export function rankedStories(items) {
  const counted = oneOfEach(items).filter((i) => i.followers > 0);
  return counted.length >= 3 ? counted.sort((a, b) => b.followers - a.followers).slice(0, 10) : [];
}

// ---------- the front page for a new reader ----------

const teaser = (text) => {
  const first = String(text || '').match(/^.{20,}?(?<!\b(?:Mr|Mrs|Ms|Dr|St|No))[.!?](?=\s|$)/);
  const words = first ? first[0] : String(text || '');
  return words.length > 150 ? `${words.slice(0, 147).replace(/\s+\S*$/, '')}…` : words;
};

function spotlight(items) {
  const row = h('div', { class: 'spots', tabindex: '0', role: 'group', 'aria-label': 'Stories to start with' });
  const dots = h('div', { class: 'dots' });
  const box = h('section', { class: 'spotlight', 'aria-roledescription': 'carousel', 'aria-label': 'Stories to start with' });
  const slides = items.map((item, i) => {
    const slide = h(
      'div',
      { class: 'spot tone', role: 'group', 'aria-label': `${i + 1} of ${items.length}` },
      h('a', { href: link('novel', { a: item.novel }), tabindex: '-1', 'aria-hidden': 'true' }, coverImage(item.cover, item.title, { eager: i < 2 })),
      h(
        'div',
        {},
        h('h2', {}, h('a', { href: link('novel', { a: item.novel }), class: 'plain' }, item.title)),
        h('p', {}, teaser(item.summary)),
        h('a', { class: 'button primary', href: link('read', { a: item.novel, first: '1' }) }, 'Start reading', icon('forward')),
      ),
    );
    return tint(slide, item.cover, item.title);
  });
  row.append(...slides);
  const at = () => Math.round(row.scrollLeft / Math.max(1, row.clientWidth));
  const to = (i) => row.scrollTo({ left: ((i + items.length) % items.length) * row.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const paint = () => {
    const i = Math.min(items.length - 1, Math.max(0, at()));
    [...dots.children].forEach((d, n) => d.setAttribute('aria-current', String(n === i)));
    box.style.setProperty('--dot', getComputedStyle(slides[i]).color);
  };
  dots.append(...items.map((item, i) => h('button', { type: 'button', 'aria-label': item.title, onclick: () => to(i) })));
  row.addEventListener('scroll', () => requestAnimationFrame(paint), { passive: true });
  box.append(row, dots);
  if (items.length > 1) box.append(h('button', { type: 'button', class: 'spot-arrow prev', 'aria-label': 'Previous story', onclick: () => to(at() - 1) }, icon('left')), h('button', { type: 'button', class: 'spot-arrow next', 'aria-label': 'Next story', onclick: () => to(at() + 1) }, icon('right')));
  requestAnimationFrame(paint);
  setTimeout(paint, 400); // the cover's own colour may arrive a moment later
  return box;
}

// The way into First lines, with a real one as its face: never of a story whose cover is on this page.
function linesDoor(shown) {
  const line = h('q', {}, h('span', {}, 'It begins with one line.'));
  linesDeck()
    .then(async (deck) => {
      for (const item of deck.filter((i) => !shown.has(i.novel)).slice(0, 4)) {
        const words = await openingOf(item).catch(() => null);
        if (words && words.length < 150) return clear(line, h('span', {}, words));
      }
    })
    .catch(() => null);
  return h('a', { class: 'lines-door', href: '#/lines' }, line, h('span', { class: 'door-foot' }, h('span', {}, 'Which story is this?'), h('span', { class: 'go' }, 'First lines', icon('forward'))));
}

export const genreTiles = (tags) =>
  h(
    'div',
    { class: 'genres' },
    tags.map((t, i) => {
      const [name, back, ink] = genreLook(t, i);
      const el = h('a', { class: 'genre', href: link('discover', { tags: t }) }, t.charAt(0).toUpperCase() + t.slice(1), icon(name));
      el.style.setProperty('--g', back);
      el.style.setProperty('--gi', ink);
      return el;
    }),
  );

function deskDoor() {
  const desk = writingDesk(state.config);
  return desk ? h('a', { class: 'desk-door', href: desk, target: '_blank', rel: 'noopener' }, icon('pen', 'lead'), h('span', {}, h('strong', {}, 'Got a story of your own?'), 'Write it on the Writing desk'), icon('external')) : null;
}

const asked = new Set(); // asked for in this visit already

export async function renderHome(root) {
  const follows = L.followedNovels(state.lib).filter((f) => !hiddenForRating(f.novel));
  const cont = onTheGo();
  const fresh = follows
    .map((f) => ({ f, n: L.newEntries(f, metaEntries(f.novel), state.local.seen[f.novel]).filter((e) => e.type !== 'notice').length }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n);
  const browse = h('div', {}, h('div', { class: 'skeleton', 'aria-busy': 'true' }, cont.length ? null : h('div', { class: 'sk sk-hero' }), h('div', { class: 'sk-row' }, Array.from({ length: 4 }, () => h('div', { class: 'sk sk-cover' })))));
  const mine = (f, badge) =>
    h('a', { class: 'book', href: link('novel', { a: f.novel }) }, h('span', { class: 'book-cover' }, rememberedCover(f.novel), badge ? h('span', { class: 'count-badge-new', 'aria-hidden': 'true' }, `+${badge}`) : null), h('span', { class: 'book-text' }, h('strong', {}, novelTitle(f.novel)), badge ? h('span', { class: 'by' }, `${badge} new`) : h('span', { class: 'progress' }, h('span', { style: `width:${novelProgress(f) || 0}%` }))));

  clear(
    root,
    h('h1', { class: 'visually-hidden' }, 'Home'),
    cont.length ? h('section', {}, h('h2', { class: 'visually-hidden' }, 'Continue reading'), resumeCard(cont[0])) : null,
    cont.length || follows.length ? weekStrip() : null,
    fresh.length ? [sectionHead('New chapters', h('a', { href: link('library') }, 'See all')), h('div', { class: 'rail' }, fresh.slice(0, 12).map(({ f, n }) => mine(f, n)))] : null,
    cont.length > 1 ? [sectionHead('Also on the go'), h('div', { class: 'rail' }, cont.slice(1, 9).map((f) => mine(f)))] : null,
    browse,
  );

  // Stories that came from another device: get their covers and chapters, then show them properly.
  const lost = (f) => f.progress && !metaEntries(f.novel).some((e) => e.id === f.progress.entry); // in the older chapters
  const unknown = [...new Set([...cont, ...follows])].filter((f) => (!state.local.meta[f.novel] || lost(f)) && !asked.has(f.novel)).slice(0, 12);
  if (unknown.length) {
    unknown.forEach((f) => asked.add(f.novel));
    Promise.all(unknown.map(async (f) => !(await getNovel(f.novel)).error && lost(f) && getNovel(f.novel, { withArchives: true }))).then(() => root.isConnected && renderHome(root));
  }

  const clubShelves = h('div', {});
  joinedClubs().then((clubs) => clear(clubShelves, clubs.map(clubShelf)));
  const draw = async (again) => {
    const index = await loadStories(again ? undefined : () => browse.isConnected && draw(true));
    if (!browse.isConnected) return;
    const list = (name, limit = 40) => (listSearch(index, name, { now: now(), showAdult: state.settings.showAdult, limit }) || { items: [] }).items;
    // Each story shows once on this page, and not again if the reader has it already.
    const used = new Set([...follows, ...cont].map((f) => f.novel));
    const names = new Set();
    const take = (items, max, min = 3) => {
      const out = [];
      for (const i of items) {
        const key = String(i.title).toLowerCase();
        if (out.length < max && !used.has(i.novel) && !names.has(key) && !out.some((o) => o.title === i.title)) out.push(i);
      }
      if (out.length < min) return [];
      for (const i of out) used.add(i.novel) && names.add(String(i.title).toLowerCase());
      return out;
    };
    const popular = list('popular');
    const spots = cont.length ? [] : take(shuffled(popular.filter((i) => i.cover && i.summary)), 5, 1);
    // A ranked list only when somebody counted. It's a list of its own: the front page's stories may be
    // in it.
    const ranked = rankedStories(popular);
    ranked.forEach((i) => used.add(i.novel) && names.add(String(i.title).toLowerCase()));
    const quick = take(popular.filter((i) => fitsTime(i, 'break') || fitsTime(i, 'evening')), 10);
    const updated = take(list('updated'), 10);
    const more = ranked.length ? [] : take(shuffled(popular), 10);
    const tags = topTags(index, 8);
    clear(
      browse,
      spots.length ? spotlight(spots) : null,
      ranked.length ? [sectionHead('Most followed', h('a', { href: link('discover', { list: 'popular' }) }, 'See all')), rail(ranked, 'ranked')] : null,
      clubShelves,
      quick.length ? [sectionHead('Done in an evening'), rail(quick)] : null,
      tags.length ? [sectionHead('Pick a genre'), genreTiles(tags)] : null,
      updated.length ? [sectionHead('Fresh chapters', h('a', { href: link('discover', { list: 'updated' }) }, 'See all')), rail(updated)] : null,
      more.length ? [sectionHead('More stories', h('a', { href: link('discover') }, 'See all')), rail(more)] : null,
      index.items.length ? linesDoor(used) : null,
      !index.items.length ? h('div', { class: 'empty' }, icon('compass'), h('strong', {}, "Stories couldn't be loaded"), 'Check your connection, or open a link you have.', h('div', {}, h('a', { class: 'button primary', href: link('open') }, 'Open a link'))) : null,
      deskDoor(),
    );
  };
  await draw();
}
