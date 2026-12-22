// Story colours (app/js/art.js): text on a story's colour must always be readable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toneFrom, toneFromTitle, mainColour, contrast, luminance, rgbToHsl, hslToRgb } from '../app/js/art.js';

const parts = (c) => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g).map(Number));
const ratio = (tone) => contrast(luminance(parts(tone.back)), luminance(parts(tone.ink)));

test('every colour a cover can have gives a tone with text of at least 4.5:1 on it', () => {
  for (let hue = 0; hue < 360; hue += 6) for (const s of [0, 0.3, 0.7, 1]) for (const l of [0.02, 0.2, 0.4, 0.6, 0.8, 0.98]) assert.ok(ratio(toneFrom([hue, s, l])) >= 4.5, `${hue} ${s} ${l}: ${ratio(toneFrom([hue, s, l]))}`);
  for (const t of ['The Salt Lantern', 'नमक की लालटेन', '', 'A']) assert.ok(ratio(toneFromTitle(t)) >= 4.5, t);
});

test('the main colour is the lively one, not the paper around it', () => {
  const pixels = [];
  for (let i = 0; i < 100; i++) pixels.push(...(i < 60 ? [250, 250, 248, 255] : [200, 30, 30, 255]));
  const [hue] = mainColour(new Uint8ClampedArray(pixels));
  assert.ok(hue < 12 || hue > 348, String(hue));
});

test('colour conversions agree both ways', () => {
  for (const rgb of [[12, 200, 90], [0, 0, 0], [255, 224, 46]]) assert.deepEqual(hslToRgb(rgbToHsl(rgb)).map(Math.round), rgb);
});
