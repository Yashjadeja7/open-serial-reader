// The backup file: what rides along beside the Library (docs/backup.md), and adding it on another device.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BACKUP_EXTENSION, exportApp, importApp, importWords } from '../app/js/backup.js';
import { deviceName } from '../app/js/device.js';

const CLUB = 'https://clubs.example/c/482913/catalog.json';
const LIST = 'https://library.example/catalog.json';
const DEFAULTS = { theme: 'light', size: 18, voice: '', alerts: false, showAdult: false };
const phone = {
  catalogs: { [CLUB]: { link: CLUB, name: 'Night Readers', checked: 123, items: ['big'] }, [LIST]: { link: `${LIST}#key=k`, name: 'Town library' } },
  clubs: { [CLUB]: { address: 'https://clubs.example/c/482913/', code: '482913', key: 'club-key', seen: 5 } },
  left: ['https://old.example/catalog.json'],
  pins: { 'urn:a': ['KEY-A'], 'urn:b': ['KEY-B'] },
  recovery: { 'urn:a': ['SPARE-A'] },
  gifts: [{ link: 'https://a.example/gift/1', title: 'Fox' }],
  anchors: { 'https://a.example/novel.json': { entry: 'c3', paragraph: 7 } },
  tokens: { 'https://a.example': 'SECRET-SIGN-IN' },
};
const fresh = { catalogs: {}, clubs: {}, pins: {}, anchors: {} };
const file = () => JSON.parse(JSON.stringify(exportApp(phone, { ...DEFAULTS, theme: 'dark', voice: 'Daniel', alerts: true })));

test('a new device gets everything back: clubs with their keys, lists, seals, gifts, the exact place, settings', () => {
  const got = importApp(fresh, { ...DEFAULTS }, file(), DEFAULTS);
  assert.deepEqual([got.clubs, got.lists], [1, 1]);
  assert.equal(got.local.clubs[CLUB].key, 'club-key');
  assert.equal(got.local.catalogs[LIST].link, `${LIST}#key=k`, 'the pinned key comes along');
  assert.deepEqual([got.local.pins, got.local.recovery], [phone.pins, phone.recovery]);
  assert.deepEqual([got.local.gifts, got.local.anchors, got.local.left], [phone.gifts, phone.anchors, phone.left]);
  assert.deepEqual(got.settings, { ...DEFAULTS, theme: 'dark' }, 'voices and notifications belong to the other device');
});

test('sign-ins never go in the file, nor what can be fetched again', () => {
  const text = JSON.stringify(file());
  for (const no of ['SECRET-SIGN-IN', 'items', 'checked', 'seen', 'Daniel']) assert.ok(!text.includes(no), no);
});

test('adding a file never replaces what is here: a remembered seal, a club key, a changed setting', () => {
  const here = { ...fresh, pins: { 'urn:a': ['MINE'] }, catalogs: { [CLUB]: { link: CLUB, name: 'Mine' } }, clubs: { [CLUB]: { address: 'https://clubs.example/c/482913/', key: 'my-key' } }, anchors: { 'https://a.example/novel.json': { entry: 'c9' } } };
  const got = importApp(here, { ...DEFAULTS, theme: 'sepia' }, file(), DEFAULTS);
  assert.deepEqual(got.local.pins, { 'urn:a': ['MINE'], 'urn:b': ['KEY-B'] });
  assert.equal(got.local.recovery['urn:a'], undefined, 'nor a spare for a seal that isn’t the same one');
  assert.equal(got.local.clubs[CLUB].key, 'my-key');
  assert.equal(got.local.anchors['https://a.example/novel.json'].entry, 'c9');
  assert.equal(got.settings.theme, 'sepia');
  assert.equal(got.clubs, 0);
  const twice = importApp(got.local, got.settings, file(), DEFAULTS);
  assert.deepEqual(twice.local, got.local, 'the same file again changes nothing');
});

test('a club or list that was left stays left, unless the reader has it again here', () => {
  const got = importApp({ ...fresh, catalogs: { 'https://old.example/catalog.json': { link: 'x', name: 'Back again' } } }, DEFAULTS, file(), DEFAULTS);
  assert.deepEqual(got.local.left, []);
});

test('odd files do no harm', () => {
  for (const bad of [undefined, null, [], 'x', { v: 2 }]) assert.equal(importApp(fresh, DEFAULTS, bad, DEFAULTS).local, fresh);
  const got = importApp(fresh, DEFAULTS, { v: 1, lists: { 'javascript:alert(1)': { link: 'x' }, 'https://ok.example/c.json': { link: 'javascript:alert(1)' } }, clubs: { [CLUB]: { address: 'javascript:alert(1)' } }, seals: { x: 'not-a-list' }, gifts: [{ link: 'javascript:alert(1)' }], spots: { a: { entry: 1 } }, settings: { theme: 5, unknown: true } }, DEFAULTS);
  assert.deepEqual(Object.keys(got.local.catalogs), ['https://ok.example/c.json']);
  assert.equal(got.local.catalogs['https://ok.example/c.json'].link, 'https://ok.example/c.json');
  assert.deepEqual([got.local.clubs, got.local.pins, got.local.gifts, got.local.anchors, got.settings], [{}, {}, undefined, {}, DEFAULTS]);
});

test('what came out of it, in words', () => {
  assert.equal(importWords({}), 'Everything in that file was already here.');
  assert.equal(importWords({ added: 1 }), 'Added 1 story you follow.');
  assert.equal(importWords({ added: 2, marks: 1, clubs: 3 }), 'Added 2 stories you follow, 1 highlight or note and 3 clubs.');
});

test('docs/backup.md describes every part of it', () => {
  assert.match(BACKUP_EXTENSION, /docs\/backup\.md$/);
  const doc = fs.readFileSync(new URL('../docs/backup.md', import.meta.url), 'utf8');
  for (const k of Object.keys(file())) assert.ok(doc.includes(`\`${k}\``), k);
});

test('"this phone", "this tablet" or "this computer"', () => {
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'phone');
  assert.equal(deviceName('Mozilla/5.0 (Linux; Android 14; Pixel 7) Mobile Safari'), 'phone');
  assert.equal(deviceName('Mozilla/5.0 (Linux; Android 13; SM-X200) Safari'), 'tablet');
  assert.equal(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { touchMac: true }), 'tablet');
  assert.equal(deviceName('Mozilla/5.0 (X11; Linux x86_64)'), 'computer');
});
