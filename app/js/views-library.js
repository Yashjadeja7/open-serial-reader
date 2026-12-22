// The Library home (readers 3.2), the "Open a link" screen, and Settings (with Library export/import).

import { notificationsAvailable, badgeAvailable, permission, backgroundChecks, turnOn, turnOff, saveWatchList, showBadge, announceNew } from './alerts.js';
import * as T from './library-tools.js';
import { readingCard, exportStats, importStats } from './views-stats.js';
import { STATS_EXTENSION } from './stats.js';
import { h, clear, toast, domainOf } from './dom.js';
import { state, now, link, go, message, updateLibrary, updateSettings, saveLocalState, getNovel, metaEntries } from './app.js';
import * as L from './library.js';
import { openLink } from './open-link.js';
import { parseGiftLink, connectAddresses } from './connect.js';
import { startTrip } from './views-connect.js';
import { accountSection } from './views-account.js';
import { canCheck, afterCheck } from './checker.js';
import { fetchFile, parseJson, toNetwork } from './net.js';
import { getProfile, getFile } from './service.js';
import { ratingInfo, byOrder } from './novel.js';
import { voices, speechAvailable, onVoicesChanged } from './speech.js';
import { openBundleFile } from './bundle-view.js';
import { shelvesSection, marksCount } from './views-marks.js';
import { storageSection } from './views-storage.js';
import { readingSettingsCard } from './views-display.js';
import { canInstall, install, isInstalled, installsFromShareMenu, onInstallChange } from './pwa.js';
import { writingDesk } from './preview.js';
import { canKeepScreenOn } from './screen.js';

const SAMPLES = [
  ['The Salt Lantern (author web page)', 'https://saltlantern.example/'],
  ['Tamsin Vale (author profile)', 'https://tamsinvale.example/author.json'],
  ['A shared chapter', 'https://saltlantern.example/#entry=second-path&paragraph=3'],
  ['Follow link', 'web+openserial:https://saltlantern.example/novel.json'],
  ['An unlock link (chapter 4 unlocked)', 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json'],
];

// ---------- open a link ----------

export async function openAndGo(input, statusEl) {
  if (statusEl) clear(statusEl, h('span', { class: 'muted' }, 'Opening…'));
  // A gift link someone sent: the author's connect page with a gift code (monetization 7.7).
  const gift = parseGiftLink(input);
  if (gift) return offerGift(gift, statusEl);
  const result = await openLink(input);
  if (result.error) {
    if (statusEl) clear(statusEl, h('p', { class: 'problem', role: 'alert' }, message(result.error)));
    return;
  }
  if (result.type === 'author') return go('author', { a: result.address });
  if (result.type === 'list') return go('list', { a: result.address });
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
  if (result.entry) return go('read', { a: result.address, e: result.entry, p: result.paragraph });
  return go('novel', { a: result.address });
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
      h('h2', {}, '🎁 A gift for you'),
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
  clear(
    root,
    h('h1', {}, 'Open a link'),
    h('p', { class: 'muted' }, "Paste any link you were given: an author's website, a novel, a shared chapter, or an unlock link."),
    openBox({ autofocus: true }),
    h('section', { class: 'card' }, h('h2', {}, 'Got a novel file?'), h('p', { class: 'muted' }, 'If a friend gave you a novel as a file, or you saved one earlier, open it here. We check it really comes from the author first.'), h('input', { type: 'file', accept: '.zip,application/zip', 'aria-label': 'Choose a permanent copy file', onchange: (ev) => ev.target.files[0] && openBundleFile(ev.target.files[0], status) }), status),
    samples(),
  );
  if (params.link) openAndGo(params.link, root.querySelector('.open-status'));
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
        coverTile(i.title || 'A novel', 'cover-tile'),
        h('a', { class: 'story', href: link('open', { link: i.novel }) }, h('strong', {}, i.title || 'A novel'), i.note ? h('span', { class: 'muted small' }, i.note) : null),
        followed ? h('span', { class: 'tag unlocked' }, 'In your Library') : null,
      );
    }),
  );
}

// "Stories to try": a reading list chosen by whoever runs this app (config.json "featured", config.js).
// Locally it's the test list of public-domain classics.
function discover() {
  const box = h('section', { class: 'discover' });
  if (!state.config.featured) return box;
  loadList(state.config.featured).then((list) => {
    if (list && list.items.length) clear(box, h('h2', {}, list.title || 'Stories to try'), list.description ? h('p', { class: 'muted' }, list.description) : null, listItems(list));
  });
  return box;
}

// The sister app for writers, if this copy of the app points to one (config.json "authorApp").
function writeYourOwn(long = false) {
  const desk = writingDesk(state.config);
  if (!desk) return null;
  const open = (words, cls) => h('a', { class: cls, href: desk, target: '_blank', rel: 'noopener' }, words);
  if (!long) return h('p', { class: 'write-own small' }, 'Like writing? ', open('Write your own story ↗'));
  return h(
    'section',
    { class: 'card write-own' },
    h('h2', {}, 'Write your own story'),
    h('p', { class: 'muted' }, "The writing desk is Serial Reader's sister app for writers. Write your chapters, see them here as readers will, then put your novel online on your own website. It's free and needs no account."),
    open('Open the writing desk ↗', 'button'),
  );
}

export async function renderList(root, params) {
  clear(root, h('div', { class: 'skeleton' }, h('div', { class: 'sk sk-title' }), h('div', { class: 'sk sk-line' }), h('div', { class: 'sk sk-line short' })));
  const list = await loadList(params.a);
  if (!list) return clear(root, h('p', { class: 'problem' }, message('unreadable')));
  const notFollowed = list.items.filter((i) => !L.isFollowing(state.lib, i.novel));
  clear(
    root,
    h('h1', {}, list.title || 'Reading list'),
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
  const due = L.followedNovels(state.lib).filter((f) => {
    const c = state.local.checks[f.novel];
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

// ---------- the Library home ----------

export function renderLibrary(root) {
  draw(root);
  checkFollowed(false).then((changed) => {
    if (changed && location.hash.replace(/^#\/?/, '').split('?')[0] in { '': 1, library: 1 }) draw(root);
  });
}

function novelTitle(address) {
  const m = state.local.meta[address];
  const f = L.findFollow(state.lib, address);
  return (m && m.title) || (f && f.title) || address;
}

// A coloured tile with the title, for novels without a cover picture (the colour comes from the title).
export function coverTile(title, cls = 'cover placeholder') {
  let hash = 0;
  for (const ch of String(title)) hash = (hash * 31 + ch.codePointAt(0)) % 360;
  return h('div', { class: cls, 'aria-hidden': 'true', style: `--tile-a: hsl(${hash} 45% 42%); --tile-b: hsl(${(hash + 40) % 360} 50% 22%)` }, title);
}

function cover(address) {
  const m = state.local.meta[address];
  if (!m || !m.cover || !state.settings.pictures) return coverTile(novelTitle(address));
  return h('img', { class: 'cover', src: toNetwork(m.cover), alt: m.cover_alt || '', loading: 'lazy', referrerpolicy: 'no-referrer' });
}

function entryName(address, e) {
  const words = (state.local.meta[address] || {}).words || 'Chapters';
  const one = words.replace(/s$/, '');
  if (e.type === 'notice') return 'News';
  return e.label || (typeof e.number === 'number' ? `${one} ${e.number}` : one);
}

function hiddenForRating(address) {
  const m = state.local.meta[address];
  return m && ratingInfo(m.rating).adult && !state.settings.showAdult;
}

function draw(root) {
  const follows = L.followedNovels(state.lib).filter((f) => !hiddenForRating(f.novel));
  const cont = L.continueReading(state.lib).filter((f) => !hiddenForRating(f.novel));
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

  const moves = follows.filter((f) => state.local.moves[f.novel]);
  const authorNews = Object.entries(state.local.authorNovels).flatMap(([profile, v]) => (v.fresh || []).map((n) => ({ profile, novel: n, name: v.name })));

  clear(
    root,
    h('div', { class: 'library-head' }, h('h1', {}, 'Library'), follows.length ? h('button', { type: 'button', onclick: () => checkFollowed(true).then(() => draw(root)) }, 'Check for new chapters') : null),
    readingCard(),
    !follows.length
      ? h(
          'section',
          { class: 'card welcome' },
          h('h2', {}, 'Welcome! Your Library is empty.'),
          h('ol', { class: 'steps' }, h('li', {}, 'Find a story you like on its author\'s website.'), h('li', {}, 'Copy the page\'s link and paste it below.'), h('li', {}, 'Press ', h('strong', {}, 'Follow'), '. New chapters will show up here.')),
          openBox(),
          h('p', { class: 'muted small' }, 'No account needed. Everything stays on this device unless you save it.'),
          writeYourOwn(),
          discover(),
        )
      : null,
    moves.map((f) => moveBanner(f.novel, () => draw(root))),
    authorNews.length
      ? h('section', {}, h('h2', {}, 'From authors you follow'), h('ul', { class: 'list' }, authorNews.map((n) => h('li', {}, h('a', { href: link('open', { link: n.novel }) }, `${n.name || 'An author you follow'} started a new novel`), ' ', h('button', { type: 'button', class: 'link-button small', onclick: () => dismissAuthorNews(n, root) }, 'Dismiss')))))
      : null,
    cont.length ? h('section', {}, h('h2', {}, 'Continue reading'), h('div', { class: 'continue-row' }, continueCard(cont[0], true), cont.length > 1 ? h('div', { class: 'continue-more' }, cont.slice(1, 5).map((f) => continueCard(f))) : null)) : null,
    follows.length
      ? h(
          'section',
          {},
          h('h2', {}, 'New chapters'),
          fresh.length
            ? h('ul', { class: 'list new-list card' }, fresh.slice(0, 30).map(({ f, e }) => h('li', {}, h('a', { href: e.type === 'notice' ? link('novel', { a: f.novel }) : link('read', { a: f.novel, e: e.id }) }, h('span', { class: e.type === 'notice' ? 'tag news' : 'tag' }, entryName(f.novel, e)), ' ', e.title, h('span', { class: 'muted' }, ` · ${novelTitle(f.novel)}`)), e.access !== 'free' && !e.fromPrivate ? h('span', { class: 'tag locked' }, 'Locked') : null)))
            : h('div', { class: 'empty' }, h('span', { class: 'empty-icon', 'aria-hidden': 'true' }, '☕'), h('strong', {}, 'All caught up'), 'Nothing new since you last looked.'),
        )
      : null,
    unlocked.length ? h('section', {}, h('h2', {}, 'Unlocked'), h('ul', { class: 'list new-list card' }, unlocked.map(({ f, e }) => h('li', {}, h('a', { href: link('read', { a: f.novel, e: e.id }) }, h('span', { class: 'tag unlocked' }, entryName(f.novel, e)), ' ', e.title, h('span', { class: 'muted' }, ` · ${novelTitle(f.novel)}`)))))) : null,
    follows.length ? followingSection(follows) : null,
    follows.length || L.followedNovels(state.lib).length ? shelvesSection(() => draw(root)) : null,
    marksCount() ? h('section', {}, h('h2', {}, 'Highlights and notes'), h('a', { class: 'button', href: link('marks') }, `🖍 My highlights and notes (${marksCount()})`)) : null,
    backupSection(() => draw(root)),
  );
}

// "Following": every followed novel, with search, sort, filters and a grid or list (library-tools.js).
// Typing in the search redraws only the results, so the field keeps its focus.
function followingSection(follows) {
  const rows = follows.map((f) => ({ f, row: T.libraryRow(f, state.local.meta[f.novel], metaEntries(f.novel), state.local.seen[f.novel]) }));
  const s = () => state.settings; // read fresh: updateSettings replaces the object
  let query = '';
  const tools = rows.length >= 3;
  const results = h('div', { class: 'following-results', 'aria-live': 'polite' });
  const filterBox = h('div', { class: 'choice-group library-filters', role: 'group', 'aria-label': 'Show' });
  const viewBox = h('div', { class: 'view-toggle', role: 'group', 'aria-label': 'Show as' });

  function item(row) {
    const m = state.local.meta[row.novel] || {};
    const c = state.local.checks[row.novel] || {};
    const note = m.gone || c.status === 'gone' ? 'No longer available' : c.status === 'unavailable' ? 'Not available' : c.status === 'retrying' ? "Couldn't check recently" : null;
    const pct = row.progress;
    const badge = row.fresh ? h('span', { class: 'unread-badge', 'aria-hidden': 'true' }, row.fresh > 99 ? '99+' : String(row.fresh)) : null;
    const bar = pct !== null ? h('span', { class: 'progress', role: 'img', 'aria-label': `${pct}% read` }, h('span', { style: `width:${pct}%` })) : null;
    const words = (m.words || 'Chapters').toLowerCase();
    const where = note || (pct === null ? null : row.read >= row.total ? 'Finished' : row.read ? `${row.read} of ${row.total} ${words} read` : row.started ? 'Started' : 'Not started');
    if (s().libraryView === 'list') {
      return h(
        'a',
        { class: 'library-row', href: link('novel', { a: row.novel }) },
        h('span', { class: 'row-cover' }, cover(row.novel), badge),
        h('span', { class: 'row-text' }, h('strong', {}, row.title), row.authors.length ? h('span', { class: 'muted small' }, row.authors.join(', ')) : null, bar, h('span', { class: 'muted small' }, where, row.fresh ? h('span', { class: 'tag new' }, `${row.fresh} new`) : null)),
      );
    }
    return h('a', { class: 'shelf-item', href: link('novel', { a: row.novel }) }, h('span', { class: 'shelf-cover' }, cover(row.novel), badge), h('span', { class: 'shelf-title' }, row.title), bar, where ? h('span', { class: 'muted small' }, pct && !note && row.read < row.total ? `${pct}% read` : where) : null, row.fresh ? h('span', { class: 'visually-hidden' }, `${row.fresh} new`) : null);
  }

  function drawResults() {
    const list = T.arrange(rows.map((r) => r.row), { query, sort: s().librarySort, filter: tools ? s().libraryFilter : 'all' });
    const counts = T.filterCounts(rows.map((r) => r.row), query);
    if (tools)
      clear(
        filterBox,
        T.FILTERS.map(([id, label]) =>
          h('button', { type: 'button', class: 'choice', 'aria-pressed': String(id === s().libraryFilter), onclick: () => (updateSettings({ libraryFilter: id }), drawResults()) }, label, id === 'all' ? null : h('span', { class: 'count' }, ` ${counts[id]}`)),
        ),
      );
    clear(
      viewBox,
      T.VIEWS.map((v) => h('button', { type: 'button', class: 'choice', 'aria-pressed': String(v === s().libraryView), 'aria-label': v === 'grid' ? 'Covers' : 'List', title: v === 'grid' ? 'Covers' : 'List', onclick: () => (updateSettings({ libraryView: v }), drawResults()) }, v === 'grid' ? '▦' : '☰')),
    );
    clear(
      results,
      list.length
        ? h('div', { class: s().libraryView === 'list' ? 'library-list card' : 'shelf' }, list.map(item))
        : h(
            'div',
            { class: 'empty' },
            h('strong', {}, query ? `Nothing matches "${query}"` : 'Nothing here'),
            h('button', { type: 'button', onclick: () => { query = ''; search.value = ''; updateSettings({ libraryFilter: 'all' }); drawResults(); } }, 'Show everything'),
          ),
      h('p', { class: 'visually-hidden' }, `${list.length} of ${rows.length} novels shown`),
    );
  }

  const search = h('input', { type: 'search', class: 'library-search', placeholder: 'Search by title, author or tag', 'aria-label': 'Search your Library', oninput: (ev) => { query = ev.target.value; drawResults(); } });
  const sort = h('label', { class: 'library-sort' }, h('span', { class: 'muted small' }, 'Sort'), h('select', { onchange: (ev) => (updateSettings({ librarySort: ev.target.value }), drawResults()) }, T.SORTS.map(([id, label]) => h('option', { value: id, selected: id === s().librarySort }, label))));
  drawResults();
  return h(
    'section',
    { class: 'following' },
    h('div', { class: 'following-head' }, h('h2', {}, 'Following', h('span', { class: 'muted count-note' }, ` ${rows.length}`)), viewBox),
    tools ? h('div', { class: 'library-tools' }, search, sort) : null,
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

// How much of a novel the reader has finished, as a whole percentage (null if unknown).
function novelProgress(f) {
  const chapters = metaEntries(f.novel).filter((e) => e.type !== 'notice' && !e.removed);
  if (!chapters.length) return null;
  return Math.round((chapters.filter((e) => L.isRead(f, e)).length / chapters.length) * 100);
}

function continueCard(f, big = false) {
  const entries = metaEntries(f.novel);
  const story = entries.filter((x) => x.type !== 'notice').sort(byOrder);
  let e = entries.find((x) => x.id === f.progress.entry);
  let pct = Math.round((f.progress.position || 0) * 100);
  let upNext = false;
  // Finished this chapter? Offer the next one instead of the end of the old one.
  if (e && L.isRead(f, e) && pct >= 90) {
    // The next one in the story (never one the author removed, monetization 6.9).
    const next = story.slice(story.findIndex((x) => x.id === e.id) + 1).find((x) => !x.removed);
    if (next) {
      e = next;
      pct = 0;
      upNext = true;
    }
  }
  const whole = novelProgress(f);
  return h(
    'a',
    { class: big ? 'continue-hero' : 'continue-card', href: link('read', { a: f.novel, e: e ? e.id : f.progress.entry }) },
    cover(f.novel),
    h(
      'span',
      { class: 'continue-text' },
      h('strong', {}, novelTitle(f.novel)),
      h('span', { class: big ? '' : 'small' }, upNext ? 'Up next · ' : '', e ? `${entryName(f.novel, e)}: ${e.title}` : 'Continue reading'),
      e && e.access !== 'free' && !e.fromPrivate ? h('span', { class: 'tag locked' }, 'Locked') : null,
      h('span', { class: 'progress', role: 'img', 'aria-label': `${pct}% through this chapter` }, h('span', { style: `width:${pct}%` })),
      big && whole !== null ? h('span', { class: 'muted small' }, `${pct}% through this chapter · ${whole}% of the novel`) : null,
      big ? h('span', { class: 'button primary resume' }, upNext ? 'Start next chapter' : 'Resume reading') : null,
    ),
  );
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

// ---------- Library export and import (readers §5) ----------

function backupSection(redraw) {
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });
  return h(
    'section',
    { class: 'card backup' },
    h('h2', {}, 'Back up your Library'),
    h('p', {}, 'Save your Library as a file to keep it safe, or to move it to another app or device.'),
    h('p', { class: 'warning' }, 'Keep this file private, like a password: it includes the links to chapters you unlocked.'),
    h('button', { type: 'button', class: 'primary', onclick: exportLibraryFile }, 'Save my Library'),
    ' ',
    h('label', { class: 'button' }, 'Add a saved Library', h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', onchange: (ev) => importLibraryFile(ev.target.files[0], status, redraw) })),
    status,
  );
}

export function exportLibraryFile() {
  // Reading stats ride along as an extension keyed by this app's own address (spec README, V5).
  const base = L.exportLibrary(state.lib, { now: now() });
  const data = { ...base, extensions: { ...(base.extensions || {}), [STATS_EXTENSION]: exportStats() } };
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'library.json' });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

export async function importLibraryFile(file, status, redraw) {
  if (!file) return;
  const incoming = parseJson(await file.text());
  const result = L.importLibrary(state.lib, incoming, { now: now() });
  if (result.error) {
    clear(status, h('span', { class: 'problem' }, message(result.error)));
    return;
  }
  importStats(incoming.extensions && incoming.extensions[STATS_EXTENSION]);
  // Import merges, never replaces (5.3).
  const before = new Map(state.lib.follows.map((f) => [f.novel, f.private]));
  updateLibrary(() => result.library);
  state.novels.clear();
  toast(`Library merged. ${result.added} new novel${result.added === 1 ? '' : 's'} added; you now have ${result.total}.`);
  // Reload novels that are new, or whose personal link just arrived, so Unlocked is right straight away.
  for (const f of L.followedNovels(state.lib)) if (!before.has(f.novel) || before.get(f.novel) !== f.private) await getNovel(f.novel, { fresh: true });
  await checkFollowed(false);
  redraw();
}

// ---------- settings ----------

export function renderSettings(root) {
  const s = state.settings;
  const select = (name, value, options, onchange) => h('select', { name, onchange: (ev) => onchange(ev.target.value) }, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
  const check = (label, key) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s[key], onchange: (ev) => updateSettings({ [key]: ev.target.checked }) }), label);
  const voiceSelect = h('select', { name: 'voice', onchange: (ev) => updateSettings({ voice: ev.target.value }) });
  const fillVoices = () => clear(voiceSelect, h('option', { value: '' }, 'Match the novel\'s language'), voices().map((v) => h('option', { value: v.name, selected: v.name === s.voice }, `${v.name} (${v.lang})`)));
  fillVoices();
  onVoicesChanged(fillVoices);
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });

  clear(
    root,
    h('h1', {}, 'Settings'),
    readingSettingsCard(),
    h(
      'section',
      { class: 'card form' },
      h('h2', {}, 'Reading'),
      check('Show pictures in chapters', 'pictures'),
      check('Show novels for adults (18+) and novels with an unknown rating', 'showAdult'),
      canKeepScreenOn() ? [check('Keep the screen on while reading', 'keepScreenOn'), h('p', { class: 'muted small' }, 'It can still sleep after 10 minutes without a touch, unless the chapter is being read aloud or is scrolling by itself.')] : null,
      h('p', {}, h('a', { href: link('stats') }, 'Your reading: time, streak and a daily goal')),
      matchMedia('(hover: hover) and (pointer: fine)').matches ? h('p', { class: 'muted small' }, 'While reading, press ', h('kbd', {}, '?'), ' to see the keyboard shortcuts.') : null,
      h('label', {}, 'Show prices in ', select('currency', s.currency, [['', 'My region'], ['INR', 'Indian rupees'], ['USD', 'US dollars'], ['EUR', 'Euros'], ['GBP', 'British pounds']], (v) => updateSettings({ currency: v }))),
    ),
    h(
      'section',
      { class: 'card form' },
      h('h2', {}, 'Read aloud'),
      speechAvailable() ? null : h('p', { class: 'problem' }, "This browser can't read aloud."),
      h('label', {}, 'Voice ', voiceSelect),
      h('label', {}, 'Speed ', h('input', { type: 'range', min: '0.6', max: '2', step: '0.1', value: s.rate, oninput: (ev) => updateSettings({ rate: Number(ev.target.value) }) })),
      check("Also read the author's notes", 'readNotesAloud'),
      check('Keep going into the next chapter', 'listenContinue'),
      h('p', { class: 'muted small' }, 'While listening, tap ⋯ for a sleep timer and the same choices.'),
    ),
    installSection(),
    h(
      'section',
      { class: 'card form' },
      h('h2', {}, 'Follow buttons on websites'),
      h('p', {}, 'Let Follow buttons on authors\' websites open in this app.'),
      h('button', { type: 'button', onclick: () => registerFollowLinks(status) }, 'Open Follow buttons with this app'),
      status,
    ),
    alertsSection(),
    accountSection(),
    storageSection(),
    backupSection(() => renderSettings(root)),
    writeYourOwn(true),
  );
}

// New chapter alerts: asked for only when the reader presses the button (alerts.js).
function alertsSection() {
  const body = h('div', {});
  const status = h('p', { class: 'small', role: 'status' });
  const draw = async () => {
    const on = state.settings.alerts && permission() === 'granted';
    const bg = on ? await backgroundChecks() : null;
    clear(
      body,
      !notificationsAvailable()
        ? h('p', {}, "This browser can't show alerts. New chapters still show up in your Library.")
        : on
          ? [
              h('p', {}, h('strong', {}, '✓ Alerts are on.')),
              h('p', { class: 'muted small' }, bg === 'background' ? "Your device checks the novels you follow about twice a day, straight with each author's site, even when the app is closed." : "This browser only lets the app check while it's open (in any tab). Installed from Chrome or Edge, it can also check when it's closed."),
              h('button', { type: 'button', onclick: async () => { await turnOff(); status.textContent = 'Alerts are off.'; draw(); } }, 'Turn off alerts'),
            ]
          : permission() === 'denied'
            ? h('p', {}, "Alerts are blocked for this app. To get them, allow notifications for this site in your browser's settings, then come back here.")
            : [
                h('p', {}, 'Get a notification when a novel you follow has a new chapter.'),
                h('p', { class: 'muted small' }, "Your device does the checking, straight with each author's site. Nothing about you is sent anywhere else."),
                h('button', { type: 'button', class: 'primary', onclick: async () => {
                  const r = await turnOn();
                  status.textContent = r.ok ? '' : r.error === 'blocked' ? 'Alerts were blocked. You can allow them in your browser settings.' : r.error === 'unsupported' ? "This browser can't show alerts." : 'Alerts stay off.';
                  draw();
                } }, 'Turn on alerts'),
              ],
      badgeAvailable() ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.settings.alertsBadge !== false, onchange: (ev) => { updateSettings({ alertsBadge: ev.target.checked }); if (!ev.target.checked) showBadge(0); saveWatchList(); } }), 'Show the number of new chapters on the app icon') : null,
    );
  };
  draw();
  return h('section', { class: 'card form' }, h('h2', {}, 'New chapter alerts'), body, status);
}

// Installing gives the app its own icon and window, and makes it open without internet.
function installSection() {
  if (isInstalled()) return null;
  const body = h('div', {});
  const draw = () =>
    clear(
      body,
      canInstall()
        ? h('button', { type: 'button', class: 'primary', onclick: () => install() }, 'Install app')
        : installsFromShareMenu()
          ? h('p', {}, 'On iPhone or iPad: in Safari, tap ', h('strong', {}, 'Share'), ', then ', h('strong', {}, 'Add to Home Screen'), '.')
          : h('p', { class: 'muted small' }, "If your browser offers it, use its menu: Install app, or Add to Home screen. Some browsers can't install apps."),
    );
  draw();
  const stop = onInstallChange(() => (body.isConnected ? draw() : stop()));
  return h('section', { class: 'card' }, h('h2', {}, 'Install the app'), h('p', {}, 'Get Serial Reader on your home screen or desktop, in its own window. It opens even without internet.'), body);
}

function registerFollowLinks(status) {
  try {
    navigator.registerProtocolHandler('web+openserial', `${location.origin}${location.pathname}#/open?link=%s`);
    clear(status, 'Done. Your browser may ask you to confirm.');
  } catch {
    clear(status, h('span', { class: 'problem' }, "This browser doesn't allow that."));
  }
}

export { checkFollowed, fetchFile };
