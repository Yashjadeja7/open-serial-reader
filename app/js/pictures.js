// Pictures kept on this device. Novel files (and previews from a writing desk) carry their pictures;
// they're kept as data: addresses next to the chapters, and shown whenever the author's site can't
// provide a picture (offline, or a preview that isn't uploaded yet).

import { cachedFile } from './store.js';
import { fromNetwork } from './net.js';

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml' };
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

// A picture file's bytes as a data: address, or null if it isn't a picture (or is too big to keep).
export function pictureData(name, bytes) {
  const type = TYPES[String(name).split('.').pop().toLowerCase()];
  if (!type || !bytes || bytes.length > MAX_PICTURE_BYTES) return null;
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(binary)}`;
}

// This device's copy of a picture (a data: address), or null. address: the picture's public one.
export async function keptPicture(address) {
  const copy = await cachedFile(address);
  return copy && copy.picture && typeof copy.text === 'string' && copy.text.startsWith('data:image/') ? copy.text : null;
}

// Any picture on the page that fails to load is tried once more from this device's copy.
export function showKeptPictures(doc) {
  doc.addEventListener(
    'error',
    async (ev) => {
      const img = ev.target;
      if (!img || img.tagName !== 'IMG' || img.dataset.triedCopy || !/^https?:/.test(img.src)) return;
      img.dataset.triedCopy = '';
      const copy = await keptPicture(fromNetwork(img.src));
      if (copy) img.src = copy;
    },
    true,
  );
}
