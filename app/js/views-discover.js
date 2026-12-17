// The Discover tab (spec 8-discovery.md): search and browse the catalogs the reader added, on the device;
// optionally a directory's online search too. Looks like a store: cover cards in shelves, genre chips,
// a search box with filters and sorts.

import { h, clear, toast } from './dom.js';
import { state, now, link, go, saveLocalState } from './app.js';
import { loadCatalog, indexFrom, searchParams, STANDARD_LISTS, listSearch, topTags, loadDirectory, directorySearch, directoryList } from './catalogs.js';
import { getProfile } from './service.js';
import { cacheFile, cachedFile } from './store.js';
import { parseJson, toNetwork } from './net.js';
import { coverTile } from './views-library.js';
import { formatDate } from './money.js';

const CATALOG_MESSAGES = {
  'not-a-link': "That doesn't look like a web link.",
  'not-found': 'Nothing was found at that link.',
  'fetch-failed': "Couldn't reach that site. Check your connection and try again.",
  'not-a-catalog': "That link isn't a catalog.",
  'needs-update': 'This catalog needs a newer version of the app.',
  'catalog-signature-failed': "This catalog has been changed since its maintainer published it, so it wasn't added.",
  'catalog-key-changed': "This catalog is signed by someone other than expected, so it wasn't added.",
  'catalog-unsigned': "This catalog should be signed but isn't, so it wasn't added.",
  'catalog-cannot-check': "The catalog's maintainer page couldn't be reached to check it. Try again later.",
  'catalog-older': 'This is an older version of a catalog you already have, so it was kept as it is.',
};
const catalogMessage = (code) => CATALOG_MESSAGES[code] || 'Something went wrong.';

// ---------- the reader's catalogs, kept on this device ----------

const saved = () => (state.local.catalogs = state.local.catalogs || {});

async function addCatalog(linkText) {
  const r = await loadCatalog(linkText, { local: state.local, getProfile });
  if (r.error) return r;
  cacheFile(r.address, r.text);
  cacheFile(r.address + '#parts', JSON.stringify({ parts: r.parts }));
  saved()[r.address] = { link: r.link, name: r.catalog.name || new URL(r.address).hostname, maintainer: r.catalog.maintainer && r.catalog.maintainer.name, signed: r.signed, updated: r.catalog.updated, total: r.catalog.total ?? (r.catalog.items || []).length, checked: now() };
  saveLocalState();
  return r;
}

// Catalogs from this device's copies, so searching works offline (8-discovery 2.3).
async function catalogsOnDevice() {
  const out = [];
  for (const address of Object.keys(saved())) {
    const copy = await cachedFile(address);
    const catalog = copy && parseJson(copy.text);
    if (!catalog) continue;
    const stored = parseJson(((await cachedFile(address + '#parts')) || { text: '{}' }).text);
    out.push({ address, catalog, parts: (stored && Array.isArray(stored.parts) && stored.parts) || [] });
  }
  return out;
}

// Catalogs the app comes with (config.json), added once.
let seeding = null;
async function seedCatalogs() {
  if (state.local.catalogsSeeded) return;
  const links = (state.config && Array.isArray(state.config.catalogs) && state.config.catalogs) || [];
  for (const l of links) await addCatalog(l);
  state.local.catalogsSeeded = true;
  saveLocalState();
}

// Re-check added catalogs at most once an hour (they change rarely).
async function refreshAll(force) {
  for (const [address, meta] of Object.entries(saved())) {
    if (!force && meta.checked && Date.now() - Date.parse(meta.checked) < 3600e3) continue;
    const r = await addCatalog(meta.link || address);
    if (r.error && r.error !== 'fetch-failed') toast(`${meta.name}: ${catalogMessage(r.error)}`);
  }
}

// ---------- cards ----------

function card(item) {
  const cover = item.cover && state.settings.pictures ? h('img', { class: 'cover', src: toNetwork(item.cover), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : coverTile(item.title || 'A novel');
  const stars = item.ratings >= 1 && typeof item.stars === 'number' ? `★ ${item.stars} (${item.ratings})` : null;
  return h(
    'a',
    { class: 'discover-card', href: link('open', { link: item.novel }) },
    cover,
    h(
      'span',
      { class: 'discover-text' },
      // Paid placements are always labelled (8-discovery 8.3).
      item.sponsored ? h('span', { class: 'tag draft' }, 'Sponsored') : null,
      h('strong', {}, item.title || 'Untitled'),
      item.authors && item.authors.length ? h('span', { class: 'muted small' }, item.authors.join(', ')) : null,
      h(
        'span',
        { class: 'card-meta' },
        item.chapters ? h('span', {}, `${item.chapters} ch.`) : null,
        item.status === 'completed' ? h('span', {}, 'Completed') : item.status === 'ongoing' ? h('span', {}, 'Ongoing') : null,
        stars ? h('span', {}, stars) : null,
      ),
      item.free_chapters ? h('span', { class: 'tag unlocked' }, 'Free to start') : null,
      // Where the story lives, so two copies with the same title can be told apart.
      h('span', { class: 'card-site' }, new URL(item.novel).hostname),
    ),
  );
}

const rail = (items) => h('div', { class: 'rail' }, items.map(card));

// ---------- the screen ----------

const SORTS = [
  ['', 'Best match'],
  ['updated', 'Recently updated'],
  ['new', 'Newest'],
  ['popular', 'Most followed'],
  ['rating', 'Top rated'],
  ['chapters', 'Most chapters'],
];

function formFromParams(params) {
  return {
    q: params.q || '',
    language: params.language || '',
    status: params.status || '',
    tags: params.tags ? params.tags.split(',').filter(Boolean) : [],
    min_chapters: params.min_chapters || '',
    free_to_start: params.free === '1',
    without_warnings: params.avoid ? params.avoid.split(',').filter(Boolean) : [],
    sort: params.sort || '',
  };
}

function toRoute(form, extra = {}) {
  return {
    q: form.q || undefined,
    language: form.language || undefined,
    status: form.status || undefined,
    tags: form.tags.length ? form.tags.join(',') : undefined,
    min_chapters: form.min_chapters || undefined,
    free: form.free_to_start ? '1' : undefined,
    avoid: form.without_warnings.length ? form.without_warnings.join(',') : undefined,
    sort: form.sort || undefined,
    ...extra,
  };
}

export async function renderDiscover(root, params) {
  clear(root, h('h1', {}, 'Discover'), h('div', { class: 'skeleton' }, h('div', { class: 'sk sk-line' }), h('div', { class: 'rail' }, Array.from({ length: 5 }, () => h('div', { class: 'sk sk-cover' })))));
  if (!seeding) seeding = seedCatalogs();
  await seeding;
  await draw(root, params);
  // Fresh copies in the background; redraw if anything changed.
  const before = JSON.stringify(saved());
  refreshAll(false).then(() => {
    if (JSON.stringify(saved()) !== before && location.hash.startsWith('#/discover')) draw(root, params);
  });
}

async function draw(root, params) {
  const catalogs = await catalogsOnDevice();
  const index = indexFrom(catalogs);
  const form = formFromParams(params);
  const p = searchParams(form, { showAdult: state.settings.showAdult });
  const searching = Boolean(form.q || form.language || form.status || form.tags.length || form.min_chapters || form.free_to_start || form.without_warnings.length || form.sort || params.list);

  // Choices for the filters, from what the catalogs contain.
  const languages = [...new Set(index.items.map((i) => (i.language || '').split('-')[0]).filter(Boolean))].sort();
  const warnings = [...new Set(index.items.flatMap((i) => i.warnings || []))].sort();
  const tags = topTags(index, 14);

  const q = h('input', { type: 'search', name: 'q', value: form.q, placeholder: 'Search titles, authors, genres…', 'aria-label': 'Search stories', enterkeyhint: 'search' });
  const select = (name, value, options, label) => h('label', { class: 'filter' }, h('span', {}, label), h('select', { name }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))));
  const filters = h(
    'details',
    { class: 'filters', open: Boolean(form.language || form.status || form.min_chapters || form.free_to_start || form.without_warnings.length) || null },
    h('summary', { class: 'button' }, 'Filters'),
    h(
      'div',
      { class: 'filter-grid' },
      select('language', form.language, [['', 'Any language'], ...languages.map((l) => [l, languageName(l)])], 'Language'),
      select('status', form.status, [['', 'Any'], ['ongoing', 'Ongoing'], ['completed', 'Completed'], ['hiatus', 'On a break']], 'Status'),
      select('min_chapters', String(form.min_chapters || ''), [['', 'Any length'], ['10', '10+ chapters'], ['25', '25+ chapters'], ['50', '50+ chapters']], 'Length'),
      select('sort', form.sort, SORTS, 'Sort by'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'free', checked: form.free_to_start }), 'Free to start'),
      warnings.length ? h('fieldset', { class: 'avoid' }, h('legend', {}, 'Hide stories with'), warnings.map((w) => h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'avoid', value: w, checked: form.without_warnings.includes(w) }), w))) : null,
    ),
  );
  const searchForm = h(
    'form',
    {
      class: 'discover-search',
      role: 'search',
      onsubmit: (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        go('discover', toRoute({ q: fd.get('q') || '', language: fd.get('language') || '', status: fd.get('status') || '', tags: form.tags, min_chapters: fd.get('min_chapters') || '', free_to_start: Boolean(fd.get('free')), without_warnings: fd.getAll('avoid'), sort: fd.get('sort') || '' }));
      },
    },
    h('div', { class: 'search-row' }, q, h('button', { type: 'submit', class: 'primary' }, 'Search')),
    filters,
  );

  const chips = tags.length
    ? h(
        'div',
        { class: 'chips genre-chips', role: 'list', 'aria-label': 'Genres' },
        tags.map((t) => {
          const on = form.tags.includes(t);
          return h('a', { class: on ? 'chip on' : 'chip', role: 'listitem', 'aria-pressed': on ? 'true' : 'false', href: link('discover', toRoute({ ...form, tags: on ? form.tags.filter((x) => x !== t) : [...form.tags, t] })) }, t);
        }),
      )
    : null;

  const directoryBox = h('div', {});
  let body;
  if (!catalogs.length) {
    body = h('div', { class: 'empty' }, h('span', { class: 'empty-icon', 'aria-hidden': 'true' }, '🧭'), h('strong', {}, 'Add a catalog to start exploring'), 'Catalogs are lists of stories put together by readers, communities and publishers. Paste a catalog link below.');
  } else if (searching) {
    const results = params.list && !form.q ? listSearch(index, params.list, { now: now(), showAdult: state.settings.showAdult, limit: 60 }) || index.search({ ...p, limit: 60 }) : index.search({ ...p, limit: 60 });
    const listName = (STANDARD_LISTS.find(([n]) => n === params.list) || [])[1];
    body = h(
      'section',
      {},
      h('div', { class: 'results-head' }, h('h2', {}, listName || (form.q ? `Results for “${form.q}”` : 'Stories')), h('span', { class: 'muted' }, `${results.total} ${results.total === 1 ? 'story' : 'stories'}`), h('a', { href: link('discover') }, 'Clear')),
      results.items.length ? h('div', { class: 'card-grid' }, results.items.map(card)) : h('div', { class: 'empty' }, h('span', { class: 'empty-icon', 'aria-hidden': 'true' }, '🔍'), h('strong', {}, 'No stories found'), 'Try fewer words or filters.'),
    );
    directoryResults(directoryBox, params.list && !form.q ? { list: params.list } : { params: p });
  } else {
    body = h(
      'div',
      {},
      STANDARD_LISTS.map(([name, label]) => {
        const r = listSearch(index, name, { now: now(), showAdult: state.settings.showAdult, limit: 12 });
        if (!r || !r.items.length) return null;
        return h('section', { class: 'shelf-section' }, h('div', { class: 'results-head' }, h('h2', {}, label), r.total > r.items.length ? h('a', { href: link('discover', { list: name }) }, 'See all') : null), rail(r.items));
      }),
    );
    directoryResults(directoryBox, { list: 'popular' });
  }

  clear(
    root,
    h('h1', {}, 'Discover'),
    searchForm,
    chips,
    body,
    directoryBox,
    catalogsSection(() => draw(root, params)),
  );
}

// Optional online directories from config.json (8-discovery §3).
async function directoryResults(box, { params, list }) {
  const addresses = (state.config && Array.isArray(state.config.directories) && state.config.directories) || [];
  for (const a of addresses) {
    const dir = await loadDirectory(a);
    if (dir.error) continue;
    const r = list ? await directoryList(dir, list) : await directorySearch(dir, params);
    if (r && r.items.length) box.append(h('section', { class: 'shelf-section' }, h('h2', {}, `From ${dir.name}`), rail(r.items.slice(0, 12))));
  }
}

function catalogsSection(redraw) {
  const input = h('input', { type: 'text', inputmode: 'url', placeholder: 'Paste a catalog link', 'aria-label': 'Catalog link' });
  const status = h('p', { class: 'small', 'aria-live': 'polite' });
  return h(
    'section',
    { class: 'catalogs' },
    h('h2', {}, 'Your catalogs'),
    h('p', { class: 'muted small' }, 'You choose where stories come from. Searching happens on this device, so nobody sees what you look for, and it works offline.'),
    h(
      'ul',
      { class: 'catalog-list' },
      Object.entries(saved()).map(([address, m]) =>
        h(
          'li',
          { class: 'card' },
          h('div', {}, h('strong', {}, m.name), h('p', { class: 'small' }, m.signed ? h('span', { class: 'signed' }, `✓ Signed by ${m.maintainer || 'its maintainer'}`) : h('span', { class: 'muted' }, 'Not signed'), ` · ${m.total || 0} stories · updated ${formatDate(m.updated)}`)),
          h(
            'div',
            { class: 'actions' },
            h('button', { type: 'button', onclick: async () => { const r = await addCatalog(m.link || address); toast(r.error ? catalogMessage(r.error) : 'Up to date'); redraw(); } }, 'Check for updates'),
            h('button', { type: 'button', onclick: () => { delete saved()[address]; saveLocalState(); toast('Catalog removed'); redraw(); } }, 'Remove'),
          ),
        ),
      ),
    ),
    h(
      'form',
      {
        class: 'open-box',
        onsubmit: async (ev) => {
          ev.preventDefault();
          clear(status, 'Checking…');
          const r = await addCatalog(input.value);
          if (r.error) return clear(status, h('span', { class: 'problem' }, catalogMessage(r.error)));
          toast(r.signed ? 'Catalog added. Its signature checked out.' : 'Catalog added. It isn\'t signed, so be careful.');
          redraw();
        },
      },
      input,
      h('button', { type: 'submit' }, 'Add catalog'),
    ),
    status,
  );
}

function languageName(code) {
  try {
    return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(code);
  } catch {
    return code;
  }
}
