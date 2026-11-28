// A pretend internet for tests: fakeFetch(files) answers like net.fetchFile, from a map of
// address -> text (or { status, text, type, redirectTo }), reading files from the spec repo examples when asked.
import fs from 'node:fs';

const enc = new TextEncoder();

export function fakeFetch(files) {
  const calls = [];
  const fetchFile = async (address) => {
    calls.push(address);
    let f = files[address];
    if (f === undefined) return { ok: false, status: 404, address };
    if (typeof f === 'string') f = { text: f };
    if (f.redirectTo) {
      const r = await fetchFile(f.redirectTo);
      return { ...r, redirected: true };
    }
    if (f.status && f.status !== 200) return { ok: false, status: f.status, address, retryAfter: f.retryAfter };
    const bytes = f.bytes || enc.encode(f.text);
    return { ok: true, status: 200, address, type: f.type || (address.endsWith('/') || address.endsWith('.html') ? 'text/html' : 'application/json'), bytes, text: new TextDecoder().decode(bytes) };
  };
  fetchFile.calls = calls;
  return fetchFile;
}

const SPEC = new URL('../../Web novel/examples/', import.meta.url);
export const specExamplesAvailable = () => fs.existsSync(SPEC);
export const example = (path) => fs.readFileSync(new URL(path, SPEC));

// The Salt Lantern and Tamsin Vale's profile, served at their pretend addresses.
export function exampleSites() {
  const map = {};
  const add = (address, path) => (map[address] = { bytes: new Uint8Array(example(path)) });
  for (const p of ['novel.json', 'novel.json.sig', 'archive-001.json', 'glossary.json', 'cover.svg', 'chapters/001-low-tide.md', 'chapters/002-the-second-path.md', 'chapters/003-what-ilse-kept.md', 'chapters/003b-ilse-at-twenty-two.md', 'chapters/images/bell.svg', 'notices/schedule.md']) {
    add('https://saltlantern.example/' + p, 'the-salt-lantern/' + p);
  }
  add('https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json', 'the-salt-lantern/private/novel.reader-copy.json');
  add('https://tamsinvale.example/author.json', 'tamsin-vale/author.json');
  add('https://tamsinvale.example/glass-orchard/novel.json', 'tamsin-vale/glass-orchard/novel.json');
  add('https://tamsinvale.example/tide-choir/novel.json', 'tamsin-vale/tide-choir/novel.json');
  map['https://saltlantern.example/'] = { type: 'text/html', text: '<!doctype html><html><head><link rel="alternate" type="application/vnd.openserial+json" href="/novel.json"></head><body></body></html>' };
  return map;
}
