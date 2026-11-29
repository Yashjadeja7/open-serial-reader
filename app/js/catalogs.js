// Catalogs and directories (spec 8-discovery.md).
//
// A catalog is a signed list of novel summaries that the reader adds by link, like adding a repository
// to an app store. The app downloads it once and searches it ON THE DEVICE (private, fast, offline).
//   - a link may carry the maintainer's key: …/catalog.json#key=<public key>, which is pinned at once
//   - the signature (catalog.json.sig, or where `signature` says) must check against the maintainer's
//     profile; a failed signature, a changed key, or an older catalog than one already seen is refused
//   - big catalogs come in parts, each checked against its hash
// A directory is an online search service; its info file gives `search` and `lists` addresses.

import { fetchFile as defaultFetch, parseJson, isAllowedAddress } from './net.js';
import { versionProblem } from './open-link.js';
import { verifySignature, checkHash, isOlderThanSeen } from './permanence.js';
import { Index, parseCatalogLink, listParams } from './lib/directory.js';

const resolve = (l, base) => {
  try {
    return new URL(l, base).href;
  } catch {
    return null;
  }
};

// local: { catalogPins: { [address]: [keys] }, catalogs: { [address]: { updated, … } } }
// getProfile(address) -> { address, profile } | { error }
export async function loadCatalog(link, { fetchFile = defaultFetch, local, getProfile }) {
  let parsed;
  try {
    parsed = parseCatalogLink(String(link || '').trim());
  } catch {
    return { error: 'not-a-link' };
  }
  if (!isAllowedAddress(parsed.address)) return { error: 'not-a-link' };
  const res = await fetchFile(parsed.address);
  if (!res.ok) return { error: res.status === 404 ? 'not-found' : 'fetch-failed' };
  const catalog = parseJson(res.text);
  if (!catalog || catalog.kind !== 'catalog') return { error: 'not-a-catalog' };
  const vp = versionProblem(catalog);
  if (vp) return { error: vp };
  const address = res.address; // the address fetched, never what the file claims (core 2.2.1)

  // Signature by the maintainer's key (8-discovery 2.2).
  const pinned = (local.catalogPins && local.catalogPins[address]) || (parsed.key ? [parsed.key] : undefined);
  const sigAddress = typeof catalog.signature === 'string' ? resolve(catalog.signature, address) : address + '.sig';
  const sigRes = sigAddress ? await fetchFile(sigAddress) : { ok: false };
  let signed = false;
  if (sigRes.ok) {
    const sig = parseJson(sigRes.text);
    const maintainer = catalog.maintainer && catalog.maintainer.profile ? resolve(catalog.maintainer.profile, address) : null;
    const profileAddress = sig && typeof sig.key === 'string' ? sig.key.split('#')[0] : null;
    const p = profileAddress ? await getProfile(profileAddress) : { error: 'no-key' };
    if (!p || p.error) return { error: 'catalog-cannot-check' };
    const check = await verifySignature(res.bytes, sig, { profile: p.profile, profileAddress: p.address, allowedProfiles: maintainer ? [maintainer] : [], pinned });
    if (!check.ok) return { error: check.keyChanged ? 'catalog-key-changed' : check.unknown ? 'catalog-cannot-check' : 'catalog-signature-failed' };
    local.catalogPins = { ...(local.catalogPins || {}), [address]: pinned && pinned.length ? pinned : [check.publicKey] };
    signed = true;
  } else if (parsed.key || (local.catalogPins && local.catalogPins[address])) {
    // The link promised a signed catalog (or we pinned one before): an unsigned copy can't be trusted.
    return { error: 'catalog-unsigned' };
  }

  // Never go back to an older catalog (8-discovery 2.2).
  const seen = local.catalogs && local.catalogs[address];
  if (seen && isOlderThanSeen(catalog, seen.updated)) return { error: 'catalog-older' };

  // Parts of big catalogs, each checked against its hash (8-discovery 2.4).
  const parts = [];
  const problems = [];
  for (const part of Array.isArray(catalog.parts) ? catalog.parts : []) {
    const pAddress = part && part.url ? resolve(part.url, address) : null;
    if (!pAddress) continue;
    const pr = await fetchFile(pAddress);
    if (!pr.ok) {
      problems.push('part-missing');
      continue;
    }
    if ((await checkHash(pr.bytes, part.hash)) === false) {
      problems.push('part-altered');
      continue;
    }
    const data = parseJson(pr.text);
    if (data && Array.isArray(data.items)) parts.push(data);
  }
  return { address, link: parsed.key ? `${address}#key=${encodeURIComponent(parsed.key)}` : address, catalog, parts, signed, text: res.text, problems };
}

// Summaries from several catalogs as one index searched on the device (8-discovery 2.3).
// A summary is only a pointer: the novel file is opened before details are shown (2.6).
export function indexFrom(catalogs) {
  const idx = new Index();
  for (const c of catalogs) for (const item of [...(c.catalog.items || []), ...(c.parts || []).flatMap((p) => p.items || [])]) if (item && typeof item.novel === 'string' && /^https:\/\//.test(item.novel)) idx.add(item);
  return idx;
}

// Search parameters from the app's filter form (8-discovery 3.1).
export function searchParams(form, { showAdult = false } = {}) {
  const p = { max_rating: showAdult ? 'adult' : 'teen' };
  if (form.q && form.q.trim()) p.q = form.q.trim();
  if (form.language) p.language = form.language;
  if (form.status) p.status = form.status;
  if (form.tags && form.tags.length) p.tags = form.tags;
  if (form.min_chapters) p.min_chapters = Number(form.min_chapters);
  if (form.free_to_start) p.free_to_start = true;
  if (form.without_warnings && form.without_warnings.length) p.without_warnings = form.without_warnings;
  if (form.sort) p.sort = form.sort;
  return p;
}

// The standard lists every app can show the same way (8-discovery 3.3).
export const STANDARD_LISTS = [
  ['new', 'New'],
  ['updated', 'Recently updated'],
  ['popular', 'Popular'],
  ['rising', 'Rising'],
  ['completed', 'Completed'],
  ['free', 'Free to start'],
];
export function listSearch(index, name, { now, showAdult = false, limit = 12 } = {}) {
  const p = listParams(name, { now });
  return p ? index.search({ ...p, max_rating: showAdult ? 'adult' : 'teen', limit }) : null;
}

// The most common tags, for genre chips.
export function topTags(index, max = 12) {
  const counts = new Map();
  for (const item of index.items) for (const t of item.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, max).map(([t]) => t);
}

// ---------- directories (8-discovery §3) ----------

export async function loadDirectory(address, { fetchFile = defaultFetch } = {}) {
  const res = await fetchFile(address);
  const info = res.ok ? parseJson(res.text) : null;
  if (!info || info.kind !== 'directory' || versionProblem(info)) return { error: 'not-a-directory' };
  const base = res.address;
  return { address: base, name: info.name || new URL(base).hostname, search: info.search ? resolve(info.search, base) : null, lists: info.lists ? resolve(info.lists, base) : null, policy: info.policy };
}

function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    q.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  return q.toString();
}

export async function directorySearch(dir, params, { fetchFile = defaultFetch } = {}) {
  if (!dir.search) return null;
  const res = await fetchFile(`${dir.search}?${query(params)}`);
  const data = res.ok ? parseJson(res.text) : null;
  return data && data.kind === 'search-results' && Array.isArray(data.items) ? data : null;
}

export async function directoryList(dir, name, { fetchFile = defaultFetch } = {}) {
  if (!dir.lists || !/^(new|updated|popular|rising|completed|free|genre\/[a-z0-9-]{1,50})$/.test(name)) return null;
  const res = await fetchFile(resolve(name, dir.lists.endsWith('/') ? dir.lists : dir.lists + '/'));
  const data = res.ok ? parseJson(res.text) : null;
  return data && data.kind === 'search-results' && Array.isArray(data.items) ? data : null;
}
