// Permanent copies (permanence §5): one novel's public files, from the author's site, a mirror, or a
// bundle file a friend shared. Before anything from a copy is shown it is checked:
//   signed   -> the signature must be by a pinned key (or, the first time, the author's profile key,
//               fetched or, offline, from the bundle's author/ folder)
//   unsigned -> genuine only if it matches a novel file this device already trusts
//   anything that can't be checked -> "unchecked": the app may open it only with a clear warning (5.2.1a)
// A copy that is provably changed is refused. It must not be older than a version already seen (4.4).
// Chapters, archives, picture lists and the pictures in them must match their hashes.

import { fetchFile as defaultFetch, parseJson, isAllowedAddress } from './net.js';
import { parse } from './lib/serial-markdown.js';
import { sameOrigin } from './lib/serial-markdown.js';
import { safePath } from './zip.js';
import { checkHash, verifySignature, rememberedKeyFor, isOlderThanSeen, newestSeen } from './permanence.js';
import { versionProblem, NOVEL_KINDS } from './open-link.js';

const dec = new TextDecoder('utf-8', { ignoreBOM: true });
const resolve = (l, base) => {
  try {
    return new URL(l, base).href;
  } catch {
    return null;
  }
};

// The path of `address` inside the novel's folder, or null if it's outside it (other host, "../").
export function relativePath(address, novelAddress) {
  if (!address) return null;
  const dir = new URL('.', novelAddress).href;
  const clean = address.split('#')[0].split('?')[0];
  if (!clean.startsWith(dir)) return null;
  const rel = decodeURIComponent(clean.slice(dir.length));
  return safePath(rel) ? rel : null;
}

// Every public file of a novel, as Map(path -> bytes). Never includes private copies or locked text.
export async function collectPublicFiles(novelAddress, { fetchFile = defaultFetch } = {}) {
  const files = new Map();
  const missing = [];
  const novelRes = await fetchFile(novelAddress);
  if (!novelRes.ok) throw new Error('fetch-failed');
  const data = parseJson(novelRes.text);
  if (!data || !NOVEL_KINDS.has(data.kind) || data.private) throw new Error('unreadable');
  files.set('novel.json', novelRes.bytes);

  const add = async (address, required) => {
    const rel = relativePath(address, novelAddress);
    if (!rel || files.has(rel)) return null;
    const res = await fetchFile(address);
    if (!res.ok) {
      if (required) missing.push(rel);
      return null;
    }
    files.set(rel, res.bytes);
    return res;
  };

  // The signature: where the `signature` hint says, else next to the novel file. Without a hint it is
  // stored as novel.json.sig, matching the novel file's name inside the bundle (permanence 5.3.1).
  let sig = null;
  const hinted = typeof data.signature === 'string' ? relativePath(resolve(data.signature, novelAddress), novelAddress) : null;
  if (hinted) {
    sig = await add(resolve(data.signature, novelAddress), false);
  } else {
    const res = await fetchFile(novelAddress + '.sig');
    if (res.ok) {
      files.set('novel.json.sig', res.bytes);
      sig = res;
    }
  }

  // The author's profile under author/, so someone who has never seen the novel can check it offline (5.3.1a).
  const sigData = sig && parseJson(sig.text);
  const profileAddress = (sigData && typeof sigData.key === 'string' && sigData.key.split('#')[0]) || (data.authors || []).map((a) => a && a.profile && resolve(a.profile, novelAddress)).find(Boolean);
  if (profileAddress) {
    const p = await fetchFile(profileAddress);
    if (p.ok && parseJson(p.text)?.kind === 'author') {
      files.set('author/author.json', p.bytes);
      const ps = await fetchFile(profileAddress + '.sig');
      if (ps.ok) files.set('author/author.json.sig', ps.bytes);
    }
  }

  const entryFiles = [{ address: novelAddress, data }];
  for (const a of data.archives || []) {
    const res = await add(resolve(a.url, novelAddress), true);
    const archive = res && parseJson(res.text);
    if (archive) entryFiles.push({ address: resolve(a.url, novelAddress), data: archive });
  }
  if (data.glossary) await add(resolve(data.glossary, novelAddress), false);
  if (data.cover) await add(resolve(data.cover, novelAddress), false);
  for (const { address, data: f } of entryFiles) {
    for (const e of f.entries || []) {
      if (!e || !e.content || e.access !== 'free' || e.draft) continue;
      const chapterAddress = resolve(e.content, address);
      const res = await add(chapterAddress, true);
      if (!res) continue;
      if (e.pictures && typeof e.pictures.url === 'string') await add(resolve(e.pictures.url, address), true); // sizes, words and fingerprints (drafts D10)
      for (const b of parse(res.text)) {
        if (b.type === 'image' && sameOrigin(b.src, chapterAddress)) await add(resolve(b.src, chapterAddress), false);
      }
    }
  }
  return { files, data, missing };
}

// A preview sent by a writing desk: the author's own files as they are, drafts included. Nothing is
// checked, pinned or remembered: a preview is labelled as one wherever it shows.
export async function readPreview(files) {
  const bytes = files.get('novel.json');
  if (!bytes) return { error: 'copy-no-novel' };
  const data = parseJson(dec.decode(bytes));
  if (!data || !NOVEL_KINDS.has(data.kind) || data.private === true || !isAllowedAddress(data.self)) return { error: 'unreadable' };
  if (versionProblem(data)) return { error: versionProblem(data) };
  const accepted = new Map([...files].filter(([rel]) => !rel.startsWith('author/')));
  return { address: data.self, data, how: 'preview', accepted, dropped: [] };
}

// Check a copy. files: Map(path -> bytes) with "novel.json" at the top.
// local: { pins, newest } from the app. pinned: the keys it remembers for the novel's own address (5.2.1).
// getProfile(address) -> { address, profile } or { error }.
// trusted(address): text of a novel file this device already trusts, or null (or a promise of either).
export async function verifyCopy(files, { local, getProfile, trusted = () => null, keysFor = (home) => local.pins[home] || [] }) {
  const novelBytes = files.get('novel.json');
  if (!novelBytes) return { error: 'copy-no-novel' };
  const text = dec.decode(novelBytes);
  const data = parseJson(text);
  if (!data || !NOVEL_KINDS.has(data.kind) || data.private === true) return { error: 'unreadable' };
  if (versionProblem(data)) return { error: versionProblem(data) };
  const home = data.self; // a verified copy keeps its original address (permanence 5.2.3)
  if (!isAllowedAddress(home)) return { error: 'unreadable' };
  const pinned = keysFor(home);
  const known = (await trusted(home)) || null; // the device's saved copy may need a moment to read

  // how: 'signature' (its seal fits), 'matches-trusted' (same as a version this device trusts), or
  // 'unchecked' (can't be checked: may only be opened with a clear warning, 5.2.1a).
  let how;
  let uncheckedReason;
  const hinted = typeof data.signature === 'string' ? relativePath(resolve(data.signature, home), home) : null;
  const sigRel = hinted && files.has(hinted) ? hinted : 'novel.json.sig';
  const sigBytes = files.get(sigRel);
  if (sigBytes) {
    const sig = parseJson(dec.decode(sigBytes));
    const profileAddress = sig && typeof sig.key === 'string' ? sig.key.split('#')[0] : null;
    const allowedProfiles = (data.authors || []).map((a) => a && a.profile && resolve(a.profile, home)).filter(Boolean);
    // The author's profile: from the web (or this device's saved copy); offline the first time, from the
    // bundle's author/ folder (5.3.1a). Pinned keys still apply, so a bundled profile can't swap the key.
    const remembered = await rememberedKeyFor(novelBytes, sig, pinned); // then nothing else is needed (4.2)
    let p = remembered ? {} : profileAddress ? await getProfile(profileAddress) : { error: 'no-key' };
    if ((!p || p.error) && files.has('author/author.json')) {
      const bundled = parseJson(dec.decode(files.get('author/author.json')));
      if (bundled && bundled.kind === 'author' && bundled.self === profileAddress) p = { address: bundled.self, profile: bundled, fromBundle: true };
    }
    if (!p || p.error) {
      how = 'unchecked';
      uncheckedReason = 'no-profile';
    } else {
      const result = await verifySignature(novelBytes, sig, { profile: p.profile, profileAddress: p.address, allowedProfiles, pinned });
      if (result.ok) {
        if (!pinned.length) local.pins[home] = [result.publicKey];
        how = 'signature';
      } else if (result.keyChanged) return { error: 'copy-key-changed' };
      else if (result.unknown) {
        how = 'unchecked'; // "can't check" is not "invalid" (4.6)
        uncheckedReason = 'cannot-check';
      } else return { error: 'copy-signature-failed' }; // provably changed: never opened
    }
  } else if (known === text) {
    how = 'matches-trusted';
  } else {
    how = 'unchecked';
    uncheckedReason = 'unsigned';
  }
  // An unchecked copy must never replace a version this device already has.
  if (how === 'unchecked' && known && known !== text) return { error: 'copy-unchecked-have-one' };
  if (isOlderThanSeen(data, local.newest[home])) return { error: 'older-copy' };
  // Only sealed copies move "the newest version seen" forward, so an unchecked copy with a future
  // date can't block real updates later.
  if (how === 'signature' && newestSeen(data)) local.newest[home] = data.updated;

  // The signed novel file vouches for the archives (hash), which vouch for their chapters.
  const accepted = new Map([['novel.json', novelBytes]]);
  if (sigBytes) accepted.set(sigRel, sigBytes);
  const dropped = [];
  const lists = [{ address: home, data }];
  for (const a of data.archives || []) {
    const rel = relativePath(resolve(a.url, home), home);
    const bytes = rel && files.get(rel);
    if (!bytes || (await checkHash(bytes, a.hash)) === false) {
      if (rel) dropped.push(rel);
      continue;
    }
    accepted.set(rel, bytes);
    const archive = parseJson(dec.decode(bytes));
    if (archive) lists.push({ address: resolve(a.url, home), data: archive });
  }
  for (const { address, data: f } of lists) {
    for (const e of f.entries || []) {
      if (!e || !e.content || e.access !== 'free') continue;
      const rel = relativePath(resolve(e.content, address), home);
      const bytes = rel && files.get(rel);
      if (!bytes) continue;
      if ((await checkHash(bytes, e.content_hash)) === false) {
        dropped.push(rel);
        continue;
      }
      accepted.set(rel, bytes);
      await acceptPictures(e, address);
    }
  }
  // A chapter's picture list, and the pictures it vouches for (drafts D10).
  async function acceptPictures(e, base) {
    const at = e.pictures && typeof e.pictures.url === 'string' ? resolve(e.pictures.url, base) : null;
    const rel = relativePath(at, home);
    const bytes = rel && files.get(rel);
    if (!bytes) return;
    if ((await checkHash(bytes, e.pictures.hash)) === false) return void dropped.push(rel);
    const list = parseJson(dec.decode(bytes));
    if (!list || list.kind !== 'pictures') return;
    accepted.set(rel, bytes);
    for (const p of Array.isArray(list.items) ? list.items : []) {
      const picture = p && typeof p.url === 'string' ? relativePath(resolve(p.url, at), home) : null;
      if (picture && files.has(picture) && (await checkHash(files.get(picture), p.hash)) === false) dropped.push(picture);
    }
  }
  // Glossary, cover and other pictures aren't covered by the signature (4.7); keep them as they are.
  // (author/ only helps the check above; it isn't one of the novel's own files.)
  for (const [rel, bytes] of files) if (!accepted.has(rel) && !dropped.includes(rel) && !rel.startsWith('author/') && !rel.endsWith('.json') && !rel.endsWith('.md')) accepted.set(rel, bytes);
  if (data.glossary) {
    const rel = relativePath(resolve(data.glossary, home), home);
    if (rel && files.has(rel)) accepted.set(rel, files.get(rel));
  }
  return { address: home, data, how, uncheckedReason, accepted, dropped };
}
