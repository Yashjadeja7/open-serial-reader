// "Share as a picture" (quote-card.js): what may go on the card (300 characters from a locked chapter,
// readers 10.2), line breaking, fitting the words, and the layout with the share link on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../app/js/quote-card.js';

// Every character is half the type size wide; the size is read from the font ("400 40px serif").
const sizeOf = (font) => Number(/(\d+)px/.exec(font)[1]);
const measure = (text, font) => [...text].length * sizeOf(font) * 0.5;
const at = (size) => (s) => [...s].length * size * 0.5;

test('locked chapters: at most 300 characters; others up to the card’s limit', () => {
  const long = 'Salt and bells. '.repeat(40).trim(); // 639 characters
  const locked = Q.quoteForCard(long, { access: 'locked' });
  assert.ok([...locked].length <= 300, `${[...locked].length}`);
  assert.ok(locked.endsWith('…'));
  assert.ok(!/\s…$/.test(locked), 'cut at a word, not after a space');
  const free = Q.quoteForCard(long, { access: 'free' });
  assert.ok([...free].length <= Q.CARD_MAX && [...free].length > 300);
  const short = 'A short line.';
  assert.equal(Q.quoteForCard(short, { access: 'locked' }), short);
  assert.equal(Q.quoteForCard('  two  spaces\n\n\n\nand   lines ', {}), 'two spaces\n\nand lines');
  assert.equal(Q.quoteForCard('', {}), '');
  const emoji = '🔔'.repeat(400);
  assert.ok([...Q.quoteForCard(emoji, { access: 'locked' })].length <= 300, 'counted in characters, not code units');
});

test('lines: words wrap, paragraph breaks stay, words too long are broken', () => {
  assert.deepEqual(Q.wrapLines('the tide went out', 10 * 5, at(10)), ['the tide', 'went out']);
  assert.deepEqual(Q.wrapLines('one\ntwo', 1000, at(10)), ['one', 'two']);
  assert.deepEqual(Q.wrapLines('one\n\ntwo', 1000, at(10)), ['one', '', 'two'], 'an empty line between paragraphs');
  assert.deepEqual(Q.wrapLines('abcdefghij', 4 * 5, at(10)), ['abcd', 'efgh', 'ij']);
  assert.deepEqual(Q.wrapLines('潮が引くと、鐘が見えた。', 5 * 5, at(10)), ['潮が引くと', '、鐘が見え', 'た。']);
  for (const line of Q.wrapLines('Maren had been told her whole life never to walk past the posts.', 120, at(10))) assert.ok(at(10)(line) <= 120, line);
});

test('fitting: the biggest size that fits, else the smallest with …', () => {
  const small = Q.fitQuote('Short.', { width: 900, height: 600, measureAt: (s, size) => at(size)(s) });
  assert.equal(small.size, 72);
  assert.equal(small.cut, false);
  const text = 'word '.repeat(300).trim();
  const big = Q.fitQuote(text, { width: 900, height: 600, measureAt: (s, size) => at(size)(s) });
  assert.equal(big.cut, true);
  assert.equal(big.size, 32);
  assert.ok(big.lines.length * 32 * 1.38 <= 600);
  assert.ok(big.lines.at(-1).endsWith('…'));
  const mid = Q.fitQuote('word '.repeat(40).trim(), { width: 900, height: 600, measureAt: (s, size) => at(size)(s) });
  assert.ok(mid.size < 72 && mid.size > 32 && !mid.cut, String(mid.size));
});

test('the card: quote, chapter, novel and author, and the share link, all inside the margins', () => {
  const link = 'https://saltlantern.example/#entry=low-tide&paragraph=5';
  const layout = Q.layoutCard({ quote: 'It was not nothing. It was the rim of a bell.', source: 'Chapter 1: Low Tide', novel: 'The Salt Lantern', by: 'Tamsin Vale', link }, { fonts: { serif: 'serif', ui: 'sans-serif' }, measure });
  const texts = layout.items.map((i) => i.text);
  assert.ok(texts.includes('saltlantern.example/#entry=low-tide&paragraph=5'), 'the link, without https://');
  assert.ok(texts.includes('The Salt Lantern · Tamsin Vale'));
  assert.ok(texts.includes('— Chapter 1: Low Tide'));
  assert.ok(texts.some((t) => t.startsWith('It was not nothing.')));
  const inner = Q.CARD.width - Q.CARD.pad * 2;
  for (const it of layout.items) {
    assert.ok(measure(it.text, it.font) <= inner, `too wide: ${it.text}`);
    assert.ok(it.y > Q.CARD.pad && it.y <= Q.CARD.height - Q.CARD.pad, `outside: ${it.text} at ${it.y}`);
  }
  const quoteLines = layout.items.filter((i) => /serif$/.test(i.font) && !/sans/.test(i.font));
  const footer = layout.items.filter((i) => /sans-serif$/.test(i.font));
  assert.ok(Math.max(...quoteLines.map((i) => i.y)) < Math.min(...footer.map((i) => i.y)), 'the quote stays above the footer');
  assert.equal(Q.cardFileName('Café Ödön: The Return!'), 'quote-cafe-odon-the-return.png');
  assert.equal(Q.cardFileName(''), 'quote-quote.png');
});

test('paragraphs stand apart, lines of a verse stay together, and the gap counts when fitting', () => {
  const card = (quote) => Q.layoutCard({ quote, source: '', novel: 'N', by: '', link: 'https://x.example/' }, { fonts: { serif: 'serif', ui: 'sans-serif' }, measure });
  const steps = (quote) => {
    const ys = card(quote).items.filter((i) => / serif$/.test(i.font)).map((i) => i.y);
    return ys.slice(1).map((y, i) => Math.round((y - ys[i]) / (72 * 1.38) * 100) / 100);
  };
  assert.deepEqual(steps('One.\nTwo.\n\nThree.'), [1, 1.5]);
  assert.ok(card('One.\n\nTwo.').items.every((i) => i.text), 'nothing empty is drawn');
  const text = Array(8).fill('Short.').join('\n\n');
  const fit = Q.fitQuote(text, { width: 900, height: 600, measureAt: (s, size) => at(size)(s) });
  assert.ok(!fit.cut && fit.size === 36 && 11.5 * fit.size * 1.38 <= 600, `8 lines and 7 gaps at ${fit.size}`);
  const cut = Q.fitQuote(Array(60).fill('Short.').join('\n\n'), { width: 900, height: 600, measureAt: (s, size) => at(size)(s) });
  assert.ok(cut.cut && cut.lines.at(-1) === 'Short.…', cut.lines.at(-1));
  assert.ok(cut.lines.reduce((n, l) => n + (l ? 1 : 0.5), 0) * 32 * 1.38 <= 600);
});

test('drawing: the background, the quote mark and each line, right-to-left when the novel is', () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => calls.push([k, ...a])), set: (t, k, v) => ((t[k] = v), calls.push(['set', k, v]), true) });
  const layout = Q.layoutCard({ quote: 'مرحبا', source: '', novel: 'رواية', by: '', link: 'https://x.example/', rtl: true }, { fonts: { serif: 'serif', ui: 'sans-serif' }, measure });
  Q.drawCard(ctx, layout, Q.STYLES.night);
  assert.deepEqual(calls.find((c) => c[0] === 'fillRect'), ['fillRect', 0, 0, 1080, 1350]);
  assert.ok(calls.some((c) => c[0] === 'set' && c[1] === 'direction' && c[2] === 'rtl'));
  const texts = calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
  assert.deepEqual(texts.slice(1).sort(), ['x.example/', 'رواية', 'مرحبا'].sort());
  assert.ok(calls.filter((c) => c[0] === 'fillText').every((c) => c[2] === 1080 - 96 || c[1] === '”'));
});
