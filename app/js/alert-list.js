// The list of followed novels the service worker checks for new-chapter alerts (alerts.js writes it,
// alerts-sw.js reads it). Rules only, so tests can run it.

// The watch list the service worker reads: for each followed novel, where to fetch it and every entry
// id this device has seen (so only truly new ones are announced). Ids the worker already announced
// (previous) are kept, so nothing is announced twice.
export function watchList({ follows, seenOf = () => undefined, entriesOf = () => [], meta = {}, fetchAddress = (a) => a, previous = null, settings = {} }) {
  const before = new Map(((previous && previous.novels) || []).map((w) => [w.novel, w]));
  return {
    v: 1,
    on: Boolean(settings.alerts),
    notify: Boolean(settings.alerts),
    showBadge: settings.alertsBadge !== false,
    badge: 0, // the app has just counted for itself
    novels: follows.map((f) => {
      const m = meta[f.novel] || {};
      const ids = new Set([...((seenOf(f.novel) || {}).ids || []), ...entriesOf(f.novel).map((e) => e.id), ...((before.get(f.novel) || {}).known || [])]);
      const many = (m.words || 'Chapters').toLowerCase();
      return { novel: f.novel, from: fetchAddress(f.novel), title: m.title || f.title || '', one: many.replace(/s$/, ''), many, known: [...ids].sort() };
    }),
  };
}

