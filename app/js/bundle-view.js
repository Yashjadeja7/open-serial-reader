// Screens for permanent copies: save a novel as one file, open one, or read from a mirror when the
// author's site is down. Sharing the saved file (by USB stick, nearby sharing, email…) is the simplest
// peer-to-peer: the file checks itself, so it doesn't matter who passed it on.

import { h, clear, toast } from './dom.js';
import { state, go, saveLocalState } from './app.js';
import { collectPublicFiles, verifyCopy } from './copies.js';
import { readZip, writeZip } from './zip.js';
import { getProfile } from './service.js';
import { cacheFile, cachedFile } from './store.js';

const dec = new TextDecoder('utf-8', { ignoreBOM: true });

const COPY_MESSAGES = {
  'copy-no-novel': "This file doesn't contain a novel.",
  'copy-unsigned': "We can't check that this copy really comes from the author, so it isn't opened.",
  'copy-signature-failed': "This copy has been changed since the author published it, so it isn't opened.",
  'copy-key-changed': 'This copy doesn\'t seem to come from the same author as before, so it isn\'t opened.',
  'copy-cannot-check': "This app can't check this copy yet.",
  'older-copy': 'This copy is older than a version you already have, so it isn\'t opened.',
  unreadable: "This file couldn't be read.",
  'needs-update': 'This novel needs a newer version of the app.',
  'not-a-zip': "This isn't a novel file this app can open.",
  'broken-zip': 'This file is damaged.',
  'unsafe-path': 'This file contains unsafe paths, so it isn\'t opened.',
  'too-big': 'This file is too big.',
  'too-many-files': 'This file has too many parts.',
  'unsupported-compression': "This file is packed in a way this app can't open.",
  'fetch-failed': "Couldn't reach that site.",
  'copy-unchecked-have-one': "You already have this novel, and this copy couldn't be checked, so your own copy was kept.",
};
const copyMessage = (code) => COPY_MESSAGES[code] || 'Something went wrong.';

// The warning for copies that can't be checked (permanence 5.2.1a). Never call these genuine.
export const UNCHECKED_WARNING = "We couldn't check this copy. It may have been changed.";
const UNCHECKED_WHY = {
  unsigned: "The author didn't sign it, and you haven't read this novel before.",
  'no-profile': "Checking needs the author's page, which couldn't be reached, and the file doesn't include it.",
  'cannot-check': 'It was signed in a way this app can\'t check yet.',
};

// Keep the accepted files on this device, at their original addresses, for offline reading.
// Unchecked copies are remembered as such, so every screen keeps showing the warning.
function keep(result) {
  const dir = new URL('.', result.address).href;
  for (const [rel, bytes] of result.accepted) if (/\.(json|md|sig)$/.test(rel)) cacheFile(new URL(rel, dir).href, dec.decode(bytes), { novel: result.address });
  state.local.unchecked = state.local.unchecked || {};
  if (result.how === 'unchecked') state.local.unchecked[result.address] = true;
  else delete state.local.unchecked[result.address];
  state.novels.delete(result.address);
  saveLocalState();
}

export const isUnchecked = (address) => Boolean(state.local.unchecked && state.local.unchecked[address]);

async function check(files) {
  return verifyCopy(files, { local: state.local, getProfile, trusted: async (address) => ((await cachedFile(address)) || {}).text || null });
}

export async function openBundleFile(file, status) {
  clear(status, 'Checking…');
  let files;
  try {
    files = await readZip(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    return clear(status, h('span', { class: 'problem' }, copyMessage(e.message)));
  }
  const result = await check(files);
  if (result.error) return clear(status, h('span', { class: 'problem' }, copyMessage(result.error)));
  if (result.how === 'unchecked') {
    // Ask first: the reader decides whether to open a copy nobody could check.
    return clear(
      status,
      h(
        'div',
        { class: 'warning', role: 'alert' },
        h('p', {}, h('strong', {}, UNCHECKED_WARNING)),
        h('p', { class: 'small' }, UNCHECKED_WHY[result.uncheckedReason] || ''),
        h('button', { type: 'button', onclick: () => { keep(result); go('novel', { a: result.address }); } }, 'Open anyway'),
        ' ',
        h('button', { type: 'button', onclick: () => clear(status) }, 'Cancel'),
      ),
    );
  }
  keep(result);
  toast('Checked: this really is the author\'s novel. It\'s saved on this device.');
  go('novel', { a: result.address });
}

async function saveBundle(address, title, button) {
  button.disabled = true;
  const old = button.textContent;
  button.textContent = 'Preparing…';
  try {
    const { files, missing } = await collectPublicFiles(address);
    const zip = writeZip(files);
    const a = h('a', { href: URL.createObjectURL(new Blob([zip], { type: 'application/zip' })), download: `${(title || 'novel').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase()}.zip` });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
    toast(missing.length ? 'Saved, but a few parts couldn\'t be downloaded.' : 'Saved. You can read it offline or give the file to a friend.');
  } catch (e) {
    toast(copyMessage(e.message));
  }
  button.disabled = false;
  button.textContent = old;
}

// Try each mirror in turn (permanence 5.2): check it, then keep it for offline reading.
async function readFromMirror(address, mirrors, status) {
  for (const m of mirrors) {
    clear(status, `Trying ${new URL(m).hostname}…`);
    try {
      const { files } = await collectPublicFiles(m);
      const result = await check(files);
      if (result.error || result.how === 'unchecked') {
        // A backup copy from another site is only used when it can be checked.
        clear(status, h('span', { class: 'problem' }, `${new URL(m).hostname}: ${result.error ? copyMessage(result.error) : UNCHECKED_WARNING}`));
        continue;
      }
      if (result.address !== address) continue;
      keep(result);
      state.local.readingCopy = { ...(state.local.readingCopy || {}), [address]: new URL(m).hostname };
      saveLocalState();
      toast('The author\'s site is down, so you\'re reading a checked copy.');
      return go('novel', { a: address, copy: Date.now() });
    } catch {
      clear(status, `${new URL(m).hostname} couldn't be reached.`);
    }
  }
}

export function bundleSection(address, loaded) {
  const copies = loaded.data.copies;
  if (!copies || copies.allowed !== true) return null;
  const mirrors = (copies.mirrors || []).filter((m) => /^https:\/\//.test(m));
  const p2p = (copies.p2p || []).filter((x) => typeof x === 'string');
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const saveButton = h('button', { type: 'button', onclick: (ev) => saveBundle(loaded.fetchedAddress, loaded.data.title, ev.currentTarget) }, 'Save a copy');
  const readingCopy = state.local.readingCopy && state.local.readingCopy[address] && loaded.fromCache;
  // Folded away normally; open when the author's site is down, because that's when it matters.
  return h(
    'details',
    { class: 'card copies', open: loaded.fromCache || null },
    h('summary', {}, loaded.fromCache ? "The author's site is down" : 'Read offline or share'),
    readingCopy ? h('p', { class: 'signed' }, "You're reading a checked copy from another site.") : null,
    loaded.fromCache && !readingCopy && mirrors.length ? [h('p', {}, 'The author keeps backup copies on other sites. We can fetch one and check it for you.'), h('button', { type: 'button', class: 'primary', onclick: () => readFromMirror(address, mirrors, status) }, 'Get a backup copy')] : null,
    h('p', {}, 'Save this novel as one file to read without internet, or to give to a friend. The author allows this.'),
    saveButton,
    status,
    p2p.length ? h('p', { class: 'muted small' }, "Other readers also share copies of this novel. This app can't fetch those yet.") : null,
  );
}
