// Step 1: opening every kind of link (core 12.2), with a pretend internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLink, findDiscoveryLinks, versionProblem } from '../app/js/open-link.js';
import { fakeFetch, exampleSites, specExamplesAvailable } from './helpers.js';

const skip = !specExamplesAvailable() && 'spec repo examples not found';

test('discovery tag: found in <head>, resolved against the page, other tags ignored', () => {
  const html = `<html><head>
    <link rel="stylesheet" href="a.css">
    <link rel="alternate" type="application/rss+xml" href="/other.xml">
    <link title="T" href='/novel.json' type="application/vnd.openserial+json" rel="alternate">
    </head><body><link rel="alternate" type="application/vnd.openserial+json" href="/body-only.json"></body></html>`;
  assert.deepEqual(findDiscoveryLinks(html, 'https://h.example/books/'), [{ address: 'https://h.example/novel.json', title: 'T' }]);
});

test('discovery tag pointing at javascript: or plain http is ignored', () => {
  const html = '<head><link rel="alternate" type="application/vnd.openserial+json" href="javascript:alert(1)"><link rel="alternate" type="application/vnd.openserial+json" href="http://h.example/n.json"></head>';
  assert.deepEqual(findDiscoveryLinks(html, 'https://h.example/'), []);
});

test('version: 1.x is read, 2.0 needs a newer app, nonsense is unreadable', () => {
  assert.equal(versionProblem({ spec: '1.0' }), null);
  assert.equal(versionProblem({ spec: '1.7' }), null);
  assert.equal(versionProblem({ spec: '2.0' }), 'needs-update');
  assert.equal(versionProblem({}), 'unreadable');
});

test('an author web page -> the novel', { skip }, async () => {
  const r = await openLink('https://saltlantern.example/', { fetchFile: fakeFetch(exampleSites()) });
  assert.equal(r.type, 'novel');
  assert.equal(r.address, 'https://saltlantern.example/novel.json');
  assert.equal(r.novel.title, 'The Salt Lantern');
});

test('a link typed without https:// still works', { skip }, async () => {
  const r = await openLink('saltlantern.example/', { fetchFile: fakeFetch(exampleSites()) });
  assert.equal(r.type, 'novel');
});

test('a novel file, an author profile', { skip }, async () => {
  const fetchFile = fakeFetch(exampleSites());
  assert.equal((await openLink('https://saltlantern.example/novel.json', { fetchFile })).type, 'novel');
  const a = await openLink('https://tamsinvale.example/author.json', { fetchFile });
  assert.equal(a.type, 'author');
  assert.equal(a.profile.name, 'Tamsin Vale');
});

test('a share link opens the chapter and paragraph; broken # parts are ignored', { skip }, async () => {
  const fetchFile = fakeFetch(exampleSites());
  const r = await openLink('https://saltlantern.example/#entry=second-path&paragraph=12', { fetchFile });
  assert.equal(r.entry, 'second-path');
  assert.equal(r.paragraph, 12);
  const odd = await openLink('https://saltlantern.example/#paragraph=nope&zzz=1', { fetchFile });
  assert.equal(odd.type, 'novel');
  assert.equal(odd.entry, undefined);
  assert.equal(odd.paragraph, undefined);
});

test('a Follow link; javascript: after the prefix is refused', { skip }, async () => {
  const fetchFile = fakeFetch(exampleSites());
  assert.equal((await openLink('web+openserial:https://saltlantern.example/novel.json', { fetchFile })).type, 'novel');
  assert.equal((await openLink('web+openserial:javascript:alert(1)', { fetchFile })).error, 'unsupported-link');
});

test('a personal link: follows the PUBLIC address and keeps the personal link separately', { skip }, async () => {
  const r = await openLink('https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json', { fetchFile: fakeFetch(exampleSites()) });
  assert.equal(r.address, 'https://saltlantern.example/novel.json');
  assert.equal(r.privateAddress, 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json');
  assert.equal(r.novel.title, 'The Salt Lantern');
});

test('a fake personal link on another host is refused (monetization 6.3)', async () => {
  const fetchFile = fakeFetch({
    'https://evil.example/r/x/novel.json': JSON.stringify({ spec: '1.0', kind: 'novel', private: true, public: 'https://saltlantern.example/novel.json', self: 'https://evil.example/r/x/novel.json', entries: [] }),
  });
  assert.equal((await openLink('https://evil.example/r/x/novel.json', { fetchFile })).error, 'private-host-mismatch');
});

test('the fetched address is kept, whatever `self` claims (core 2.2.1)', async () => {
  const fetchFile = fakeFetch({ 'https://copy.example/novel.json': JSON.stringify({ spec: '1.0', kind: 'novel', self: 'https://saltlantern.example/novel.json', title: 'X', entries: [] }) });
  assert.equal((await openLink('https://copy.example/novel.json', { fetchFile })).address, 'https://copy.example/novel.json');
});

test('problems come back as plain codes', async () => {
  const fetchFile = fakeFetch({
    'https://a.example/gone.json': { status: 410 },
    'https://a.example/new.json': JSON.stringify({ spec: '2.0', kind: 'novel' }),
    'https://a.example/odd.json': JSON.stringify({ spec: '1.0', kind: 'podcast' }),
    'https://a.example/bad.json': '{ not json',
    'https://a.example/page/': { type: 'text/html', text: '<html><head></head></html>' },
  });
  assert.equal((await openLink('', { fetchFile })).error, 'empty');
  assert.equal((await openLink('ftp://a.example/x', { fetchFile })).error, 'not-a-link');
  assert.equal((await openLink('http://a.example/x', { fetchFile })).error, 'not-a-link');
  assert.equal((await openLink('https://a.example/missing.json', { fetchFile })).error, 'not-found');
  assert.equal((await openLink('https://a.example/gone.json', { fetchFile })).error, 'gone');
  assert.equal((await openLink('https://a.example/new.json', { fetchFile })).error, 'needs-update');
  assert.equal((await openLink('https://a.example/odd.json', { fetchFile })).error, 'unsupported-link');
  assert.equal((await openLink('https://a.example/bad.json', { fetchFile })).error, 'unreadable');
  assert.equal((await openLink('https://a.example/page/', { fetchFile })).error, 'no-novel-on-page');
});

test('a reading list opens as a list', async () => {
  const fetchFile = fakeFetch({ 'https://l.example/list.json': JSON.stringify({ spec: '1.0', kind: 'list', title: 'L', items: [] }) });
  assert.equal((await openLink('https://l.example/list.json', { fetchFile })).type, 'list');
});
