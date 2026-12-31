// Colour and pictures for stories.
//
// Tone: every story lends its page the main colour of its own cover. The colour is worked out on this
// device from a tiny copy of the picture, remembered, and always paired with a text colour that reads
// well on it (at least 4.5:1). If a site doesn't let apps look at the picture, the colour comes from the title.
//
// Art: a story without a cover gets a drawn one, made from its title (same title, same picture).

import { h } from './dom.js';
import { svg } from './icons.js';

const INK = '#111111';
const PAPER = '#ffffff';

export const hashOf = (text) => {
  let n = 2166136261;
  for (const ch of String(text)) n = Math.imul(n ^ ch.codePointAt(0), 16777619) >>> 0;
  return n;
};

// ---------- colour sums ----------

export function hslToRgb([hue, s, l]) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + hue / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)].map((x) => Math.round(x * 255));
}
export function rgbToHsl([r, g, b]) {
  [r, g, b] = [r / 255, g / 255, b / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hue * 60 + 360) % 360, Math.min(1, s), l];
}
export const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// A background from any colour, and the ink that reads on it. The colour moves lighter or darker
// only as far as it must for 4.5:1.
export function toneFrom([hue, s, l]) {
  const light = luminance(hslToRgb([hue, s, l])) > 0.24;
  const ink = luminance(light ? [17, 17, 17] : [255, 255, 255]);
  let level = Math.min(0.86, Math.max(0.12, l));
  for (let i = 0; i < 60 && contrast(luminance(hslToRgb([hue, s, level])), ink) < 4.6; i++) level += light ? 0.01 : -0.01;
  return { back: `rgb(${hslToRgb([hue, s, level]).join(' ')})`, ink: light ? INK : PAPER };
}

// The colour a picture is mostly about: pixels vote for their hue, vivid ones count for more, and
// near-black, near-white and grey count for little.
export function mainColour(pixels) {
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, h: [0, 0], s: 0, l: 0 }));
  let greyWeight = 0;
  let greyL = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const [hue, s, l] = rgbToHsl([pixels[i], pixels[i + 1], pixels[i + 2]]);
    const chroma = s * (1 - Math.abs(2 * l - 1));
    if (chroma < 0.08) {
      greyWeight += 1;
      greyL += l;
      continue;
    }
    const w = 0.15 + chroma;
    const bin = bins[Math.floor(hue / 15) % 24];
    const rad = (hue * Math.PI) / 180;
    bin.weight += w;
    bin.h[0] += Math.cos(rad) * w;
    bin.h[1] += Math.sin(rad) * w;
    bin.s += s * w;
    bin.l += l * w;
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight < greyWeight * 0.06 || !best.weight) return greyWeight ? [0, 0, greyL / greyWeight] : null;
  return [((Math.atan2(best.h[1], best.h[0]) * 180) / Math.PI + 360) % 360, best.s / best.weight, best.l / best.weight];
}

export const toneFromTitle = (title) => toneFrom([PALETTES[hashOf(title) % PALETTES.length].hue, 0.62, 0.36]);

// ---------- reading a cover's colour ----------

const KEY = 'osr.tones';
let saved = null;
function tones() {
  if (saved) return saved;
  try {
    saved = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    saved = {};
  }
  return saved;
}
const pending = new Map();

function look(src) {
  if (pending.has(src)) return pending.get(src);
  const p = new Promise((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => done(null);
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 28;
        c.height = 42;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, 28, 42);
        const colour = mainColour(g.getImageData(0, 0, 28, 42).data);
        if (!colour) return done(null);
        if (/^(data|blob):/.test(src)) return done(colour); // this device's copy: not an address to remember
        const all = tones();
        all[src] = colour.map((x) => Math.round(x * 1000) / 1000);
        const keys = Object.keys(all);
        if (keys.length > 400) for (const k of keys.slice(0, 100)) delete all[k];
        try {
          localStorage.setItem(KEY, JSON.stringify(all));
        } catch {
          /* no room: it is worked out again next time */
        }
        done(colour);
      } catch {
        done(null); // the site doesn't allow looking at the picture
      }
    };
    img.src = src;
  });
  pending.set(src, p);
  return p;
}

const paint = (el, tone) => {
  el.style.setProperty('--tone', tone.back);
  el.style.setProperty('--tone-ink', tone.ink);
};

// Gives an element (class "tone") the story's colour. src: the cover as the page loads it, or null.
// kept: finds this device's own copy of the picture, for when the author's site can't give it.
export function applyTone(el, src, title, kept = async () => null) {
  const known = src && tones()[src];
  paint(el, known ? toneFrom(known) : toneFromTitle(title));
  if (src && !known) look(src).then(async (c) => { const copy = c ? null : await kept(); return c || (copy && look(copy)); }).then((c) => c && paint(el, toneFrom(c)));
  return el;
}

// ---------- drawn covers ----------

const PALETTES = [
  { hue: 8, c: ['#e2301b', '#ffb02e', '#2a0a0f', '#fff1dc'] },
  { hue: 178, c: ['#0f5a5e', '#ffcf5c', '#06282c', '#ff8a3d'] },
  { hue: 256, c: ['#3a1f96', '#ff6d8d', '#150a3f', '#ffd447'] },
  { hue: 44, c: ['#ffc42e', '#1b1712', '#e0481f', '#fff6d8'] },
  { hue: 150, c: ['#12633f', '#d8ff5c', '#071f14', '#ffffff'] },
  { hue: 342, c: ['#d81e5b', '#ffd1c9', '#3b0620', '#ffe45c'] },
  { hue: 212, c: ['#1450a8', '#7fe0ff', '#06193b', '#ffde59'] },
  { hue: 24, c: ['#f2701d', '#fff0d9', '#3b1405', '#173f5f'] },
];

const circle = (cx, cy, r, fill) => svg('circle', { cx, cy, r, fill });
const path = (d, fill) => svg('path', { d, fill });

const MOTIFS = [
  // A low sun over hills
  ([, b, c, d], n) => [circle(150, 176, 78, b), circle(150, 176, 50, d), path(`M0 ${286 - (n % 30)}C70 ${226 + (n % 40)} 120 290 180 262S270 220 300 250V450H0Z`, c)],
  // Rings
  ([, b, c, d], n) => [circle(150, 190, 168, c), circle(150, 190, 128, b), circle(150, 190, 90, c), circle(150, 190, 54, d), circle(150 + (n % 20) - 10, 190, 22, c)],
  // A moon and rain
  ([, b, c, d], n) => [circle(206, 120, 62, b), circle(184, 106, 54, 'var(--a)'), ...Array.from({ length: 9 }, (_, i) => svg('rect', { x: 18 + i * 32, y: 170 + ((n >> i) % 5) * 18, width: 10, height: 74 + ((n >> (i + 2)) % 4) * 20, rx: 5, fill: i % 3 ? c : d }))],
  // Waves
  ([, b, c, d]) => [circle(214, 110, 44, d), ...[0, 1, 2, 3].map((i) => path(`M-20 ${210 + i * 56}C30 ${176 + i * 56} 60 ${176 + i * 56} 100 ${210 + i * 56}S190 ${244 + i * 56} 230 ${210 + i * 56}S300 ${182 + i * 56} 330 ${210 + i * 56}V460H-20Z`, i % 2 ? c : b))],
  // A door with light behind it
  ([, b, c, d]) => [path('M150 96L320 450H-20Z', b), svg('rect', { x: 104, y: 92, width: 92, height: 190, rx: 46, fill: c }), svg('rect', { x: 118, y: 108, width: 64, height: 174, rx: 32, fill: d })],
  // Rays
  ([, b, c, d], n) => [...Array.from({ length: 12 }, (_, i) => svg('path', { d: 'M150 200L132 -120H168Z', fill: i % 2 ? c : b, transform: `rotate(${i * 30 + (n % 30)} 150 200)` })), circle(150, 200, 46, d), circle(150, 200, 24, c)],
];

// The picture, with the title set over it. cls: the size it's shown at (a class from styles.css).
export function drawnCover(title, cls = 'cover') {
  const n = hashOf(title);
  const palette = PALETTES[n % PALETTES.length].c;
  const motif = MOTIFS[(n >>> 5) % MOTIFS.length];
  const longest = Math.max(...String(title).split(/\s+/).map((w) => w.length), 1);
  const art = svg('svg', { viewBox: '0 0 300 450', preserveAspectRatio: 'xMidYMid slice', class: 'art' }, svg('rect', { width: 300, height: 450, fill: palette[0] }), motif(palette, n >>> 9));
  const box = h('div', { class: `${cls} drawn`, 'aria-hidden': 'true' }, art, h('span', { class: 'art-title' }, title));
  box.style.setProperty('--a', palette[0]);
  box.style.setProperty('--fit', String(Math.min(17, Math.max(8, 128 / Math.max(longest, 7)))));
  return box;
}
