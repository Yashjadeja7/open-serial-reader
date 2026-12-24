// Loading novels, chapters and profiles, with offline copies, hash and signature checks.
// The screens (views-*.js) call these, mostly through getNovel() in app.js; these call net.js, novel.js and
// permanence.js.
//
// Two rules keep this fast and polite (docs/performance.md):
//   - nothing twice: a file on this device that is still the right one isn't asked for again. The novel file
//     says which are: every text and every older-chapter file has a fingerprint or a date in it.
//   - nothing in a row that can go side by side.

import { sameHost } from './same-host.js';
import { fetchFile, parseJson } from './net.js';
import { NOVEL_KINDS, versionProblem } from './open-link.js';
import { buildEntries, byOrder, followMoves, knownFrom, moveConfirmedByProfile, signatureAddress } from './novel.js';
import { moveConfirmed } from './lib/moves.js';
import { checkHash, verifySignature, rememberedKeyFor, newKeysAccepted, isOlderThanSeen, newestSeen, PRACTICE_KEY } from './permanence.js';
import { cacheFile, cachedFile, savedFiles, forgetFile } from './store.js';

const encoder = new TextEncoder();
const resolve = (link, base) => {
  try {
    return new URL(link, base).href;
  } catch {
    return null;
  }
};

// Novels opened as previews from a writing desk (views-preview.js): their files come from this device
// first, so the preview shows even where an older version of the novel is already online.
let previewFolders = [];
export function setPreviewNovels(addresses) {
  previewFolders = addresses.map((a) => new URL('.', a).href);
}
const inPreview = (address) => previewFolders.some((folder) => address.startsWith(folder));

const asFile = (copy, address) => ({ ok: true, status: 200, address: copy.from || address, text: copy.text, bytes: encoder.encode(copy.text), fromCache: true });

// Fetch a file; on failure fall back to the offline copy. Successful downloads update the copy.
// keep: what the copy belongs to ({ novel, entry, owned }), so Settings can show and free space per novel.
// hold: don't keep the download yet; the caller checks it first and then keeps it (or not).
export async function getFile(address, { cache = true, keep = {}, hold = false } = {}) {
  if (cache && inPreview(address)) {
    const copy = await cachedFile(address);
    if (copy) return { ...asFile(copy, address), preview: true };
  }
  const res = await fetchFile(address);
  if (res.ok) {
    if (cache && !hold) cacheFile(address, res.text, { ...keep, ...from(res, address) });
    return { ...res, fromCache: false };
  }
  const copy = cache ? await cachedFile(address) : null;
  if (copy && res.status !== 410) return { ...asFile(copy, address), failedStatus: res.status };
  return { ...res, fromCache: false };
}
// Where a redirect led: links in the file count from there.
const from = (res, address) => (res.address && res.address !== address ? { from: res.address } : {});

// An author's page. recent: a copy from the last day is good enough (their name and list of novels rarely
// change, and nothing depends on it).
const DAY = 24 * 60 * 60 * 1000;
export async function getProfile(address, { recent = false } = {}) {
  const have = recent ? await cachedFile(address) : null;
  const res = have && Date.now() - have.at < DAY ? asFile(have, address) : await getFile(address);
  const data = res.ok ? parseJson(res.text) : null;
  if (!data || data.kind !== 'author' || versionProblem(data)) return { error: res.ok ? 'unreadable' : 'fetch-failed', status: res.status };
  return { address: res.address, profile: data, bytes: res.bytes, fromCache: res.fromCache };
}

// ---------- seals (permanence §4) ----------

// The keys this app remembers for a novel: with the follow, so they go along to other apps; or in the app's
// own notes for a novel that was only opened.
export const rememberedKeys = (local, follow, address) => (follow && Array.isArray(follow.keys) ? follow.keys : (local && local.pins[address]) || []);

// An author's page sealed with a key this app remembers may bring new ones (4.3.1). Returns the keys to
// remember from now on, or null.
async function keysFromProfile(prof, pinned, local, get) {
  if (!prof.bytes || !pinned.length) return null;
  const sig = await get(`${prof.address}.sig`);
  const newest = local && local.newest[prof.address];
  const next = sig.ok ? await newKeysAccepted(prof.bytes, parseJson(sig.text), prof.profile, prof.address, { pinned, newest }) : { ok: false };
  if (!next.ok) return null;
  if (local && newestSeen(prof.profile)) local.newest[prof.address] = prof.profile.updated;
  return next.keys;
}

// Check a novel file against its seal.
//   first     sealed, and new to this device (keys: what to remember)
//   same      a seal this app remembers for the novel (keys: if the author changed them)
//   practice  the spec's example key, whose secret everyone knows: it says nothing
//   unsigned  no seal, and none was ever seen here
//   unknown   it couldn't be checked just now (reason)
//   missing   there was one before, and now there is none
//   changed   a proper seal, but another one than before: the reader decides (publicKey)
//   failed    the file isn't what was sealed, or the seal isn't its author's (reason)
export async function checkSeal(address, bytes, data, { pinned = [], local = null, sigRes = null, fetchFile: get = fetchFile, getProfile: profileOf = getProfile } = {}) {
  // The novel's `signature` hint says where to look; most files have none, so it's next to the file.
  const res = sigRes || (await get(signatureAddress(data, address)));
  const sig = res.ok ? parseJson(res.text) : null;
  if (!sig || sig.kind !== 'signature') {
    // Some sites answer every address with a web page, so "not a seal at all" is the same as none.
    const none = res.ok || (res.status >= 400 && res.status < 500 && ![408, 425, 429].includes(res.status));
    if (none) return { state: pinned.length ? 'missing' : 'unsigned', reason: 'no-seal' };
    return { state: pinned.length || data.signature ? 'unknown' : 'unsigned', reason: 'no-answer' };
  }
  const known = await rememberedKeyFor(bytes, sig, pinned);
  if (known) return { state: known === PRACTICE_KEY ? 'practice' : 'same', publicKey: known };
  const profileAddress = typeof sig.key === 'string' ? sig.key.split('#')[0] : null;
  const allowedProfiles = (Array.isArray(data.authors) ? data.authors : []).map((a) => a && a.profile && resolve(a.profile, address)).filter(Boolean);
  const prof = allowedProfiles.includes(profileAddress) ? await profileOf(profileAddress) : { error: 'no-key' };
  const result = await verifySignature(bytes, sig, { profile: prof.profile, profileAddress: prof.address, allowedProfiles, pinned });
  if (result.ok) return { state: result.publicKey === PRACTICE_KEY ? 'practice' : 'first', publicKey: result.publicKey, keys: [result.publicKey] };
  if (result.keyChanged) {
    // A new key the old one vouches for needs no question.
    const keys = await keysFromProfile(prof, pinned, local, get);
    if (keys && keys.includes(result.publicKey)) return { state: 'same', publicKey: result.publicKey, keys };
    return { state: 'changed', publicKey: result.publicKey, reason: result.reason };
  }
  // An old copy of the author's page may not have the newest key yet.
  if (result.unknown || (result.reason === 'key-missing' && prof.fromCache)) return { state: 'unknown', reason: result.reason };
  return { state: 'failed', reason: result.reason };
}

// What an author's page says about their keys, when the app loads it for another reason (4.3.1). Only asked
// when it names a key that is new here, or takes back a remembered one.
export async function learnKeys(prof, pinned, local) {
  const keys = (prof.profile && Array.isArray(prof.profile.keys) ? prof.profile.keys : []).filter((k) => k && (!k.use || k.use === 'sign'));
  const news = pinned.length && keys.some((k) => Boolean(k.revoked) === pinned.includes(k.public_key));
  return news ? keysFromProfile(prof, pinned, local, fetchFile) : null;
}

// The reader decides: "it's still them" (the new key), or "go on without a seal" (null).
export function acceptSeal(local, address, publicKey) {
  local.pins[address] = publicKey ? [publicKey] : [];
  if (local.doubts) delete local.doubts[address];
}

const GOOD = new Set(['first', 'same', 'practice', 'unsigned']);
// An author may be uploading at this very moment (4.9). So the first time something doesn't fit, the app
// keeps the good copy and only says that it couldn't check; it speaks up when it still doesn't fit later.
const WAIT_BEFORE_SAYING = 10 * 60 * 1000;
function afterDoubt(seal, address, local, now) {
  if (seal.state !== 'failed' && seal.state !== 'missing') {
    if (local.doubts && GOOD.has(seal.state)) delete local.doubts[address];
    return seal;
  }
  local.doubts = { ...(local.doubts || {}) };
  const since = (local.doubts[address] ||= now);
  return now - since < WAIT_BEFORE_SAYING ? { state: 'unknown', reason: 'waiting' } : seal;
}

// ---------- novels ----------

function readNovel(text) {
  const data = parseJson(text);
  if (!data) return { error: 'unreadable' };
  if (versionProblem(data)) return { error: versionProblem(data) };
  if (!NOVEL_KINDS.has(data.kind) || data.private === true) return { error: 'unsupported-link' };
  return { data };
}

// Load a novel: main file, then (optionally) archives and the reader's private copy.
// Returns { address, fetchedAddress, data, text, entries, archivesLoaded, signature, privateCopy, problems,
//           fromCache, kept, moved, gone, same } or { error, status }.
//   fromCache  the author's site couldn't be reached (or answered nonsense): this is the saved copy
//   kept       what is online now doesn't have the right seal, so this is the last copy that did
//   same       nothing changed since `have`, the copy the caller already shows
// local: the app's notes (store.js). follow: the reader's Library record. have: see `same`.
// need: the id of a chapter. Older chapters are then loaded only if it's one of them (or next to them).
// onMain(part): called with the novel as soon as its own file is there, when older chapters still have to come.
export async function loadNovel(address, { local = null, follow = null, withArchives = false, need = null, verify = true, have = null, onMain = null, now = Date.now() } = {}) {
  const had = await cachedFile(address);
  const old = had ? readNovel(had.text).data : null;
  const good = old && !old.moved_to && !old.gone ? old : null;
  const pinned = rememberedKeys(local, follow, address);
  const privateAddress = follow && follow.private;
  const privateSoon = privateAddress && sameHost(privateAddress, address) ? loadPrivateCopy(privateAddress, address, address) : null;
  const checks = verify && local;
  // New here: whether there is a seal is asked at the same time. Later only when the file has changed.
  const sigSoon = checks && !had ? fetchFile(`${address}.sig`) : null;

  let res = await getFile(address, { hold: true });
  if (!res.ok && res.status !== 410) return { error: res.status === 404 ? 'not-found' : 'fetch-failed', status: res.status };
  let file = res;
  let data = null;
  if (res.ok) {
    const read = readNovel(res.text);
    data = read.data;
    if (read.error) {
      // For example an "expired domain" page where the novel was: what's saved here is still good.
      if (!good || read.error === 'needs-update') return { error: read.error };
      res = file = { ...asFile(had, address), failedStatus: res.status };
      data = good;
    }
  }

  const problems = [];
  let moved = null;
  // Moves: read from the new place, but the follow only switches when confirmed (core 13.2).
  if (data && !res.fromCache && (data.moved_to || res.redirected)) {
    const m = data.moved_to ? await followMoves(res.address, data, { fetchFile }) : { address: res.address, data, chain: [address, res.address], file: res };
    // A broken chain (loop, too many moves, missing target) is never offered as a move to follow.
    if (m.problem) problems.push(m.problem);
    else if (m.address !== address) {
      moved = { from: address, to: m.address, confirmed: false, title: m.data.title };
      data = m.data;
      file = m.file;
    }
  }

  // The seal. A file that is byte for byte the one that passed before needs no second check.
  let seal = { state: 'unchecked' };
  const unchanged = had && had.seal && !moved && had.text === file.text && pinned.length > 0 === (had.seal !== 'unsigned');
  if (res.fromCache || (checks && unchanged)) seal = res.preview ? { state: 'offline' } : savedSeal(had);
  else if (checks && !data) seal = { state: pinned.length ? 'missing' : 'unsigned', reason: 'gone' }; // 410
  else if (checks) {
    const sigRes = sigSoon && !moved && !data.signature ? await sigSoon : null;
    seal = await checkSeal(file.address, file.bytes, data, { pinned, local, sigRes });
    if (!moved && (seal.state === 'failed' || seal.state === 'missing')) {
      // Once more past every cache: maybe only one of the two files was new (4.9).
      const [again, sigAgain] = await Promise.all([fetchFile(address, { reload: true }), fetchFile(signatureAddress(data, file.address), { reload: true })]);
      const read = again.ok ? readNovel(again.text) : {};
      if (read.data) [file, data, seal] = [again, read.data, await checkSeal(again.address, again.bytes, read.data, { pinned, local, sigRes: sigAgain })];
    }
  }

  if (moved) {
    const pinnedSeal = pinned.length && (seal.state === 'same' || seal.state === 'practice');
    const before = (local && local.known && local.known[address]) || knownFrom(good, address);
    const otherNovel = Boolean(before && before.id && data.id && before.id !== data.id);
    moved.confirmed = !otherNovel && (moveConfirmed({ from: address, to: moved.to, seal: pinnedSeal ? 'pinned' : undefined }).confirmed || Boolean(before && (await moveConfirmedByProfile(address, moved.to, before.profiles, { fetchFile }))));
  }

  // Only a fitting seal replaces a sealed copy (4.10), and never an older file (4.4). And what isn't what
  // was sealed is never shown as the novel (4.6.1).
  const older = Boolean(checks && data && !res.fromCache && pinned.length && isOlderThanSeen(data, local.newest[address]));
  const refuse = checks && !res.fromCache && seal.reason !== 'browser' && (pinned.length ? !GOOD.has(seal.state) || older : seal.state === 'failed');
  let kept = false;
  if (refuse && good) {
    kept = true;
    data = good;
    file = asFile(had, address);
    if (older && GOOD.has(seal.state)) seal = savedSeal(had);
    if (seal.state === 'failed') moved = null;
    seal = afterDoubt(seal, address, local, now);
    problems.length = 0;
  } else if (refuse && seal.state === 'failed') return { error: seal.reason === 'signature-mismatch' ? 'seal-broken' : 'seal-not-theirs' };
  else if (older) problems.push('older-copy');

  if (checks && !kept && !res.fromCache) {
    if (seal.keys) local.pins[address] = seal.keys;
    afterDoubt(seal, address, local, now);
    if (data && !moved) {
      local.known = { ...(local.known || {}), [address]: knownFrom(data, file.address) };
      if (GOOD.has(seal.state) && seal.state !== 'unsigned' && newestSeen(data, now)) local.newest[address] = data.updated;
    }
  }

  // Taken down (core 13.3): what's saved on this device stays readable, above all what the reader bought.
  if (!data || data.gone === true) {
    if (!data && !good) return { error: 'gone', status: res.status };
    const files = good ? [{ address: had.from || address, data: good }] : [];
    const saved = new Set((await savedFiles(address)).map((i) => i.address));
    const entries = buildEntries(files, null, await ownedHere(address, privateAddress));
    for (const k of ['chapters', 'removed', 'notices', 'all']) entries[k] = entries[k].filter((e) => saved.has(e.contentAddress));
    return { address, fetchedAddress: file.address || address, data: { ...(good || {}), ...(data || {}), gone: true }, entries, archivesLoaded: true, gone: true, moved, signature: seal, problems: [] };
  }

  // A novel that moved keeps its last file under the old address too, until the follow switches. What the
  // reader still has to decide about isn't kept either.
  if (!kept && !refuse && !res.fromCache && (!had || had.text !== file.text || had.seal !== seal.state || now - had.at > DAY)) {
    cacheFile(moved ? moved.to : address, file.text, { novel: address, seal: checks ? seal.state : undefined, ...from(file, moved ? moved.to : address) });
  }

  const base = { address, fetchedAddress: file.address, data, text: file.text, signature: seal, fromCache: Boolean(res.fromCache), kept, preview: Boolean(res.preview), moved, saved: false };
  let archives = null;
  withArchives = withArchives || !inMainFile(data, need);
  if (withArchives && !(have && have.archivesLoaded && have.text === file.text)) {
    archives = await savedArchives(file.address, data);
    if (onMain && archives.missing.length) onMain({ ...base, entries: buildEntries([{ address: file.address, data }], null), archivesLoaded: false, archivesComing: true, privateCopy: null, problems: [...problems] });
    if (archives.missing.length) archives = await loadArchives(file.address, data, address);
    problems.push(...archives.problems);
  }

  // The reader's private copy (monetization §6): same host as the public copy, an overlay on it.
  const privateCopy = privateAddress ? await (privateSoon || loadPrivateCopy(privateAddress, file.address, address)) : null;
  if (privateCopy && privateCopy.problem) problems.push(privateCopy.problem);

  if (have && !have.error && have.text === file.text && (!withArchives || have.archivesLoaded) && (have.privateCopy || {}).text === (privateCopy || {}).text && !have.problems.length && !problems.length && !moved && have.kept === kept) return { ...have, ...base, same: true };

  if (privateCopy && privateCopy.data && !privateCopy.fromCache) await tidyPrivate(address, privateCopy.data);
  const entries = buildEntries([{ address: file.address, data }, ...(archives ? archives.files : [])], privateCopy && privateCopy.data ? privateCopy : null, await ownedHere(address, privateAddress));
  const archivesLoaded = !(data.archives && data.archives.length) || Boolean(archives && !archives.missing.length);
  return { ...base, entries, archivesLoaded, privateCopy, problems };
}

// The same from this device only, at once: what a screen shows first, while loadNovel asks what's new.
// null if there is nothing here that can be shown.
export async function savedNovel(address, { local = null, follow = null, withArchives = false, need = null } = {}) {
  const had = await cachedFile(address);
  const data = had ? readNovel(had.text).data : null;
  if (!data || data.moved_to || data.gone) return null;
  const at = had.from || address;
  const privateAddress = follow && follow.private;
  withArchives = withArchives || !inMainFile(data, need);
  const [archives, privateText, owned] = await Promise.all([withArchives ? savedArchives(at, data) : null, privateAddress ? cachedFile(privateAddress) : null, ownedHere(address, privateAddress)]);
  const privateCopy = privateText ? privateFrom(privateAddress, privateText.text, true) : null;
  const pinned = rememberedKeys(local, follow, address);
  return {
    address, fetchedAddress: at, data, text: had.text,
    entries: buildEntries([{ address: at, data }, ...(archives ? archives.files : [])], privateCopy && privateCopy.data ? privateCopy : null, owned),
    archivesLoaded: !(data.archives && data.archives.length) || Boolean(archives && !archives.missing.length),
    signature: pinned.length || had.seal ? savedSeal(had) : { state: 'unsigned' },
    privateCopy, problems: [], fromCache: false, saved: true, kept: false, preview: Boolean(had.preview && inPreview(address)), moved: null,
  };
}
const savedSeal = (had) => ({ state: had.seal === 'first' ? 'same' : had.seal || 'offline' });

// ---------- older chapters (core 5.5) ----------

// Is this chapter in the novel's own file, with the one before it? (Then no older files are needed.)
const inMainFile = (data, id) => !id || !(data.archives && data.archives.length) || [...(data.entries || [])].filter((e) => e && e.type !== 'notice').sort(byOrder).findIndex((e) => e.id === id) > 0 || (data.entries || []).some((e) => e && e.id === id && e.type === 'notice');

const archiveList = (at, data) => (Array.isArray(data.archives) ? data.archives : []).map((a) => ({ ...a, address: a && a.url && resolve(a.url, at) })).filter((a) => a.address);
const isThatArchive = (copy, a) => Boolean(copy && copy.updated === a.updated && copy.hash === a.hash);
const readArchive = (text) => {
  const v = parseJson(text);
  return v && v.kind === 'archive' ? v : null;
};

async function savedArchives(at, data) {
  const list = archiveList(at, data);
  const copies = await Promise.all(list.map((a) => cachedFile(a.address)));
  const out = { files: [], missing: [], problems: [] };
  list.forEach((a, i) => {
    const v = isThatArchive(copies[i], a) ? readArchive(copies[i].text) : null;
    if (v) out.files.push({ address: a.address, data: v });
    else out.missing.push(a);
  });
  return out;
}

// Those that aren't here yet, side by side. One that doesn't fit its fingerprint is refused; an older copy
// of it is better than nothing.
async function loadArchives(at, data, novel) {
  const got = await Promise.all(
    archiveList(at, data).map(async (a) => {
      const copy = await cachedFile(a.address);
      if (isThatArchive(copy, a)) return { a, text: copy.text };
      let res = await fetchFile(a.address);
      if (res.ok && (await checkHash(res.bytes, a.hash)) === false) res = await fetchFile(a.address, { reload: true });
      const problem = !res.ok ? 'archive-missing' : (await checkHash(res.bytes, a.hash)) === false ? 'archive-altered' : null;
      if (problem) return { a, text: copy ? copy.text : null, problem: copy && !res.ok ? null : problem };
      cacheFile(a.address, res.text, { updated: a.updated, hash: a.hash, novel });
      return { a, text: res.text };
    }),
  );
  const files = got.map(({ a, text }) => ({ address: a.address, data: text && readArchive(text) }));
  return { files: files.filter((f) => f.data), missing: got.filter((g, i) => g.problem || !files[i].data).map((g) => g.a), problems: got.map((g) => g.problem).filter(Boolean) };
}

// ---------- what the reader bought (monetization §6 and §8) ----------

function privateFrom(address, text, fromCache = false) {
  const data = parseJson(text);
  if (!data || data.private !== true) return { problem: 'private-unreadable' };
  return { address, text, data: { entries: Array.isArray(data.entries) ? data.entries : [], reader: data.reader }, fromCache };
}

export async function loadPrivateCopy(privateAddress, publicAddress, followAddress) {
  if (!sameHost(privateAddress, publicAddress) && !sameHost(privateAddress, followAddress)) return { problem: 'private-host-mismatch' };
  const res = await fetchFile(privateAddress);
  if (!res.ok) {
    // 401/403/410: the link stopped working (leaked or replaced). 404: maybe temporary (monetization 9.1).
    if ([401, 403, 410].includes(res.status)) return { problem: 'private-stopped' };
    const copy = await cachedFile(privateAddress);
    return copy ? privateFrom(copy.from || privateAddress, copy.text, true) : { problem: 'private-unavailable' };
  }
  const got = privateFrom(res.address, res.text);
  if (!got.problem) cacheFile(privateAddress, res.text, { novel: followAddress, owned: true, ...from(res, privateAddress) });
  return got;
}

// Bought chapters whose text is on this device: they stay readable whatever happens to the host.
const ownedHere = async (novel, privateAddress) => (privateAddress ? (await savedFiles(novel)).filter((i) => i.owned && i.entry) : []);

// Refunded: the saved text goes. Borrowed (a subscription, a pass) and no longer there: that too. Bought and
// missing without a word: it stays.
async function tidyPrivate(novel, { entries, reader }) {
  const open = new Set(entries.map((e) => e && e.id));
  const refunded = new Set(reader && Array.isArray(reader.refunded) ? reader.refunded : []);
  const gone = (await savedFiles(novel)).filter((i) => i.entry && (i.owned ? refunded.has(i.entry) : i.borrowed && !open.has(i.entry)));
  if (gone.length) await forgetFile(gone.map((i) => i.address));
}

// Saves the text of everything the reader bought (§8: at once, or as soon as there is a connection).
// One at a time, in the background. Stops when the connection does.
export async function keepOwned(novel, entries) {
  const here = new Map((await savedFiles(novel)).map((i) => [i.address, i]));
  for (const e of entries.all) {
    if (!e.owned || !e.contentAddress) continue;
    const copy = here.get(e.contentAddress);
    if (copy && copy.owned && copy.mark === textMark(e)) continue;
    const got = await loadChapterText(e, { novel });
    if (got.error === 'fetch-failed' || got.fromCache) return;
  }
}

// ---------- chapters ----------

// What the novel file says about a chapter's text: when this is the same, so is the text (readers 1.3).
export const textMark = (e) => {
  const revision = e.revision && e.revision.number;
  return e.content_hash || e.updated || revision ? [e.content_hash, revision, e.updated].map((x) => x || '').join('|') : undefined;
};

// Load one chapter's text. A copy on this device that is still the right one is shown without asking.
// Public chapters with a content_hash must match it (permanence 3.1); private copies may differ per
// reader, so their text isn't hash-checked (3.2).
// novel: the followed address, so the offline copy is listed under its novel in Settings.
// Returns { text, fromCache (the site couldn't be reached), saved (nothing had to be loaded) } or { error }.
export async function loadChapterText(entry, { novel } = {}) {
  if (!entry.contentAddress) return { error: 'locked' };
  const hash = entry.fromPrivate ? null : entry.content_hash;
  const mark = textMark(entry);
  const keep = (text) => cacheFile(entry.contentAddress, text, { novel, entry: entry.id, mark, ...(entry.owned ? { owned: true, title: entry.title, number: entry.number } : entry.fromPrivate ? { borrowed: true } : {}) });
  const had = await cachedFile(entry.contentAddress);
  if (had && !had.preview && ((mark && had.mark === mark) || (hash && (await checkHash(encoder.encode(had.text), hash)) === true))) {
    if (had.mark !== mark || Boolean(had.owned) !== Boolean(entry.owned)) keep(had.text);
    return { text: had.text, saved: true, fromCache: false };
  }
  let res = await getFile(entry.contentAddress, { hold: true });
  if (!res.ok && had && had.owned) res = asFile(had, entry.contentAddress); // bought: it stays, whatever the site answers
  if (!res.ok) return { error: res.status === 404 ? 'not-found' : 'fetch-failed' };
  // No connection, and the author has changed the chapter since: the version from before, which was in order.
  if (res.fromCache && (res.preview || had.mark || !hash)) return { text: res.text, fromCache: true };
  if (hash && (await checkHash(res.bytes, hash)) === false) {
    // The author may be uploading right now: once more, past every cache (permanence 4.9).
    res = res.fromCache ? res : await fetchFile(entry.contentAddress, { reload: true });
    if (!res.ok || (await checkHash(res.bytes, hash)) === false) return { error: 'altered' };
  }
  keep(res.text);
  return { text: res.text, fromCache: false };
}

export async function loadNotice(entry, opts) {
  return loadChapterText(entry, opts);
}
