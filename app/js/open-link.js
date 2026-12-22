// Step 1 of the app-maker guide: open whatever link the reader gives us.
//   web+openserial:<address>   a Follow link
//   a web page                 find the discovery tag, then fetch what it points at
//   a novel file / author file
//   a personal link            (a private copy) -> follow the PUBLIC address, keep the personal link secret
//   a share link               address + #entry=…&paragraph=…
// Returns { type: 'novel' | 'author', ... } or { error: <code> }. Error codes are turned into
// plain-words messages by the screen (see messages in views.js).

import { parseFollowLink, parseShareLink } from './lib/share.js';
import { fetchFile as defaultFetch, isAllowedAddress, parseJson } from './net.js';

export const NOVEL_KINDS = new Set(['novel', 'book', 'articles', 'documents']);
export const DISCOVERY_TYPE = 'application/vnd.openserial+json';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decodeEntities = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (m, e) => ENTITIES[e]);

// Find <link rel="alternate" type="application/vnd.openserial+json" href="…"> tags in a page.
// A small scanner instead of a full HTML parser, so it also runs in tests without a browser.
export function findDiscoveryLinks(html, pageAddress) {
  const head = html.split(/<\/head\s*>/i)[0];
  const found = [];
  for (const tag of head.match(/<link\b[^>]*>/gi) || []) {
    const attrs = {};
    for (const m of tag.matchAll(/([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
    }
    const rels = (attrs.rel || '').toLowerCase().split(/\s+/);
    if (!rels.includes('alternate') || (attrs.type || '').toLowerCase() !== DISCOVERY_TYPE || !attrs.href) continue;
    try {
      const address = new URL(attrs.href, pageAddress).href;
      if (isAllowedAddress(address)) found.push({ address, title: attrs.title });
    } catch {
      /* broken href: skip */
    }
  }
  return found;
}

// "1.x" files are ours; "2.0" and later need a newer app (V1, V4).
export function versionProblem(data) {
  if (typeof data.spec !== 'string') return 'unreadable';
  if (data.spec.startsWith('1.')) return null;
  return /^\d+\./.test(data.spec) && Number(data.spec.split('.')[0]) > 1 ? 'needs-update' : 'unreadable';
}

const looksLikeHtml = (res) => res.type.includes('text/html') || /^\s*(<!doctype html|<html|<head)/i.test(res.text.slice(0, 500));

const sameHost = (a, b) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

async function fetchData(address, fetchFile) {
  const res = await fetchFile(address);
  if (!res.ok) return { error: res.status === 410 ? 'gone' : res.status === 404 ? 'not-found' : 'fetch-failed', status: res.status };
  return { res };
}

export async function openLink(input, { fetchFile = defaultFetch } = {}) {
  let link = String(input || '').trim();
  if (!link) return { error: 'empty' };
  // People often paste "saltlantern.example/" without the https:// part.
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(link)) link = 'https://' + link;
  if (link.toLowerCase().startsWith('web+openserial:')) {
    const address = parseFollowLink(link);
    if (!address || !isAllowedAddress(address)) return { error: 'unsupported-link' };
    link = address;
  }
  if (!isAllowedAddress(link)) return { error: 'not-a-link' };

  // A share link: the page address plus an optional chapter and paragraph after "#".
  const { address: pageAddress, entry, paragraph } = parseShareLink(link);
  const target = { entry, paragraph };

  let got = await fetchData(pageAddress, fetchFile);
  if (got.error) return got;
  let res = got.res;

  if (looksLikeHtml(res)) {
    const links = findDiscoveryLinks(res.text, res.address);
    if (!links.length) return { error: 'no-novel-on-page' };
    got = await fetchData(links[0].address, fetchFile);
    if (got.error) return got;
    res = got.res;
  }

  const data = parseJson(res.text);
  if (!data) return { error: 'unreadable' };
  const problem = versionProblem(data);
  if (problem) return { error: problem };

  // Keep the address we fetched from, never what the file's own `self` claims (core 2.2.1).
  const address = res.address;

  if (data.private === true) {
    // A personal link. It must be on the same host as its public copy (monetization 6.3).
    let publicAddress;
    try {
      publicAddress = new URL(data.public, address).href;
    } catch {
      return { error: 'unreadable' };
    }
    if (!sameHost(publicAddress, address)) return { error: 'private-host-mismatch' };
    const pub = await fetchData(publicAddress, fetchFile);
    if (pub.error) return pub;
    const novel = parseJson(pub.res.text);
    if (!novel || !NOVEL_KINDS.has(novel.kind) || versionProblem(novel)) return { error: 'unreadable' };
    if (!sameHost(pub.res.address, address)) return { error: 'private-host-mismatch' };
    return { type: 'novel', address: pub.res.address, novel, privateAddress: address, privateCopy: data, ...target };
  }
  if (data.kind === 'author') return { type: 'author', address, profile: data };
  // A club or another directory, and a plain list of stories (8-discovery 10.1).
  if (data.kind === 'directory') return { type: 'club', address, club: data };
  if (data.kind === 'catalog') return { type: 'catalog', address, catalog: data, link };
  // A reading list (readers 10.4): titles and notes pointing at public novel addresses.
  if (data.kind === 'list') return { type: 'list', address, list: data };
  if (NOVEL_KINDS.has(data.kind)) return { type: 'novel', address, novel: data, ...target };
  return { error: 'unsupported-link' };
}
