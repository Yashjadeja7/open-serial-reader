// Pictures kept on this device: those of novel files and previews from a writing desk, and those of comics
// saved for offline. They're kept as the files they are, and shown whenever the author's site can't provide
// a picture (offline, or a preview that isn't uploaded yet).

import { cachedFile } from './store.js';
import { fromNetwork } from './net.js';

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' };
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024; // of one picture in a novel file

// What kind of picture a file is, from its name; null if it isn't one.
export function pictureType(name) {
  const file = String(name).split(/[?#]/)[0].split('/').pop();
  const type = file.includes('.') && TYPES[file.split('.').pop().toLowerCase()];
  return type || null;
}

// The bytes of a kept picture, or null. Older versions of the app kept them as a data: address.
export function keptBytes(copy) {
  if (!copy || !copy.picture) return null;
  if (copy.bytes) return copy.bytes;
  const m = /^data:image\/[\w.+-]+;base64,/.exec(copy.text || '');
  return m ? Uint8Array.from(atob(copy.text.slice(m[0].length)), (c) => c.charCodeAt(0)) : null;
}

// An address an <img> can show these bytes from. Give it back with URL.revokeObjectURL.
export const pictureUrl = (bytes, address) => URL.createObjectURL(new Blob([bytes], { type: pictureType(address) || '' }));

// This device's copy of a picture, as an address for <img>, or null. address: the picture's public one.
const shown = new Map(); // address -> { at, url }: made once, not each time a cover is drawn
export async function keptPicture(address) {
  const copy = await cachedFile(address);
  const bytes = keptBytes(copy);
  const old = shown.get(address);
  if (old && bytes && old.at === copy.at) return old.url;
  if (old) {
    URL.revokeObjectURL(old.url);
    shown.delete(address);
  }
  if (!bytes) return null;
  const url = pictureUrl(bytes, address);
  shown.set(address, { at: copy.at, url });
  return url;
}

// Is this address one of ours (not one on the web)?
export const isKeptUrl = (src) => /^(blob|data):/.test(src || '');

// Any picture on the page that fails to load is tried once more from this device's copy. (A comic's
// pictures look after themselves: picture-loader.js.)
export function showKeptPictures(doc) {
  doc.addEventListener(
    'error',
    async (ev) => {
      const img = ev.target;
      if (!img || img.tagName !== 'IMG' || img.dataset.triedCopy || 'later' in img.dataset || !/^https?:/.test(img.src)) return;
      img.dataset.triedCopy = '';
      const copy = await keptPicture(fromNetwork(img.src));
      if (copy) img.src = copy;
    },
    true,
  );
}
