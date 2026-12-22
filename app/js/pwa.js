// Installing the app and keeping it up to date (sw.js does the offline work).
//   - registers the service worker (only in browsers that have them, on https or this computer)
//   - "A new version is ready: Reload" when an update has been downloaded
//   - "Install app" when the browser offers it (beforeinstallprompt)
//   - links shared into the app from other apps (the manifest's share_target)

import { icon } from './icons.js';
import { h, toast } from './dom.js';

let installEvent = null;
const listeners = new Set();
const changed = () => listeners.forEach((fn) => fn());

// fn() is called whenever installing becomes possible or stops being possible. Returns an "unsubscribe".
export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export const canInstall = () => Boolean(installEvent);
export const isInstalled = () => (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
// iPhones and iPads install from Safari's Share menu instead of a prompt.
export const installsFromShareMenu = (ua = navigator.userAgent) => /iPhone|iPad|iPod/.test(ua) && !isInstalled();

export async function install() {
  if (!installEvent) return false;
  const e = installEvent;
  installEvent = null;
  e.prompt();
  const choice = await e.userChoice.catch(() => ({ outcome: 'dismissed' }));
  changed();
  return choice.outcome === 'accepted';
}

export function startPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // the app shows its own "Install app" button instead of the browser's banner
    installEvent = e;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    changed();
    toast('Installed. Open Serial Reader from your home screen or apps.');
  });

  if (!('serviceWorker' in navigator) || !window.isSecureContext || location.protocol === 'file:') return;
  navigator.serviceWorker
    .register('sw.js', { scope: './', updateViaCache: 'none' })
    .then((reg) => {
      const offer = (worker) => worker && navigator.serviceWorker.controller && updatePrompt(worker);
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker.addEventListener('statechange', () => worker.state === 'installed' && offer(worker));
      });
      // Look for a new version when the reader comes back to the app after a while.
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => {}));
    })
    .catch(() => {
      /* no offline support in this browser: the app still works online */
    });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !updateAccepted) return;
    reloading = true;
    location.reload();
  });
}

let updateAccepted = false;
function updatePrompt(worker) {
  if (document.querySelector('.update-bar')) return;
  const bar = h(
    'div',
    { class: 'update-bar', role: 'status' },
    h('span', {}, 'A new version of Serial Reader is ready.'),
    h(
      'button',
      {
        type: 'button',
        class: 'primary',
        onclick: () => {
          updateAccepted = true;
          worker.postMessage({ type: 'skip-waiting' });
        },
      },
      'Reload',
    ),
    h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Later', title: 'Later', onclick: () => bar.remove() }, icon('x')),
  );
  document.body.appendChild(bar);
}

// A link shared into the app from another app arrives as ?link=…&text=…&title=… (manifest share_target).
// Returns the first web link found, or null.
export function sharedLink(search) {
  const p = new URLSearchParams(search || '');
  for (const value of [p.get('link'), p.get('text'), p.get('title')]) {
    const m = value && /\b(?:https?:\/\/|web\+openserial:)[^\s<>"]+/i.exec(value);
    if (m) return m[0].replace(/[).,;!?'"]+$/, '');
  }
  return null;
}
