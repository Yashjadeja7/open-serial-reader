// What this app keeps besides the Library itself, for the backup file: the clubs and lists the reader is
// in (with the key of any club they run), the seals it remembers, gift links they bought, the exact
// paragraph in each story, and the app's settings. It rides along in library.json as an extension, so
// the file still opens in every other reader app. The format is described in docs/backup.md.
// Plain functions, tested without a browser; the screen is views-backup.js.

export const BACKUP_EXTENSION = 'https://github.com/Yashjadeja7/open-serial-reader/blob/main/docs/backup.md';

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const objects = (v) => (isObj(v) ? Object.entries(v).filter(([, x]) => isObj(x)) : []);
const https = (a) => typeof a === 'string' && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)([:/]|$))/.test(a);
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]));

// Settings that belong to one device: its voices, and whether it may show notifications.
const DEVICE_ONLY = new Set(['voice', 'alerts']);
const CLUB = ['address', 'code', 'link', 'image', 'adding', 'submit', 'report', 'about', 'key'];

// local: the app's own notes (store.js). Only what can't be fetched again.
export function exportApp(local, settings) {
  return {
    v: 1,
    settings: Object.fromEntries(Object.entries(settings || {}).filter(([k]) => !DEVICE_ONLY.has(k))),
    lists: Object.fromEntries(objects(local.catalogs).map(([a, m]) => [a, pick(m, ['link', 'name', 'maintainer', 'signed', 'updated', 'total'])])),
    clubs: Object.fromEntries(objects(local.clubs).map(([a, c]) => [a, pick(c, CLUB)])),
    left: Array.isArray(local.left) ? local.left : [],
    seals: isObj(local.pins) ? local.pins : {},
    next_seals: isObj(local.recovery) ? local.recovery : {},
    gifts: Array.isArray(local.gifts) ? local.gifts : [],
    spots: isObj(local.anchors) ? local.anchors : {},
  };
}

// Adds a backup to what this device has: nothing here is replaced, except settings still at their first
// value. Returns { local, settings, clubs, lists } (the counts are how many are new here).
export function importApp(local, settings, incoming, defaults = {}) {
  if (!isObj(incoming) || incoming.v !== 1) return { local, settings, clubs: 0, lists: 0 };
  const out = { ...local, catalogs: { ...(local.catalogs || {}) }, clubs: { ...(local.clubs || {}) }, pins: { ...(local.pins || {}) }, anchors: { ...(local.anchors || {}) } };
  let clubs = 0;
  let lists = 0;
  for (const [a, m] of objects(incoming.lists)) {
    if (!https(a) || out.catalogs[a]) continue;
    out.catalogs[a] = pick(m, ['link', 'name', 'maintainer', 'signed', 'updated', 'total']);
    if (!https(out.catalogs[a].link)) out.catalogs[a].link = a;
    if (!isObj(incoming.clubs) || !incoming.clubs[a]) lists++;
  }
  for (const [a, c] of objects(incoming.clubs)) {
    if (!https(a) || !https(c.address)) continue;
    const have = out.clubs[a];
    if (!have) clubs++;
    out.clubs[a] = have ? { ...have, ...(have.key || !c.key ? {} : { key: String(c.key) }) } : pick(c, CLUB);
    if (!out.catalogs[a]) out.catalogs[a] = { link: a, name: 'Club' };
  }
  const here = new Set(Object.keys(out.catalogs));
  out.left = [...new Set([...(local.left || []), ...(Array.isArray(incoming.left) ? incoming.left.filter((a) => typeof a === 'string') : [])])].filter((a) => !here.has(a));
  // A seal remembered on this device is never swapped for one from a file.
  for (const [id, keys] of Object.entries(isObj(incoming.seals) ? incoming.seals : {})) if (!out.pins[id] && Array.isArray(keys) && keys.every((k) => typeof k === 'string')) out.pins[id] = keys;
  if (isObj(incoming.next_seals)) {
    out.recovery = { ...(local.recovery || {}) };
    for (const [id, keys] of Object.entries(incoming.next_seals)) if (!out.recovery[id] && out.pins[id] && String(out.pins[id]) === String((incoming.seals || {})[id])) out.recovery[id] = keys;
  }
  for (const [a, spot] of objects(incoming.spots)) if (!out.anchors[a] && typeof spot.entry === 'string') out.anchors[a] = spot;
  const gifts = [...(local.gifts || []), ...(Array.isArray(incoming.gifts) ? incoming.gifts : [])].filter((g) => isObj(g) && https(g.link));
  if (gifts.length) out.gifts = [...new Map(gifts.map((g) => [g.link, g])).values()].slice(0, 50);
  const next = { ...settings };
  for (const [k, v] of Object.entries(isObj(incoming.settings) ? incoming.settings : {})) if (k in defaults && !DEVICE_ONLY.has(k) && typeof v === typeof defaults[k] && settings[k] === defaults[k]) next[k] = v;
  return { local: out, settings: next, clubs, lists };
}

const things = (n, one, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : null);
// What came out of a backup file, in words.
export function importWords({ added = 0, reading = 0, marks = 0, clubs = 0, lists = 0 }) {
  const got = [things(added, 'story you follow', 'stories you follow'), things(reading, 'story you’re reading', 'stories you’re reading'), things(marks, 'highlight or note', 'highlights and notes'), things(clubs, 'club'), things(lists, 'list')].filter(Boolean);
  if (!got.length) return 'Everything in that file was already here.';
  return `Added ${got.length > 1 ? `${got.slice(0, -1).join(', ')} and ${got[got.length - 1]}` : got[0]}.`;
}
