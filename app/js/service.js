// Loading novels, chapters and profiles, with offline copies, hash and signature checks.
// The screens (views.js) call these; these call net.js, novel.js and permanence.js.

import { fetchFile, parseJson } from './net.js';
import { NOVEL_KINDS, versionProblem } from './open-link.js';
import { buildEntries, followMoves, moveConfirmedByProfile, signatureAddress } from './novel.js';
import { checkHash, verifySignature, isOlderThanSeen } from './permanence.js';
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

export async function getFile(address, { cache = true, keep = {} } = {}) {
  if (cache && inPreview(address)) {
    const copy = await cachedFile(address);
    if (copy) return { ok: true, status: 200, address, text: copy.text, bytes: encoder.encode(copy.text), fromCache: true, preview: true };
  }
  const res = await fetchFile(address);
  if (res.ok) {
    if (cache) cacheFile(address, res.text, keep);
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
  return { address: res.address, profile: data, fromCache: res.fromCache };
}

// Check the novel file's signature, if it has one (novel.json.sig next to it). Uses and updates pinned keys.
async function checkSignature(address, bytes, data, local) {
  // The novel's `signature` hint says where to look; older files have none, so try next to the file.
  const sigRes = await fetchFile(signatureAddress(data, address));
  if (!sigRes.ok) return { state: 'unsigned' };
  const sig = parseJson(sigRes.text);
  const profileAddress = sig && typeof sig.key === 'string' ? sig.key.split('#')[0] : null;
  const allowedProfiles = (data.authors || []).map((a) => a && a.profile && resolve(a.profile, address)).filter(Boolean);
  const prof = profileAddress ? await getProfile(profileAddress) : { error: 'no-key' };
  const pinKey = data.id || address;
  const pinned = local.pins[pinKey];
  const result = await verifySignature(bytes, sig, { profile: prof.profile, profileAddress: prof.address, allowedProfiles, pinned });
  if (result.ok && !pinned) local.pins[pinKey] = [result.publicKey]; // first time: pin this key (4.2)
  if (result.ok) return { state: 'verified', publicKey: result.publicKey };
  if (result.unknown) return { state: 'cannot-check', reason: result.reason };
  return { state: 'failed', reason: result.reason, keyChanged: Boolean(result.keyChanged) };
}

// Load a novel: main file, then (optionally) archives and the reader's private copy.
// Returns { address, data, entries, signature, privateCopy, problems, fromCache, moved, gone } or { error }.
export async function loadNovel(address, { local, follow, withArchives = false, verify = true } = {}) {
  const res = await getFile(address, { keep: { novel: address } });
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
      const confirmed = await moveConfirmedByProfile(address, m.address, m.data, { fetchFile });
      moved = { from: address, to: m.address, confirmed, title: m.data.title };
      const again = await getFile(m.address, { keep: { novel: address } });
      if (again.ok) {
        data = m.data;
        fetchedAddress = m.address;
        bytes = again.bytes;
      }
    }
  }

  if (data.gone === true) return { address: fetchedAddress, data, gone: true, moved };

  // No going back in time (permanence 4.4), keyed by the novel's permanent id.
  const idKey = data.id || fetchedAddress;
  if (local && isOlderThanSeen(data, local.newest[idKey])) problems.push('older-copy');
  else if (local && data.updated) local.newest[idKey] = data.updated;

  const signature = verify && local && !res.fromCache ? await checkSignature(fetchedAddress, bytes, data, local) : { state: res.fromCache ? 'offline' : 'unchecked' };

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
  return { address, fetchedAddress, data, entries, archivesLoaded, signature, privateCopy, problems, fromCache: res.fromCache, preview: Boolean(res.preview), moved };
}

export async function loadPrivateCopy(privateAddress, publicAddress, followAddress) {
  const sameHost = (a, b) => new URL(a).origin === new URL(b).origin;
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
  const res = await getFile(entry.contentAddress, { keep: { novel, entry: entry.id, owned: entry.fromPrivate || undefined } });
  if (!res.ok) return { error: res.status === 404 ? 'not-found' : 'fetch-failed' };
  if (!entry.fromPrivate && entry.content_hash) {
    const ok = await checkHash(res.bytes, entry.content_hash);
    if (ok === false) return { error: 'altered' };
  }
  return { text: res.text, fromCache: res.fromCache };
}

export async function loadNotice(entry, opts) {
  return loadChapterText(entry, opts);
}
