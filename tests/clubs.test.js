// Clubs (spec 8-discovery.md §10): finding one by code, link or QR code, joining, leaving, and the
// lists a new default brings to readers who already use the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLink } from '../app/js/open-link.js';
import { fakeFetch } from './helpers.js';

const S = 'https://clubs.example.net/';
const club = (code, more = {}) => ({ openserial: '1.0', kind: 'directory', id: `urn:uuid:22222222-2222-4222-8222-2222222${code}`.slice(0, 45), name: 'Night Readers', updated: '2026-12-01T00:00:00Z', catalog: `${S}c/${code}/catalog.json`, submit: `${S}c/${code}/add`, adding: 'anyone', total: 0, join: { code, link: `${S}${code}`, image: `${S}c/${code}/qr.svg` }, ...more });
const catalog = (code) => ({ openserial: '1.0', kind: 'catalog', self: `${S}c/${code}/catalog.json`, name: 'Night Readers', updated: '2026-12-01T00:00:00Z', total: 0, items: [] });

const C = await import('../app/js/clubs.js');

test('a code is six numbers, shown as two threes, read back however it was typed', () => {
  assert.equal(C.spaced('482913'), '482 913');
  for (const t of ['482913', ' 482 913 ', '482-913', '482.913']) assert.equal(C.digits(t), '482913');
});

test('a club’s info file, or a plain catalog, becomes one shape; addresses are read against the file', () => {
  const c = C.clubFrom({ type: 'club', address: `${S}c/482913/`, club: { ...club('482913'), catalog: 'catalog.json', submit: 'add' } });
  assert.equal(c.catalog, `${S}c/482913/catalog.json`);
  assert.equal(c.submit, `${S}c/482913/add`);
  assert.equal(c.code, '482913');
  const strange = C.clubFrom({ type: 'club', address: `${S}c/1/`, club: { ...club('482913'), join: { code: '<b>1</b>' }, adding: undefined } });
  assert.equal(strange.code, null, 'only numbers are ever shown as a code');
  assert.equal(strange.adding, 'owner', 'when it doesn’t say, only its owner adds');
  const plain = C.clubFrom({ type: 'catalog', address: 'https://library.example/catalog.json', link: 'https://library.example/catalog.json#key=k', catalog: { name: 'Town library', items: [1, 2] } });
  assert.deepEqual([plain.name, plain.total, plain.via, plain.submit], ['Town library', 2, 'https://library.example/catalog.json#key=k', undefined]);
});

test('the same link works for people and apps: invite page, info file or plain catalog', async () => {
  const json = (o) => JSON.stringify({ spec: '1.0', ...o });
  const page = `<!doctype html><html><head><title>Night Readers</title><link rel="alternate" type="application/vnd.openserial+json" href="${S}c/482913/"></head><body></body></html>`;
  const fetchFile = fakeFetch({ [`${S}482913`]: page, [`${S}c/482913/`]: { text: json(club('482913')), type: 'application/json' }, [`${S}c/482913/catalog.json`]: json(catalog('482913')) });
  const page1 = await openLink(`${S}482913`, { fetchFile });
  const direct = await openLink(`${S}c/482913/`, { fetchFile });
  assert.deepEqual([page1.type, direct.type], ['club', 'club']);
  assert.equal(C.clubFrom(page1).catalog, `${S}c/482913/catalog.json`);
  assert.equal((await openLink(`${S}c/482913/catalog.json`, { fetchFile })).type, 'catalog');
  assert.equal((await openLink(`${S}999999`, { fetchFile })).error, 'not-found');
});
