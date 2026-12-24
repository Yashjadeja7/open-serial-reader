// Clubs (spec 8-discovery.md §10): shared lists of stories anyone can start, and join with a code, a
// link or a QR code. This file talks to the club service; the screens are in views-clubs.js.
//
// A club the reader is in is one of their catalogs (stories.js), so its stories show up everywhere:
// Home, First lines, Discover and search. What's extra about it is kept in state.local.clubs:
//   { [catalog address]: { address, code, link, image, adding, submit, key? } }   key: only for its owner

import { state, saveLocalState } from './app.js';
import { openLink } from './open-link.js';
import { toNetwork } from './net.js';
import { addCatalog, savedCatalogs } from './stories.js';

const mine = () => (state.local.clubs = state.local.clubs || {});
export const clubOf = (catalog) => mine()[catalog] || null;
export const isMember = (catalog) => Boolean(savedCatalogs()[catalog]);
export const clubService = () => (state.config && typeof state.config.clubs === 'string' && state.config.clubs) || null;

export const spaced = (code) => (code ? `${code.slice(0, 3)} ${code.slice(3)}` : '');
export const digits = (text) => String(text || '').replace(/[\s.-]+/g, '');

const TROUBLE = 'Couldn’t reach the club. Check your connection and try again.';
const FOUND = { 'not-found': 'No club has that code.', gone: 'That club has been closed.', 'not-a-link': 'That isn’t a code or a link. A code has six numbers.', 'no-novel-on-page': 'There’s no club at that link.', 'fetch-failed': TROUBLE };

// What was typed, pasted or scanned -> { club } ready to show, { novel } if it was a story, or { error }.
export async function findClub(input) {
  const text = String(input || '').trim();
  const code = digits(text);
  if (!text) return { error: 'Type the code first.' };
  let link = text;
  if (/^\d+$/.test(code)) {
    if (code.length !== 6) return { error: 'A code has six numbers.' };
    if (!clubService()) return { error: 'Ask for the club’s link instead.' };
    link = new URL(code, clubService()).href;
  }
  const r = await openLink(link);
  if (r.error) return { error: FOUND[r.error] || 'That link doesn’t lead to a club.' };
  if (r.type === 'club' || r.type === 'catalog') return { club: clubFrom(r) };
  return { novel: r };
}

// A club's info file, or a plain catalog (which can be joined the same way, 10.1.3), as one shape.
export function clubFrom({ type, address, club, catalog, link }) {
  if (type === 'catalog') return { address, catalog: address, name: catalog.name || new URL(address).hostname, about: catalog.description || '', total: catalog.total ?? (catalog.items || []).length, adding: 'owner', via: link };
  const at = (v) => { try { return new URL(v, address).href; } catch { return null; } };
  const join = club.join || {};
  return { address, catalog: at(club.catalog || club.known), name: String(club.name || 'A club').slice(0, 100), about: String(club.description || ''), total: club.total, adding: club.adding || 'owner', submit: club.submit ? at(club.submit) : null, code: /^\d{6,10}$/.test(join.code || '') ? join.code : null, link: join.link ? at(join.link) : null, image: join.image ? at(join.image) : null };
}

// Clubs that came with the app joined as plain lists. Ask the service about its own main club once, so
// it has a code, an invite and "Add to a club" like any other.
let learnt = null;
export const learnMainClub = () => (learnt ||= (async () => {
  if (!clubService() || !Object.keys(savedCatalogs()).some((a) => a.startsWith(clubService()) && !clubOf(a))) return;
  const address = new URL('.well-known/openserial-directory.json', clubService()).href;
  const r = await ask(address);
  if (r.error) return void (learnt = null);
  const club = clubFrom({ type: 'club', address, club: r });
  // Its files live in the club's own folder, not at the well-known address.
  if (club.catalog && isMember(club.catalog) && !clubOf(club.catalog)) keep({ ...club, address: new URL('./', club.catalog).href });
})());

const keep = (club, key) => {
  const { address, code, link, image, adding, submit, about } = club;
  mine()[club.catalog] = { address, code, link, image, adding, submit, about, ...(key ? { key } : (clubOf(club.catalog) || {}).key ? { key: clubOf(club.catalog).key } : {}) };
  saveLocalState();
};

// Resolves to null, or to what went wrong in plain words.
export async function joinClub(club, { key } = {}) {
  if (!club.catalog) return 'That club has no list of stories.';
  const r = await addCatalog(club.via || club.catalog);
  if (r.error && !(key && r.error === 'catalog-older')) return r.error === 'fetch-failed' ? TROUBLE : 'That club’s list couldn’t be read.';
  if (state.local.left) state.local.left = state.local.left.filter((a) => a !== club.catalog);
  keep(club, key);
  return null;
}

export function leaveClub(catalog) {
  delete savedCatalogs()[catalog];
  delete mine()[catalog];
  state.local.left = [...new Set([...(state.local.left || []), catalog])];
  saveLocalState();
}

// One request to a club service. Resolves to its answer, or { error, message }.
async function ask(address, { method = 'GET', body, key } = {}) {
  try {
    const res = await fetch(toNetwork(address), { method, credentials: 'omit', cache: 'no-store', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json();
    return res.ok ? data : { error: data.error || 'trouble', message: data.message || TROUBLE };
  } catch {
    return { error: 'network', message: TROUBLE };
  }
}

export async function startClub({ name, about, adding }) {
  const r = await ask(new URL('clubs', clubService()).href, { method: 'POST', body: { name, about, adding } });
  if (r.error) return r;
  const club = clubFrom({ type: 'club', address: r.address, club: r.club });
  const problem = await joinClub(club, { key: r.owner_key });
  // Even if its (still empty) list couldn't be fetched just now, the owner's key must never be lost.
  if (problem) keep(club, r.owner_key);
  if (problem) savedCatalogs()[club.catalog] = { link: club.catalog, name: club.name, total: 0, updated: r.club.updated };
  saveLocalState();
  return { club };
}

// Fetch the club's list again after changing it, so the change is there straight away. The network in
// between may hold the old one for half a minute, so ask for this version by name.
async function freshen(catalog) {
  await addCatalog(catalog, { fresh: true });
}

const WAITING = {
  new: 'Sent. The person who runs the club looks at new stories first.',
  'same-title': 'There’s already a story with this title and author, so the person who runs the club will look at both.',
  'new-seal': 'This story’s seal has changed since it was added, so the person who runs the club will check that it’s still the same author.',
  'other-seal': 'This story had another seal before, so the person who runs the club will check that it’s still the same author.',
  'same-text': 'This starts exactly like another story in the club, so the person who runs it will look at both.',
};
// Resolves to { ok, words }.
export async function addToClub(catalog, novel) {
  const c = clubOf(catalog);
  const name = (savedCatalogs()[catalog] || {}).name || 'the club';
  const r = await ask(c.submit, { method: 'POST', body: { novel }, key: c.key });
  if (r.error) return { ok: false, words: r.message };
  if (r.state === 'removed') return { ok: false, words: 'The person who runs the club has taken this story off the list.' };
  if (r.state === 'waiting') return { ok: true, words: WAITING[r.why] || WAITING.new };
  await freshen(catalog);
  return { ok: true, words: r.already ? `It’s already in ${name}.` : `Added to ${name}.` };
}

const own = (catalog, path, options) => { const c = clubOf(catalog); return ask(new URL(path, c.address).href, { ...options, key: c.key }); };
export const clubWaiting = (catalog) => own(catalog, 'manage');
export async function decideInClub(catalog, novel, yes, { everywhere = false } = {}) {
  const r = await own(catalog, 'decide', { method: 'POST', body: { novel, keep: yes, ...(everywhere ? { everywhere } : {}) } });
  if (!r.error) await freshen(catalog);
  return r;
}
export async function changeClub(catalog, change) {
  const r = await own(catalog, './', { method: 'PATCH', body: change });
  if (r.error) return r;
  keep(clubFrom({ type: 'club', address: clubOf(catalog).address, club: r }));
  await freshen(catalog);
  return r;
}
export async function closeClub(catalog) {
  const r = await own(catalog, './', { method: 'DELETE' });
  if (!r.error) leaveClub(catalog);
  return r;
}

// ---------- something is wrong with a story ----------

// Tells the club service (every club there that lists the story, Discover, and whoever runs it), and any
// clubs of the reader's that live on another service. Resolves to { clubs, discover, operator, contact,
// again, failed } with who got it; failed: somebody could not be told just now.
export async function sendReport(novel, { reason, note, original, contact } = {}, { listedIn = [] } = {}) {
  const body = { novel, reason, ...(note ? { note } : {}), ...(original ? { original } : {}), ...(contact ? { contact } : {}) };
  const out = { clubs: 0, discover: false, operator: false, contact: null, again: false, failed: false };
  const service = clubService();
  const post = (address) => ask(address, { method: 'POST', body });
  if (service) {
    const r = await post(new URL('report', service).href);
    if (r.error) out.failed = r.message;
    else Object.assign(out, { clubs: r.clubs || 0, discover: Boolean(r.discover), operator: Boolean(r.operator), again: Boolean(r.again), contact: r.contact || null });
  }
  for (const catalog of listedIn) {
    const c = clubOf(catalog);
    if (!c || !c.submit || (service && c.address.startsWith(service))) continue;
    const { contact: _, ...rest } = body; // another service's clubs are run by strangers: no address for them
    const r = await ask(c.report || new URL('report', c.address).href, { method: 'POST', body: rest });
    if (r.error) out.failed = out.failed || r.message;
    else out.clubs++;
  }
  return out;
}

// The lists this copy of the app came with. They're for everyone, not clubs somebody joined.
export const isBuiltIn = (catalog) => ((state.config && state.config.catalogs) || []).some((a) => String(a).split('#')[0] === catalog);

// Clubs a story can be added to from here: ones that take stories from anyone, or the reader's own.
export const openClubs = () => Object.entries(mine()).filter(([catalog, c]) => isMember(catalog) && c.submit && (c.adding !== 'owner' || c.key)).map(([catalog]) => catalog);
