// "Something is wrong with this story": who is told, and words that promise nothing the app can't know.
import test from 'node:test';
import assert from 'node:assert/strict';
import { siteOf, sentWords, whoRuns } from '../app/js/report.js';
import { fakeFetch } from './helpers.js';

const at = 'https://host.example/@rhea/fox/novel.json';
const info = (o = {}) => ({ 'https://host.example/.well-known/openserial.json': JSON.stringify({ spec: '1.0', kind: 'account-provider', ...o }) });

test('a site that keeps many authors’ stories has a report page; an author’s own site doesn’t', async () => {
  assert.deepEqual(await siteOf(at, { fetchFile: fakeFetch(info()) }), { host: 'host.example', report: `https://host.example/report?url=${encodeURIComponent(at)}` });
  assert.equal((await siteOf(at, { fetchFile: fakeFetch(info({ report: '/help/report' })) })).report, `https://host.example/help/report?url=${encodeURIComponent(at)}`);
  const own = fakeFetch(info());
  assert.deepEqual(await siteOf('https://host.example/novel.json', { fetchFile: own }), { host: 'host.example', report: null });
  assert.equal(own.calls.length, 0, 'and it isn’t even asked');
});

test('a report page on another website is never opened', async () => {
  for (const report of ['https://evil.example/report', 'javascript:alert(1)', '//evil.example/x']) assert.equal((await siteOf(at, { fetchFile: fakeFetch(info({ report })) })).report, null, report);
  assert.equal((await siteOf(at, { fetchFile: fakeFetch({}) })).report, null);
});

test('who has the report now, and what they can do', () => {
  assert.equal(sentWords({ discover: true, clubs: 0 }).got, 'Sent to the person who runs Discover.');
  assert.equal(sentWords({ discover: true, clubs: 2 }).got, 'Sent to the person who runs Discover and the owners of 2 clubs that list it.');
  assert.match(sentWords({ clubs: 1 }).got, /the owner of one club that lists it/);
  assert.match(sentWords({ operator: true, again: true }).got, /^You already told them today/);
  assert.match(sentWords({ operator: true }).next, /nothing for them to take off/);
  assert.deepEqual(sentWords({ clubs: 0, failed: 'x' }), { got: null, next: null }, 'nobody was told, so nothing is claimed');
  assert.match(sentWords({ discover: true }, { lists: ['Town library'] }).next, /another list: “Town library”/);
});

test('the register that says who runs a website gets the name only', () => {
  assert.equal(whoRuns('host.example'), 'https://lookup.icann.org/en/lookup?name=host.example');
});
