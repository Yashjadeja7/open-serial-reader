// Buying, restoring, gifts and signing in, through the author's own site (connect.js does the careful
// parts). This file adds the buttons, the "Finishing up…" screen readers come back to, and the gift card.

import { icon } from './icons.js';
import { h, clear, toast, domainOf, externalLink } from './dom.js';
import { state, now, link, updateLibrary, saveLocalState } from './app.js';
import * as L from './library.js';
import { toNetwork } from './net.js';
import { openSheet } from './sheet.js';
import { describeOption, guessCurrency } from './money.js';
import { noteSignIn } from './account.js';
import { leave, comeHome } from './away.js';
import { CLIENT_FILE, appBase, checkClientInfo, connectAddresses, novelSelf, beginConnect, readReturn, noteReturn, pendingFor, dropPending, swapCode, saveToken, tripProblem, managePage } from './connect.js';

export { managePage };

const tab = () => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
const device = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

// This copy's client info (openserial-client.json next to index.html), checked once per visit.
let clientCheck = null;
export function ownClient() {
  if (!clientCheck) {
    const base = appBase(location.href);
    clientCheck = fetch(new URL(CLIENT_FILE, base).href, { cache: 'no-cache', credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((data) => checkClientInfo(data, base));
  }
  return clientCheck;
}

// Can this novel be bought, restored or given from here? (Its site lists a connect page.)
export const canConnect = (address, d) => Boolean(connectAddresses(d, address));

// what: { action, entry?, offer?, gift?, back? }. address: the novel's address in the Library.
export async function startTrip(address, d, what) {
  const connect = connectAddresses(d, address);
  if (!connect) return toast("This novel's site doesn't take purchases through apps.");
  const client = await ownClient();
  const back = what.back || location.hash;
  const trip = { ...what, novel: novelSelf(d, address), follow: address, title: d.title || '', back };
  if (client.error) {
    // This copy of the app can't be sent back to (for example a test copy at another address). The
    // author's site then finishes on its own page and shows the personal link to paste here (7.5).
    if (what.action === 'signin') return toast("Signing in doesn't work from this copy of the app.");
    const { url } = await beginConnect(trip, connect, null);
    window.open(toNetwork(url), '_blank', 'noopener');
    openSheet(
      "Finish on the author's site",
      h('p', {}, `We opened ${domainOf(connect.page)} in a new tab.`),
      h('p', {}, what.action === 'gift' ? 'When you have paid, it shows the gift link to send to your friend.' : "When you're done, it shows your personal link. Copy it, then paste it here under Open a link."),
      h('p', {}, h('a', { class: 'button', href: link('open') }, 'Open a link')),
    );
    return;
  }
  const { url, state: word } = await beginConnect(trip, connect, client, { storage: tab() });
  leave(toNetwork(url), word);
}

// Called once at start, before the address bar is tidied: a return from the author's site?
// Remembers the code with the trip and gives the screen to show, or null.
export function takeReturn(search) {
  const ret = readReturn(search);
  if (!ret) return null;
  if (noteReturn(tab(), ret)) return link('connected', { s: ret.state });
  // Or back from signing in to a reader account (views-account.js).
  if (noteSignIn(tab(), ret)) return link('signed-in', { s: ret.state });
  return link('connected', { s: 'unknown' });
}

const WORKING = { unlock: 'Unlocking', gift: 'Getting your gift link', restore: 'Getting your chapters back', signin: 'Signing you in' };

export async function renderConnected(root, params) {
  const trip = pendingFor(tab(), params.s);
  if (!trip || (!trip.code && !trip.error)) return problem(root, null, tripProblem('unknown-trip'));
  if (trip.error) {
    dropPending(tab(), trip.state);
    return problem(root, trip, tripProblem(trip.error, trip.action));
  }
  clear(root, h('section', { class: 'card connect-card', 'aria-live': 'polite' }, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), `${WORKING[trip.action] || 'Finishing up'}…`)));
  const follow = L.findFollow(state.lib, trip.follow);
  const result = await swapCode(trip, { privateLink: follow && follow.private, toNetwork });
  if (result.error === 'network') return problem(root, trip, tripProblem('network', trip.action), { retry: true });
  dropPending(tab(), trip.state);
  if (result.error) return problem(root, trip, tripProblem(result.error, trip.action));

  if (result.accessToken) {
    saveToken(device(), trip.token, result);
    return leaveFor(trip, `Signed in at ${domainOf(trip.token)}.`);
  }
  if (result.giftLink) {
    keepGift(trip, result.giftLink);
    return clear(root, h('section', { class: 'card connect-card gift-card' }, h('h1', {}, 'Your gift is ready'), ...giftParts(result.giftLink, trip.title), h('p', {}, h('a', { class: 'button', href: link('novel', { a: trip.follow }), onclick: stepBack(trip, link('novel', { a: trip.follow })) }, trip.title ? `Back to ${trip.title}` : 'Back to the novel'))));
  }
  // A personal link (monetization §6): follow the novel and keep the link only in the Library.
  const t = now();
  updateLibrary((lib) => {
    const out = L.isFollowing(lib, trip.follow) ? lib : L.follow(lib, trip.follow, { title: trip.title, now: t });
    return L.setPrivate(out, trip.follow, result.private, { now: t });
  });
  state.novels.delete(trip.follow);
  const on = trip.entry ? link('read', { a: trip.follow, e: trip.entry }) : link('novel', { a: trip.follow });
  const done = trip.action === 'restore' ? 'Your unlocked chapters are back.' : 'Unlocked. Enjoy reading!';
  if (await askToKeep(root, trip, done, on)) return;
  const otherwise = () => {
    toast(done);
    location.hash = on;
  };
  if (!comeHome(trip.state, on, done, { otherwise })) otherwise();
}

// Signed in, but the account doesn't hold what this reader buys: asked once, when it means something.
async function askToKeep(root, trip, done, on) {
  const account = await import('./views-account.js').catch(() => null);
  if (!account || !account.signedIn() || account.keepsPurchases() || (state.local.told || {}).purchase) return false;
  state.local.told = { ...(state.local.told || {}), purchase: true };
  saveLocalState();
  const status = h('p', { class: 'small', 'aria-live': 'polite' });
  clear(
    root,
    h(
      'section',
      { class: 'card connect-card' },
      h('h1', {}, done),
      h('p', {}, 'Keep this purchase in your account, so it opens on your other devices?'),
      h('p', { class: 'muted small' }, 'It’s kept as a private link. Anyone who gets into your account could read what you bought.'),
      h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'primary', onclick: () => account.keepPurchases(status, on) }, 'Keep it in my account'), h('a', { class: 'button', href: on, onclick: stepBack(trip, on) }, 'Not now')),
      status,
    ),
  );
  return true;
}

// Where the trip began, or else the novel.
const cameFrom = (trip) => (trip.back && trip.back.startsWith('#/') && !trip.back.startsWith('#/connected') ? trip.back : link('novel', { a: trip.follow }));
// For links that end a trip: the author's site doesn't stay behind the Back button (away.js).
const stepBack = (trip, to) => (ev) => comeHome(trip.state, to) && ev.preventDefault();

function leaveFor(trip, words) {
  const otherwise = () => {
    toast(words);
    location.replace(cameFrom(trip));
  };
  if (!comeHome(trip.state, cameFrom(trip), words, { otherwise })) otherwise();
}

function problem(root, trip, words, { retry = false } = {}) {
  const canRestore = trip && (trip.action === 'unlock' || trip.action === 'gift') && !retry;
  clear(
    root,
    h(
      'section',
      { class: 'card connect-card' },
      h('h1', {}, trip && trip.error === 'cancelled' ? 'Nothing changed' : "That didn't finish"),
      h('p', { role: 'alert' }, words),
      h(
        'p',
        { class: 'button-row' },
        retry ? h('button', { type: 'button', class: 'primary', onclick: () => renderConnected(root, { s: trip.state }) }, 'Try again') : null,
        canRestore && trip.error !== 'cancelled' ? h('button', { type: 'button', onclick: () => restoreFrom(trip) }, 'Restore access') : null,
        trip && trip.follow ? h('a', { class: 'button', href: cameFrom(trip), onclick: stepBack(trip, cameFrom(trip)) }, trip.title ? `Back to ${trip.title}` : 'Back to the novel') : h('a', { class: 'button', href: link('library') }, 'Go to your Library'),
      ),
    ),
  );
}

async function restoreFrom(trip) {
  const loaded = state.novels.get(trip.follow);
  const d = loaded && loaded.data ? loaded.data : { title: trip.title, connect: { page: trip.page, token: trip.token }, self: trip.novel };
  startTrip(trip.follow, d, { action: 'restore', back: link('novel', { a: trip.follow }) });
}

// ---------- gifts ----------

function keepGift(trip, giftLink) {
  const gifts = (state.local.gifts || []).filter((g) => g.link !== giftLink);
  gifts.unshift({ novel: trip.follow, title: trip.title, link: giftLink, at: now() });
  state.local.gifts = gifts.slice(0, 50);
  saveLocalState();
}

export const giftsFor = (address) => (state.local.gifts || []).filter((g) => g.novel === address);

function giftParts(giftLink, title) {
  const copy = () =>
    navigator.clipboard
      ? navigator.clipboard.writeText(giftLink).then(() => toast('Gift link copied'), () => prompt('Copy this gift link', giftLink))
      : prompt('Copy this gift link', giftLink);
  const text = title ? `A gift for you: ${title}. Open this link to claim it.` : 'A gift for you. Open this link to claim it.';
  return [
    h('p', {}, 'Send this link to your friend. The first person to open it gets the gift, so send it only to them.'),
    h('input', { type: 'text', readonly: true, value: giftLink, class: 'gift-link', 'aria-label': 'Gift link', onfocus: (ev) => ev.target.select() }),
    h(
      'p',
      { class: 'button-row' },
      h('button', { type: 'button', class: 'primary', onclick: copy }, 'Copy link'),
      navigator.share ? h('button', { type: 'button', onclick: () => navigator.share({ title: title || 'A gift', text, url: giftLink }).catch(() => {}) }, 'Share…') : null,
    ),
    h('p', { class: 'muted small' }, "It's also kept on the novel's page, under Support the author, in case you need it again."),
  ];
}

export function showGift(giftLink, title) {
  openSheet('Your gift link', ...giftParts(giftLink, title));
}

// ---------- buttons for other screens ----------

export function restoreButton(address, d, label = 'Restore access') {
  if (!canConnect(address, d)) return null;
  return h('button', { type: 'button', onclick: () => startTrip(address, d, { action: 'restore' }) }, label);
}

// The gift links this reader bought for a novel, to copy again.
export function giftList(address) {
  const gifts = giftsFor(address);
  if (!gifts.length) return null;
  return h(
    'details',
    { class: 'card gifts' },
    h('summary', {}, gifts.length === 1 ? 'A gift you bought' : `Gifts you bought (${gifts.length})`),
    h('ul', { class: 'plain-list' }, gifts.map((g) => h('li', {}, h('button', { type: 'button', class: 'link-button', onclick: () => showGift(g.link, g.title) }, `Gift link from ${new Date(g.at).toLocaleDateString()}`)))),
  );
}

// "Support the author" on the novel page: memberships, passes, bundles, the whole book and tips the
// novel offers, each with a button, and gifts. Shown only when the novel's site takes app purchases.
const OFFER_BUTTON = { subscription: 'Join', pass: 'Get it', bundle: 'Buy', book: 'Buy', tip: 'Send a tip' };

export function supportSection(address, d, { owned = false } = {}) {
  if (!canConnect(address, d)) return giftList(address);
  const locale = navigator.language;
  const guess = guessCurrency(locale);
  const prefs = { locale, currency: state.settings.currency || guess.currency, region: guess.region };
  const offers = (Array.isArray(d.offers) ? d.offers : []).filter((o) => o && typeof o.id === 'string' && OFFER_BUTTON[o.type] && (o.type !== 'subscription' || ['week', 'month', 'year'].includes(o.period)));
  const locked = (d.entries || []).some((e) => e && e.access === 'locked');
  if (!offers.length && !locked) return giftList(address);
  return h(
    'section',
    { class: 'support' },
    h('h2', {}, 'Support the author'),
    offers.length
      ? h(
          'ul',
          { class: 'unlock-options' },
          offers.slice(0, 12).map((o) => {
            const w = describeOption({ route: o.type, offer: o }, prefs);
            if (!w) return null;
            return h(
              'li',
              { class: 'option' },
              h('span', { class: 'option-title' }, w.title),
              w.price ? h('span', { class: 'price' }, w.price) : null,
              w.detail ? h('span', { class: 'muted small option-detail' }, w.detail) : null,
              h(
                'span',
                { class: 'option-actions' },
                h('button', { type: 'button', class: o.type === 'tip' ? '' : 'primary', onclick: () => startTrip(address, d, { action: 'unlock', offer: o.id }) }, OFFER_BUTTON[o.type]),
                o.giftable ? h('button', { type: 'button', class: 'gift-button', onclick: () => startTrip(address, d, { action: 'gift', offer: o.id }) }, icon('gift'), 'Give as a gift') : null,
              ),
            );
          }),
        )
      : null,
    h('p', { class: 'muted small' }, `You pay on the author's own site (${domainOf(address)}). This app never sees your card.`),
    owned && d.connect && d.connect.manage && managePage(d, address) ? h('p', {}, externalLink(managePage(d, address), 'Manage or cancel what you pay for')) : null,
    h('p', { class: 'small locked-more' }, owned ? 'New phone, or your chapters stopped opening? ' : 'Bought chapters before, on another device? ', restoreButton(address, d)),
    giftList(address),
  );
}
