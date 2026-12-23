// Shelves for the clubs the reader joined, on Home and in Discover.

import { h } from './dom.js';
import { state, link } from './app.js';
import { clubOf, isBuiltIn } from './clubs.js';
import { savedCatalogs, storiesIn } from './stories.js';
import { rail, sectionHead } from './covers.js';

// Stories for adults, and ones with no age rating, show only when the reader has asked for them.
export const forEveryone = (i) => i.rating === 'all' || i.rating === 'teen';

// The clubs somebody joined (not the lists the app came with) that have something to show:
// [{ catalog, name, items }].
export async function joinedClubs() {
  const mine = Object.keys(savedCatalogs()).filter((a) => clubOf(a) && !isBuiltIn(a));
  const all = await Promise.all(mine.map(async (catalog) => ({ catalog, name: savedCatalogs()[catalog].name, items: (await storiesIn(catalog)).filter((i) => state.settings.showAdult || forEveryone(i)) })));
  return all.filter((c) => c.items.length);
}

export const clubShelf = ({ catalog, name, items }) => h('section', {}, sectionHead(name, h('a', { href: link('club', { a: catalog }) }, 'Open club')), rail(items.slice(0, 12)));
