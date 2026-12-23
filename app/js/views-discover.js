// Discover (spec 8-discovery.md): search, genres, how long you've got, and shelves of covers. Everything
// is searched on the device, from the catalogs the reader has (stories.js); optionally a directory's
// online search too. Clubs the reader is in have shelves of their own (views-clubs.js).

import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { state, now, link, go } from './app.js';
import { searchParams, STANDARD_LISTS, listSearch, topTags, loadDirectory, directorySearch, directoryList } from './catalogs.js';
import { loadStories, TIMES, fitsTime, oneOfEach } from './stories.js';
import { codeBox, openStart, WHAT_A_CLUB_IS } from './views-clubs.js';
import { joinedClubs, clubShelf } from './club-shelves.js';
import { rail, bookCard, sectionHead } from './covers.js';
import { genreTiles } from './views-home.js';
import { openAndGo } from './views-library.js';
import { openSheet, closeSheet } from './sheet.js';

const SORTS = [
  ['', 'Best match'],
  ['popular', 'Most followed'],
  ['rating', 'Top rated'],
  ['updated', 'Recently updated'],
  ['new', 'Newest'],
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
    time: params.time || '',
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
    time: form.time || undefined,
    ...extra,
  };
}

const LIST_NAMES = { new: 'Just started', updated: 'Fresh chapters', popular: 'Most followed', rising: 'On the rise', completed: 'Finished stories', free: 'Free to start' };
// Without real counts, "most followed" would be a made-up order.
const counted = (index) => index.items.filter((i) => i.followers > 0).length >= 3;
const rated = (index) => index.items.some((i) => i.ratings > 0);
const COUNTED = new Set(['popular', 'rising']);
const listName = (name, index) => COUNTED.has(name) && !counted(index) ? 'All stories' : LIST_NAMES[name] || (STANDARD_LISTS.find(([n]) => n === name) || [])[1];
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);

export async function renderDiscover(root, params) {
  clear(root, h('h1', {}, 'Discover'), h('div', { class: 'skeleton', 'aria-busy': 'true' }, h('div', { class: 'sk sk-title' }), h('div', { class: 'sk-row' }, Array.from({ length: 6 }, () => h('div', { class: 'sk sk-cover' })))));
  const index = await loadStories(() => root.querySelector('.discover') && renderDiscover(root, params));
  const form = formFromParams(params);
  const searching = Boolean(form.q || form.language || form.status || form.tags.length || form.min_chapters || form.free_to_start || form.without_warnings.length || form.sort || form.time || params.list);
  const directoryBox = h('div', {});
  clear(
    root,
    h('div', { class: 'discover' }, searching ? h('div', { class: 'page-head' }, h('a', { class: 'back-link', href: link('discover'), 'aria-label': 'Back to Discover' }, icon('back')), h('h1', {}, headline(form, params, index))) : h('h1', {}, 'Discover'), searchRow(form, index), !index.items.length ? nothingYet() : searching ? results(index, form, params, directoryBox) : shelves(index, directoryBox), directoryBox, searching ? null : clubsPart()),
  );
  // Straight to typing when that's what was asked for (the search button in the top bar).
  if (params.find) setTimeout(() => root.querySelector('input[type="search"]')?.focus(), 0);
}

function headline(form, params, index) {
  if (form.q) return `“${form.q}”`;
  if (params.list) return listName(params.list, index) || 'Stories';
  if (form.tags.length) return form.tags.map(capital).join(', ');
  if (form.time) return (TIMES.find(([id]) => id === form.time) || [])[1] || 'Stories';
  return 'Stories';
}

const isLink = (q) => /^(https?:\/\/|web\+openserial:)\S+$/i.test(q.trim());

function searchRow(form, index) {
  const q = h('input', { type: 'search', name: 'q', value: form.q, placeholder: 'Title, author, genre or a link', 'aria-label': 'Search stories', enterkeyhint: 'search', autocomplete: 'off' });
  const status = h('div', { class: 'open-status', 'aria-live': 'polite' });
  const on = [form.language, form.status, form.min_chapters, form.sort, form.free_to_start, form.without_warnings.length].filter(Boolean).length;
  return h(
    'form',
    {
      role: 'search',
      onsubmit: (ev) => {
        ev.preventDefault();
        // A pasted link opens the story itself.
        if (isLink(q.value)) return openAndGo(q.value.trim(), status);
        go('discover', toRoute({ ...form, q: q.value.trim() }));
      },
    },
    h('div', { class: 'search-row' }, icon('search'), q, h('button', { type: 'button', class: 'filter-button', 'data-on': on || null, 'aria-label': on ? `Filters (${on} on)` : 'Filters', title: 'Filters', onclick: () => openFilters(form, index) }, icon('sliders'))),
    status,
  );
}

function openFilters(form, index) {
  // Choices from what the catalogs contain.
  const languages = [...new Set(index.items.map((i) => (i.language || '').split('-')[0]).filter(Boolean))].sort();
  const warnings = [...new Set(index.items.flatMap((i) => i.warnings || []))].sort();
  const select = (name, value, options, label) => h('label', { class: 'filter' }, label, h('select', { name }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))));
  openSheet(
    'Filters',
    h(
      'form',
      {
        class: 'filter-form',
        onsubmit: (ev) => {
          ev.preventDefault();
          const fd = new FormData(ev.target);
          closeSheet();
          go('discover', toRoute({ ...form, language: fd.get('language') || '', status: fd.get('status') || '', min_chapters: fd.get('min_chapters') || '', free_to_start: Boolean(fd.get('free')), without_warnings: fd.getAll('avoid'), sort: fd.get('sort') || '' }));
        },
      },
      select('sort', form.sort, SORTS.filter(([id]) => id === form.sort || (id === 'popular' ? counted(index) : id === 'rating' ? rated(index) : true)), 'Sort by'),
      select('status', form.status, [['', 'Any'], ['ongoing', 'Still being written'], ['completed', 'Finished'], ['hiatus', 'On a break']], 'Status'),
      select('min_chapters', String(form.min_chapters || ''), [['', 'Any length'], ['10', '10+ chapters'], ['25', '25+ chapters'], ['50', '50+ chapters']], 'Length'),
      languages.length > 1 ? select('language', form.language, [['', 'Any language'], ...languages.map((l) => [l, languageName(l)])], 'Language') : null,
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'free', checked: form.free_to_start }), 'Free to start'),
      warnings.length ? h('fieldset', { class: 'avoid' }, h('legend', {}, 'Hide stories with'), warnings.map((w) => h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'avoid', value: w, checked: form.without_warnings.includes(w) }), w))) : null,
      h('div', { class: 'button-row' }, h('button', { type: 'submit', class: 'primary' }, 'Show stories'), h('button', { type: 'button', onclick: () => (closeSheet(), go('discover', toRoute({ q: form.q, tags: form.tags, time: form.time, without_warnings: [] }))) }, 'Clear')),
    ),
  );
}

const chip = (words, on, to) => h('a', { class: on ? 'chip on' : 'chip', 'aria-current': on ? 'true' : null, href: link('discover', to) }, words);

function results(index, form, params, directoryBox) {
  const p = searchParams(form, { showAdult: state.settings.showAdult });
  const found = params.list && !form.q ? listSearch(index, params.list, { now: now(), showAdult: state.settings.showAdult, limit: 200 }) || index.search({ ...p, limit: 200 }) : index.search({ ...p, limit: 200 });
  const items = oneOfEach(found.items).filter((i) => fitsTime(i, form.time));
  directoryResults(directoryBox, params.list && !form.q ? { list: params.list } : { params: p });
  const toggleTag = (t) => toRoute({ ...form, tags: form.tags.includes(t) ? form.tags.filter((x) => x !== t) : [...form.tags, t] });
  return h(
    'div',
    {},
    h('div', { class: 'scroll-row', 'aria-label': 'Narrow it down' }, form.tags.map((t) => chip(capital(t), true, toggleTag(t))), TIMES.map(([id, label]) => chip(label, form.time === id, toRoute({ ...form, time: form.time === id ? '' : id }, { list: params.list }))), topTags(index, 14).filter((t) => !form.tags.includes(t)).map((t) => chip(capital(t), false, toggleTag(t)))),
    h('p', { class: 'muted' }, `${items.length} ${items.length === 1 ? 'story' : 'stories'}`),
    items.length ? h('div', { class: 'card-grid' }, items.map((i) => bookCard(i))) : nothingFound(index, form),
  );
}

// Every story this reader may see, each once.
const everyone = (index) => oneOfEach(index.search({ max_rating: state.settings.showAdult ? 'adult' : 'teen', limit: 100 }).items);

// Nothing fits: say so, and offer something to read anyway.
function nothingFound(index, form) {
  const some = everyone(index).slice(0, 6);
  return h(
    'div',
    {},
    h('div', { class: 'empty' }, icon('search'), h('strong', {}, form.q ? 'Nothing called that yet' : 'Nothing fits all of that'), form.q ? 'If you have a link to the story, paste it above.' : 'Try fewer filters.', h('div', {}, h('a', { class: 'button', href: link('discover') }, 'All stories'))),
    some.length ? [sectionHead('Stories you can read'), h('div', { class: 'card-grid' }, some.map((i) => bookCard(i)))] : null,
  );
}

function shelves(index, directoryBox) {
  const list = (name) => (listSearch(index, name, { now: now(), showAdult: state.settings.showAdult, limit: 60 }) || { items: [] }).items;
  const used = new Set();
  // A shelf shows only stories the shelves above it haven't; one that would mostly repeat them is left out.
  const shelf = (name, cls = '') => {
    if (COUNTED.has(name) && !counted(index)) return null;
    const items = oneOfEach(list(name)).filter((i) => !used.has(i.title)).slice(0, 12);
    if (items.length < 3) return null;
    for (const i of items) used.add(i.title);
    return h('section', {}, sectionHead(listName(name, index), h('a', { href: link('discover', { list: name }) }, 'See all')), rail(items, cls));
  };
  // Whatever the shelves above didn't show, so nothing on the lists is out of sight.
  const everythingElse = () => {
    const rest = everyone(index).filter((i) => !used.has(i.title));
    return rest.length ? h('section', {}, sectionHead(used.size ? 'More stories' : 'Stories', h('a', { href: link('discover', { list: 'popular' }) }, 'See all')), rail(rest.slice(0, 12))) : null;
  };
  directoryResults(directoryBox, { list: 'popular' });
  const tags = topTags(index, 8);
  const fits = TIMES.filter(([id]) => index.items.some((i) => fitsTime(i, id)));
  return h(
    'div',
    {},
    fits.length > 1 ? h('section', {}, sectionHead('How long have you got?'), h('div', { class: 'scroll-row times' }, fits.map(([id, label]) => h('a', { class: 'chip', href: link('discover', { time: id }) }, icon(id === 'break' ? 'tea' : id === 'evening' ? 'moon' : id === 'weekend' ? 'sun' : 'layers'), label)))) : null,
    tags.length ? h('section', {}, sectionHead('Pick a genre'), genreTiles(tags)) : null,
    shelf('popular'),
    shelf('rising'),
    shelf('updated'),
    shelf('new'),
    shelf('completed'),
    everythingElse(),
    h('a', { class: 'lines-door small-door', href: '#/lines' }, h('q', {}, h('span', {}, 'Can’t decide? Judge a story by its first line.')), h('span', { class: 'door-foot' }, h('span', {}), h('span', { class: 'go' }, 'First lines', icon('forward')))),
  );
}

const nothingYet = () => h('div', { class: 'empty' }, icon('compass'), h('strong', {}, 'No stories here yet'), 'Paste a link to a story above, or join a club.', h('div', {}, h('a', { class: 'button primary', href: '#/clubs' }, 'Join a club')));

// Clubs: a shelf for each one the reader joined, then the way into another.
function clubsPart() {
  const box = h('div', {});
  joinedClubs().then((clubs) => clear(box, clubs.map(clubShelf)));
  return h('div', {}, box, h('section', { class: 'clubs-door' }, sectionHead('Clubs', h('a', { href: '#/clubs' }, 'Your clubs')), h('p', {}, WHAT_A_CLUB_IS), codeBox(), h('button', { type: 'button', class: 'start-club', onclick: () => openStart() }, icon('plus'), 'Start a club')));
}

// Optional online directories from config.json (8-discovery §3).
async function directoryResults(box, { params, list }) {
  const addresses = (state.config && Array.isArray(state.config.directories) && state.config.directories) || [];
  for (const a of addresses) {
    const dir = await loadDirectory(a);
    if (dir.error) continue;
    const r = list ? await directoryList(dir, list) : await directorySearch(dir, params);
    if (r && r.items.length) box.append(h('section', {}, sectionHead(`From ${dir.name}`), rail(r.items.slice(0, 12))));
  }
}

function languageName(code) {
  try {
    return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(code);
  } catch {
    return code;
  }
}
