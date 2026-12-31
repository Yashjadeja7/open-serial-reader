// Storage on this device: "Keep a copy, on this phone" on a novel page, and the Settings card that shows how much
// space saved chapters use, with "Free up space". The rules are in offline.js and file-store.js.

import { icon } from './icons.js';
import { thisDevice } from './device.js';
import { h, clear, toast } from './dom.js';
import { state, metaEntries } from './app.js';
import * as L from './library.js';
import { savedFiles, removeFiles, filesKeptIn } from './store.js';
import { usageSummary, formatBytes } from './file-store.js';
import { spaceToFree, savableChapters, savedCount, picturesToSave, saveNovelOffline } from './offline.js';
import { isStrip } from './novel.js';

const title = (novel) => (novel && ((state.local.meta[novel] || {}).title || L.findFollow(state.lib, novel)?.title)) || 'A novel';

// Ask the browser not to clear saved chapters when the device runs low on space (only after a tap).
async function askToKeep() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) return await navigator.storage.persist();
  } catch {
    /* not supported: fine */
  }
  return false;
}

// How much more this browser lets the app keep, or null if it doesn't say.
async function spaceLeft() {
  try {
    const { quota, usage } = await navigator.storage.estimate();
    return quota ? Math.max(0, quota - usage) : null;
  } catch {
    return null;
  }
}

function isFinished(novel, entryId) {
  const f = L.findFollow(state.lib, novel);
  if (!f) return false;
  const e = metaEntries(novel).find((x) => x.id === entryId);
  return Boolean(e && L.isRead(f, e));
}

// ---------- on a novel page ----------

export function offlinePanel(address, loaded, words) {
  const box = h('div', { class: 'offline-panel' });
  const chapters = [...loaded.entries.chapters, ...(loaded.entries.removed || [])]; // bought, removed ones too (6.9)
  const total = savableChapters(chapters).length;
  if (!total) return null;
  const strip = isStrip(loaded.data);
  let controller = null;

  async function draw() {
    const infos = await savedFiles(address);
    const have = savedCount(chapters, infos, { strip });
    const size = picturesToSave(chapters, infos, { strip });
    // A comic is big, so what it takes is said before anything is downloaded.
    const takes = size.bytes ? `, ${size.unknown ? 'more than' : 'about'} ${formatBytes(size.bytes)}` : size.unknown ? '. The author doesn’t say how big the pictures are' : '';
    if (controller) return;
    if (have >= total) {
      clear(
        box,
        h('span', { class: 'offline-state done' }, icon('check'), ` Saved on ${thisDevice()} (${total} ${total === 1 ? words.one : words.many})`),
        h('button', { type: 'button', class: 'link-button small', onclick: remove }, 'Remove'),
      );
    } else {
      clear(
        box,
        h('button', { type: 'button', onclick: save }, icon('phone'), `On ${thisDevice()}`),
        h('span', { class: 'muted small' }, have ? `To read without internet. ${have} of ${total} ${words.many} saved${size.bytes ? `; the rest is${takes.slice(1)}` : ''}` : `To read without internet. ${total} ${total === 1 ? words.one : words.many}${takes}`),
      );
    }
  }

  async function save() {
    askToKeep();
    controller = new AbortController();
    const infos = await savedFiles(address);
    const { bytes } = picturesToSave(chapters, infos, { strip });
    const free = bytes ? await spaceLeft() : null;
    if (free !== null && bytes > free) {
      controller = null;
      return toast(`That needs ${formatBytes(bytes)}, and your browser has room for ${formatBytes(free)}. Settings can free up space.`);
    }
    const bar = h('span', { class: 'progress', role: 'progressbar', 'aria-label': 'Saving for offline', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, h('span'));
    const status = h('span', { class: 'muted small', 'aria-live': 'polite' }, 'Starting…');
    clear(box, h('span', { class: 'offline-progress' }, bar, status), h('button', { type: 'button', class: 'link-button small', onclick: () => controller.abort() }, 'Stop'));
    const result = await saveNovelOffline(address, chapters, infos, {
      strip,
      signal: controller.signal,
      onProgress: (done, all, got) => {
        const pct = all ? Math.round((done / all) * 100) : 100;
        bar.firstChild.style.width = `${pct}%`;
        bar.setAttribute('aria-valuenow', String(pct));
        status.textContent = `Saving ${done} of ${all}…${got ? ` ${formatBytes(got)}` : ''}`;
      },
    });
    controller = null;
    if (result.full) toast(`${thisDevice()[0].toUpperCase()}${thisDevice().slice(1)} is full. Saved ${result.saved} of ${result.total}.`);
    else if (result.failed) toast(`Saved ${result.saved}. ${result.failed} couldn't be downloaded right now; try again later.`);
    else if (result.saved) toast(`Saved. You can read ${title(address)} without internet.`);
    draw();
  }

  async function remove() {
    const here = savableChapters(chapters);
    const addresses = new Set(here.map((c) => c.contentAddress));
    const ids = new Set(here.map((c) => c.id));
    const freed = await removeFiles((i) => (addresses.has(i.address) || (i.part && ids.has(i.entry))) && !i.owned, address);
    toast(`Removed. ${formatBytes(freed.bytes)} freed.`);
    draw();
  }

  draw();
  return box;
}

// ---------- in Settings ----------

export function storageSection() {
  const body = h('div', {}, h('p', { class: 'muted' }, 'Checking…'));
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const section = h('section', { class: 'card storage' }, h('h2', {}, 'Storage on this device'), body, status);

  async function draw() {
    const [infos, kind, estimate, persisted] = await Promise.all([
      savedFiles(),
      filesKeptIn(),
      navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().catch(() => null) : null,
      navigator.storage && navigator.storage.persisted ? navigator.storage.persisted().catch(() => false) : false,
    ]);
    const sum = usageSummary(infos);
    const freeable = spaceToFree(infos, { isFollowed: (n) => { const f = L.findFollow(state.lib, n); return Boolean(f && (!f.unfollowed || L.inProgress(f))); }, isFinished });
    const freeBytes = freeable.reduce((n, i) => n + (i.size || 0), 0);
    const freeSet = new Set(freeable.map((i) => i.address));
    const rows = sum.novels.filter((g) => g.novel).slice(0, 12);
    const other = sum.novels.find((g) => !g.novel);
    clear(
      body,
      kind === 'memory' ? h('p', { class: 'warning small' }, "This browser isn't keeping saved chapters between visits (for example in a private window), so reading offline won't work here.") : null,
      h('div', { class: 'storage-total' }, h('strong', {}, formatBytes(sum.bytes)), h('span', { class: 'muted' }, ' saved for reading offline')),
      estimate && estimate.quota ? h('p', { class: 'muted small' }, `Your browser lets this app use up to about ${formatBytes(estimate.quota)}.`) : null,
      persisted ? h('p', { class: 'small signed' }, icon('check'), " Your browser won't clear saved chapters to make room.") : null,
      rows.length
        ? h(
            'ul',
            { class: 'storage-list' },
            rows.map((g) =>
              h(
                'li',
                {},
                h('span', { class: 'storage-name' }, title(g.novel)),
                h('span', { class: 'muted small' }, formatBytes(g.bytes)),
                h('button', { type: 'button', class: 'link-button small', 'aria-label': `Remove saved copies of ${title(g.novel)}`, onclick: () => free((i) => i.novel === g.novel, `Removed ${title(g.novel)} from this device.`) }, 'Remove'),
              ),
            ),
          )
        : null,
      other ? h('p', { class: 'muted small' }, `Story lists and author pages: ${formatBytes(other.bytes)}.`) : null,
      h('p', { class: 'muted small' }, freeable.length ? 'Free up space removes chapters you have finished and novels you no longer follow. It keeps what you unlocked and anything you haven’t read yet.' : 'Nothing to free up right now: everything saved is unread or unlocked.'),
      h(
        'div',
        { class: 'storage-actions' },
        freeable.length ? h('button', { type: 'button', class: 'primary', onclick: () => free((i) => freeSet.has(i.address), 'Space freed.') }, `Free up ${formatBytes(freeBytes)}`) : null,
        sum.count ? h('button', { type: 'button', onclick: () => confirm('Remove everything saved for offline reading? Your Library, places and marks stay; chapters download again when you open them.') && free(() => true, 'Everything saved for offline was removed.') }, 'Remove everything') : null,
        !persisted && navigator.storage && navigator.storage.persist ? h('button', { type: 'button', onclick: async () => { const ok = await askToKeep(); status.textContent = ok ? 'Done.' : "Your browser decides this by itself; it usually agrees once you've used the app for a while or installed it."; draw(); } }, 'Keep saved chapters safe') : null,
      ),
    );
  }

  async function free(match, message) {
    const freed = await removeFiles(match);
    toast(freed.count ? `${message} ${formatBytes(freed.bytes)} freed.` : 'Nothing to remove.');
    draw();
  }

  draw();
  return section;
}
