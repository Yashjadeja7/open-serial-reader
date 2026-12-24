// New-chapter alerts and the number on the app icon (alerts-sw.js does the checking in the background).
//   - Notifications are only asked for when the reader presses "Turn on alerts" in Settings.
//   - Background checks use Periodic Background Sync where the browser has it (Chrome and Edge, for
//     installed apps). Elsewhere the app can only look while it's open, and says so.
//   - The number of new chapters goes on the app icon (Badging API) where the browser allows it.

import { state, updateSettings, metaEntries, seenOf } from './app.js';
import { followedNovels } from './library.js';
import { toNetwork } from './net.js';
import { watchList } from './alert-list.js';

export const SYNC_TAG = 'osr-new-chapters';
const CACHE = 'osr-alerts';
const WATCH = 'watch.json';
const TWELVE_HOURS = 12 * 3600e3;

export const notificationsAvailable = () => typeof Notification !== 'undefined' && typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
export const badgeAvailable = () => typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function';
export const permission = () => (typeof Notification !== 'undefined' ? Notification.permission : 'denied');

async function readWatch() {
  if (typeof caches === 'undefined') return null;
  try {
    const res = await caches.match(new URL(WATCH, location.href).href, { cacheName: CACHE });
    return res ? await res.json() : null;
  } catch {
    return null;
  }
}

// Called whenever the Library changes what it knows (after checks, when the reader looks).
export async function saveWatchList() {
  if (typeof caches === 'undefined' || !state.settings.alerts) return;
  try {
    const list = watchList({ follows: followedNovels(state.lib), seenOf, entriesOf: metaEntries, meta: state.local.meta, fetchAddress: toNetwork, previous: await readWatch(), settings: state.settings });
    const cache = await caches.open(CACHE);
    await cache.put(new URL(WATCH, location.href).href, new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    // Storage full or blocked: alerts just won't come.
  }
}

// The number on the app icon: new chapters across the Library (0 clears it).
export function showBadge(count) {
  if (!badgeAvailable()) return;
  try {
    if (count > 0 && state.settings.alertsBadge !== false) navigator.setAppBadge(count).catch(() => {});
    else navigator.clearAppBadge().catch(() => {});
  } catch {
    // Not allowed here (not installed, say): no number.
  }
}

async function registration() {
  if (!('serviceWorker' in navigator)) return null;
  return Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 3000))]);
}

// 'background' (the browser will check now and then), 'open-only' (only while the app is open), or 'no'.
export async function backgroundChecks() {
  const reg = await registration();
  if (!reg || !('periodicSync' in reg)) return 'open-only';
  try {
    const tags = await reg.periodicSync.getTags();
    return tags.includes(SYNC_TAG) ? 'background' : 'open-only';
  } catch {
    return 'open-only';
  }
}

// From a tap on "Turn on alerts" only: asks for permission, then for background checks.
export async function turnOn() {
  if (!notificationsAvailable()) return { error: 'unsupported' };
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return { error: answer === 'denied' ? 'blocked' : 'not-now' };
  updateSettings({ alerts: true });
  const reg = await registration();
  let background = false;
  if (reg && 'periodicSync' in reg) {
    try {
      const status = navigator.permissions ? await navigator.permissions.query({ name: 'periodic-background-sync' }) : { state: 'granted' };
      if (status.state === 'granted') {
        await reg.periodicSync.register(SYNC_TAG, { minInterval: TWELVE_HOURS });
        background = true;
      }
    } catch {
      // The browser said no (not installed, or not used enough yet).
    }
  }
  await saveWatchList();
  return { ok: true, background };
}

export async function turnOff() {
  updateSettings({ alerts: false });
  const reg = await registration();
  if (reg && 'periodicSync' in reg) await reg.periodicSync.unregister(SYNC_TAG).catch(() => {});
  if (typeof caches !== 'undefined') await caches.delete(CACHE).catch(() => {});
}

// While the app is open in a background tab or window: after a check, announce entries the watch list
// has never seen (the page does what the worker would). Visible screens show new chapters themselves.
export async function announceNew() {
  if (!state.settings.alerts || permission() !== 'granted' || document.visibilityState !== 'hidden') return;
  const list = await readWatch();
  const reg = await registration();
  if (!list || !reg) return;
  for (const w of list.novels || []) {
    const m = state.local.meta[w.novel];
    if (!m) continue;
    const known = new Set(w.known || []);
    const fresh = metaEntries(w.novel).filter((e) => !known.has(e.id) && e.type !== 'notice' && !e.draft);
    if (!fresh.length) continue;
    const name = fresh[0].title || '';
    const body = fresh.length === 1 ? `New ${w.one}: ${name}` : `${fresh.length} new ${w.many}, starting with “${name}”`;
    const route = fresh.length === 1 ? `#/read?a=${encodeURIComponent(w.novel)}&e=${encodeURIComponent(fresh[0].id)}` : `#/novel?a=${encodeURIComponent(w.novel)}`;
    const icon = new URL('icons/icon-192.png', location.href).href;
    await reg.showNotification(m.title || w.title || 'A novel you follow', { body, tag: `osr:${w.novel}`, icon, badge: icon, data: { url: new URL(route, location.href).href } }).catch(() => {});
  }
}
