// Loading novels, chapters and profiles, with offline copies, hash and signature checks.
// The screens (views.js) call these; these call net.js, novel.js and permanence.js.

import { sameHost } from './same-host.js';
import { fetchFile, parseJson } from './net.js';
import { NOVEL_KINDS, versionProblem } from './open-link.js';
import { buildEntries, followMoves, knownFrom, moveConfirmedByProfile, signatureAddress } from './novel.js';
import { checkHash, verifySignature, acceptedHandover, isOlderThanSeen, PRACTICE_KEY } from './permanence.js';
import { cacheFile, cachedFile } from './store.js';

const encoder = new TextEncoder();
const resolve = (link, base) => {
  try {
    return new URL(link, base).href;
  } catch {
    return null;
  }
};

// Fetch a file; on failure fall back to the offline copy. Successful downloads update the copy.
// keep: what the copy belongs to ({ novel, entry, owned }), so Settings can show and free space per novel.
// Novels opened as previews from a writing desk (views-preview.js): their files come from this device
// first, so the preview shows even where an older version of the novel is already online.
let previewFolders = [];
export function setPreviewNovels(addresses) {
  previewFolders = addresses.map((a) => new URL('.', a).href);
}
const inPreview = (address) => previewFolders.some((folder) => address.startsWith(folder));

// hold: don't keep the download yet; the caller checks it first and then keeps it (or not).
export async function getFile(address, { cache = true, keep = {}, hold = false } = {}) {
  if (cache && inPreview(address)) {
    const copy = await cachedFile(address);
    if (copy) return { ok: true, status: 200, address, text: copy.text, bytes: encoder.encode(copy.text), fromCache: true, preview: true };
  }
  const res = await fetchFile(address);
  if (res.ok) {
    if (cache && !hold) cacheFile(address, res.text, keep);
    return { ...res, fromCache: false };
  }
  const copy = cache ? await cachedFile(address) : null;
  if (copy && res.status !== 410) return { ok: true, status: 200, address, text: copy.text, bytes: encoder.encode(copy.text), fromCache: true, failedStatus: res.status };
  return { ...res, fromCache: false };
}

export async function getProfile(address) {
  const res = await getFile(address);
  const data = res.ok ? parseJson(res.text) : null;
  if (!data || data.kind !== 'author' || versionProblem(data)) return { error: res.ok ? 'unreadable' : 'fetch-failed', status: res.status };
  return { address: res.address, profile: data, bytes: res.bytes, fromCache: res.fromCache };
}

// Check the novel's seal (novel.json.sig next to it), and remember it the first time (permanence 4.2).
//   first     sealed, and new to this device
//   same      the seal this device remembers for the novel
//   practice  the spec's example key, whose secret everyone knows: it says nothing
//   unsigned  no seal, and none was ever seen here
//   unknown   there should be one, but it couldn't be checked just now (reason)
//   changed   a proper seal, but another one than before: the reader decides (publicKey)
//   failed    checked, and the file isn't what was sealed (reason): it isn't shown (4.6.1)
export async function checkSeal(address, bytes, data, local, { fetchFile: get = fetchFile, getProfile: profileOf = getProfile } = {}) {
  const pinKey = data.id || address;
  const pinned = local.pins[pinKey];
  const known = Boolean(pinned && pinned.length);
  // The novel's `signature` hint says where to look; older files have none, so try next to the file.
  const sigRes = await get(signatureAddress(data, address));
  const sig = sigRes.ok ? parseJson(sigRes.text) : null;
  // Some sites answer every address with a web page, so "not a seal at all" is the same as none.
  if (!sig || sig.kind !== 'signature') return known || (data.signature && sigRes.status !== 404) ? { state: 'unknown', reason: 'no-seal' } : { state: 'unsigned' };
  const profileAddress = sig && typeof sig.key === 'string' ? sig.key.split('#')[0] : null;
  const allowedProfiles = (data.authors || []).map((a) => a && a.profile && resolve(a.profile, address)).filter(Boolean);
  const prof = profileAddress ? await profileOf(profileAddress) : { error: 'no-key' };
  const recovery = (local.recovery || {})[pinKey] || [];
  const args = { profile: prof.profile, profileAddress: prof.address, allowedProfiles };
  const remember = (keys, spare) => {
    local.pins[pinKey] = keys;
    if (spare.length) local.recovery = { ...(local.recovery || {}), [pinKey]: spare };
  };
  const spareKeys = ((prof.profile && prof.profile.keys) || []).filter((k) => k && k.type === 'ed25519' && k.use === 'recovery' && !k.revoked).map((k) => k.public_key);
  let result = await verifySignature(bytes, sig, { ...args, pinned });
  if (result.keyChanged && prof.bytes) {
    // A handover the old seal (or the recovery key) vouches for needs no question.
    const handover = await get(`${prof.address}.sig`);
    const next = handover.ok ? await acceptedHandover(prof.bytes, parseJson(handover.text), prof.profile, prof.address, { pinned, recovery }) : { ok: false };
    if (next.ok && next.keys.length) {
      remember(next.keys, next.recovery);
      result = await verifySignature(bytes, sig, { ...args, pinned: next.keys });
    }
  }
  if (result.ok) {
    if (!known) remember([result.publicKey], spareKeys);
    else if (!recovery.length && spareKeys.length) remember(local.pins[pinKey], spareKeys);
    return { state: result.publicKey === PRACTICE_KEY ? 'practice' : known ? 'same' : 'first', publicKey: result.publicKey };
  }
  // An old copy of the author's page may not have the newest key yet.
  if (result.unknown || (result.reason === 'key-missing' && prof.fromCache)) return { state: 'unknown', reason: result.reason };
  if (result.keyChanged && result.fits) return { state: 'changed', publicKey: result.publicKey, reason: result.reason };
  return { state: 'failed', reason: result.fits === false ? 'signature-mismatch' : result.reason };
}

// "Yes, it's still them": the reader takes the new seal in place of the old one.
export function acceptSeal(local, novel, address, publicKey) {
  const pinKey = novel.id || address;
  local.pins[pinKey] = [publicKey];
  if (local.recovery) delete local.recovery[pinKey];
}

// Load a novel: main file, then (optionally) archives and the reader's private copy.
// Returns { address, data, entries, signature, privateCopy, problems, fromCache, kept, moved, gone } or { error }.
// kept: the novel now online doesn't fit its seal, so this is the last copy that did.
export async function loadNovel(address, { local, follow, withArchives = false, verify = true } = {}) {
  const had = await cachedFile(address);
  const before = had && parseJson(had.text);
  const knew = (local && local.known && local.known[address]) || knownFrom(before, address);
  const res = await getFile(address, { hold: true });
  if (!res.ok) return { error: res.status === 410 ? 'gone' : res.status === 404 ? 'not-found' : 'fetch-failed', status: res.status };
  let data = parseJson(res.text);
  if (!data) return { error: 'unreadable' };
  const vp = versionProblem(data);
  if (vp) return { error: vp };
  if (!NOVEL_KINDS.has(data.kind)) return { error: 'unsupported-link' };
  if (data.private === true) return { error: 'unsupported-link' };

  const problems = [];
  let fetchedAddress = res.address;
  let bytes = res.bytes;
  let moved = null;

  // Moves: read from the new place, but the follow only switches when confirmed (core 13.2).
  if (data.moved_to || res.redirected) {
    const m = data.moved_to ? await followMoves(fetchedAddress, data, { fetchFile }) : { address: res.address, data, chain: [address, res.address] };
    if (m.problem) problems.push(m.problem);
    // A broken chain (loop, too many moves, missing target) is never offered as a move to follow.
    if (m.address !== address && !m.problem) {
      const confirmed = Boolean(knew) && (await moveConfirmedByProfile(address, m.address, knew.profiles, { fetchFile }));
      moved = { from: address, to: m.address, confirmed, title: m.data.title };
      const again = await getFile(m.address, { hold: true });
      if (again.ok) {
        data = m.data;
        fetchedAddress = m.address;
        bytes = again.bytes;
      }
    }
  }

  const signature = verify && local && !res.fromCache ? await checkSeal(fetchedAddress, bytes, data, local) : { state: res.fromCache ? 'offline' : 'unchecked' };
  // Changed after it was sealed: never shown as the novel (4.6.1), and it doesn't replace the good copy.
  const kept = signature.state === 'failed';
  if (kept) {
    if (!before || had.text === res.text || !NOVEL_KINDS.has(before.kind) || before.moved_to) return { error: signature.reason === 'signature-mismatch' ? 'seal-broken' : 'seal-not-theirs' };
    data = before;
    fetchedAddress = address;
    moved = null;
  } else if (!res.fromCache) {
    cacheFile(address, res.text, { novel: address });
    if (moved && fetchedAddress === moved.to) cacheFile(moved.to, new TextDecoder().decode(bytes), { novel: address });
  }
  // The other proof of a move: the seal this app remembers for this very novel (13.2.1).
  if (moved && signature.state === 'same' && knew && knew.id && knew.id === data.id) moved.confirmed = true;
  if (local && !moved && !kept && !res.preview) local.known = { ...(local.known || {}), [address]: knownFrom(data, fetchedAddress) };

  if (data.gone === true) return { address: fetchedAddress, data, gone: true, moved };

  // No going back in time (permanence 4.4), keyed by the novel's permanent id.
  // A preview is the author's own unpublished file: it's neither too old nor "the newest seen".
  const idKey = data.id || fetchedAddress;
  if (res.preview || kept) problems.length = 0;
  else if (local && isOlderThanSeen(data, local.newest[idKey])) problems.push('older-copy');
  else if (local && data.updated) local.newest[idKey] = data.updated;

  // Archives (core 5.5): only when the full list is needed. A hash mismatch means the archive is refused.
  const files = [{ address: fetchedAddress, data }];
  let archivesLoaded = !(data.archives && data.archives.length);
  if (withArchives && data.archives) {
    archivesLoaded = true;
    for (const a of data.archives) {
      const aAddress = a && a.url && resolve(a.url, fetchedAddress);
      if (!aAddress) continue;
      const cached = await cachedFile(aAddress);
      const fresh = cached && cached.updated === a.updated && cached.hash === a.hash;
      let text = fresh ? cached.text : null;
      if (!text) {
        const ar = await fetchFile(aAddress);
        if (!ar.ok) {
          if (cached) text = cached.text;
          else {
            problems.push('archive-missing');
            archivesLoaded = false;
            continue;
          }
        } else {
          if ((await checkHash(ar.bytes, a.hash)) === false) {
            problems.push('archive-altered');
            archivesLoaded = false;
            continue;
          }
          text = ar.text;
          cacheFile(aAddress, text, { updated: a.updated, hash: a.hash, novel: address });
        }
      }
      const archive = parseJson(text);
      if (archive && archive.kind === 'archive') files.push({ address: aAddress, data: archive });
    }
  }

  // The reader's private copy (monetization §6): same host as the public copy, entries only.
  let privateCopy = null;
  if (follow && follow.private) {
    privateCopy = await loadPrivateCopy(follow.private, fetchedAddress, address);
    if (privateCopy.problem) problems.push(privateCopy.problem);
  }

  const entries = buildEntries(files, privateCopy && privateCopy.data ? privateCopy : null);
  return { address, fetchedAddress, data, entries, archivesLoaded, signature, privateCopy, problems, fromCache: res.fromCache, kept, preview: Boolean(res.preview), moved };
}

export async function loadPrivateCopy(privateAddress, publicAddress, followAddress) {
  if (!sameHost(privateAddress, publicAddress) && !sameHost(privateAddress, followAddress)) return { problem: 'private-host-mismatch' };
  const res = await fetchFile(privateAddress);
  if (!res.ok) {
    // 401/403/410: the link stopped working (leaked or replaced). 404: maybe temporary (monetization 9.1).
    if ([401, 403, 410].includes(res.status)) return { problem: 'private-stopped' };
    const copy = await cachedFile(privateAddress);
    return copy ? { address: privateAddress, data: parseJson(copy.text), fromCache: true } : { problem: 'private-unavailable' };
  }
  const data = parseJson(res.text);
  if (!data || data.private !== true) return { problem: 'private-unreadable' };
  cacheFile(privateAddress, res.text, { novel: followAddress, owned: true });
  return { address: res.address, data: { entries: data.entries, reader: data.reader } };
}

// Load one chapter's text. Public chapters with a content_hash must match it (permanence 3.1);
// private copies may differ per reader, so their text isn't hash-checked (3.2).
// novel: the followed address, so the offline copy is listed under its novel in Settings.
export async function loadChapterText(entry, { novel } = {}) {
  if (!entry.contentAddress) return { error: 'locked' };
  const res = await getFile(entry.contentAddress, { hold: true });
  if (!res.ok) return { error: res.status === 404 ? 'not-found' : 'fetch-failed' };
  if (!entry.fromPrivate && entry.content_hash && (await checkHash(res.bytes, entry.content_hash)) === false) {
    // Not what was sealed. The copy on this device may still be.
    const had = res.fromCache ? null : await cachedFile(entry.contentAddress);
    if (had && (await checkHash(encoder.encode(had.text), entry.content_hash)) === true) return { text: had.text, fromCache: true };
    return { error: 'altered' };
  }
  if (!res.fromCache) cacheFile(entry.contentAddress, res.text, { novel, entry: entry.id, owned: entry.fromPrivate || undefined });
  return { text: res.text, fromCache: res.fromCache };
}

export async function loadNotice(entry, opts) {
  return loadChapterText(entry, opts);
}
