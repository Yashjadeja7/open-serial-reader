// "Preview in Serial Reader": the messages between a writing desk and this app (app/js/preview.js),
// and novels being previewed reading from the device first (app/js/service.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { judgePreviewMessage, trustedDesks, writingDesk, readyMessage, openedMessage, failedMessage, PREVIEW, MAX_PREVIEW_BYTES } from '../app/js/preview.js';
import { DEFAULT_CONFIG, withDefaults } from '../app/js/config.js';
import { getFile, setPreviewNovels } from '../app/js/service.js';
import { cacheFile } from '../app/js/store.js';

const desk = { name: 'the desk window' };
const DESK = 'https://desk.example.org';
const bundle = (extra = {}) => ({ type: PREVIEW.bundle, version: 1, name: 'lanterns.zip', bytes: new ArrayBuffer(16), ...extra });
const event = (data, { source = desk, origin = DESK } = {}) => ({ data, source, origin });
const judge = (ev, opts = {}) => judgePreviewMessage(ev, { opener: desk, trusted: trustedDesks({ authorApp: `${DESK}/` }), ...opts });

test('the messages this app sends have the agreed shapes', () => {
  assert.deepEqual(readyMessage(), { type: 'open-serial/preview-ready', version: 1 });
  assert.deepEqual(openedMessage(), { type: 'open-serial/preview-opened', version: 1 });
  assert.deepEqual(failedMessage('The novel file was missing or empty.'), { type: 'open-serial/preview-failed', version: 1, reason: 'The novel file was missing or empty.' });
  assert.equal(failedMessage('x'.repeat(1000)).reason.length, 300);
  assert.equal(failedMessage().reason, 'Something went wrong.');
});

test('only a preview from the window that opened this one counts', () => {
  assert.equal(judge(event(bundle()), { opener: null }).action, 'ignore', 'no opener at all');
  assert.equal(judge(event(bundle(), { source: { other: true } })).action, 'ignore', 'another window');
  assert.equal(judge(event(bundle(), { source: null })).action, 'ignore');
  assert.equal(judge(null).action, 'ignore');
  for (const data of [null, 'hello', 42, { type: PREVIEW.ready, version: 1 }, { type: 'something-else' }, { ...bundle(), type: 'open-serial/preview-bundles' }]) {
    assert.equal(judge(event(data)).action, 'ignore', JSON.stringify(data));
  }
  // A page with no web address of its own can't be named or answered.
  for (const origin of ['null', '', undefined, 'file://', 'https://desk.example.org/path']) assert.equal(judge({ data: bundle(), source: desk, origin }).action, 'ignore', String(origin));
});

test('a preview that cannot be used is refused, with plain words for the writing desk', () => {
  const refused = (data, opts) => {
    const v = judge(event(data, opts));
    assert.equal(v.action, 'refuse');
    assert.equal(v.origin, opts?.origin || DESK);
    assert.ok(v.reason.length > 10 && !/json|url|spec/i.test(v.reason), v.reason);
    return v.reason;
  };
  assert.match(refused(bundle({ version: 2 })), /version/);
  assert.match(refused(bundle({ version: '1' })), /version/);
  for (const bytes of [undefined, null, 'UEsDBA==', new Uint8Array(8), [1, 2, 3], new ArrayBuffer(0)]) assert.match(refused(bundle({ bytes })), /missing or empty/);
  assert.match(refused(bundle(), { origin: 'http://desk.example.org' }), /https/, 'plain http only on this computer');
  const big = judgePreviewMessage(event(bundle({ bytes: new ArrayBuffer(2048) })), { opener: desk, maxBytes: 1024 });
  assert.equal(big.action, 'refuse');
  assert.match(big.reason, /too big/);
  assert.equal(MAX_PREVIEW_BYTES, 50 * 1024 * 1024);
});

test('previews from the writing desk this app is set up with open straight away; others ask first', () => {
  const ok = judge(event(bundle()));
  assert.equal(ok.action, 'open');
  assert.equal(ok.trusted, true);
  assert.equal(ok.origin, DESK);
  assert.equal(ok.name, 'lanterns.zip');
  assert.equal(ok.bytes.byteLength, 16);

  const other = judge(event(bundle(), { origin: 'https://someone-else.example' }));
  assert.equal(other.action, 'open');
  assert.equal(other.trusted, false, 'a desk this app was not set up with: ask the reader');

  const local = judge(event(bundle(), { origin: 'http://127.0.0.1:5190' }));
  assert.equal(local.action, 'open', 'a desk on this computer');
  assert.equal(local.trusted, false);

  // Other desks named in config.json (authorApps) are trusted too; the path and port matter as an origin.
  const trusted = trustedDesks({ authorApp: 'https://desk.example.org/app/', authorApps: ['http://localhost:5190/', 'https://second.example/', 'javascript:alert(1)', 'http://plain.example/', 42] });
  assert.deepEqual([...trusted].sort(), ['http://localhost:5190', 'https://desk.example.org', 'https://second.example']);
  assert.equal(judgePreviewMessage(event(bundle(), { origin: 'https://second.example' }), { opener: desk, trusted }).trusted, true);
  assert.equal(judgePreviewMessage(event(bundle(), { origin: 'https://second.example:8443' }), { opener: desk, trusted }).trusted, false);
  assert.equal(trustedDesks({}).size, 0);
  assert.equal(trustedDesks({ authorApp: null, authorApps: 'https://x.example/' }).size, 0);

  // The name is only used as a label; anything odd becomes a plain one.
  assert.equal(judge(event(bundle({ name: '../../evil.zip' }))).name, 'preview.zip');
  assert.equal(judge(event(bundle({ name: 42 }))).name, 'preview.zip');
});

test('"Write your own story" goes to the writing desk from the settings, and is hidden without one', () => {
  assert.equal(writingDesk(withDefaults(null)), DEFAULT_CONFIG.authorApp);
  assert.equal(writingDesk(withDefaults({ authorApp: 'https://desk.example.org' })), 'https://desk.example.org/');
  assert.equal(writingDesk(withDefaults({ authorApp: null })), null);
  for (const bad of ['javascript:alert(1)', 'http://desk.example.org/', 'not a link', 7]) assert.equal(writingDesk({ authorApp: bad }), null, String(bad));
  assert.equal(writingDesk({}), null);
});

test('a novel being previewed reads from this device first, even where an older version is online', async () => {
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return new Response('{"online": true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const novel = 'https://preview.example/lanterns/novel.json';
    await cacheFile(novel, '{"preview": true}', { novel, preview: true });
    await cacheFile('https://preview.example/lanterns/chapters/001.md', 'Chapter one, not uploaded yet', { novel, preview: true });

    setPreviewNovels([novel]);
    const got = await getFile(novel);
    assert.equal(got.text, '{"preview": true}');
    assert.equal(got.preview, true);
    assert.equal((await getFile('https://preview.example/lanterns/chapters/001.md')).text, 'Chapter one, not uploaded yet');
    assert.deepEqual(asked, [], 'the host was not asked');
    // Files the preview didn't bring, and other novels, still come from their hosts.
    assert.equal((await getFile('https://preview.example/lanterns/chapters/002.md')).text, '{"online": true}');
    assert.equal((await getFile('https://preview.example/other/novel.json')).preview, undefined);
    assert.equal(asked.length, 2);

    setPreviewNovels([]);
    const live = await getFile(novel);
    assert.equal(live.text, '{"online": true}', 'after "Stop previewing" the online version shows again');
    assert.equal(live.preview, undefined);
  } finally {
    globalThis.fetch = realFetch;
    setPreviewNovels([]);
  }
});

test('pictures from a novel file are kept on the device, to show when the author\'s site has none yet', async () => {
  const { pictureData, MAX_PICTURE_BYTES } = await import('../app/js/pictures.js');
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(pictureData('chapters/images/rabbit.PNG', png), 'data:image/png;base64,iVBORw0KGgo=');
  assert.match(pictureData('cover.svg', new TextEncoder().encode('<svg/>')), /^data:image\/svg\+xml;base64,PHN2Zy8\+$/);
  const big = new Uint8Array(200000).fill(65);
  assert.equal(atob(pictureData('big.webp', big).split(',')[1]).length, big.length, 'long pictures are converted in pieces');
  for (const name of ['novel.json', 'chapters/001.md', 'notes.txt', 'noextension']) assert.equal(pictureData(name, png), null, name);
  assert.equal(pictureData('huge.jpg', new Uint8Array(MAX_PICTURE_BYTES + 1)), null, 'too big to keep');
});
