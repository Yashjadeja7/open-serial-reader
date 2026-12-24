// The text renderer must pass every case in the shared text vectors (app-maker guide, step 4).
// Two checks per case:
//   1. our copy of the reference parser still gives exactly the reference HTML (the port is faithful)
//   2. the app's real view code (text-view.js) builds the same structure
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse, parseNote, render } from '../app/js/lib/serial-markdown.js';
import { buildText, buildNote, buildBlocks } from '../app/js/text-view.js';
import { fakeDocument, toHtml, walk } from './fake-dom.js';

const VECTORS = JSON.parse(fs.readFileSync(new URL('./vectors/serial-markdown.json', import.meta.url), 'utf8'));
const linkRel = (html) => html.replace(/ rel="nofollow noopener"/g, '');

test('vectors file: has text and note cases', () => {
  assert.ok(VECTORS.text.length >= 70 && VECTORS.notes.length >= 6);
});

// If the spec repo sits next to this one, make sure our copy of the vectors is up to date.
test('vectors file: same as the spec repo copy (skipped if the spec repo is not next to this one)', (t) => {
  const spec = new URL('../../Web novel/tests/vectors/serial-markdown.json', import.meta.url);
  if (!fs.existsSync(spec)) return t.skip('spec repo not found');
  assert.deepEqual(JSON.parse(fs.readFileSync(spec, 'utf8')), VECTORS);
});

for (const c of VECTORS.text) {
  test(`text: ${c.name}`, () => {
    assert.equal(render(parse(c.input)), c.html, 'reference parser');
    assert.equal(toHtml(buildText(fakeDocument, c.input)), c.html, 'app view');
  });
}
for (const c of VECTORS.notes) {
  test(`notes: ${c.name}`, () => {
    assert.equal(render(parseNote(c.input)), c.html, 'reference parser');
    assert.equal(toHtml(buildNote(fakeDocument, c.input)), linkRel(c.html), 'app view');
  });
}

test('safety: no vector ever produces a script, an event handler or a style element', () => {
  for (const c of [...VECTORS.text, ...VECTORS.notes]) {
    for (const n of walk(buildText(fakeDocument, c.input))) {
      if (!n.tagName) continue;
      assert.ok(['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'HR', 'IMG', 'BR', 'EM', 'STRONG', 'U', 'RUBY', 'RT'].includes(n.tagName), `${c.name}: ${n.tagName}`);
      for (const [k] of n.attrs) assert.ok(!/^on/i.test(k) && k !== 'style', `${c.name}: attribute ${k}`);
    }
  }
});

test('safety: <script> in a chapter is shown as text', () => {
  const html = toHtml(buildText(fakeDocument, '<script>alert(1)</script>'));
  assert.equal(html, '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
});

test('pictures: resolved against the chapter address and kept on its host', () => {
  const [img] = buildText(fakeDocument, '![A bell](images/bell.svg)', { chapterAddress: 'https://saltlantern.example/chapters/001.md' });
  assert.equal(img.getAttribute('src'), 'https://saltlantern.example/chapters/images/bell.svg');
  assert.equal(img.getAttribute('alt'), 'A bell');
});

test('pictures: a picture block that resolves to another host is shown as text', () => {
  // The parser already refuses these; the view checks again after resolving (text 5.3).
  const blocks = [{ type: 'image', alt: 'x', src: '//evil.example/a.png' }];
  const [el] = buildBlocks(fakeDocument, blocks, { chapterAddress: 'https://saltlantern.example/c/1.md' });
  assert.equal(el.tagName, 'P');
  assert.equal(el.textContent, '![x](//evil.example/a.png)');
});

test('pictures: the test-host mapping only changes what <img> loads', () => {
  const [img] = buildText(fakeDocument, '![A bell](bell.png)', { chapterAddress: 'https://h.example/c/1.md', imageSrc: (a) => a.replace('https://h.example', '/sites/h.example') });
  assert.equal(img.getAttribute('src'), '/sites/h.example/c/bell.png');
});

test('pictures: turned off shows the description; GIFs wait for a tap under reduced motion', () => {
  const [off] = buildText(fakeDocument, '![A bell](bell.png)', { pictures: false });
  assert.equal(off.textContent, '[Picture: A bell]');
  const [held] = buildText(fakeDocument, '![Waves](waves.gif)', { holdAnimated: true });
  assert.equal(held.children[0].tagName, 'BUTTON');
});

test('paragraph numbers skip scene breaks (text §4)', () => {
  const els = buildText(fakeDocument, 'One\n\n* * *\n\n# Two\n\n> Three\n\n![Four](f.png)');
  assert.deepEqual(els.map((e) => e.getAttribute('data-paragraph')), ['1', null, '2', '3', '4']);
});

test('note links show their domain and open outside the reader', () => {
  const [p] = buildNote(fakeDocument, 'See [the community](https://community.example/x).');
  const a = p.children.find((c) => c.tagName === 'A');
  assert.equal(a.getAttribute('target'), '_blank');
  assert.match(a.getAttribute('rel'), /noopener/);
  assert.match(p.textContent, /\(community\.example\)/);
});
