// "Download as e-book" on a novel page: the chapters this reader can open, as an EPUB file for any
// e-reader. ebook.js decides what goes in; this file adds the button, the progress and the download.

import { h, clear, toast } from './dom.js';
import { getNovel } from './app.js';
import { loadChapterText } from './service.js';
import { isAllowedAddress, toNetwork } from './net.js';
import { bookEntries, makeEbook } from './ebook.js';
import { inReadingOrder } from './novel.js';

// A picture's bytes: from the browser's own cache if it has them (pictures already seen work offline).
async function pictureBytes(address) {
  if (!isAllowedAddress(address)) return null;
  try {
    const res = await fetch(toNetwork(address), { credentials: 'omit', redirect: 'follow' });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

function download(bytes, fileName) {
  const a = h('a', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/epub+zip' })), download: fileName });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}

const count = (n, words) => `${n} ${n === 1 ? words.one : words.many}`;

export function ebookPanel(address, loaded, words) {
  const { include, lockedLeftOut } = bookEntries(inReadingOrder(loaded.entries));
  if (!include.length) return null;
  const box = h('div', { class: 'ebook-panel' });
  let controller = null;

  const idle = () =>
    clear(
      box,
      h('button', { type: 'button', onclick: make }, h('span', { 'aria-hidden': 'true' }, '📖'), ' Download as e-book'),
      h(
        'span',
        { class: 'muted small' },
        `For Kobo, Apple Books, Kindle and other e-readers (EPUB). ${count(include.length, words)}`,
        lockedLeftOut ? `; ${lockedLeftOut} locked ${lockedLeftOut === 1 ? words.one : words.many} not included.` : '.',
      ),
    );

  async function make() {
    controller = new AbortController();
    const bar = h('span', { class: 'progress', role: 'progressbar', 'aria-label': 'Making your e-book', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }, h('span'));
    const status = h('span', { class: 'muted small', 'aria-live': 'polite' }, 'Getting ready…');
    clear(box, h('span', { class: 'offline-progress' }, bar, status), h('button', { type: 'button', class: 'link-button small', onclick: () => controller.abort() }, 'Stop'));
    // Every chapter, older ones in archives included.
    let full = loaded;
    if (loaded.data.archives && loaded.data.archives.length && !loaded.archivesLoaded) {
      const more = await getNovel(address, { withArchives: true });
      if (!more.error) full = more;
    }
    let result;
    try {
      result = await makeEbook({
        d: full.data,
        novelAddress: full.fetchedAddress,
        chapters: inReadingOrder(full.entries),
        signal: controller.signal,
        load: { text: (e) => loadChapterText(e, { novel: address }), bytes: pictureBytes },
        onProgress: (done, all) => {
          const pct = all ? Math.round((done / all) * 100) : 100;
          bar.firstChild.style.width = `${pct}%`;
          bar.setAttribute('aria-valuenow', String(pct));
          status.textContent = `Adding ${done} of ${all}…`;
        },
      });
    } catch {
      result = { error: 'failed' };
    }
    controller = null;
    idle();
    if (result.error === 'stopped') return;
    if (result.error) return toast(`Couldn't make the e-book. ${result.error === 'nothing-to-read' ? `No ${words.many} could be loaded right now; try again with internet.` : 'Please try again.'}`);
    download(result.bytes, result.fileName);
    const notes = [
      result.failed ? `${count(result.failed, words)} couldn't be loaded right now and ${result.failed === 1 ? "isn't" : "aren't"} in it.` : '',
      result.missingPictures ? `Some pictures couldn't be added.` : '',
    ].filter(Boolean);
    toast(`Your e-book is ready: ${result.fileName}${notes.length ? `. ${notes.join(' ')}` : ''}`);
  }

  idle();
  return box;
}
