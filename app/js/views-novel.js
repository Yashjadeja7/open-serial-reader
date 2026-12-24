// The novel page (app-maker step 2) with its chapter list (step 3), and the author profile.

import { h, clear, externalLink, contactLink, toast, didNotLoad } from './dom.js';
import { state, now, link, go, message, updateLibrary, saveLocalState, getNovel, setPreview, placeOf, isUnchecked, UNCHECKED_WARNING } from './app.js';
import * as L from './library.js';
import { kindWords, ratingInfo, statusLabel, roleLabel, linkType, relLabel, textDirection, groupByVolume, inReadingOrder, entryLabel, isLocked, minutesFor, WORDS_PER_MINUTE, isVerifiedBy, translationIsOfficial, chapterCount as countChapters, licenseInWords, copiesInWords, rightsContact, nextToCome, neighbours } from './novel.js';
import { shelfPicker, marksCount } from './views-marks.js';
import { reviewsSection } from './views-reviews.js';
import { getProfile, getFile, loadNotice, acceptSeal } from './service.js';
import { PRACTICE_KEY } from './permanence.js';
import { nextWords, scheduleWords, madeWords, aiWords } from './author-says.js';
import { followedNote } from './views-saved.js';
import { toNetwork, parseJson } from './net.js';
import { buildText } from './text-view.js';
import { shareLink } from './lib/share.js';
import { moveBanner, handleMove } from './views-library.js';
import { coverImage, tint } from './covers.js';
import { longTime } from './stories.js';
import { openSheet, closeSheet } from './sheet.js';
import { icon } from './icons.js';
import { offlinePanel } from './views-storage.js';
import { findPanel } from './views-find.js';
import { removeFiles } from './store.js';
import { formatDate } from './money.js';
import { supportSection, restoreButton, managePage } from './views-connect.js';
import { commentsPanel } from './views-comments.js';

const resolve = (l, base) => {
  try {
    return new URL(l, base).href;
  } catch {
    return null;
  }
};

// Loading skeletons: grey shapes where the content will be, instead of a plain "Loading…".
export function loadingView(root, kind = 'novel') {
  const lines = (n) => Array.from({ length: n }, (_, i) => h('div', { class: `sk sk-line${i % 3 === 2 ? ' short' : ''}` }));
  const shape =
    kind === 'reading'
      ? h('div', { class: 'skeleton reading' }, h('div', { class: 'sk sk-line short' }), h('div', { class: 'sk sk-title' }), ...lines(12))
      : h('div', { class: 'skeleton' }, h('div', { class: 'sk-row' }, h('div', { class: 'sk sk-cover' }), h('div', {}, h('div', { class: 'sk sk-title' }), ...lines(4))), ...lines(6));
  clear(root, h('div', { 'aria-busy': 'true', 'aria-live': 'polite' }, h('span', { class: 'visually-hidden' }, 'Loading'), shape));
}

export function problemView(root, code, extra) {
  const retry = ['fetch-failed', 'network', 'not-found', 'archive-missing', 'seal-broken'].includes(code);
  clear(
    root,
    h(
      'div',
      { class: 'empty' },
      icon('info'),
      h('p', { class: 'problem', role: 'alert' }, message(code)),
      extra || null,
      h('p', { class: 'button-row centred' }, retry ? h('button', { type: 'button', class: 'primary', onclick: () => window.dispatchEvent(new HashChangeEvent('hashchange')) }, 'Try again') : null, h('a', { class: 'button', href: link('library') }, 'Back to your Library')),
    ),
  );
}

// Adult novels (and unknown ratings) stay hidden unless the reader opted in (core 6.2).
export function adultGate(root, onShow) {
  clear(
    root,
    h(
      'div',
      { class: 'empty' },
      icon('lock'),
      h('h1', {}, 'For adults only'),
      h('p', {}, "This story is marked 18+, or has a rating this app doesn't know."),
      h('button', { type: 'button', class: 'primary', onclick: () => { state.settings.showAdult = true; import('./app.js').then((m) => m.updateSettings({ showAdult: true })); onShow(); } }, 'Show stories for adults'),
      ' ',
      h('a', { class: 'button', href: link('home') }, 'Go back'),
    ),
  );
}

export async function renderNovel(root, params) {
  const address = params.a;
  if (!address) return problemView(root, 'unsupported-link');
  loadingView(root);
  // The novel page is the full chapter list, so older chapters (archives) load here (core 5.5).
  // Background checks for new chapters only read the main file.
  const loaded = await getNovel(address, { withArchives: true });
  if (loaded.error) return problemView(root, loaded.error);
  if (loaded.moved) handleMove(address, loaded.moved);
  else if (state.local.moves[address]) {
    delete state.local.moves[address];
    saveLocalState();
  }
  const d = loaded.data;
  if (loaded.gone) return goneView(root, address, d);
  if (ratingInfo(d.rating).adult && !state.settings.showAdult) return adultGate(root, () => renderNovel(root, params));

  const words = kindWords(d.kind);
  const follow = L.findFollow(state.lib, address);
  const following = L.isFollowing(state.lib, address);
  const base = loaded.fetchedAddress;
  const dir = textDirection(d);

  // "New" badges compare with what the reader saw last time; then remember what they see now.
  const seenBefore = state.local.seen[address];
  state.local.seen[address] = L.updateSeen(seenBefore, loaded.entries.all);
  saveLocalState();
  const isNew = (e) => follow && !L.isRead(follow, e) && (seenBefore ? !seenBefore.ids.includes(e.id) : follow.followed && Date.parse(e.published) > Date.parse(follow.followed));

  const redraw = () => renderNovel(root, params);
  const followButton = h(
    'button',
    {
      type: 'button',
      class: following ? 'follow following' : 'follow',
      'aria-pressed': following ? 'true' : 'false',
      onclick: () => {
        const t = now();
        updateLibrary((lib) => (L.isFollowing(lib, address) ? L.unfollow(lib, address, { now: t }) : L.follow(lib, address, { title: d.title, now: t })));
        const on = L.isFollowing(state.lib, address);
        // The first time: where it's saved, and whether to say when the next chapter is out.
        const next = on && nextToCome(d, loaded.entries.chapters, words);
        justFollowed = on ? followedNote(next) : null;
        if (!justFollowed) toast(on ? 'In your Library.' : 'Not in your Library any more.');
        redraw();
      },
    },
    icon(following ? 'check' : 'plus'),
    following ? 'Following' : 'Follow',
  );

  const verified = await verifiedAuthors(base, d, loaded.preview);
  const progress = placeOf(address);
  // On from where they are: the same chapter, or the one after it once it's finished.
  const placeEntry = progress ? loaded.entries.chapters.find((c) => c.id === progress.entry) : null;
  const finished = placeEntry && follow && L.isRead(follow, placeEntry) && progress.position >= 0.9;
  const startEntry = finished ? neighbours(loaded.entries.chapters, placeEntry.id).next : placeEntry;
  const firstReadable = loaded.entries.chapters[0];
  const reader = loaded.privateCopy && loaded.privateCopy.data && loaded.privateCopy.data.reader;
  const coverSrc = d.cover ? resolve(d.cover, base) : null;

  const more = () =>
    openSheet(
      d.title || 'More',
      h(
        'div',
        { class: 'menu-list' },
        shelfPicker(address, root, () => (closeSheet(), redraw())),
        loaded.preview ? null : h('button', { type: 'button', class: 'quiet-link', onclick: () => import('./views-clubs.js').then((m) => m.openAddToClub(address, d.title), didNotLoad) }, icon('users'), 'Add to a club', icon('right')),
        loaded.preview ? null : h('button', { type: 'button', class: 'quiet-link', onclick: () => keepCopy(address, loaded, words) }, icon('download'), 'Keep a copy', icon('right')),
        loaded.preview ? null : findPanel(address, loaded, words),
        marksCount(address) ? h('a', { class: 'quiet-link', href: link('marks', { a: address }) }, icon('highlighter'), 'Your highlights and notes', h('span', { class: 'muted' }, String(marksCount(address))), icon('right')) : null,
        loaded.preview ? null : h('button', { type: 'button', class: 'quiet-link', onclick: () => report(address, d) }, icon('flag'), 'Report this story', icon('right')),
      ),
    );
  const square = (name, label, onclick) => h('button', { type: 'button', class: 'square', 'aria-label': label, title: label, onclick }, icon(name));

  const hero = h(
    'header',
    { class: 'novel-hero tone bleed' },
    h(
      'div',
      { class: 'novel-head', dir, lang: d.language || null },
      coverImage(coverSrc, d.title || '', { alt: d.cover_alt || '', cls: 'cover big', eager: true }),
      h(
        'div',
        { class: 'novel-info' },
        h('h1', {}, d.title),
        d.subtitle ? h('p', { class: 'subtitle' }, d.subtitle) : null,
        authorsLine(address, d, verified),
        factsRow(loaded, words),
        reader ? supporterLine(reader, reader.subscription ? managePage(d, loaded.fetchedAddress || address) : null) : null,
        h(
          'div',
          { class: 'novel-actions' },
          startEntry ? h('a', { class: 'button primary read-now', href: link('read', { a: address, e: startEntry.id }) }, icon('play', 'solid'), `Continue ${entryLabel(startEntry, words)}`) : firstReadable ? h('a', { class: 'button primary read-now', href: link('read', { a: address, first: '1' }) }, icon('play', 'solid'), finished ? 'Read it again' : 'Start reading') : null,
          followButton,
          square('share', 'Share', () => share(shareLink({ ...d, self: base }), d.title)),
          square('more', 'More', more),
        ),
      ),
    ),
  );
  tint(hero, coverSrc, d.title || '');

  // Tabs that would be empty aren't shown. Reviews arrive later, so their tab appears when they do.
  const reviews = reviewsSection(d, base, loaded.entries.chapters, words);
  const comments = loaded.preview ? null : commentsPanel({ address, d })?.el || null;
  const support = loaded.preview ? null : supportSection(address, d, { owned: Boolean(follow && follow.private) });
  const tabs = tabbed(
    [
      ['chapters', words.Many, [latestNews(loaded), comingNext(d, loaded, words), chapterList(address, loaded, words, follow, isNew, params, startEntry)]],
      ['about', 'About', aboutTab(address, d, base, loaded, follow, words)],
      ['talk', comments ? 'Community' : 'Reviews', [reviews, comments], () => Boolean(comments) || !reviews.hidden],
      ['support', 'Support', support ? [support] : null],
    ],
    params.tab,
  );
  new MutationObserver(() => tabs.refresh()).observe(reviews, { attributes: true, attributeFilter: ['hidden'] });

  const note = justFollowed;
  justFollowed = null;
  clear(
    root,
    previewRibbon(address, loaded, () => (following ? redraw() : go('library'))),
    hero,
    h(
      'div',
      { class: 'novel-body' },
      note,
      moveBanner(address, redraw),
      problemsBox(loaded),
      sealQuestion(loaded, redraw),
      summaryText(d, dir),
      tabs.el,
    ),
  );
}

// What to show once the page is drawn again after pressing Follow (views-saved.js).
let justFollowed = null;

const report = (address, d, options) => import('./views-report.js').then((m) => m.openReport(address, d, options), didNotLoad);

// One place for every way to keep a novel: on this device, for an e-reader, or as a file.
async function keepCopy(address, loaded, words) {
  const [{ ebookPanel }, { bundleSection }] = await Promise.all([import('./views-ebook.js'), import('./bundle-view.js')]).catch(() => (didNotLoad(), [{}, {}]));
  if (!ebookPanel) return;
  openSheet('Keep a copy', h('div', { class: 'menu-list keep-copy' }, offlinePanel(address, loaded, words), ebookPanel(address, loaded, words), bundleSection(address, loaded)));
}

// "Gold member · renews 4 January 2027", and where to change that.
function supporterLine(reader, manage) {
  const s = reader.subscription || {};
  const when = s.renews ? ` · renews ${formatDate(s.renews)}` : s.until ? ` · ${s.renews === null ? 'ends' : 'until'} ${formatDate(s.until)}` : '';
  return h('p', { class: 'supporter' }, icon('heart'), ` ${reader.label || 'Level ' + reader.level}${when}`, manage ? [' · ', externalLink(manage, 'Manage or cancel')] : null);
}

// When the next chapter comes, if the author said so.
function comingNext(d, loaded, words) {
  const said = nextWords(d, { one: words.one, have: loaded.entries.all.map((e) => e.id) }) || scheduleWords(d);
  return said && d.status !== 'completed' ? h('p', { class: 'coming-next' }, icon('clock'), said) : null;
}

// The few numbers that help someone decide: how much there is, how long it takes, who it's for.
function factsRow(loaded, words) {
  const d = loaded.data;
  const n = countChapters(d, loaded.entries.chapters, { archivesLoaded: loaded.archivesLoaded, mainAddress: loaded.fetchedAddress });
  const total = loaded.entries.chapters.reduce((sum, c) => sum + (c.word_count || 0), 0);
  const facts = [
    n ? [String(n), n === 1 ? words.one : words.many] : null,
    total >= WORDS_PER_MINUTE ? [longTime(minutesFor(total)), 'to read'] : null,
    ratingInfo(d.rating).label ? [ratingInfo(d.rating).label, 'rating'] : null,
    statusLabel(d.status) ? [statusLabel(d.status), 'status'] : null,
  ].filter(Boolean);
  return h('div', { class: 'facts' }, facts.map(([b, label]) => h('div', {}, h('b', {}, b), h('span', { class: 'muted' }, label))));
}

// The blurb: the first lines of it, and the rest on a tap.
function summaryText(d, dir) {
  if (!d.summary) return null;
  const p = h('p', { class: 'summary clamped', dir, lang: d.language || null }, d.summary);
  const more = h('button', { type: 'button', class: 'link-button', hidden: true, onclick: () => (p.classList.remove('clamped'), more.remove()) }, 'Read more');
  requestAnimationFrame(() => (more.hidden = p.scrollHeight <= p.clientHeight + 4));
  return [p, more];
}

// sections: [id, label, content, shown?]. Arrow keys move between tabs, as in any tab list.
function tabbed(sections, wanted) {
  const all = sections.filter(([, , content]) => content && content.length !== 0).map(([id, label, content, shown = () => true]) => ({ id, shown, button: h('button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': `panel-${id}`, onclick: () => pick(id) }, label), panel: h('div', { class: 'tab-panel', role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}` }, content) }));
  let current = all.some((t) => t.id === wanted) ? wanted : all[0].id;
  const bar = h('div', { class: 'tabs', role: 'tablist', onkeydown: (ev) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
    if (!step) return;
    const open = all.filter((t) => t.shown());
    const next = open[(open.findIndex((t) => t.id === current) + step + open.length) % open.length];
    pick(next.id);
    next.button.focus();
  } }, all.map((t) => t.button));
  function refresh() {
    for (const t of all) {
      t.button.hidden = !t.shown();
      t.button.setAttribute('aria-selected', String(t.id === current));
      t.button.tabIndex = t.id === current ? 0 : -1;
      t.panel.hidden = t.id !== current;
    }
  }
  function pick(id) {
    current = id;
    refresh();
  }
  refresh();
  return { el: h('div', {}, bar, all.map((t) => t.panel)), refresh };
}

function aboutTab(address, d, base, loaded, follow, words) {
  const warnings = Array.isArray(d.warnings) ? d.warnings : [];
  const links = (d.links || []).slice(0, 20).filter((l) => l && l.url && /^https:/.test(l.url));
  return [
    warnings.length ? h('p', {}, h('strong', {}, 'Contains '), warnings.join(', ')) : null,
    d.tags && d.tags.length ? h('div', { class: 'tag-row' }, d.tags.map((t) => h('a', { class: 'chip', href: link('discover', { tags: t }) }, t.charAt(0).toUpperCase() + t.slice(1)))) : null,
    newsSection(loaded),
    glossarySection(address, d, base, loaded, follow),
    connectedNovels(address, d, base),
    detailsSection(d, loaded),
    links.length ? h('section', {}, h('h2', {}, 'Links'), h('ul', { class: 'list' }, links.map((l) => h('li', {}, externalLink(l.url, l.title || linkType(l.type)))))) : null,
    rightsSection(d, loaded.preview ? null : () => report(address, d, { reason: 'copied' })),
  ].flat().filter(Boolean);
}

// What a seal says, and what it doesn't (permanence §4): the same person as before, and unchanged.
const SEAL = {
  first: 'Sealed by its publisher.',
  same: 'Same seal as last time.',
  unknown: 'We couldn’t check the seal just now.',
};
export function sealLine(seal) {
  const words = seal && SEAL[seal.state];
  if (!words) return null;
  return h('details', { class: 'fold seal-line' }, h('summary', {}, words), h('p', {}, 'A seal shows that new chapters come from the same person as the earlier ones, and that nobody changed them on the way. It doesn’t say who that person is, or who wrote the story.'));
}

// How often chapters come, how it was made, what the author asks of AI, and the seal: quiet lines.
function detailsSection(d, loaded) {
  const schedule = d.status === 'completed' ? null : scheduleWords(d);
  const example = loaded.signature && loaded.signature.state === 'practice';
  const lines = [schedule ? `New chapters: ${schedule}` : null, madeWords(d), aiWords(d), example ? 'An example story, here to show how the app works.' : null].filter(Boolean);
  const seal = sealLine(loaded.signature);
  return lines.length || seal ? h('section', { class: 'novel-details' }, h('h2', {}, 'Details'), lines.map((l) => h('p', {}, l)), seal) : null;
}

// What readers may do (identity and rights 4.2): the license in plain words, else the author's own words;
// where to ask the author (4.5); and what to do about a stolen copy, which is never "ask the author of
// this page": that could be the thief.
export function rightsSection(d, stolen) {
  const words = licenseInWords(d.license);
  const contact = rightsContact(d.rights_contact);
  const copies = copiesInWords(d.copies);
  if (!words && !d.rights && !contact && !stolen) return null;
  return h(
    'section',
    { class: 'rights' },
    h('h2', {}, 'What you may do'),
    words ? h('p', {}, words.text, words.url ? [' ', externalLink(words.url, 'Read the terms')] : null) : d.rights ? h('p', {}, d.rights) : h('p', {}, LICENSE_UNSAID),
    copies ? h('p', {}, copies) : null,
    words && d.rights ? h('p', { class: 'muted small' }, d.rights) : null,
    contact ? h('p', { class: 'small' }, contactLink(contact, 'Ask the author about using this story')) : null,
    stolen ? h('p', { class: 'small' }, h('button', { type: 'button', class: 'link-button', onclick: stolen }, 'Is this a stolen copy?')) : null,
  );
}
const LICENSE_UNSAID = licenseInWords({ id: 'all-rights-reserved' }).text; // copyright is automatic

function goneView(root, address, d) {
  const following = L.isFollowing(state.lib, address);
  clear(
    root,
    h(
      'div',
      { class: 'card' },
      h('h1', {}, d.title || 'Novel'),
      h('p', {}, message('gone')),
      h('p', { class: 'muted' }, 'Chapters you saved on this device stay readable.'),
      following ? h('button', { type: 'button', onclick: () => { updateLibrary((lib) => L.unfollow(lib, address, { now: now() })); go('library'); } }, 'Remove from Library') : null,
    ),
  );
}

// A novel sent from the author's writing desk (views-preview.js), shown from this device until they stop it.
function previewRibbon(address, loaded, after) {
  if (!loaded.preview) return null;
  const stop = async () => {
    setPreview(address, false);
    await removeFiles((info) => info.preview && info.novel === address);
    delete state.local.places[address];
    saveLocalState();
    after();
  };
  return h('div', { class: 'preview-ribbon bleed', role: 'note' }, h('strong', {}, 'Preview'), h('span', {}, 'Only you can see this.'), h('button', { type: 'button', onclick: stop }, 'Close preview'));
}

function problemsBox(loaded) {
  const items = [...new Set(loaded.problems || [])];
  if (loaded.fromCache && !loaded.preview) items.unshift('offline');
  // A copy nobody could check keeps its warning until the author's own site confirms the novel (5.2.1a).
  if (loaded.fromCache && isUnchecked(loaded.address)) items.unshift('unchecked');
  if (!items.length) return null;
  const text = (p) => (p === 'unchecked' ? h('strong', {}, UNCHECKED_WARNING) : p === 'offline' ? "Showing the copy saved on this device. The author's site couldn't be reached." : message(p));
  return h('div', { class: 'banner' }, items.map((p) => h('p', {}, text(p))), items.includes('private-stopped') ? restoreRow(loaded) : null);
}

// 410 link_stopped (monetization 9.1): get a new personal link through the author's site (7.6).
function restoreRow(loaded) {
  const button = loaded.data && restoreButton(loaded.address, loaded.data);
  if (button) return h('p', {}, button, h('span', { class: 'muted small' }, " Meanwhile you can still read the free chapters."));
  return h('p', { class: 'muted small' }, "This novel's site can't restore access from an app. Ask the author, or paste a new unlock link under Add a story.");
}

// The seal doesn't fit: said at the top, not under a tab. Another seal than before is for the reader to
// judge (4.3). What isn't what was sealed is never shown: this is the copy from before (service.js).
function sealQuestion(loaded, redraw) {
  const seal = loaded.signature;
  if (!seal || !['failed', 'changed'].includes(seal.state)) return null;
  if (seal.state === 'failed') return h('p', { class: 'warning', role: 'alert' }, seal.reason === 'signature-mismatch' ? 'This was changed after it was sealed.' : 'The seal now on this novel isn’t its author’s.', ' You’re seeing the last copy that was in order, saved on this device.');
  const key = loaded.data.id || loaded.address;
  const accept = () => {
    acceptSeal(state.local, loaded.data, loaded.fetchedAddress, seal.publicKey);
    saveLocalState();
    state.novels.delete(loaded.address);
    toast('OK. We’ll go by the new seal from now on.');
    redraw();
  };
  if ((state.local.leftSeals || {})[key] === seal.publicKey) return h('p', { class: 'warning small' }, 'This novel has another seal than before. ', h('button', { type: 'button', class: 'link-button', onclick: accept }, 'It’s still them'));
  return h(
    'div',
    { class: 'warning seal-question', role: 'alert' },
    h('p', {}, h('strong', {}, 'Is this still the same author?')),
    h('p', {}, 'This novel has another seal than last time. Authors get a new one when they lose the old one. It can also mean that someone else now has this address. If you’re not sure, look for news from the author somewhere else.'),
    h(
      'div',
      { class: 'button-row' },
      h('button', { type: 'button', onclick: accept }, 'Yes, it’s still them'),
      h('button', { type: 'button', onclick: () => {
        state.local.leftSeals = { ...(state.local.leftSeals || {}), [key]: seal.publicKey };
        saveLocalState();
        redraw();
      } }, 'Leave it'),
    ),
  );
}

async function verifiedAuthors(address, d, preview) {
  const out = new Map();
  for (const a of d.authors || []) {
    if (!a || !a.profile) continue;
    const profileAddress = resolve(a.profile, address);
    const p = profileAddress ? await getProfile(profileAddress) : null;
    if (p && !p.error) out.set(a, { address: p.address, ok: preview || isVerifiedBy(address, a, p.address, p.profile) });
  }
  return out;
}

function authorsLine(address, d, verified) {
  const authors = (d.authors || []).filter((a) => a && a.name);
  if (!authors.length) return null;
  return h(
    'p',
    { class: 'authors' },
    authors.map((a, i) => {
      const v = verified.get(a);
      const role = roleLabel(a.role);
      return [
        i ? ', ' : '',
        v ? h('a', { href: link('author', { a: v.address }) }, a.name) : a.name,
        role ? ` (${role})` : '',
        // Both files point at each other (core 8.2): the normal case, so nothing is said. A story that
        // names an author whose own page doesn't know it is the one to notice.
        v && !v.ok ? h('span', { class: 'muted small' }, ' (their page doesn’t list this story)') : '',
      ];
    }),
  );
}

export function share(address, title) {
  // A share link is always the public page plus #entry=…: never a personal link (readers 10.1.2).
  if (navigator.share) navigator.share({ title, url: address }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(address).then(() => toast('Link copied'), () => prompt('Copy this link', address));
  else prompt('Copy this link', address);
}

// Notices are news, not chapters (core 3.3). The latest one shows above the chapters while it's fresh.
const FRESH_NEWS = 45 * 864e5;
function notice(n, cls) {
  const body = h('div', { class: 'chapter-text' });
  loadNotice(n).then((r) => r.text && clear(body, buildText(document, r.text, { chapterAddress: n.contentAddress, imageSrc: toNetwork, pictures: state.settings.pictures })));
  return h('article', { class: cls }, icon('bell'), h('div', {}, h('h3', {}, n.title), body, h('p', { class: 'muted small' }, formatDate(n.published))));
}
function latestNews(loaded) {
  const n = loaded.entries.notices[0];
  return n && Date.now() - Date.parse(n.published) < FRESH_NEWS ? notice(n, 'latest-news') : null;
}
function newsSection(loaded) {
  const notices = loaded.entries.notices.slice(0, 5);
  return notices.length ? h('section', { class: 'news' }, h('h2', {}, 'News'), notices.map((n) => notice(n, 'latest-news'))) : null;
}

const shortDate = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export const REMOVED_WORDS = 'The author took this out of the story. You keep it because you bought it.';

const LONG_LIST = 40;
const FIRST_SHOWN = 25;

// next: the chapter "Continue" opens, marked in the list.
function chapterList(address, loaded, words, follow, isNew, params, next) {
  const d = loaded.data;
  // With any the author removed that this reader bought, in their old place (monetization 6.9).
  const chapters = inReadingOrder(loaded.entries);
  if (!chapters.length) return h('p', { class: 'muted' }, `No ${words.many} yet.`);
  const groups = groupByVolume(chapters, d.volumes || []);
  const missing = !loaded.archivesLoaded && d.archives && d.archives.length;

  const row = (c) => {
    const locked = isLocked(c) && !c.contentAddress;
    const read = follow && L.isRead(follow, c);
    const here = Boolean(next) && next.id === c.id;
    const numbered = !c.label && typeof c.number === 'number';
    const minutes = minutesFor(c.word_count);
    return h(
      'li',
      { class: [read ? 'read' : '', c.removed ? 'removed' : '', here ? 'here' : ''].filter(Boolean).join(' ') },
      h(
        'a',
        { href: link('read', { a: address, e: c.id }) },
        h('span', { class: 'num' }, numbered ? [h('span', { class: 'visually-hidden' }, `${words.One || 'Chapter'} `), String(c.number)] : icon('star')),
        h(
          'span',
          {},
          numbered ? null : h('span', { class: 'extra-label' }, entryLabel(c, words)),
          h('span', { class: 'title' }, c.title),
          // The entry's short teaser, if the author wrote one (readers 13.3).
          typeof c.summary === 'string' && c.summary.trim() ? h('span', { class: 'entry-summary' }, c.summary) : null,
          c.removed ? h('span', { class: 'entry-summary' }, REMOVED_WORDS) : null,
        ),
        h(
          'span',
          { class: 'side' },
          c.draft ? h('span', { class: 'tag draft' }, 'Draft') : null,
          c.removed ? h('span', { class: 'tag removed' }, 'Removed') : null,
          !c.removed && isNew(c) ? h('span', { class: 'tag new' }, 'New') : null,
          c.revision && c.revision.major ? h('span', { class: 'tag' }, 'Revised') : null,
          c.removed ? null : locked ? h('span', { class: 'tag locked' }, icon('lock'), Date.parse(c.free_on) > Date.now() ? `Free on ${shortDate(c.free_on)}` : 'Locked') : c.fromPrivate ? h('span', { class: 'tag unlocked' }, 'Unlocked') : null,
          read ? h('span', { class: 'read-mark', role: 'img', 'aria-label': 'Read' }, icon('check')) : minutes && !locked ? `${minutes} min` : null,
        ),
      ),
    );
  };

  // A long novel starts near the reader's place; everything else is one tap away.
  const box = h('div', {});
  const draw = (whole) => {
    const place = next ? chapters.findIndex((c) => c.id === next.id) : -1;
    const from = whole || chapters.length <= LONG_LIST ? 0 : Math.max(0, place - 2);
    const to = whole || chapters.length <= LONG_LIST ? chapters.length : from + FIRST_SHOWN;
    const shown = new Set(chapters.slice(from, to));
    clear(
      box,
      groups.map((g) => {
        const items = g.chapters.filter((c) => shown.has(c));
        return items.length ? h('div', { class: 'volume' }, g.title ? h('h3', {}, g.title) : null, h('ol', { class: 'chapter-list' }, items.map(row))) : null;
      }),
      shown.size < chapters.length ? h('p', { class: 'button-row' }, h('button', { type: 'button', onclick: () => draw(true) }, `Show all ${chapters.length} ${words.many}`)) : null,
    );
  };
  draw(false);
  return h(
    'section',
    { class: 'chapters' },
    h('h2', { class: 'visually-hidden' }, words.Many),
    box,
    missing ? h('p', { class: 'muted small' }, `Some earlier ${words.many} couldn't be loaded right now. `, h('button', { type: 'button', class: 'link-button', onclick: () => { state.novels.delete(address); window.dispatchEvent(new HashChangeEvent('hashchange')); } }, 'Try again')) : null,
  );
}

// Glossary: hide terms the reader hasn't reached yet, to avoid spoilers (core 10.1).
function glossarySection(address, d, base, loaded, follow) {
  if (!d.glossary) return null;
  const body = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  const details = h('details', { class: 'fold glossary' }, h('summary', {}, 'Characters, places and terms'), body);
  details.addEventListener(
    'toggle',
    async () => {
      const res = await getFile(resolve(d.glossary, base), { keep: { novel: address } });
      const g = res.ok ? parseJson(res.text) : null;
      if (!g || !Array.isArray(g.terms)) return clear(body, h('p', { class: 'muted' }, "The glossary couldn't be loaded."));
      const order = loaded.entries.chapters.map((c) => c.id);
      const place = (placeOf(address) || {}).entry;
      const reachedIndex = Math.max(place ? order.indexOf(place) : -1, ...loaded.entries.chapters.filter((c) => follow && L.isRead(follow, c)).map((c) => order.indexOf(c.id)));
      const visible = g.terms.filter((t) => !t.first_appears || (order.indexOf(t.first_appears) !== -1 && order.indexOf(t.first_appears) <= reachedIndex));
      const hidden = g.terms.length - visible.length;
      clear(body, h('dl', {}, visible.map((t) => [h('dt', {}, t.name, t.aliases && t.aliases.length ? h('span', { class: 'muted small' }, ` (${t.aliases.join(', ')})`) : null), h('dd', {}, t.description || '')])), hidden ? h('p', { class: 'muted small' }, `${hidden} more will appear as you read.`) : null);
    },
    { once: true },
  );
  return details;
}

function connectedNovels(address, d, base) {
  const related = (d.related || []).filter((r) => r && relLabel(r.rel) && resolve(r.url, base));
  const translations = (d.translations || []).filter((t) => t && resolve(t.url, base));
  const original = d.original && resolve(d.original.url, base);
  if (!related.length && !translations.length && !original) return null;
  const originalNote = h('span', {});
  if (original) {
    getFile(original).then((res) => {
      const o = res.ok ? parseJson(res.text) : null;
      if (o) clear(originalNote, translationIsOfficial(address, d, original, o) ? ' (official translation)' : ' (fan translation: the original doesn\'t list it)');
    });
  }
  return h(
    'section',
    {},
    h('h2', {}, 'Same world, other languages'),
    h(
      'ul',
      { class: 'list' },
      original ? h('li', {}, 'Original: ', h('a', { href: link('open', { link: original }) }, d.original.title || 'the original'), originalNote) : null,
      translations.map((t) => h('li', {}, `Also in ${languageName(t.language)}: `, h('a', { href: link('open', { link: resolve(t.url, base) }) }, t.title || languageName(t.language)))),
      related.map((r) => h('li', {}, `${relLabel(r.rel)}: `, h('a', { href: link('open', { link: resolve(r.url, base) }) }, r.title || 'another novel'))),
    ),
  );
}

function languageName(code) {
  try {
    return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(code);
  } catch {
    return code;
  }
}

// ---------- author profile ----------

export async function renderAuthor(root, params) {
  const address = params.a;
  loadingView(root);
  const p = await getProfile(address);
  if (p.error) return problemView(root, p.error);
  const a = p.profile;
  const following = L.isFollowingAuthor(state.lib, p.address);
  const avatar = a.avatar && state.settings.pictures ? resolve(a.avatar, p.address) : null;
  const links = (a.links || []).slice(0, 20).filter((l) => l && l.url && /^https:/.test(l.url));
  const contact = rightsContact(a.rights_contact);
  const name = a.name || 'Author';

  const hero = h(
    'header',
    { class: 'novel-hero author-hero tone bleed' },
    h(
      'div',
      { class: 'novel-head' },
      avatar ? h('img', { class: 'avatar', src: toNetwork(avatar), alt: a.avatar_alt || '', referrerpolicy: 'no-referrer' }) : null,
      h(
        'div',
        { class: 'novel-info' },
        h('h1', {}, name),
        a.location ? h('p', { class: 'authors' }, a.location) : null,
        h(
          'div',
          { class: 'novel-actions' },
          // The example authors never start a new novel.
          (a.keys || []).some((k) => k && k.public_key === PRACTICE_KEY) ? h('span', { class: 'muted' }, 'An example author') : h(
            'button',
            {
              type: 'button',
              class: following ? 'follow following' : 'follow primary',
              'aria-pressed': following ? 'true' : 'false',
              onclick: () => {
                const t = now();
                updateLibrary((lib) => (L.isFollowingAuthor(lib, p.address) ? L.unfollowAuthor(lib, p.address, { now: t }) : L.followAuthor(lib, p.address, { name: a.name, now: t })));
                state.local.authorNovels[p.address] = { seen: a.novels || [], fresh: [], name: a.name };
                saveLocalState();
                if (L.isFollowingAuthor(state.lib, p.address)) toast(state.settings.alerts ? `You’ll get a message when ${name} starts a new novel.` : `When ${name} starts a new novel, it shows in your Library.`);
                renderAuthor(root, params);
              },
            },
            icon(following ? 'check' : 'plus'),
            following ? 'Following' : 'Follow author',
          ),
          a.page ? h('button', { type: 'button', class: 'square', 'aria-label': 'Share', title: 'Share', onclick: () => share(a.page, a.name) }, icon('share')) : null,
        ),
      ),
    ),
  );
  tint(hero, avatar, name);

  const list = h('div', { class: 'card-grid' }, Array.from({ length: Math.min(4, (a.novels || []).length) }, () => h('div', { class: 'sk sk-cover' })));
  clear(
    root,
    hero,
    a.bio ? h('p', { class: 'summary' }, a.bio) : null,
    h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, 'Novels')), list),
    a.series && a.series.length ? h('section', {}, h('h2', {}, 'Series'), a.series.map((s) => h('div', { class: 'card' }, h('h3', {}, s.title), s.summary ? h('p', {}, s.summary) : null, h('ol', {}, (s.novels || []).map((n, i) => h('li', {}, h('a', { href: link('open', { link: n }) }, `Book ${i + 1}`))))))) : null,
    links.length ? h('section', {}, h('h2', {}, 'Links'), h('ul', { class: 'list' }, links.map((l) => h('li', {}, externalLink(l.url, l.title || linkType(l.type)))))) : null,
    contact ? h('p', { class: 'small' }, contactLink(contact, 'Ask the author about using their stories')) : null,
  );

  const cards = [];
  for (const n of a.novels || []) {
    const res = await getFile(n);
    const nd = res.ok ? parseJson(res.text) : null;
    if (!nd || nd.private) continue;
    if (ratingInfo(nd.rating).adult && !state.settings.showAdult) continue;
    const ok = (nd.authors || []).some((x) => x && x.profile && resolve(x.profile, n) === p.address);
    cards.push(
      h(
        'a',
        { class: 'book', href: link('novel', { a: res.address }) },
        h('span', { class: 'book-cover' }, coverImage(nd.cover ? resolve(nd.cover, res.address) : null, nd.title || 'Untitled', { alt: nd.cover_alt || '' })),
        h('span', { class: 'book-text' }, h('strong', {}, nd.title || 'Untitled'), ok ? h('span', { class: 'by' }, statusLabel(nd.status) || nd.subtitle || '') : h('span', { class: 'tag draft' }, 'Not confirmed by this novel')),
      ),
    );
  }
  clear(list, cards.length ? cards : h('p', { class: 'muted' }, 'No novels to show.'));
}
