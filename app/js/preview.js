// "Preview in Serial Reader": a writing desk (the Open Serial author app) opens this app at #/preview
// in a new window and hands it a novel's download copy, so the author sees it as readers will before
// uploading anything. Step by step (the writing desk does the other side):
//   1. the desk opens       <this app>#/preview   (window.open)
//   2. this app sends       { type: 'open-serial/preview-ready', version: 1 } to the window that opened it,
//                           every half second for up to 15 seconds
//   3. the desk answers     { type: 'open-serial/preview-bundle', version: 1, name: '<slug>.zip', bytes: ArrayBuffer }
//   4. this app answers     { type: 'open-serial/preview-opened', version: 1 }
//                        or { type: 'open-serial/preview-failed', version: 1, reason: '<plain words>' }
// Only the window that opened this one counts. Previews from the writing desk this copy of the app is
// set up with (config.json authorApp, authorApps) open straight away; from anywhere else the reader is
// asked first. It's the author's own work in progress, so nothing in it is judged (drafts, a seal that
// isn't there yet); it's marked "Preview" and never touches what this device knows about the novel.
// Pure functions; the screen is views-preview.js.

import { isAllowedAddress } from './net.js';

export const PREVIEW_VERSION = 1;
export const PREVIEW = {
  ready: 'open-serial/preview-ready',
  bundle: 'open-serial/preview-bundle',
  opened: 'open-serial/preview-opened',
  failed: 'open-serial/preview-failed',
};
export const ASK_EVERY_MS = 500;
export const WAIT_MS = 15000;
export const MAX_PREVIEW_BYTES = 50 * 1024 * 1024;

// The origin of an https address (or http on this computer, for testing), else null.
export function originOf(address) {
  return typeof address === 'string' && isAllowedAddress(address) ? new URL(address).origin : null;
}

// The writing desk this copy of the app points to ("Write your own story"), or null.
export function writingDesk(config = {}) {
  return originOf(config.authorApp) ? new URL(config.authorApp).href : null;
}

// Writing desks whose previews open without asking.
export function trustedDesks(config = {}) {
  const listed = [config.authorApp, ...(Array.isArray(config.authorApps) ? config.authorApps : [])];
  return new Set(listed.map(originOf).filter(Boolean));
}

export const readyMessage = () => ({ type: PREVIEW.ready, version: PREVIEW_VERSION });
export const openedMessage = () => ({ type: PREVIEW.opened, version: PREVIEW_VERSION });
export const failedMessage = (reason) => ({ type: PREVIEW.failed, version: PREVIEW_VERSION, reason: String(reason || 'Something went wrong.').slice(0, 300) });

const isArrayBuffer = (b) => Object.prototype.toString.call(b) === '[object ArrayBuffer]';
const safeName = (name) => (typeof name === 'string' && /^[A-Za-z0-9._-]{1,100}\.zip$/.test(name) ? name : 'preview.zip');
const IGNORE = Object.freeze({ action: 'ignore' });

// What to do with one "message" event:
//   { action: 'ignore' }                               not for this screen (another window, another kind of message)
//   { action: 'refuse', origin, reason }               a preview that can't be used: answer preview-failed
//   { action: 'open', origin, trusted, name, bytes }   open it (ask first unless trusted)
export function judgePreviewMessage(event, { opener, trusted = [], maxBytes = MAX_PREVIEW_BYTES } = {}) {
  if (!event || !opener || event.source !== opener) return IGNORE;
  const data = event.data;
  if (!data || typeof data !== 'object' || data.type !== PREVIEW.bundle) return IGNORE;
  // A page with no web address of its own (a file on disk, a sandbox) can't be answered or named.
  if (typeof event.origin !== 'string' || !/^https?:\/\/[^/]+$/.test(event.origin)) return IGNORE;
  const origin = event.origin;
  const refuse = (reason) => ({ action: 'refuse', origin, reason });
  if (!originOf(origin)) return refuse('The writing desk must be on a secure (https) web address.');
  if (data.version !== PREVIEW_VERSION) return refuse("This version of Serial Reader can't open previews from this writing desk. Reload Serial Reader, then try again.");
  if (!isArrayBuffer(data.bytes) || !data.bytes.byteLength) return refuse('The novel file was missing or empty.');
  if (data.bytes.byteLength > maxBytes) return refuse(`The novel file is too big (over ${Math.round(maxBytes / (1024 * 1024))} MB).`);
  return { action: 'open', origin, trusted: new Set(trusted).has(origin), name: safeName(data.name), bytes: data.bytes };
}
