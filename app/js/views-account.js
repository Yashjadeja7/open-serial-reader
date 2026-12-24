// A reader account on screen (readers §6–7): the Account page, the buttons other screens show, the
// screen readers come back to after signing in, and the sync itself, which runs when the app opens, soon after
// a chapter is finished, and at most once a minute while reading (7.1). account.js does the careful parts.

import { h, clear, toast, externalLink } from './dom.js';
import { state, now, updateLibrary, onLibraryChange, currentRoute } from './app.js';
import { mergeCopies } from './library.js';
import { thisDevice } from './device.js';
import { toNetwork } from './net.js';
import { ownClient } from './views-connect.js';
import * as A from './account.js';
import { leave, comeHome } from './away.js';
import { icon } from './icons.js';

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
    const { exported, app, ...merged } = mergeCopies(state.lib, lib, { now: now() });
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

// The account service this copy of the app is set up with (config.json `accounts`), or null.
export const accountService = () => (state.config && typeof state.config.accounts === 'string' && state.config.accounts) || null;

const HERE = '#/settings?s=account';

// create: the reader has no account yet. back: the screen to return to.
async function signIn(address, status, { create = false, wantPrivate = false, back = HERE } = {}) {
  const say = (code) => clear(status, h('span', { class: 'problem' }, A.accountProblem(code)));
  clear(status, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' One moment…');
  const client = await ownClient();
  if (client.error) return say('no-client');
  const found = await A.discover(address, { toNetwork });
  // The service this app came with isn't something the reader typed wrong.
  if (found.error) return say(address === accountService() ? 'service-away' : found.error);
  const trip = await A.beginSignIn(found.provider, client, { create, wantPrivate, back, storage: tab() });
  window.addEventListener('pageshow', () => clear(status), { once: true }); // Back before signing in: no longer waiting
  leave(toNetwork(trip.url), trip.state);
}

// "Make a free account" and "I have one", for any screen. Null when this copy has no account service.
export function accountButtons({ back } = {}) {
  const service = accountService();
  if (!service || signedIn()) return null;
  const status = h('p', { class: 'small', 'aria-live': 'polite' });
  const go = (create) => () => signIn(service, status, { create, back: back || location.hash || HERE });
  return h('div', { class: 'account-buttons' }, h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'primary', onclick: go(true) }, 'Make a free account'), h('button', { type: 'button', onclick: go(false) }, 'I have one')), status);
}

// Asked once, when something was bought (views-connect.js): should the account keep it too?
export const keepsPurchases = () => A.hasScope(signedIn(), A.PRIVATE_SCOPE);
export const keepPurchases = (status, back) => signIn(loadSession().provider.issuer, status, { wantPrivate: true, back });

async function signOut() {
  const s = loadSession();
  saveSession(null);
  toast(`Signed out. Your Library is still on ${thisDevice()}.`);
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
        h('div', { class: 'button-row' }, retry ? h('button', { type: 'button', class: 'primary', onclick: () => renderSignedIn(root, params) }, 'Try again') : null, h('a', { class: 'button', href: HERE, onclick: (ev) => comeHome(params.s, HERE) && ev.preventDefault() }, 'Back to your account')),
      ),
    );
  if (!p || (!p.code && !p.error)) return done('That sign-in had already finished, or took too long. Please try again from your account page.');
  clear(root, h('section', { class: 'card connect-card', 'aria-live': 'polite' }, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Signing you in…')));
  const r = await A.finishSignIn(p, { toNetwork });
  if (r.error === 'network') return done(A.accountProblem('network'), { retry: true });
  A.dropSignIn(tab(), p.state);
  if (r.error) return done(A.accountProblem(r.error));
  const old = loadSession();
  const sameAccount = old && old.provider.issuer === r.session.provider.issuer && old.user && old.user.sub === r.session.user.sub;
  saveSession({ ...r.session, ...(sameAccount ? { synced: old.synced } : {}) });
  if (old && old.refreshToken) A.signOut(old, { toNetwork }); // the earlier sign-in isn't needed now
  clear(root, h('section', { class: 'card connect-card', 'aria-live': 'polite' }, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Getting your Library…')));
  const synced = await syncNow();
  const words = synced.ok ? `Signed in${r.session.user.name ? ` as ${r.session.user.name}` : ''}. Your reading is saved to your account.` : `Signed in. ${A.accountProblem(synced.error)}`;
  const to = p.back && p.back.startsWith('#/') && !p.back.startsWith('#/signed-in') ? p.back : HERE;
  const otherwise = () => {
    toast(words);
    location.replace(to);
  };
  if (!comeHome(p.state, to, words, { otherwise })) otherwise();
}

// ---------- your account (You, Account) ----------

export function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (!(s >= 60)) return 'just now';
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const WHAT_IT_KEEPS = 'It keeps your Library: the stories you read and follow, your places, highlights, notes and shelves. Other readers can’t see them. Reviews you write are public.';
const PURCHASE_WORDS = 'Chapters you buy open with a private link. Kept in your account, they open on your other devices too. Anyone who gets into your account could read them.';

export function accountSection() {
  const box = h('div', { class: 'account' });
  const status = h('p', { class: 'small', 'aria-live': 'polite' });

  // Another service: its address, typed by someone who already has an account there.
  const elsewhere = (s, open) => {
    const field = h('input', { type: 'text', name: 'provider', inputmode: 'url', autocomplete: 'url', spellcheck: 'false', autocapitalize: 'off', placeholder: 'accounts.example.org', value: s ? siteOf(s.provider.issuer) : '' });
    return h(
      'details',
      { class: 'fold', open: open || null },
      h('summary', {}, accountService() ? 'Use another account service' : 'I have an account at another service'),
      h('form', { class: 'elsewhere', onsubmit: (ev) => (ev.preventDefault(), signIn(field.value, status)) }, h('label', {}, 'Its web address', field), h('button', { type: 'submit' }, 'Sign in')),
    );
  };

  const signedOut = (s) => {
    const service = accountService();
    const ended = s && s.problem ? h('p', { class: 'problem' }, A.accountProblem(s.problem)) : null;
    const mine = s && siteOf(s.provider.issuer);
    const forget = s ? h('button', { type: 'button', onclick: () => signOut() }, 'Forget this account') : null;
    // Signed in before: the same account again, wherever it is.
    if (s) return [h('p', { class: 'saved-where' }, `Saved on ${thisDevice()} only.`), ended || h('p', {}, `You were signed in at ${mine}.`), h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'primary', onclick: () => signIn(s.provider.issuer, status) }, 'Sign in again'), forget), status];
    if (!service)
      return [
        h('p', { class: 'saved-where' }, `Saved on ${thisDevice()} only.`),
        h('p', {}, 'This copy of Serial Reader has no accounts. A backup file keeps everything safe, and moves it to another phone or computer.'),
        h('div', { class: 'button-row' }, h('a', { class: 'button primary', href: '#/settings?s=backup' }, icon('save'), 'Save a backup')),
        elsewhere(null, false),
        status,
      ];
    return [
      h('p', { class: 'saved-where' }, `Saved on ${thisDevice()} only.`),
      h('p', {}, 'With an account, your stories and places are safe if you lose it, and open on your other devices.'),
      accountButtons({ back: HERE }),
      h('p', { class: 'muted small' }, WHAT_IT_KEEPS, ` Accounts are kept by ${siteOf(service)}.`),
      elsewhere(null, false),
      status,
    ];
  };

  const signedInCard = (s) => {
    const privateOk = A.hasScope(s, A.PRIVATE_SCOPE);
    const where = s.provider.name || siteOf(s.provider.issuer);
    const again = (wantPrivate) => signIn(s.provider.issuer, status, { wantPrivate });
    return [
      h('h2', {}, (s.user && s.user.name) || 'Signed in'),
      s.problem ? h('p', { class: 'problem' }, A.accountProblem(s.problem)) : h('p', { class: 'saved-where' }, s.synced ? `Saved to your account ${ago(s.synced)}.` : 'Not saved to your account yet.'),
      h('p', { class: 'muted small' }, WHAT_IT_KEEPS),
      h(
        'div',
        { class: 'button-row' },
        h(
          'button',
          {
            type: 'button',
            class: s.problem ? 'primary' : '',
            onclick: async (ev) => {
              ev.currentTarget.disabled = true;
              clear(status, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Saving…');
              const r = await syncNow();
              clear(status, r.ok ? (r.changed ? 'Saved. New things arrived from your other devices.' : 'Saved. Everything was already up to date.') : h('span', { class: 'problem' }, A.accountProblem(r.error)));
              draw();
            },
          },
          'Save now',
        ),
        h('button', { type: 'button', onclick: () => confirm(`Sign out? Your Library stays on ${thisDevice()}.`) && signOut() }, 'Sign out'),
      ),
      status,
      h(
        'details',
        { class: 'fold' },
        h('summary', {}, 'Chapters you bought'),
        h('p', { class: 'small' }, PURCHASE_WORDS),
        privateOk
          ? [h('p', { class: 'small' }, 'Your account keeps them. If you stop, the links it already has stay there until you remove them on its site.'), h('button', { type: 'button', onclick: () => again(false) }, 'Stop keeping them there')]
          : [h('p', { class: 'small' }, `They’re kept on ${thisDevice()} only.`), h('button', { type: 'button', onclick: () => again(true) }, 'Keep them in my account')],
      ),
      h('p', { class: 'small' }, externalLink(s.provider.issuer, `Your account at ${where}`), ': password, downloads and closing it.'),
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
