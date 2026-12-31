// Serial Reader's service worker: lets the app open and work without internet, and be installed.
//
// - The app's own files (the "shell": pages, styles, code, icons) are saved when a version installs
//   and served from that save, so the app starts instantly, even offline.
// - A new version waits until the reader chooses "Reload" (the app shows the prompt), so a chapter is
//   never swapped out from under them.
// - Novel files, chapters and pictures from authors' sites are never touched here. The app fetches them
//   itself, asking the host "has this changed?" each time (core 12.3.1), and keeps its own offline copies.
// - On this computer (localhost) the network comes first, so changes show up while developing.
// - New-chapter alerts, if the reader turned them on, ask authors' sites for their novel files now and
//   then (alerts-sw.js), and nothing else.
//
// VERSION and FILES are written by tools/stamp-sw.mjs; a test checks they match the files in app/.

const VERSION = 'f3500e5958af';
const FILES = [
  'alerts-sw.js',
  'fonts/LICENSE.txt',
  'fonts/bricolage.woff2',
  'fonts/figtree.woff2',
  'fonts/literata-italic.woff2',
  'fonts/literata.woff2',
  'icon.svg',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-192.png',
  'icons/maskable-512.png',
  'index.html',
  'js/account.js',
  'js/alert-list.js',
  'js/alerts.js',
  'js/app.js',
  'js/art.js',
  'js/author-says.js',
  'js/autoscroll.js',
  'js/backup.js',
  'js/boot.js',
  'js/bundle-view.js',
  'js/catalogs.js',
  'js/checker.js',
  'js/club-shelves.js',
  'js/clubs.js',
  'js/comic-pager.js',
  'js/comments.js',
  'js/config.js',
  'js/connect.js',
  'js/copies.js',
  'js/covers.js',
  'js/device.js',
  'js/dom.js',
  'js/ebook.js',
  'js/file-store.js',
  'js/find.js',
  'js/first-line.js',
  'js/gestures.js',
  'js/icons.js',
  'js/lib/directory.js',
  'js/lib/epub.js',
  'js/lib/library-merge.js',
  'js/lib/moves.js',
  'js/lib/offers.js',
  'js/lib/pictures.js',
  'js/lib/serial-markdown.js',
  'js/lib/share.js',
  'js/library-tools.js',
  'js/library.js',
  'js/lists.js',
  'js/main.js',
  'js/marks.js',
  'js/money.js',
  'js/net.js',
  'js/novel-cache.js',
  'js/novel.js',
  'js/offline.js',
  'js/open-link.js',
  'js/pager.js',
  'js/permanence.js',
  'js/picture-loader.js',
  'js/pictures.js',
  'js/preview.js',
  'js/pwa.js',
  'js/quote-card.js',
  'js/reader-keys.js',
  'js/reading-settings.js',
  'js/report.js',
  'js/reviews.js',
  'js/same-host.js',
  'js/screen.js',
  'js/service.js',
  'js/sheet.js',
  'js/speech.js',
  'js/stats.js',
  'js/store.js',
  'js/stories.js',
  'js/text-map.js',
  'js/text-view.js',
  'js/translate.js',
  'js/view-parts.js',
  'js/views-account.js',
  'js/views-backup.js',
  'js/views-clubs.js',
  'js/views-comments.js',
  'js/views-connect.js',
  'js/views-discover.js',
  'js/views-display.js',
  'js/views-ebook.js',
  'js/views-find.js',
  'js/views-help.js',
  'js/views-home.js',
  'js/views-library.js',
  'js/views-lines.js',
  'js/views-listen.js',
  'js/views-marks.js',
  'js/views-novel.js',
  'js/views-preview.js',
  'js/views-quote.js',
  'js/views-reader.js',
  'js/views-report.js',
  'js/views-reviews.js',
  'js/views-saved.js',
  'js/views-stats.js',
  'js/views-storage.js',
  'js/views-translate.js',
  'js/views-welcome.js',
  'js/views-you.js',
  'js/zip.js',
  'manifest.webmanifest',
  'styles.css',
  'welcome.css',
];

// New-chapter alerts (periodic background sync, notifications, the number on the icon): alerts-sw.js.
if (typeof importScripts === 'function') importScripts('alerts-sw.js');

const SHELL = `shell-${VERSION}`;
const RUNTIME = 'runtime'; // the host's config.json: newest when online, last copy when offline
const SCOPE = new URL(self.registration ? self.registration.scope : './', self.location.href);
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES.map((f) => new Request(new URL(f, SCOPE), { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith('shell-') && key !== SHELL) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

// The page says when the reader pressed "Reload" on the update prompt.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'skip-waiting') self.skipWaiting();
});

// The shell file a request is for ('index.html', 'js/app.js', …), 'config.json', or null for anything else.
function shellFileFor(request) {
  const url = new URL(request.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return null;
  const rel = url.pathname.slice(SCOPE.pathname.length);
  if (request.mode === 'navigate') return rel === '' || rel === 'index.html' ? 'index.html' : null;
  if (rel === 'config.json') return rel;
  return FILES.includes(rel) ? rel : null;
}

async function fromShell(file, request) {
  const key = new URL(file, SCOPE).href;
  if (DEV) {
    try {
      const fresh = await fetch(request.mode === 'navigate' ? key : request, { cache: 'no-cache' });
      if (fresh.ok) {
        (await caches.open(SHELL)).put(key, fresh.clone());
        return fresh;
      }
    } catch {
      /* offline: use the saved copy */
    }
  }
  const saved = await caches.match(key, { cacheName: SHELL, ignoreSearch: true });
  return saved || fetch(request);
}

async function networkFirst(request) {
  try {
    const fresh = await fetch(request);
    if (fresh.ok) (await caches.open(RUNTIME)).put(request.url, fresh.clone());
    return fresh;
  } catch {
    const saved = await caches.match(request.url, { cacheName: RUNTIME });
    return saved || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const file = shellFileFor(request);
  if (!file) return; // authors' sites, the dev server's test hosts, everything else: untouched
  event.respondWith(file === 'config.json' ? networkFirst(request) : fromShell(file, request));
});
