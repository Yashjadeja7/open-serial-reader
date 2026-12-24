// "The same host" (core 13.1.6): a whole website, or one author's folder on a service many authors share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { homeOf, sameHost } from '../app/js/same-host.js';

const H = 'https://host.example';

test('a website is one host; its neighbours, its subdomains and plain http are others', () => {
  assert.ok(sameHost('https://a.example/novel.json', 'https://a.example/r/key/novel.json'));
  for (const other of ['https://b.example/novel.json', 'https://www.a.example/novel.json', 'http://a.example/novel.json', 'https://a.example:8443/novel.json']) assert.ok(!sameHost('https://a.example/novel.json', other), other);
});

test('on a shared service only the author’s own folder counts', () => {
  assert.ok(sameHost(`${H}/@rhea/fox/novel.json`, `${H}/@rhea/r/key/novel.json`));
  assert.ok(sameHost(`${H}/@rhea/fox/novel.json`, `${H}/@Rhea/r/key/novel.json`), 'large and small letters are one name');
  assert.ok(sameHost(`${H}/@rhea/fox/novel.json`, `${H}/%40rhea/r/key/novel.json`));
  for (const other of [`${H}/@mallory/r/key/novel.json`, `${H}/@rhea-2/novel.json`, `${H}/novel.json`, `${H}/@/novel.json`]) assert.ok(!sameHost(`${H}/@rhea/fox/novel.json`, other), other);
});

test('other spellings of a folder can’t get around it', () => {
  const rhea = homeOf(`${H}/@rhea/novel.json`);
  for (const a of [`${H}//@rhea/x`, `${H}/%2F@rhea/x`, `${H}/a/..%2F@rhea/x`, `${H}/\\@rhea/x`, `${H}/./@rhea/x`]) assert.equal(homeOf(a), rhea, a);
  assert.notEqual(homeOf(`${H}/@rhea/..%2F@mallory/x`), rhea, 'climbing out of her folder leaves it');
});

test('what isn’t an address is never the same as anything', () => {
  for (const a of ['', 'novel.json', undefined, null, 'data:text/plain,x']) assert.ok(!sameHost(a, a), String(a));
});
