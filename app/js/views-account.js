// A reader account on screen (readers §6–7): the "Sync your Library" card in Settings, the screen
// readers come back to after signing in, and the sync itself, which runs when the app opens, soon after
// a chapter is finished, and at most once a minute while reading (7.1). account.js does the careful parts.

import { h, clear, toast } from './dom.js';
import { state, now, updateLibrary, onLibraryChange, currentRoute } from './app.js';
import { mergeLibraries } from './lib/library-merge.js';
import { toNetwork } from './net.js';
import { ownClient } from './views-connect.js';
import * as A from './account.js';

const KEY = 'osr.account';
const storageOf = (kind) => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};
const device = () => storageOf('localStorage');
// The service's site as the reader would type it (with the port, for one on this computer).
const siteOf = (address) => {
  try {
    return new URL(address).host;
  } catch {
    return String(address || '');
  }
};
const tab = () => storageOf('sessionStorage');

// ---------- the saved sign-in (this device only) ----------

export function loadSession() {
  try {
    const s = JSON.parse(device().getItem(KEY));
    return s && s.provider && typeof s.provider.library === 'string' && typeof s.clientId === 'string' ? s : null;
  } catch {
    return null;
  }
}
const listeners = new Set();
function saveSession(s) {
  try {
    if (s) device().setItem(KEY, JSON.stringify(s));
    else device().removeItem(KEY);
  } catch {
    /* storage full or blocked: this visit still works */
  }
  for (const fn of listeners) fn(s);
}
const patchSession = (change) => {
  const s = loadSession();
  if (s) saveSession({ ...s, ...change });
  return s ? { ...s, ...change } : null;
};
export const signedIn = () => {
  const s = loadSession();
  return s && s.accessToken !== null ? s : null;
};
export const canReview = () => {
  const s = signedIn();
  return s && s.provider.reviews && A.hasScope(s, 'openserial:reviews') ? s : null;
};

// One tab at a time refreshes and syncs (readers 6.7): the others wait, then read what it saved.
const withLock = (fn) => (navigator.locks && navigator.locks.request ? navigator.locks.request('osr-account', fn) : fn());

// A session whose access is good for at least another minute, or null (the problem is saved).
async function freshSession() {
  const s = loadSession();
  if (!s || s.accessToken === null) return null;
  if (!A.needsRefresh(s)) return s;
  const r = await A.refreshTokens(s, { toNetwork });
  if (r.error) {
    patchSession(r.error === 'signed-out' ? { problem: 'signed-out', accessToken: null, refreshToken: null } : { problem: r.error });
    return null;
  }
  saveSession(r.session); // saved before it is used (6.7)
  return r.session;
}

// For requests with the token (reviews): refreshes first if needed. Returns the session or null.
export const sessionForRequest = () => withLock(freshSession);
export const forceRefresh = () => {
  patchSession({ accessExpires: 0 });
  return sessionForRequest();
};

// ---------- the sync ----------

function libraryCall(session) {
  return async (method, headers, body) => {
    let res;
    try {
      res = await fetch(toNetwork(session.provider.library), {
        method,
        headers: { Accept: 'application/json', ...headers, Authorization: `Bearer ${session.accessToken}` },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
      });
    } catch {
      return { error: 'network' };
    }
    if (res.status === 401) return { error: 'signin' };
    if (res.status === 429 || res.status >= 500) return { error: 'network' };
    let data = null;
    if (res.status === 200) data = await res.json().catch(() => null);
    return { status: res.status, etag: res.headers.get('ETag'), data };
  };
}

let running = null;
let lastRun = 0;
let timer = null;

async function runSync() {
  let s = await freshSession();
  if (!s) return { error: (loadSession() || {}).problem || 'signed-out' };
  const before = state.lib;
  const privateOk = A.hasScope(s, A.PRIVATE_SCOPE);
  let result = await A.syncLibrary(before, s, libraryCall(s), { privateOk, now: now() });
  if (result.error === 'signin') {
    // The access ran out early: refresh once and try again.
    patchSession({ accessExpires: 0 });
    s = await freshSession();
    if (!s) return { error: (loadSession() || {}).problem || 'signed-out' };
    result = await A.syncLibrary(before, s, libraryCall(s), { privateOk, now: now() });
  }
  if (result.error) {
    patchSession({ problem: result.error === 'signin' ? 'not-allowed' : result.error });
    return result;
  }
  // The reader may have changed something while the sync was out: keep both.
  let lib = result.library;
  const changedMeanwhile = state.lib !== before;
  if (changedMeanwhile) {
    const { exported, app, ...merged } = mergeLibraries(state.lib, lib, { now: now() });
    lib = { ...merged, authors: merged.authors || [] };
  }
  if (result.changedHere || changedMeanwhile) {
    const links = new Map(state.lib.follows.map((f) => [f.novel, f.private]));
    updateLibrary(() => lib, { quiet: true });
    // Novels with a new unlock link (or new here) load again, so their chapters open straight away.
    for (const f of lib.follows) if (links.get(f.novel) !== f.private) state.novels.delete(f.novel);
  }
  patchSession({ etag: result.etag, print: result.print, fresh: false, synced: now(), problem: null });
  if (changedMeanwhile) schedule();
  if (result.changedHere) window.dispatchEvent(new CustomEvent('osr-synced'));
  return { ok: true, changed: result.changedHere, uploaded: result.uploaded };
}

export function syncNow() {
  clearTimeout(timer);
  timer = null;
  if (!running) {
    running = Promise.resolve(withLock(runSync))
      .catch(() => ({ error: 'other' }))
      .finally(() => {
        running = null;
        lastRun = Date.now();
      });
  }
  return running;
}

// After a change: at most once a minute, or soon after a chapter is finished (7.1).
function schedule(reason) {
  if (!signedIn()) return;
  const soon = reason === 'finished';
  if (timer && !soon) return;
  clearTimeout(timer);
  const wait = soon ? 3000 : Math.max(5000, lastRun + 60000 - Date.now());
  timer = setTimeout(() => {
    timer = null;
    syncNow();
  }, wait);
}

// Called once at start (main.js).
export function startAccount() {
  onLibraryChange(schedule);
  // (Back from signing in, the sign-in screen syncs with the new sign-in instead.)
  if (signedIn() && currentRoute().route !== 'signed-in') syncNow();
  // Back to the app after a while away counts as opening it again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && signedIn() && Date.now() - lastRun > 5 * 60000) syncNow();
  });
  window.addEventListener('online', () => signedIn() && syncNow());
}

// ---------- signing in and out ----------

async function signIn(address, wantPrivate, status) {
  clear(status, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Looking for your account service…');
  const client = await ownClient();
  if (client.error) return clear(status, h('span', { class: 'problem' }, A.accountProblem('no-client')));
  const found = await A.discover(address, { toNetwork });
  if (found.error) return clear(status, h('span', { class: 'problem' }, A.accountProblem(found.error)));
  const { url } = await A.beginSignIn(found.provider, client, { wantPrivate, back: '#/settings', storage: tab() });
  location.assign(toNetwork(url));
}

async function signOut() {
  const s = loadSession();
  saveSession(null);
  toast('Signed out. Your Library is still on this device.');
  if (s) await A.signOut(s, { toNetwork }); // ends this app's sign-in at the provider
}

// The screen readers come back to from the provider (#/signed-in?s=<state>).
export async function renderSignedIn(root, params) {
  const p = A.pendingSignIn(tab(), params.s);
  const done = (words, { retry = false } = {}) =>
    clear(
      root,
      h(
        'section',
        { class: 'card connect-card', role: 'alert' },
        h('h1', {}, retry ? 'Not signed in yet' : "You weren't signed in"),
        h('p', {}, words),
        h('div', { class: 'button-row' }, retry ? h('button', { type: 'button', class: 'primary', onclick: () => renderSignedIn(root, params) }, 'Try again') : null, h('a', { class: 'button', href: '#/settings' }, 'Back to Settings')),
      ),
    );
  if (!p || (!p.code && !p.error)) return done('That sign-in had already finished, or took too long. You can sign in again in Settings.');
  clear(root, h('section', { class: 'card connect-card', 'aria-live': 'polite' }, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Signing you in…')));
  const r = await A.finishSignIn(p, { toNetwork });
  if (r.error === 'network') return done(A.accountProblem('network'), { retry: true });
  A.dropSignIn(tab(), p.state);
  if (r.error) return done(A.accountProblem(r.error));
  const old = loadSession();
  const sameAccount = old && old.provider.issuer === r.session.provider.issuer && old.user && old.user.sub === r.session.user.sub;
  saveSession({ ...r.session, ...(sameAccount ? { synced: old.synced } : {}) });
  if (old && old.refreshToken) A.signOut(old, { toNetwork }); // the earlier sign-in isn't needed now
  clear(root, h('section', { class: 'card connect-card', 'aria-live': 'polite' }, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Syncing your Library…')));
  const synced = await syncNow();
  toast(synced.ok ? `Signed in${r.session.user.name ? ` as ${r.session.user.name}` : ''}. Your Library is synced.` : `Signed in. ${A.accountProblem(synced.error)}`);
  location.replace(p.back && p.back.startsWith('#/') ? p.back : '#/settings');
}

// ---------- the Settings card ----------

function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 60)) return 'just now';
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const PRIVATE_WORDS = 'Links to chapters you unlocked work like keys: anyone who has them can read what you bought. Only include them if you trust this service.';

export function accountSection() {
  const box = h('section', { class: 'card form account' });
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });

  const signedOut = (s) => {
    const field = h('input', { type: 'text', name: 'provider', inputmode: 'url', autocomplete: 'url', spellcheck: 'false', autocapitalize: 'off', placeholder: 'accounts.example.org', value: s ? siteOf(s.provider.issuer) : '' });
    const keepLinks = h('input', { type: 'checkbox', name: 'private', checked: Boolean(s && s.wantPrivate) });
    const suggested = ((state.config && state.config.providers) || []).filter((p) => typeof p === 'string');
    return [
      h('h2', {}, 'Sync your Library'),
      s && s.problem ? h('p', { class: 'problem' }, A.accountProblem(s.problem)) : h('p', {}, 'Keep your Library, places and marks the same on all your devices and apps, with a free reader account. You pick who looks after it, like choosing an email service.'),
      suggested.length ? h('p', { class: 'chip-row' }, 'Try: ', suggested.map((p) => h('button', { type: 'button', class: 'chip', onclick: () => ((field.value = siteOf(p)), field.focus()) }, siteOf(p)))) : null,
      h('label', {}, 'Your account service ', field),
      h('label', { class: 'check' }, keepLinks, 'Also sync links to chapters you unlocked'),
      h('p', { class: 'muted small' }, PRIVATE_WORDS, ' Without this, they stay on this device and in your saved Library file.'),
      h('button', { type: 'button', class: 'primary', onclick: () => signIn(field.value, keepLinks.checked, status) }, s ? 'Sign in again' : 'Sign in'),
      s ? [' ', h('button', { type: 'button', onclick: () => signOut() }, 'Forget this account')] : null,
      status,
      h('p', { class: 'muted small' }, 'Your account service sees the novels you follow and how far you’ve read, nothing else. Buying and comments still happen on each author’s own site.'),
    ];
  };

  const signedInCard = (s) => {
    const privateOk = A.hasScope(s, A.PRIVATE_SCOPE);
    const where = s.provider.name || siteOf(s.provider.issuer);
    const again = (wantPrivate) => signIn(s.provider.issuer, wantPrivate, status);
    return [
      h('h2', {}, 'Sync your Library'),
      h('p', {}, h('span', { class: 'signed' }, '✓ '), s.user && s.user.name ? ['Signed in as ', h('strong', {}, s.user.name), ` at ${where}.`] : `Signed in at ${where}.`),
      s.problem ? h('p', { class: 'problem' }, A.accountProblem(s.problem)) : h('p', { class: 'muted' }, s.synced ? `Synced ${ago(s.synced)}.` : 'Not synced yet.'),
      h('p', { class: 'small' }, privateOk ? 'Links to chapters you unlocked sync too.' : 'Links to chapters you unlocked stay on this device.'),
      h(
        'div',
        { class: 'button-row' },
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            onclick: async (ev) => {
              ev.currentTarget.disabled = true;
              clear(status, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Syncing…');
              const r = await syncNow();
              clear(status, r.ok ? (r.changed ? 'Synced. New things arrived from your other devices.' : 'Synced. Everything was already up to date.') : h('span', { class: 'problem' }, A.accountProblem(r.error)));
              draw();
            },
          },
          'Sync now',
        ),
        h('button', { type: 'button', onclick: () => confirm('Sign out? Your Library stays on this device.') && signOut() }, 'Sign out'),
      ),
      status,
      h(
        'details',
        { class: 'account-more' },
        h('summary', {}, 'Change what syncs'),
        privateOk
          ? [h('p', { class: 'small' }, 'Stop sharing unlock links with this service? Sign in again without them. The links it already has stay there until you remove them on its site.'), h('button', { type: 'button', onclick: () => again(false) }, 'Sign in again without unlock links')]
          : [h('p', { class: 'small' }, PRIVATE_WORDS), h('button', { type: 'button', onclick: () => again(true) }, 'Sign in again with unlock links')],
      ),
    ];
  };

  const draw = () => {
    const s = loadSession();
    clear(box, ...(s && s.accessToken !== null ? signedInCard(s) : signedOut(s)));
  };
  draw();
  const redraw = () => (box.isConnected ? draw() : listeners.delete(redraw));
  listeners.add(redraw);
  return box;
}
