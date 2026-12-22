// New-chapter alerts in the service worker (sw.js loads this with importScripts).
//
// The app keeps a short "watch list" in the browser's cache storage: the novels the reader follows,
// where to fetch each one, and every entry id this device has already seen. When the browser wakes
// the worker for a periodic background sync, it asks each author's site for the novel file (nothing
// else, and nowhere else), and shows one notification per novel for entries it has never seen. It
// also sets the number on the app icon, where the browser allows that.
//
// Plain script (not a module) so every browser's service worker can load it; the rules are on
// self.osrAlerts so the tests can run them without a browser.

(function (scope) {
  const CACHE = 'osr-alerts';
  const WATCH = 'watch.json';
  const TAG = 'osr-new-chapters';
  const MAX_BYTES = 5 * 1024 * 1024;

  // Entries in a novel file that this device has never seen: chapters and side stories, not news or drafts.
  function unseen(watch, data) {
    const known = new Set(watch.known || []);
    const entries = data && Array.isArray(data.entries) ? data.entries : [];
    return entries.filter((e) => e && typeof e.id === 'string' && !known.has(e.id) && e.type !== 'notice' && !e.draft && (!e.type || e.type === 'chapter' || e.type === 'extra'));
  }

  // One notification for a novel's new entries.
  function notificationFor(watch, data, fresh, scopeUrl) {
    const one = watch.one || 'chapter';
    const many = watch.many || 'chapters';
    const title = typeof data.title === 'string' && data.title ? data.title : watch.title || 'A novel you follow';
    const first = fresh[0];
    const name = typeof first.title === 'string' ? first.title : '';
    const body = fresh.length === 1 ? `New ${one}: ${name}` : `${fresh.length} new ${many}, starting with “${name}”`;
    const route = fresh.length === 1 ? `#/read?a=${encodeURIComponent(watch.novel)}&e=${encodeURIComponent(first.id)}` : `#/novel?a=${encodeURIComponent(watch.novel)}`;
    return { title, options: { body, tag: `osr:${watch.novel}`, icon: new URL('icons/icon-192.png', scopeUrl).href, badge: new URL('icons/icon-192.png', scopeUrl).href, data: { url: new URL(route, scopeUrl).href } } };
  }

  async function readWatch() {
    const res = await caches.match(new Request(new URL(WATCH, scope.registration.scope)), { cacheName: CACHE });
    if (!res) return null;
    try {
      return await res.json();
    } catch {
      return null;
    }
  }

  async function writeWatch(list) {
    const cache = await caches.open(CACHE);
    await cache.put(new Request(new URL(WATCH, scope.registration.scope)), new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } }));
  }

  async function fetchNovel(address) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(address, { cache: 'no-cache', credentials: 'omit', redirect: 'follow', signal: ctrl.signal });
      if (!res.ok) return null;
      const text = await res.text();
      if (text.length > MAX_BYTES) return null;
      return JSON.parse(text);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function checkAll() {
    const list = await readWatch();
    if (!list || !list.on || !Array.isArray(list.novels)) return;
    let added = 0;
    for (const watch of list.novels) {
      if (!watch || typeof watch.from !== 'string' || !/^https?:/.test(watch.from)) continue;
      const data = await fetchNovel(watch.from);
      if (!data) continue;
      const fresh = unseen(watch, data);
      if (!fresh.length) continue;
      watch.known = [...(watch.known || []), ...fresh.map((e) => e.id)];
      added += fresh.length;
      if (list.notify && scope.Notification && Notification.permission === 'granted') {
        const n = notificationFor(watch, data, fresh, scope.registration.scope);
        await scope.registration.showNotification(n.title, n.options);
      }
    }
    if (!added) return;
    list.badge = (list.badge || 0) + added;
    await writeWatch(list);
    if (list.showBadge !== false && scope.navigator && scope.navigator.setAppBadge) await scope.navigator.setAppBadge(list.badge).catch(() => {});
  }

  scope.osrAlerts = { unseen, notificationFor, TAG };

  if (typeof scope.addEventListener !== 'function') return;
  scope.addEventListener('periodicsync', (event) => {
    if (event.tag === TAG) event.waitUntil(checkAll());
  });
  // A tap on a notification opens the chapter (in an open window of the app, if there is one).
  scope.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = event.notification.data && event.notification.data.url;
    if (!url || !url.startsWith(scope.registration.scope)) return;
    event.waitUntil(
      (async () => {
        for (const client of await scope.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
          if (client.url.startsWith(scope.registration.scope) && 'focus' in client) {
            await client.focus();
            if ('navigate' in client) return client.navigate(url);
          }
        }
        return scope.clients.openWindow(url);
      })(),
    );
  });
})(self);
