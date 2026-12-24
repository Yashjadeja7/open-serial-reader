// The stories on the front page (index.html): real ones, from the catalogs this copy of the app uses, so
// it always shows what is there to read today. Each part waits for its story and steps aside if there
// is none: a new catalog, a new cover or a new chapter shows up here by itself.

import { h, clear } from './dom.js';
import { state, now, link } from './app.js';
import { listSearch } from './catalogs.js';
import { loadStories, oneOfEach, shuffled } from './stories.js';
import { openingOf, startOf } from './views-lines.js';
import { coverImage, tint } from './covers.js';
import { formatDate } from './money.js';
import { icon } from './icons.js';
import { accountService } from './views-account.js';
import { thisDevice } from './device.js';

const part = (name) => document.querySelector(`.welcome [data-part="${name}"]`);
const without = (name) => part(name)?.closest('section').classList.add('no-picture');

let drawn = false;
export async function drawWelcome() {
  if (drawn) return;
  drawn = true;
  // "Do I need to sign up?", as it is for this copy of the app.
  clear(part('signup'), `No. Your stories and your place in them are saved on ${thisDevice()}. ${accountService() ? 'With a free account they’re also safe if you lose it, and open on your other devices.' : 'A backup file moves them to another phone or computer.'}`);
  const index = await loadStories();
  const found = listSearch(index, 'popular', { now: now(), showAdult: false, limit: 60 });
  const today = shuffled(oneOfEach((found && found.items) || []));
  const withCovers = [...today.filter((i) => i.cover), ...today.filter((i) => !i.cover)];
  covers(withCovers.slice(0, 8));
  if (!today.length) {
    drawn = false; // no connection: it tries again next time the page shows
    return ['line', 'page', 'story'].forEach(without);
  }
  await Promise.all([line(today), page(withCovers), story(withCovers)]);
}

function covers(items) {
  const row = part('covers');
  if (!items.length) return row.remove();
  // Enough to run off both edges of a wide screen.
  const list = items.length < 6 ? [...items, ...items, ...items].slice(0, 6) : items;
  clear(row, list.map((i, n) => h('a', { href: link('novel', { a: i.novel }), 'aria-hidden': n >= items.length ? 'true' : null, tabindex: n >= items.length ? '-1' : null }, coverImage(i.cover, i.title, { alt: i.title, eager: true }))));
}

// One opening sentence after another, from the same deck First lines deals.
async function line(items) {
  const box = part('line');
  let at = -1;
  const next = async () => {
    for (let tries = 0; tries < items.length; tries++) {
      at = (at + 1) % items.length;
      const item = items[at];
      const words = await openingOf(item).catch(() => null);
      if (!words || words.length > 190) continue;
      const turn = h('button', { type: 'button', class: 'primary', onclick: () => clear(box, coverImage(item.cover, item.title, { alt: '', eager: true }), h('p', {}, h('strong', {}, item.title), h('span', {}, (item.authors || []).join(', '))), h('span', { class: 'w-line-acts' }, h('a', { class: 'button primary', href: link('read', { a: item.novel, first: '1' }) }, 'Read on'), again())) }, 'Turn it over');
      tint(box, item.cover, item.title);
      clear(box, h('blockquote', {}, words), h('span', { class: 'w-line-acts' }, again(), turn));
      return true;
    }
    return false;
  };
  const again = () => h('button', { type: 'button', onclick: next }, 'Another');
  if (!(await next())) without('line');
}

// The first page of a story, as the app shows it.
async function page(items) {
  for (const item of items.slice(1, 7)) {
    const start = await startOf(item).catch(() => null);
    if (!start) continue;
    const c = start.chapter;
    return clear(part('page'), h('p', { class: 'w-chapter' }, typeof c.number === 'number' ? `Chapter ${c.number}` : item.title), h('h3', {}, c.title || item.title), start.blocks.slice(0, 7));
  }
  without('page');
}

// The story that had a chapter most recently, with its newest chapters.
async function story(items) {
  const newest = [...items].sort((a, b) => Date.parse(b.updated || 0) - Date.parse(a.updated || 0));
  for (const item of newest.slice(0, 6)) {
    const start = await startOf(item).catch(() => null);
    if (!start || start.chapters.length < 2) continue;
    const box = part('story');
    clear(
      box,
      tint(h('div', { class: 'w-story-top tone' }, coverImage(item.cover, item.title, { eager: true }), h('strong', {}, item.title), h('span', { class: 'button primary' }, icon('check'), 'Following')), item.cover, item.title),
      h('ul', {}, start.chapters.slice(-4).reverse().map((c) => h('li', {}, h('span', {}, c.title || `Chapter ${c.number}`), h('span', { class: 'muted' }, c.published ? formatDate(c.published) : null)))),
    );
    return;
  }
  without('story');
}
