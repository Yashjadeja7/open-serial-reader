// The Library (readers 3.2), the "Add a story" screen, reading lists, and checking for new chapters.

import { saveWatchList, showBadge, announceNew } from './alerts.js';
import * as T from './library-tools.js';
import { h, clear, toast, domainOf, didNotLoad } from './dom.js';
import { icon } from './icons.js';
import { state, now, link, go, currentRoute, message, updateLibrary, updateSettings, saveLocalState, getNovel, metaEntries } from './app.js';
import * as L from './library.js';
import { openLink } from './open-link.js';
import { parseGiftLink, connectAddresses } from './connect.js';
import { startTrip } from './views-connect.js';
import { canCheck, afterCheck } from './checker.js';
import { parseJson, toNetwork } from './net.js';
import { getProfile, getFile } from './service.js';
import { shelvesSection, marksCount } from './views-marks.js';
import { rememberedCover, novelTitle, sectionHead } from './covers.js';
import { hiddenForRating, entryName, whereNext, onTheGo } from './views-home.js';
import { savedLine } from './views-saved.js';
import { nextWords } from './author-says.js';

const SAMPLES = [
  ['The Salt Lantern (author web page)', 'https://saltlantern.example/'],
  ['Tamsin Vale (author profile)', 'https://tamsinvale.example/author.json'],
  ['A shared chapter', 'https://saltlantern.example/#entry=second-path&paragraph=3'],
  ['Follow link', 'web+openserial:https://saltlantern.example/novel.json'],
  ['An unlock link (chapter 4 unlocked)', 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json'],
];

// ---------- open a link ----------

// replace: a link that opened by itself (#/open?link=…) shouldn't be in the way of the Back button.
export async function openAndGo(input, statusEl, { replace = false } = {}) {
  const show = (route, params) => (replace ? location.replace(link(route, params)) : go(route, params));
  if (statusEl) clear(statusEl, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Opening…'));
  // A gift link someone sent: the author's connect page with a gift code (monetization 7.7).
  const gift = parseGiftLink(input);
  if (gift) return offerGift(gift, statusEl);
  const result = await openLink(input);
  if (result.error) {
    if (statusEl) clear(statusEl, h('p', { class: 'problem', role: 'alert' }, message(result.error)));
    return;
  }
  if (result.type === 'author') return show('author', { a: result.address });
  if (result.type === 'club' || result.type === 'catalog') return show('join', { c: result.type === 'catalog' ? result.link : result.address });
  if (result.type === 'list') return show('list', { a: result.address });
  if (result.privateAddress) {
    // A personal link: follow the PUBLIC address and keep the personal link only in the Library (monetization 6.7).
    const t = now();
    updateLibrary((lib) => {
      let out = L.isFollowing(lib, result.address) ? lib : L.follow(lib, result.address, { title: result.novel.title, now: t });
      return L.setPrivate(out, result.address, result.privateAddress, { now: t });
    });
    toast('Your unlocked chapters were added to your Library.');
  }
  // Opening a link is the reader asking for this novel now: never show an older copy from this tab.
  state.novels.delete(result.address);
  if (result.entry) return show('read', { a: result.address, e: result.entry, p: result.paragraph });
  return show('novel', { a: result.address });
}

async function offerGift(gift, statusEl) {
  const say = (...c) => (statusEl ? clear(statusEl, ...c) : null);
  const loaded = await getNovel(gift.novel);
  if (loaded.error) return say(h('p', { class: 'problem', role: 'alert' }, message(loaded.error)));
  const d = loaded.data;
  const connect = connectAddresses(d, loaded.address);
  // The gift must come from the novel's own connect page, or it isn't the author's gift.
  if (!connect || connect.page !== gift.page) return say(h('p', { class: 'problem', role: 'alert' }, "This gift link isn't from the novel's own site, so it can't be trusted."));
  say(
    h(
      'div',
      { class: 'card gift-card' },
      h('h2', {}, 'A gift for you'),
      h('p', {}, `Someone gave you ${d.title ? `“${d.title}”` : 'a novel'}. Accept it on the author's site (${domainOf(loaded.address)}); you won't pay anything.`),
      h('p', { class: 'button-row' }, h('button', { type: 'button', class: 'primary', onclick: () => startTrip(loaded.address, d, { action: 'unlock', gift: gift.gift, back: link('novel', { a: loaded.address }) }) }, 'Accept the gift'), h('a', { class: 'button', href: link('novel', { a: loaded.address }) }, 'See the novel first')),
    ),
  );
}

function openBox({ autofocus } = {}) {
  const status = h('div', { class: 'open-status', 'aria-live': 'polite' });
  const input = h('input', { type: 'text', name: 'link', inputmode: 'url', autocomplete: 'off', placeholder: 'Paste a link to a novel, an author or a chapter', 'aria-label': 'Link', autofocus });
  const form = h(
    'form',
    {
      class: 'open-box',
      onsubmit: (ev) => {
        ev.preventDefault();
        openAndGo(input.value, status);
      },
    },
    input,
    h('button', { type: 'submit', class: 'primary' }, 'Open'),
  );
  return h('div', {}, form, status);
}

export function renderOpen(root, params) {
  const status = h('div', { class: 'open-status', 'aria-live': 'polite' });
  if (params.link) {
    // A link from another app or a Follow button: open it, and only show this screen if that fails.
    const wait = h('div', { class: 'open-status', 'aria-live': 'polite' });
    clear(root, h('h1', { class: 'visually-hidden' }, 'Open a link'), wait, h('p', {}, h('a', { href: link('open') }, 'Paste another link')));
    openAndGo(params.link, wait, { replace: true });
    return;
  }
  const file = h('input', { type: 'file', accept: '.zip,application/zip', class: 'visually-hidden', 'aria-label': 'Choose a novel file', onchange: (ev) => {
    const chosen = ev.target.files[0];
    if (chosen) import('./bundle-view.js').then((m) => m.openBundleFile(chosen, status), didNotLoad);
  } });
  clear(
    root,
    h(
      'div',
      { class: 'narrow' },
      h('div', { class: 'page-head' }, h('a', { class: 'back-link', href: link('library'), 'aria-label': 'Back to your Library' }, icon('back')), h('h1', {}, 'Add a story')),
      openBox({ autofocus: true }),
      h('p', { class: 'muted small' }, "A novel's page, a shared chapter, an author's page or an unlock link."),
      h('label', { class: 'quiet-link file-row' }, icon('book'), 'Open a novel file', file, icon('right')),
      status,
      samples(),
    ),
  );
}

async function loadList(address) {
  const res = await getFile(address);
  const list = res.ok ? parseJson(res.text) : null;
  if (!list || list.kind !== 'list' || !Array.isArray(list.items)) return null;
  // A reading list may only point at public addresses; drop anything that isn't a plain https address.
  return { ...list, items: list.items.filter((i) => i && typeof i.novel === 'string' && /^https:\/\//.test(i.novel)) };
}

function listItems(list) {
  return h(
    'ul',
    { class: 'story-list' },
    list.items.map((i) => {
      const followed = L.isFollowing(state.lib, i.novel);
      return h(
        'li',
        {},
        rememberedCover(i.novel, { cls: 'cover' }),
        h('a', { class: 'story', href: link('open', { link: i.novel }) }, h('strong', {}, i.title || 'A novel'), i.note ? h('span', { class: 'muted small' }, i.note) : null),
        followed ? h('span', { class: 'tag unlocked' }, 'In your Library') : null,
      );
    }),
  );
}

export async function renderList(root, params) {
  clear(root, h('div', { class: 'skeleton' }, h('div', { class: 'sk sk-title' }), h('div', { class: 'sk sk-line' }), h('div', { class: 'sk sk-line short' })));
  const list = await loadList(params.a);
  if (!list) return clear(root, h('p', { class: 'problem' }, message('unreadable')));
  const notFollowed = list.items.filter((i) => !L.isFollowing(state.lib, i.novel));
  clear(
    root,
    h('div', { class: 'page-head' }, h('a', { class: 'back-link', href: link('library'), 'aria-label': 'Back to your Library' }, icon('back')), h('h1', {}, list.title || 'Reading list')),
    list.by ? h('p', { class: 'muted' }, `A list by ${list.by}`) : null,
    list.description ? h('p', {}, list.description) : null,
    notFollowed.length
      ? h('button', { type: 'button', class: 'primary', onclick: () => { const t = now(); updateLibrary((lib) => notFollowed.reduce((acc, i) => L.follow(acc, i.novel, { title: i.title, now: t }), lib)); toast(`Added ${notFollowed.length} to your Library.`); renderList(root, params); } }, `Follow all ${notFollowed.length}`)
      : h('p', { class: 'signed' }, 'You follow everything on this list.'),
    listItems(list),
  );
}

function samples() {
  if (!state.testHosts || !state.testHosts.length) return null;
  return h(
    'details',
    { class: 'card samples' },
    h('summary', {}, 'For testers: sample links'),
    h('ul', {}, SAMPLES.map(([label, address]) => h('li', {}, h('button', { type: 'button', class: 'link-button', onclick: () => openAndGo(address, document.querySelector('.open-status')) }, label)))),
    h('p', { class: 'muted small' }, 'More unusual test novels: ', h('button', { type: 'button', class: 'link-button', onclick: () => window.open(toNetwork('https://edge.example/'), '_blank') }, 'edge-case list')),
  );
}

// ---------- checking followed novels (politely, core 12.3) ----------

async function checkFollowed(force) {
  const t = Date.now();
  // The stories they follow; and ones they only read, just to know the cover and the chapters (they may
  // come from another device).
  const due = state.lib.follows.filter((f) => {
    const c = state.local.checks[f.novel];
    if (f.unfollowed) return L.inProgress(f) && !state.local.meta[f.novel] && canCheck(c, t);
    return force ? !c || c.status !== 'gone' : canCheck(c, t) || !state.local.meta[f.novel];
  });
  let changed = false;
  for (const f of due) {
    if (!force && !canCheck(state.local.checks[f.novel], t) && state.local.meta[f.novel]) continue;
    const loaded = await getNovel(f.novel, { fresh: true });
    const res = loaded.error ? { ok: false, status: loaded.status || (loaded.error === 'gone' ? 410 : 0) } : { ok: !loaded.fromCache, status: loaded.fromCache ? 0 : 200 };
    state.local.checks[f.novel] = afterCheck(state.local.checks[f.novel], res, t, loaded.data);
    if (loaded.gone) state.local.meta[f.novel] = { ...(state.local.meta[f.novel] || {}), gone: true, title: loaded.data.title };
    if (loaded.moved) handleMove(f.novel, loaded.moved);
    // The saved place is in an older chapter: load the archives (cached unless they changed) to name it.
    if (!loaded.error && f.progress && !metaEntries(f.novel).some((e) => e.id === f.progress.entry) && loaded.data.archives) await getNovel(f.novel, { withArchives: true });
    changed = true;
  }
  // Followed authors: new novels in their profile (readers 3.3).
  for (const a of (state.lib.authors || []).filter((x) => !x.unfollowed)) {
    const key = 'author:' + a.profile;
    if (!force && !canCheck(state.local.checks[key], t)) continue;
    const p = await getProfile(a.profile);
    state.local.checks[key] = afterCheck(state.local.checks[key], p.error ? { ok: false, status: p.status || 0 } : { ok: true, status: 200 }, t);
    if (p.error) continue;
    const known = state.local.authorNovels[a.profile];
    const novels = p.profile.novels || [];
    if (!known) state.local.authorNovels[a.profile] = { seen: novels, fresh: [] };
    else {
      const fresh = novels.filter((n) => !known.seen.includes(n));
      state.local.authorNovels[a.profile] = { seen: [...new Set([...known.seen, ...fresh])], fresh: [...new Set([...(known.fresh || []), ...fresh])], name: p.profile.name };
    }
    changed = true;
  }
  saveLocalState();
  if (changed) await announceNew().catch(() => {});
  saveWatchList();
  return changed;
}

// While the app is open with alerts on, look every 30 minutes (only due novels are asked, as always).
export function startAlertChecks() {
  setInterval(() => {
    if (state.settings.alerts && document.visibilityState === 'hidden') checkFollowed(false);
  }, 30 * 60e3);
}

export function handleMove(address, moved) {
  if (moved.confirmed) {
    // Confirmed by the author profile: switch the follow, keep progress (core 13.2.1, 13.2.4).
    if (L.findFollow(state.lib, address)) updateLibrary((lib) => L.applyMove(lib, address, moved.to, { now: now() }));
    delete state.local.moves[address];
  } else {
    state.local.moves[address] = moved; // ask the reader
  }
  saveLocalState();
}

// ---------- the Library ----------

export function renderLibrary(root) {
  draw(root);
  checkFollowed(false).then((changed) => {
    if (changed && currentRoute().route === 'library') draw(root);
  });
}

function draw(root) {
  const follows = L.followedNovels(state.lib).filter((f) => !hiddenForRating(f.novel));
  const fresh = [];
  const unlocked = [];
  for (const f of follows) {
    const entries = metaEntries(f.novel);
    const seen = state.local.seen[f.novel];
    for (const e of L.newEntries(f, entries, seen)) fresh.push({ f, e });
    for (const e of L.unlockedEntries(f, entries, seen)) unlocked.push({ f, e });
  }
  fresh.sort((a, b) => Date.parse(b.e.published) - Date.parse(a.e.published));
  showBadge(fresh.filter(({ e }) => e.type !== 'notice').length);

  const reading = onTheGo();
  const moves = follows.filter((f) => state.local.moves[f.novel]);
  const authorNews = Object.entries(state.local.authorNovels).flatMap(([profile, v]) => (v.fresh || []).map((n) => ({ profile, novel: n, name: v.name })));
  const check = h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Check for new chapters', title: 'Check for new chapters', onclick: async () => {
    check.classList.add('busy');
    await checkFollowed(true);
    draw(root);
    toast(root.querySelector('.new-list') ? 'New chapters are at the top.' : 'All caught up.');
  } }, icon('refresh'));

  clear(
    root,
    h('div', { class: 'library-top' }, h('h1', {}, 'Library'), follows.length ? check : null, h('a', { class: 'button icon-button', href: link('open'), 'aria-label': 'Add a story from a link or file', title: 'Add a story' }, icon('plus'))),
    moves.map((f) => moveBanner(f.novel, () => draw(root))),
    authorNews.map((n) => h('div', { class: 'latest-news' }, icon('bell'), h('div', {}, h('a', { href: link('open', { link: n.novel }) }, `${n.name || 'An author you follow'} started a new novel`)), h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Dismiss', onclick: () => dismissAuthorNews(n, root) }, icon('x')))),
    fresh.length ? newList('New chapters', fresh, ({ f, e }) => (e.type === 'notice' ? link('novel', { a: f.novel }) : link('read', { a: f.novel, e: e.id }))) : null,
    unlocked.length ? newList('Unlocked for you', unlocked, ({ f, e }) => link('read', { a: f.novel, e: e.id })) : null,
    reading.length ? readingSection(reading, () => draw(root)) : null,
    follows.length ? followingSection(follows) : reading.length ? null : h('div', { class: 'empty' }, icon('library'), h('strong', {}, 'Nothing here yet'), 'Stories you start reading or follow show up here.', h('div', {}, h('a', { class: 'button primary', href: link('discover') }, 'Find a story'))),
    follows.length ? shelvesSection(() => draw(root)) : null,
    marksCount() ? h('a', { class: 'quiet-link', href: link('marks') }, icon('highlighter'), 'Highlights and notes', h('span', { class: 'muted' }, String(marksCount())), icon('right')) : null,
    state.lib.follows.length ? savedLine() : null,
  );
}

// The stories being read, followed or not, latest first. One that isn't followed says so with its Follow
// button, and can be taken off the list.
function readingSection(reading, redraw, max = 3) {
  const list = h('ul', { class: 'new-list reading-list' });
  const row = (f) => {
    const { entry: e, pct, id } = whereNext(f);
    const title = novelTitle(f.novel);
    const place = [e ? entryName(f.novel, e) : 'Where you left off', pct ? `${pct}%` : null].filter(Boolean).join(' · ');
    const mine = L.isFollowing(state.lib, f.novel);
    return h(
      'li',
      {},
      h('a', { href: link('read', { a: f.novel, e: id }) }, h('span', { class: 'thumb' }, rememberedCover(f.novel)), h('span', { class: 'what' }, h('strong', {}, title), h('span', { class: 'muted small' }, place)), mine ? icon('right') : null),
      mine
        ? null
        : [
            h('button', { type: 'button', class: 'small-button', 'aria-label': `Follow ${title}`, onclick: () => (updateLibrary((lib) => L.follow(lib, f.novel, { title, now: now() })), toast('New chapters will show up here.'), redraw()) }, 'Follow'),
            h('button', { type: 'button', class: 'icon-button', 'aria-label': `Take ${title} off this list`, title: 'Take off this list', onclick: () => (updateLibrary((lib) => L.putAway(lib, f.novel, { now: now() })), redraw()) }, icon('x')),
          ],
    );
  };
  const fill = (n) => clear(list, reading.slice(0, n).map(row));
  fill(max);
  const more = reading.length > max ? h('button', { type: 'button', class: 'link-button', onclick: () => (fill(60), more.remove()) }, `Show all ${reading.length}`) : null;
  return h('section', {}, sectionHead('Continue reading'), list, more);
}

// Chapters to read, newest first: the cover, the chapter, the story. A few at first, the rest on request.
function newList(title, items, to, max = 4) {
  const list = h('ul', { class: 'new-list' });
  const fill = (n) =>
    clear(
      list,
      items.slice(0, n).map((x) =>
        h(
          'li',
          {},
          h(
            'a',
            { href: to(x) },
            h('span', { class: 'thumb' }, rememberedCover(x.f.novel)),
            h('span', { class: 'what' }, h('strong', {}, x.e.title), h('span', { class: 'muted small' }, `${entryName(x.f.novel, x.e)} · ${novelTitle(x.f.novel)}`)),
            x.e.access !== 'free' && !x.e.fromPrivate ? h('span', { class: 'tag locked' }, icon('lock'), 'Locked') : null,
            icon('right'),
          ),
        ),
      ),
    );
  fill(max);
  const more = items.length > max ? h('button', { type: 'button', class: 'link-button', onclick: () => (fill(60), more.remove()) }, `Show all ${items.length}`) : null;
  return h('section', {}, sectionHead(title), list, more);
}

// Every followed novel, with search, sort, filters and a grid or list (library-tools.js).
// Typing in the search redraws only the results, so the field keeps its focus.
function followingSection(follows) {
  const rows = follows.map((f) => ({ f, row: T.libraryRow(f, state.local.meta[f.novel], metaEntries(f.novel), state.local.seen[f.novel]) }));
  const s = () => state.settings; // read fresh: updateSettings replaces the object
  let query = '';
  const tools = rows.length >= 3;
  const results = h('div', { class: 'following-results', 'aria-live': 'polite' });
  const filterBox = h('div', { class: 'scroll-row library-filters', role: 'group', 'aria-label': 'Show' });
  const viewBox = h('span', {});

  function item(row) {
    const m = state.local.meta[row.novel] || {};
    const c = state.local.checks[row.novel] || {};
    const note = m.gone || c.status === 'gone' ? 'No longer available' : c.status === 'unavailable' ? 'Not available' : c.status === 'retrying' ? "Couldn't check recently" : null;
    const pct = row.progress;
    const done = pct !== null && row.read >= row.total;
    const where = note || (pct === null ? null : done ? 'Finished' : row.started ? `${pct}%` : 'Not started');
    const bar = pct !== null && row.started && !done ? h('span', { class: 'progress', role: 'img', 'aria-label': `${pct}% read` }, h('span', { style: `width:${Math.max(3, pct)}%` })) : null;
    const soon = nextWords(m, { one: (m.words || 'Chapters').replace(/s$/, '').toLowerCase(), have: metaEntries(row.novel).map((e) => e.id) });
    const next = soon && m.status !== 'completed' ? h('span', { class: 'by next-up' }, soon) : null;
    const badge = row.fresh ? h('span', { class: 'count-badge-new', 'aria-hidden': 'true' }, `+${row.fresh > 99 ? 99 : row.fresh}`) : null;
    if (s().libraryView === 'list')
      return h('a', { class: 'library-row', href: link('novel', { a: row.novel }) }, h('span', { class: 'row-cover' }, rememberedCover(row.novel), badge), h('span', { class: 'row-text' }, h('strong', {}, row.title), bar, h('span', { class: 'muted small' }, [row.authors.join(', '), where].filter(Boolean).join(' · ')), next));
    return h(
      'a',
      { class: 'book', href: link('novel', { a: row.novel }) },
      h('span', { class: 'book-cover' }, rememberedCover(row.novel), badge),
      h('span', { class: 'book-text' }, h('strong', {}, row.title), bar || h('span', { class: 'by' }, where), next),
      row.fresh ? h('span', { class: 'visually-hidden' }, `${row.fresh} new`) : null,
    );
  }

  function drawResults() {
    const list = T.arrange(rows.map((r) => r.row), { query, sort: s().librarySort, filter: tools ? s().libraryFilter : 'all' });
    const counts = T.filterCounts(rows.map((r) => r.row), query);
    if (tools)
      clear(
        filterBox,
        // Only the filters that would show something (and the one that's on).
        T.FILTERS.filter(([id]) => counts[id] || id === 'all' || id === s().libraryFilter).map(([id, label]) =>
          h('button', { type: 'button', class: id === s().libraryFilter ? 'chip on' : 'chip', 'aria-pressed': String(id === s().libraryFilter), onclick: () => (updateSettings({ libraryFilter: id }), drawResults()) }, label),
        ),
      );
    const other = s().libraryView === 'list' ? 'grid' : 'list';
    clear(viewBox, h('button', { type: 'button', class: 'icon-button', 'aria-label': other === 'grid' ? 'Show covers' : 'Show as a list', title: other === 'grid' ? 'Show covers' : 'Show as a list', onclick: () => (updateSettings({ libraryView: other }), drawResults()) }, icon(other)));
    clear(
      results,
      list.length
        ? h('div', { class: s().libraryView === 'list' ? 'library-list' : 'card-grid' }, list.map(item))
        : h(
            'div',
            { class: 'empty' },
            h('strong', {}, query ? `Nothing matches "${query}"` : 'Nothing here'),
            h('button', { type: 'button', onclick: () => { query = ''; search.value = ''; updateSettings({ libraryFilter: 'all' }); drawResults(); } }, 'Show everything'),
          ),
      h('p', { class: 'visually-hidden' }, `${list.length} of ${rows.length} novels shown`),
    );
  }

  const search = h('input', { type: 'search', class: 'library-search', placeholder: 'Search your Library', 'aria-label': 'Search your Library', oninput: (ev) => { query = ev.target.value; drawResults(); } });
  const sort = h('label', { class: 'library-sort' }, h('span', { class: 'visually-hidden' }, 'Sort'), h('select', { onchange: (ev) => (updateSettings({ librarySort: ev.target.value }), drawResults()) }, T.SORTS.map(([id, label]) => h('option', { value: id, selected: id === s().librarySort }, label))));
  drawResults();
  return h(
    'section',
    { class: 'following' },
    h('div', { class: 'section-head' }, h('h2', {}, 'Your stories'), viewBox),
    rows.length >= 8 ? h('div', { class: 'library-tools' }, search, sort) : null,
    tools ? filterBox : null,
    results,
  );
}

function dismissAuthorNews(n, root) {
  const v = state.local.authorNovels[n.profile];
  v.fresh = (v.fresh || []).filter((x) => x !== n.novel);
  saveLocalState();
  draw(root);
}

export function moveBanner(address, redraw) {
  const m = state.local.moves[address];
  if (!m) return null;
  const to = new URL(m.to);
  const host = to.hostname === new URL(address).hostname ? to.hostname + to.pathname.replace(/\/[^/]*$/, '/') : to.hostname;
  return h(
    'div',
    { class: 'banner', role: 'alert' },
    h('p', {}, `"${m.title || novelTitle(address)}" says it moved to ${host}. Follow it there?`),
    h('p', { class: 'muted small' }, "We couldn't confirm this move with the author's profile, so we're asking you first."),
    h('button', { type: 'button', class: 'primary', onclick: () => { updateLibrary((lib) => L.applyMove(lib, address, m.to, { now: now() })); delete state.local.moves[address]; saveLocalState(); state.novels.delete(address); redraw(); } }, 'Yes, follow it there'),
    ' ',
    h('button', { type: 'button', onclick: () => { delete state.local.moves[address]; state.local.moveDeclined = { ...(state.local.moveDeclined || {}), [address]: m.to }; saveLocalState(); redraw(); } }, 'No, keep the old address'),
  );
}

export { checkFollowed };
