// Steps 2 and 3 of the app-maker guide: understand a novel file and build its chapter list.
// Everything here is plain logic (no screen code), so it is covered by tests.

import { unlockOptions } from './lib/offers.js';
import { moveConfirmed } from './lib/moves.js';
import { fetchFile as defaultFetch, parseJson } from './net.js';
import { NOVEL_KINDS, versionProblem } from './open-link.js';
import { sameHost } from './same-host.js';

// ---------- words and unknown values (README "What to do with unknown values") ----------

const KIND_WORDS = {
  novel: ['chapter', 'chapters'],
  book: ['chapter', 'chapters'],
  articles: ['article', 'articles'],
  documents: ['document', 'documents'],
};
export function kindWords(kind) {
  const [one, many] = KIND_WORDS[kind] || KIND_WORDS.novel;
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  return { one, many, One: cap(one), Many: cap(many) };
}

const RATINGS = { all: 'All ages', teen: '13+', mature: '16+', adult: '18+' };
// Unknown rating = adult: hidden unless the reader opted in. Missing = unrated: lists leave it out
// (catalogs.js), but a reader who opens it from a link gets it without being asked (core 6.2).
export function ratingInfo(rating) {
  if (rating === undefined) return { label: null, adult: false };
  if (RATINGS[rating]) return { label: RATINGS[rating], adult: rating === 'adult' };
  return { label: '18+', adult: true, unknown: true };
}

const STATUS = { ongoing: 'Ongoing', completed: 'Completed', hiatus: 'On hiatus' };
export const statusLabel = (s) => STATUS[s] || null; // unknown status: show none

const ROLES = { author: null, translator: 'translator', editor: 'editor', illustrator: 'illustrator', narrator: 'narrator' };
export const roleLabel = (r) => (r && Object.hasOwn(ROLES, r) ? ROLES[r] : null); // unknown role: name only

const LINK_TYPES = ['website', 'newsletter', 'community', 'support', 'shop', 'social', 'wiki', 'other'];
export const linkType = (t) => (LINK_TYPES.includes(t) ? t : 'other');

const RELS = {
  'new-edition': 'New edition',
  'previous-edition': 'Previous edition',
  sequel: 'Sequel',
  prequel: 'Prequel',
  'spin-off': 'Spin-off',
  'same-world': 'Same world',
};
export const relLabel = (rel) => RELS[rel] || null; // unknown rel: ignore the link

export const notePosition = (p) => (p === 'before' ? 'before' : 'after');

const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur', 'yi', 'ps', 'sd', 'ckb', 'dv', 'ug']);
export function textDirection(novel) {
  if (novel.direction === 'rtl' || novel.direction === 'ltr') return novel.direction;
  const lang = String(novel.language || '').toLowerCase().split('-')[0];
  return RTL_LANGUAGES.has(lang) ? 'rtl' : 'ltr';
}

// access: 'free' is free; 'locked' and any unknown value are locked (never free by mistake).
export const isLocked = (entry) => entry.access !== 'free';
// The page where a locked chapter is read on the author's own website, when there's nothing to buy here (monetization 2.3).
export function readElsewhere(entry, novel) {
  if (entry.contentAddress || typeof entry.page !== 'string' || !URL.canParse(entry.page) || unlockOptions(novel, entry).length) return null;
  const u = new URL(entry.page);
  return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
}
export const unknownAccess = (entry) => entry.access !== 'free' && entry.access !== 'locked';

const CHAPTER_TYPES = new Set([undefined, 'chapter', 'extra']);

// How a comic is shown (a draft: spec drafts D10): 'strip' to scroll through, 'pages' to turn, or null.
// Any other or no `layout`: a text.
export const comicLayout = (novel) => (novel && (novel.layout === 'strip' || novel.layout === 'pages') ? novel.layout : null);
export const isComic = (novel) => comicLayout(novel) !== null;

// Where a chapter's picture list is (sizes, fingerprints and words of its pictures): { address, hash, size },
// or null. It counts only on the chapter's own host.
function pictureListOf(entry, base, contentAddress) {
  const p = entry.pictures;
  const address = p && typeof p.url === 'string' && contentAddress ? resolve(p.url, base) : null;
  if (!address || !sameHost(address, contentAddress)) return null;
  return { address, hash: typeof p.hash === 'string' ? p.hash : undefined, size: Number.isFinite(p.size) && p.size > 0 ? p.size : undefined };
}

// ---------- the chapter list ----------

const resolve = (link, base) => {
  try {
    return new URL(link, base).href;
  } catch {
    return null;
  }
};

// Reading order: by number, then by date.
export const byOrder = (a, b) => {
  const na = typeof a.number === 'number' ? a.number : Infinity;
  const nb = typeof b.number === 'number' ? b.number : Infinity;
  if (na !== nb) return na - nb;
  return Date.parse(a.published || 0) - Date.parse(b.published || 0);
};

// A private copy is an overlay (monetization 6.2): it adds the text, a paid recording and `owned`.
// Everything else about a chapter comes from the public copy.
function unlocked(entry, mine, { source, contentAddress, pictureList, owned }) {
  const out = { ...entry, owned };
  if (entry.access !== 'free' && contentAddress) Object.assign(out, { contentAddress, pictureList, fromPrivate: true });
  const recording = mine.extras && mine.extras.narration && mine.extras.narration.url;
  if (typeof recording === 'string') out.extras = { ...entry.extras, narration: { ...(entry.extras || {}).narration, url: resolve(recording, source) } };
  return out;
}

// Links in one file, resolved. Plain ones ("chapters/12.md") are most of them in a long novel, and quick.
function linksFrom(address) {
  const folder = resolve('.', address);
  return (l) => (folder && /^[\w-]+(\/[\w-]+)*\.\w+$/.test(l) ? folder + l : resolve(l, address));
}

// files: [{ address, data }] for the main file first, then archives.
// privateCopy: { address, data } or null. Returns { chapters, removed, notices, all }.
// Each entry gets: source (address its links are resolved against), contentAddress, pictureList (or null),
// fromPrivate, draft.
// owned: bought for good (the private copy says so), as opposed to borrowed with a subscription.
// removed: chapters the author deleted that this reader bought, kept in their private copy only
// (monetization 6.9). They aren't part of the story any more (not counted, never "new", skipped by
// next and previous) but stay listed and readable for this reader. inReadingOrder() puts them back in place.
// here: descriptions of bought texts saved on this device: { entry, address, title, number, pictureList }.
export function buildEntries(files, privateCopy, here = []) {
  const byId = new Map();
  for (const { address, data } of files) {
    const link = linksFrom(address);
    for (const e of (data && Array.isArray(data.entries) ? data.entries : [])) {
      if (!e || typeof e.id !== 'string' || byId.has(e.id)) continue; // ids are unique; the main file (newest) wins
      const contentAddress = e.content ? link(e.content) : null;
      byId.set(e.id, { ...e, source: address, contentAddress, pictureList: pictureListOf(e, address, contentAddress) });
    }
  }
  if (privateCopy && privateCopy.data && Array.isArray(privateCopy.data.entries)) {
    const at = privateCopy.address;
    for (const e of privateCopy.data.entries) {
      if (!e || typeof e.id !== 'string') continue;
      const contentAddress = e.content ? resolve(e.content, at) : null;
      const own = { source: at, contentAddress, pictureList: pictureListOf(e, at, contentAddress), fromPrivate: true, owned: e.owned === true };
      if (byId.has(e.id)) byId.set(e.id, unlocked(byId.get(e.id), e, own));
      else if (e.draft === true) byId.set(e.id, { ...e, ...own });
      else if (e.removed === true && CHAPTER_TYPES.has(e.type) && typeof e.content === 'string') byId.set(e.id, { ...e, ...own });
      // otherwise: a private copy may not invent chapters, so it is ignored
    }
  }
  // Bought, saved here, and not in the private copy any more, without a refund (monetization §8): still theirs.
  for (const k of here) {
    const e = byId.get(k.entry);
    if (e ? !e.contentAddress : k.title) byId.set(k.entry, { ...(e || { id: k.entry, title: k.title, number: k.number, removed: true }), contentAddress: k.address, pictureList: k.pictureList || null, fromPrivate: true, owned: true });
  }
  const all = [...byId.values()];
  const chapters = all.filter((e) => CHAPTER_TYPES.has(e.type) && !e.removed).sort(byOrder);
  const removed = all.filter((e) => e.removed).sort(byOrder);
  const notices = all.filter((e) => e.type === 'notice').sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0));
  return { chapters, removed, notices, all: [...chapters, ...removed, ...notices] };
}

// Chapters with the reader's removed ones back in place: by number, then by date (a removed chapter's
// number may now belong to a newer one).
export const inReadingOrder = (entries) => [...entries.chapters, ...(entries.removed || [])].sort(byOrder);

// Group chapters by volume, in reading order. Consecutive chapters of one volume form one group.
export function groupByVolume(chapters, volumes = []) {
  const titles = new Map(volumes.map((v) => [v.id, v.title]));
  const groups = [];
  for (const c of chapters) {
    const last = groups[groups.length - 1];
    if (last && last.volume === (c.volume || null)) last.chapters.push(c);
    else groups.push({ volume: c.volume || null, title: c.volume ? titles.get(c.volume) || null : null, chapters: [c] });
  }
  return groups;
}

// How many chapters (and extras) the novel has. Best source first:
//   all files loaded -> count them; else total_chapters from the novel file (core 5.3);
//   else the main file's chapters plus what the archives say they hold.
export function chapterCount(data, chapters, { archivesLoaded, mainAddress }) {
  if (archivesLoaded) return chapters.length;
  if (Number.isInteger(data.total_chapters) && data.total_chapters >= 0) return data.total_chapters;
  const inMain = chapters.filter((c) => !c.source || c.source === mainAddress).length;
  return inMain + (data.archives || []).reduce((t, a) => t + (Number(a.count) || 0), 0);
}

// Where the novel's signature is: the `signature` hint if present (core 2.1), else next to the file.
// The hint only says where to look; the signature itself is what's checked.
export function signatureAddress(data, novelAddress) {
  if (typeof data.signature === 'string') {
    const a = resolve(data.signature, novelAddress);
    if (a && /^https?:\/\//.test(a) && !data.signature.includes('\\')) return a;
  }
  return novelAddress + '.sig';
}

// ---------- reading helpers (readers §13) ----------

// Glossary terms the reader may see: no term whose first_appears they haven't reached (core 10.1, readers 13.1).
// reached: the furthest chapter index reached (the chapter open now counts, it's on screen).
export function visibleTerms(terms, chapters, reachedIds) {
  const order = new Map(chapters.map((c, i) => [c.id, i]));
  const reached = Math.max(-1, ...reachedIds.map((id) => (order.has(id) ? order.get(id) : -1)));
  return (terms || []).filter((t) => t && t.name && (!t.first_appears || (order.has(t.first_appears) && order.get(t.first_appears) <= reached)));
}

// Where names of visible terms appear in plain text: [{ start, end, term }], longest names first, no overlaps.
export function findTermsInText(text, terms) {
  const names = [];
  for (const t of terms) for (const n of [t.name, ...(t.aliases || [])]) if (typeof n === 'string' && n.trim().length > 1) names.push({ n: n.trim(), t });
  names.sort((a, b) => b.n.length - a.n.length);
  const taken = [];
  const out = [];
  const lower = text.toLocaleLowerCase();
  for (const { n, t } of names) {
    const needle = n.toLocaleLowerCase();
    for (let i = lower.indexOf(needle); i !== -1; i = lower.indexOf(needle, i + 1)) {
      const before = text[i - 1];
      const after = text[i + n.length];
      const edge = (ch) => ch === undefined || !/[\p{L}\p{N}]/u.test(ch); // whole words only
      if (!edge(before) || !edge(after)) continue;
      if (taken.some(([s, e]) => i < e && i + n.length > s)) continue;
      taken.push([i, i + n.length]);
      out.push({ start: i, end: i + n.length, term: t });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// "Previously…" (readers 13.3): for a reader back after a break, the summaries of the few chapters before this one.
export const BREAK_DAYS = 14;
export function recapFor(chapters, entryId, lastVisit, now, { days = BREAK_DAYS, max = 3 } = {}) {
  if (!lastVisit || Date.parse(now) - Date.parse(lastVisit) < days * 86400000) return [];
  const i = chapters.findIndex((c) => c.id === entryId);
  if (i <= 0) return [];
  return chapters.slice(0, i).filter((c) => typeof c.summary === 'string' && c.summary.trim()).slice(-max);
}

// What readers may do with the novel, in plain words (identity and rights 4.2). null = show `rights` instead.
const LICENSES = {
  'all-rights-reserved': 'Please ask the author before copying, translating or selling this story.',
  'CC-BY-4.0': 'You may share and change this, even for money, as long as you credit the author.',
  'CC-BY-SA-4.0': 'You may share and change this, even for money, if you credit the author and share your changes the same way.',
  'CC-BY-NC-4.0': 'You may share and change this with credit, but not sell it.',
  'CC-BY-NC-SA-4.0': 'You may share and change this with credit, not for money, and only under these same terms.',
  'CC-BY-ND-4.0': 'You may share this with credit, even for money, but not change it.',
  'CC-BY-NC-ND-4.0': 'You may share this with credit, but not change it or sell it.',
  'CC0-1.0': 'Free for anyone to use for anything, no permission needed.',
  'CC-PDDC': 'In the public domain: free for anyone to use for anything.',
};
// copies: the novel's `copies`. Sharing exact copies of the free chapters can be allowed on its own.
export const copiesInWords = (copies) => (copies && copies.allowed === true ? 'The author lets readers pass on exact copies of the free chapters.' : null);
export function licenseInWords(license) {
  if (!license || typeof license.id !== 'string') return null;
  if (license.id === 'custom') return /^https:\/\//.test(license.url || '') ? { text: 'The author has their own terms.', url: license.url } : null;
  return LICENSES[license.id] ? { text: LICENSES[license.id] } : null;
}

// rights_contact: an https page or a mailto: address (identity and rights 4.5).
export const rightsContact = (v) => (typeof v === 'string' && /^(https:\/\/|mailto:)/.test(v) && !v.includes('\\') ? v : null);

// "chapter 6": the one after the newest, to ask "want a message when it's out?". null for a finished story.
export function nextToCome(data, chapters, words) {
  if (data.status === 'completed') return null;
  const last = Math.max(0, ...chapters.filter((c) => c.type !== 'extra' && !c.draft && Number.isInteger(c.number)).map((c) => c.number));
  return last ? `${words.one} ${last + 1}` : `the next ${words.one}`;
}

export function entryLabel(entry, words) {
  if (entry.type === 'notice') return 'News';
  if (entry.label) return entry.label;
  return typeof entry.number === 'number' ? `${words.One} ${entry.number}` : words.One;
}

// The small line above a chapter's title. null when the title says the same ("Chapter 3", "Chapter 3").
export function labelAbove(entry, words) {
  const label = entryLabel(entry, words);
  const plain = (s) => String(s || '').trim().toLowerCase();
  return plain(label) === plain(entry.title) ? null : label;
}

// Reading speed. In Chinese and Japanese every character counts as a word (text 1.1), and they go by faster.
export const wordsPerMinute = (language) => (/^(zh|ja|yue)\b/i.test(language || '') ? 500 : 230);
export const minutesFor = (wordCount, language) => (typeof wordCount === 'number' && wordCount > 0 ? Math.max(1, Math.round(wordCount / wordsPerMinute(language))) : null);
export const longTime = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`);

// The "Up next" card at the end of a chapter: read on, unlock first, or all caught up.
export function upNext(next, language) {
  if (!next) return { kind: 'caught-up' };
  return { kind: next.contentAddress ? 'read' : 'locked', minutes: minutesFor(next.word_count, language), words: typeof next.word_count === 'number' ? next.word_count : null };
}

// The reader's place was in an entry that no longer exists: move to the next one by number (core 3.2.4).
export function nextAfterDeleted(chapters, oldNumber) {
  if (typeof oldNumber !== 'number') return chapters[0] || null;
  return chapters.find((c) => typeof c.number === 'number' && c.number > oldNumber) || chapters[chapters.length - 1] || null;
}

// The chapters before and after one. A removed chapter (6.9) sits between the story's chapters by its
// number and date; next and previous never lead into one.
export function neighbours(chapters, id, entry = null) {
  const i = chapters.findIndex((c) => c.id === id);
  if (i < 0 && entry && entry.removed) {
    const after = chapters.findIndex((c) => byOrder(c, entry) > 0);
    return { prev: after === 0 ? null : chapters[after < 0 ? chapters.length - 1 : after - 1] || null, next: after < 0 ? null : chapters[after] };
  }
  return { prev: i > 0 ? chapters[i - 1] : null, next: i >= 0 && i < chapters.length - 1 ? chapters[i + 1] : null };
}

// ---------- loading ----------

// Follow moved_to links for reading (core 13.2). At most 5 moves, and stop at a loop.
// Returns { address, data, chain, file (the last file as fetched), problem }.
export async function followMoves(address, data, { fetchFile = defaultFetch, max = 5 } = {}) {
  const chain = [address];
  let cur = data;
  let curAddress = address;
  let file = null;
  while (cur.moved_to) {
    const next = resolve(cur.moved_to, curAddress);
    if (!next) return { address: curAddress, data: cur, chain, problem: 'bad-move' };
    if (chain.includes(next)) return { address: curAddress, data: cur, chain, problem: 'move-loop' };
    if (chain.length > max) return { address: curAddress, data: cur, chain, problem: 'too-many-moves' };
    const res = await fetchFile(next);
    const nextData = res.ok ? parseJson(res.text) : null;
    if (!nextData || !NOVEL_KINDS.has(nextData.kind) || versionProblem(nextData)) return { address: curAddress, data: cur, chain, problem: 'move-target-missing' };
    chain.push(next);
    if (res.address !== next) chain.push(res.address);
    cur = nextData;
    curAddress = res.address;
    file = res;
  }
  return { address: curAddress, data: cur, chain, file };
}

// What to remember about a novel while all is well, to judge a later move by: its permanent id and its
// authors' own pages. null for a file that already points somewhere else.
export function knownFrom(data, address) {
  if (!data || data.moved_to) return null;
  const profiles = (Array.isArray(data.authors) ? data.authors : []).map((a) => a && a.profile && resolve(a.profile, address)).filter(Boolean);
  return { id: typeof data.id === 'string' ? data.id : null, profiles };
}

// Is a move confirmed in a way the old host alone couldn't fake (core 13.2.1)? Here: it stays on the same
// site, or an author's page on another host lists the new address. profiles: the pages this app knew BEFORE the move, never ones the
// old or the new file names now. (The other way, a seal this app remembers, is in service.js.)
export async function moveConfirmedByProfile(from, to, profiles, { fetchFile = defaultFetch } = {}) {
  if (moveConfirmed({ from, to }).confirmed) return true;
  const site = (a) => new URL(a).origin;
  for (const address of profiles || []) {
    if (site(address) === site(from)) continue; // whoever took the old host has this page too, also in another @ folder
    const res = await fetchFile(address);
    const profile = res.ok ? parseJson(res.text) : null;
    if (profile && profile.kind === 'author' && Array.isArray(profile.novels) && moveConfirmed({ from, to, profile: { self: res.address, novels: profile.novels } }).confirmed) return true;
  }
  return false;
}

// Verified author (core 8.2): both files point at each other. Uses fetched addresses, not `self`.
export function isVerifiedBy(novelAddress, author, profileAddress, profile) {
  return Boolean(profile && profile.kind === 'author' && author.profile && resolve(author.profile, novelAddress) === profileAddress && (profile.novels || []).includes(novelAddress));
}

// Translations (core 7.1.3): official only if both files link to each other.
export function translationIsOfficial(translationAddress, translation, originalAddress, original) {
  const pointsBack = translation.original && resolve(translation.original.url, translationAddress) === originalAddress;
  const listed = (original.translations || []).some((t) => resolve(t.url, originalAddress) === translationAddress);
  return Boolean(pointsBack && listed);
}

export function isGone(data) {
  return data && data.gone === true;
}
