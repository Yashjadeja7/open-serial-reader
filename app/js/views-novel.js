// The novel page (app-maker step 2) with its chapter list (step 3), and the author profile.

import { h, clear, externalLink, toast } from './dom.js';
import { state, now, link, go, message, updateLibrary, saveLocalState, getNovel, setPreview } from './app.js';
import * as L from './library.js';
import { kindWords, ratingInfo, statusLabel, roleLabel, linkType, relLabel, textDirection, groupByVolume, inReadingOrder, entryLabel, isLocked, isVerifiedBy, translationIsOfficial, chapterCount as countChapters, licenseInWords, rightsContact } from './novel.js';
import { shelfPicker, marksCount } from './views-marks.js';
import { reviewsSection } from './views-reviews.js';
import { getProfile, getFile, loadNotice } from './service.js';
import { toNetwork, parseJson } from './net.js';
import { buildText } from './text-view.js';
import { shareLink } from './lib/share.js';
import { moveBanner, handleMove, coverTile } from './views-library.js';
import { bundleSection, isUnchecked, UNCHECKED_WARNING } from './bundle-view.js';
import { offlinePanel } from './views-storage.js';
import { ebookPanel } from './views-ebook.js';
import { findPanel } from './views-find.js';
import { removeFiles } from './store.js';
import { formatDate } from './money.js';
import { supportSection, restoreButton } from './views-connect.js';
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
  const retry = ['fetch-failed', 'network', 'not-found', 'archive-missing'].includes(code);
  clear(
    root,
    h(
      'div',
      { class: 'card' },
      h('p', { class: 'problem', role: 'alert' }, message(code)),
      extra || null,
      h('p', { class: 'actions' }, retry ? h('button', { type: 'button', class: 'primary', onclick: () => window.dispatchEvent(new HashChangeEvent('hashchange')) }, 'Try again') : null, h('a', { class: 'button', href: link('library') }, 'Back to your Library')),
    ),
  );
}

// Adult novels (and unknown ratings) stay hidden unless the reader opted in (core 6.2).
export function adultGate(root, onShow) {
  clear(
    root,
    h(
      'div',
      { class: 'card' },
      h('h1', {}, 'For adults only'),
      h('p', {}, 'This novel is marked for adults (18+), or has a rating this app doesn\'t know. It is hidden unless you choose to see such novels.'),
      h('button', { type: 'button', class: 'primary', onclick: () => { state.settings.showAdult = true; import('./app.js').then((m) => m.updateSettings({ showAdult: true })); onShow(); } }, 'Show novels for adults'),
      ' ',
      h('a', { href: link('library') }, 'Go back'),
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

  const followButton = h(
    'button',
    {
      type: 'button',
      class: following ? 'follow following' : 'follow primary',
      'aria-pressed': following ? 'true' : 'false',
      onclick: () => {
        const t = now();
        updateLibrary((lib) => {
          if (L.isFollowing(lib, address)) return L.unfollow(lib, address, { now: t });
          let out = L.follow(lib, address, { title: d.title, now: t });
          // Carry over a place the reader already had before following.
          const place = state.local.places[address];
          if (place && !L.findFollow(lib, address)?.progress) out = L.setProgress(out, address, { ...place, now: t });
          return out;
        });
        toast(L.isFollowing(state.lib, address) ? `Added to your Library. You'll see new ${words.many} there.` : 'Removed from your Library.');
        renderNovel(root, params);
      },
    },
    following ? 'Following ✓' : 'Follow',
  );

  const verified = await verifiedAuthors(address, d);
  const progress = follow && follow.progress ? follow.progress : state.local.places[address];
  const startEntry = progress ? loaded.entries.chapters.find((c) => c.id === progress.entry) : null;
  const firstReadable = loaded.entries.chapters[0];
  const reader = loaded.privateCopy && loaded.privateCopy.data && loaded.privateCopy.data.reader;

  const coverSrc = d.cover && state.settings.pictures ? resolve(d.cover, base) : null;
  const rating = ratingInfo(d.rating);
  const status = statusLabel(d.status);
  const warnings = Array.isArray(d.warnings) ? d.warnings : [];

  clear(
    root,
    moveBanner(address, () => renderNovel(root, params)),
    previewBanner(address, loaded, () => (following ? renderNovel(root, params) : go('library'))),
    problemsBox(loaded),
    h(
      'header',
      { class: 'novel-head', dir, lang: d.language || null },
      coverSrc ? h('img', { class: 'cover big', src: toNetwork(coverSrc), alt: d.cover_alt || '', referrerpolicy: 'no-referrer' }) : coverTile(d.title || '', 'cover big placeholder'),
      h(
        'div',
        { class: 'novel-info' },
        h('h1', {}, d.title),
        d.subtitle ? h('p', { class: 'subtitle' }, d.subtitle) : null,
        authorsLine(address, d, verified),
        h('div', { class: 'facts' }, [status, rating.label, chapterCount(loaded, words)].filter(Boolean).map((t) => h('span', { class: 'tag' }, t))),
        warnings.length ? h('p', { class: 'warnings' }, 'Content warnings: ', warnings.join(', ')) : null,
        signatureNote(loaded.signature),
        reader ? h('p', { class: 'supporter' }, `Your supporter level: ${reader.label || 'Level ' + reader.level}`, reader.subscription && reader.subscription.until ? ` · membership until ${formatDate(reader.subscription.until)}` : '') : null,
        h(
          'div',
          { class: 'actions' },
          followButton,
          startEntry ? h('a', { class: 'button', href: link('read', { a: address, e: startEntry.id }) }, `Continue ${entryLabel(startEntry, words)}`) : firstReadable ? h('a', { class: 'button', href: link('read', { a: address, first: '1' }) }, 'Start reading') : null,
          h('button', { type: 'button', onclick: () => share(shareLink({ ...d, self: base }), d.title) }, 'Share'),
        ),
      ),
    ),
    d.summary ? h('p', { class: 'summary', dir, lang: d.language || null }, d.summary) : null,
    d.tags && d.tags.length ? h('p', { class: 'tags' }, d.tags.map((t) => h('span', { class: 'tag' }, t))) : null,
    h(
      'div',
      { class: 'novel-extras' },
      shelfPicker(address, root, () => renderNovel(root, params)),
      marksCount(address) ? h('a', { class: 'button', href: link('marks', { a: address }) }, `Your highlights and notes (${marksCount(address)})`) : null,
      loaded.preview ? null : offlinePanel(address, loaded, words),
      loaded.preview ? null : ebookPanel(address, loaded, words),
    ),
    newsSection(loaded, words),
    loaded.preview ? null : findPanel(address, loaded, words),
    chapterList(address, loaded, words, follow, isNew, params),
    loaded.preview ? null : supportSection(address, d, { owned: Boolean(follow && follow.private) }),
    reviewsSection(d, base, loaded.entries.chapters, words),
    loaded.preview ? null : commentsPanel({ address, d })?.el,
    glossarySection(address, d, base, loaded, follow),
    connectedNovels(address, d, base),
    d.links && d.links.length ? h('section', {}, h('h2', {}, 'Links'), h('ul', { class: 'list' }, d.links.slice(0, 20).map((l) => l && l.url && /^https:/.test(l.url) ? h('li', {}, h('span', { class: 'tag' }, linkType(l.type)), ' ', externalLink(l.url, l.title || l.url)) : null))) : null,
    loaded.preview ? null : bundleSection(address, loaded),
    rightsSection(d),
  );
}

// What readers may do (identity and rights 4.2): the license in plain words, else the author's own words;
// and where to send a copyright question (4.5).
export function rightsSection(d) {
  const words = licenseInWords(d.license);
  const contact = rightsContact(d.rights_contact);
  if (!words && !d.rights && !contact) return null;
  return h(
    'section',
    { class: 'rights' },
    h('h2', {}, 'What you may do'),
    words ? h('p', {}, words.text, words.url ? [' ', externalLink(words.url, 'Read the terms')] : null) : d.rights ? h('p', {}, d.rights) : null,
    words && d.rights ? h('p', { class: 'muted small' }, d.rights) : null,
    contact ? h('p', { class: 'small' }, contact.startsWith('mailto:') ? h('a', { href: contact }, 'Copyright question?') : externalLink(contact, 'Copyright question?')) : null,
  );
}

// "27 chapters": counted from the loaded files, or total_chapters, or the archives' counts (novel.js).
function chapterCount(loaded, words) {
  const n = countChapters(loaded.data, loaded.entries.chapters, { archivesLoaded: loaded.archivesLoaded, mainAddress: loaded.fetchedAddress });
  return n ? `${n} ${n === 1 ? words.one : words.many}` : null;
}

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
function previewBanner(address, loaded, after) {
  if (!loaded.preview) return null;
  const stop = async () => {
    setPreview(address, false);
    await removeFiles((info) => info.preview && info.novel === address);
    after();
  };
  return h(
    'div',
    { class: 'banner preview-banner', role: 'note' },
    h('p', {}, h('strong', {}, 'Preview from your writing desk.'), ' Readers will see this once you upload it.'),
    h('button', { type: 'button', onclick: stop }, 'Stop previewing'),
  );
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
  return h('p', { class: 'muted small' }, "This novel's site can't restore access from an app. Ask the author, or paste a new unlock link under Open a link.");
}

function signatureNote(sig) {
  if (!sig) return null;
  if (sig.state === 'verified') return h('p', { class: 'signed' }, '✓ Genuine: really from the author');
  if (sig.state === 'failed' && sig.keyChanged) return h('p', { class: 'problem' }, "We can't confirm this is still the same author. This can happen after a site change, but it can also mean someone is pretending to be them.");
  if (sig.state === 'failed') return h('p', { class: 'problem' }, "This novel has been changed since the author published it. Be careful.");
  if (sig.state === 'cannot-check') return h('p', { class: 'muted small' }, "This app can't check this novel yet.");
  return null;
}

async function verifiedAuthors(address, d) {
  const out = new Map();
  for (const a of d.authors || []) {
    if (!a || !a.profile) continue;
    const profileAddress = resolve(a.profile, address);
    const p = profileAddress ? await getProfile(profileAddress) : null;
    if (p && !p.error) out.set(a, { address: p.address, ok: isVerifiedBy(address, a, p.address, p.profile) });
  }
  return out;
}

function authorsLine(address, d, verified) {
  const authors = (d.authors || []).filter((a) => a && a.name);
  if (!authors.length) return null;
  return h(
    'p',
    { class: 'authors' },
    'by ',
    authors.map((a, i) => {
      const v = verified.get(a);
      const role = roleLabel(a.role);
      return [
        i ? ', ' : '',
        v ? h('a', { href: link('author', { a: v.address }) }, a.name) : a.name,
        role ? ` (${role})` : '',
        // Verified means the same person controls this novel and this author page, never a real name (identity 2.3).
        v && v.ok ? h('span', { class: 'verified', title: 'The same person runs this novel and this author page. It doesn\'t tell you who they are in real life.' }, ' ✓ verified') : '',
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

// Notices are news, not chapters (core 3.3).
function newsSection(loaded, words) {
  const notices = loaded.entries.notices;
  if (!notices.length) return null;
  return h(
    'section',
    { class: 'news' },
    h('h2', {}, 'News'),
    notices.slice(0, 5).map((n) => {
      const body = h('div', { class: 'chapter-text small' });
      loadNotice(n).then((r) => r.text && clear(body, buildText(document, r.text, { chapterAddress: n.contentAddress, imageSrc: toNetwork, pictures: state.settings.pictures })));
      return h('article', { class: 'card' }, h('h3', {}, n.title), h('p', { class: 'muted small' }, formatDate(n.published)), body);
    }),
  );
}

export const REMOVED_WORDS = 'The author took this out of the story. You keep it because you bought it.';

function chapterList(address, loaded, words, follow, isNew, params) {
  const d = loaded.data;
  // With any the author removed that this reader bought, in their old place (monetization 6.9).
  const chapters = inReadingOrder(loaded.entries);
  if (!chapters.length) return h('section', {}, h('h2', {}, words.Many), h('p', { class: 'muted' }, `No ${words.many} yet.`));
  const groups = groupByVolume(chapters, d.volumes || []);
  const more = !loaded.archivesLoaded && d.archives && d.archives.length;
  return h(
    'section',
    { class: 'chapters' },
    h('h2', {}, words.Many),
    groups.map((g) =>
      h(
        'div',
        { class: 'volume' },
        g.title ? h('h3', {}, g.title) : null,
        h(
          'ol',
          { class: 'chapter-list' },
          g.chapters.map((c) => {
            const locked = isLocked(c) && !c.contentAddress;
            const read = follow && L.isRead(follow, c);
            return h(
              'li',
              { class: [read ? 'read' : '', c.removed ? 'removed' : ''].filter(Boolean).join(' ') },
              h(
                'a',
                { href: link('read', { a: address, e: c.id }) },
                h('span', { class: 'num' }, entryLabel(c, words)),
                h('span', { class: 'title' }, c.title),
                c.draft ? h('span', { class: 'tag draft' }, 'Draft') : null,
                c.removed ? h('span', { class: 'tag removed' }, 'Removed by the author') : null,
                !c.removed && isNew(c) ? h('span', { class: 'tag new' }, 'New') : null,
                c.revision && c.revision.major ? h('span', { class: 'tag' }, 'Revised') : null,
                c.removed ? null : locked ? h('span', { class: 'tag locked' }, '🔒 Locked') : c.fromPrivate ? h('span', { class: 'tag unlocked' }, 'Unlocked') : null,
                read ? h('span', { class: 'read-mark', 'aria-label': 'Read' }, '✓') : null,
                // The entry's short teaser, if the author wrote one (readers 13.3).
                typeof c.summary === 'string' && c.summary.trim() ? h('span', { class: 'entry-summary' }, c.summary) : null,
                c.removed ? h('span', { class: 'entry-summary' }, REMOVED_WORDS) : null,
              ),
            );
          }),
        ),
      ),
    ),
    more ? h('p', { class: 'muted small' }, `Some earlier ${words.many} couldn't be loaded right now. `, h('button', { type: 'button', class: 'link-button', onclick: () => { state.novels.delete(address); renderNovel(document.getElementById('main'), params); } }, 'Try again')) : null,
  );
}

// Glossary: hide terms the reader hasn't reached yet, to avoid spoilers (core 10.1).
function glossarySection(address, d, base, loaded, follow) {
  if (!d.glossary) return null;
  const body = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));
  const details = h('details', { class: 'card glossary' }, h('summary', {}, 'Characters, places and terms'), body);
  details.addEventListener(
    'toggle',
    async () => {
      const res = await getFile(resolve(d.glossary, base), { keep: { novel: address } });
      const g = res.ok ? parseJson(res.text) : null;
      if (!g || !Array.isArray(g.terms)) return clear(body, h('p', { class: 'muted' }, "The glossary couldn't be loaded."));
      const order = loaded.entries.chapters.map((c) => c.id);
      const place = follow && follow.progress ? follow.progress.entry : (state.local.places[address] || {}).entry;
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
    h('h2', {}, 'Connected novels'),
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

  const list = h('div', { class: 'shelf' }, h('p', { class: 'muted' }, 'Loading novels…'));
  clear(
    root,
    h(
      'header',
      { class: 'novel-head' },
      avatar ? h('img', { class: 'avatar', src: toNetwork(avatar), alt: a.avatar_alt || '', referrerpolicy: 'no-referrer' }) : null,
      h(
        'div',
        { class: 'novel-info' },
        h('h1', {}, a.name || 'Author'),
        a.location ? h('p', { class: 'muted' }, a.location) : null,
        a.bio ? h('p', {}, a.bio) : null,
        h(
          'div',
          { class: 'actions' },
          h(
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
                renderAuthor(root, params);
              },
            },
            following ? 'Following author ✓' : 'Follow author',
          ),
          a.page ? h('button', { type: 'button', onclick: () => share(a.page, a.name) }, 'Share') : null,
        ),
        following ? h('p', { class: 'muted small' }, "You'll hear when they start a new novel. Following an author doesn't follow their novels.") : null,
      ),
    ),
    h('section', {}, h('h2', {}, 'Novels'), list),
    a.series && a.series.length ? h('section', {}, h('h2', {}, 'Series'), a.series.map((s) => h('div', { class: 'card' }, h('h3', {}, s.title), s.summary ? h('p', {}, s.summary) : null, h('ol', {}, (s.novels || []).map((n, i) => h('li', {}, h('a', { href: link('open', { link: n }) }, `Book ${i + 1}`))))))) : null,
    a.links && a.links.length ? h('section', {}, h('h2', {}, 'Links'), h('ul', { class: 'list' }, a.links.slice(0, 20).map((l) => l && l.url && /^https:/.test(l.url) ? h('li', {}, h('span', { class: 'tag' }, linkType(l.type)), ' ', externalLink(l.url, l.title || l.url)) : null))) : null,
    rightsContact(a.rights_contact) ? h('p', { class: 'small' }, rightsContact(a.rights_contact).startsWith('mailto:') ? h('a', { href: rightsContact(a.rights_contact) }, 'Copyright question?') : externalLink(rightsContact(a.rights_contact), 'Copyright question?')) : null,
  );

  const cards = [];
  for (const n of a.novels || []) {
    const res = await getFile(n);
    const nd = res.ok ? parseJson(res.text) : null;
    if (!nd || nd.private) continue;
    if (ratingInfo(nd.rating).adult && !state.settings.showAdult) continue;
    const ok = (nd.authors || []).some((x) => x && x.profile && resolve(x.profile, n) === p.address);
    const c = nd.cover && state.settings.pictures ? resolve(nd.cover, res.address) : null;
    cards.push(
      h(
        'a',
        { class: 'novel-card', href: link('novel', { a: res.address }) },
        c ? h('img', { class: 'cover', src: toNetwork(c), alt: nd.cover_alt || '', loading: 'lazy' }) : coverTile(nd.title || '?'),
        h('span', { class: 'novel-card-text' }, h('strong', {}, nd.title || 'Untitled'), nd.subtitle ? h('span', { class: 'muted' }, nd.subtitle) : null, h('span', { class: 'small' }, nd.summary || ''), ok ? h('span', { class: 'verified small' }, '✓ verified') : h('span', { class: 'muted small' }, 'Not confirmed by this novel')),
      ),
    );
  }
  clear(list, cards.length ? cards : h('p', { class: 'muted' }, 'No novels to show.'));
}
