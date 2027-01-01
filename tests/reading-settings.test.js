// How chapters look (reading-settings.js): themes, fonts, sizes, spacing, scroll or pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { READING_DEFAULTS, THEMES, FONTS, THEME_COLORS, normalizeReading, stepSetting, readingStyle, shownTheme, isDarkTheme, percent, changedFromDefaults, LIMITS } from '../app/js/reading-settings.js';

test('defaults: device colours, book font, 100%, comfortable spacing, medium width, scrolling', () => {
  assert.deepEqual(normalizeReading({}), READING_DEFAULTS);
  assert.deepEqual(READING_DEFAULTS, { theme: 'system', font: 'book', textSize: 1, lineHeight: 1.7, width: 'medium', paragraphs: 'spaced', justify: false, layout: 'scroll', comicPages: 'auto' });
});

test('five themes and four fonts; each theme has a bar colour that matches the stylesheet', () => {
  assert.deepEqual(THEMES.map((t) => t.value), ['system', 'light', 'sepia', 'dark', 'black']);
  assert.deepEqual(FONTS.map((f) => f.value), ['book', 'modern', 'legible', 'device']);
  const css = fs.readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  for (const [theme, colour] of Object.entries(THEME_COLORS)) {
    const block = theme === 'light' ? css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {'))) : css.slice(css.indexOf(`:root[data-theme='${theme}'] {`));
    assert.match(block.slice(0, 400), new RegExp(`--bg: ${colour}`), theme);
  }
  // Fonts come from the device only: no web fonts are ever downloaded.
  // Fonts come only from the app's own fonts/ folder, never another site.
  const fonts = [...css.matchAll(/url\(['"]?([^'")]+\.(?:woff2?|ttf|otf))/g)].map((m) => m[1]);
  assert.ok(fonts.length);
  for (const f of fonts) {
    assert.match(f, /^fonts\/[a-z-]+\.woff2$/);
    assert.ok(fs.existsSync(new URL(`../app/${f}`, import.meta.url)), f);
  }
});

test('saved settings from older versions or edited by hand become valid settings', () => {
  const r = normalizeReading({ theme: 'purple', font: 'comic', textSize: 9, lineHeight: 'tall', width: 'huge', paragraphs: 'x', justify: 'yes', layout: 'scrolll' });
  assert.deepEqual(r, { ...READING_DEFAULTS, textSize: LIMITS.textSize.max });
  assert.equal(normalizeReading({ textSize: 0.1 }).textSize, LIMITS.textSize.min);
  assert.equal(normalizeReading({ textSize: 1.23 }).textSize, 1.25, 'snapped to a whole step');
  assert.equal(normalizeReading({ lineHeight: 1.7000000001 }).lineHeight, 1.7);
  assert.equal(normalizeReading({ theme: 'black', layout: 'pages', justify: true, paragraphs: 'indented' }).layout, 'pages');
});

test('A− and A+ move one step and stop at the limits', () => {
  assert.equal(stepSetting({ textSize: 1 }, 'textSize', 1), 1.1);
  assert.equal(stepSetting({ textSize: 1 }, 'textSize', -1), 0.9);
  assert.equal(stepSetting({ textSize: LIMITS.textSize.max }, 'textSize', 1), LIMITS.textSize.max);
  assert.equal(stepSetting({ lineHeight: 1.7 }, 'lineHeight', 1), 1.75);
  assert.equal(stepSetting({ lineHeight: LIMITS.lineHeight.min }, 'lineHeight', -1), LIMITS.lineHeight.min);
  assert.equal(percent(1.1), '110%');
});

test('settings become CSS variables and page attributes', () => {
  const { vars, attrs } = readingStyle({ theme: 'sepia', font: 'legible', textSize: 1.2, lineHeight: 2, width: 'wide', paragraphs: 'indented', justify: true, layout: 'pages' });
  assert.equal(vars['--text-scale'], '1.2');
  assert.match(vars['--read-font'], /^Verdana, Tahoma/);
  assert.equal(vars['--read-leading'], '2');
  assert.equal(vars['--measure'], '46rem');
  assert.deepEqual(attrs, { 'data-theme': 'sepia', 'data-paragraphs': 'indented', 'data-justify': 'on', 'data-layout': 'pages' });
  const plain = readingStyle({});
  assert.equal(plain.attrs['data-theme'], null, '"same as my device" leaves the choice to the device');
  assert.equal(plain.attrs['data-justify'], null);
});

test('the theme showing, for the one-tap light/dark switch', () => {
  assert.equal(shownTheme('system', true), 'dark');
  assert.equal(shownTheme('system', false), 'light');
  assert.equal(shownTheme('sepia', true), 'sepia');
  assert.ok(isDarkTheme('black') && isDarkTheme('dark') && !isDarkTheme('sepia'));
});

test('"Reset to defaults" is offered only when something changed', () => {
  assert.deepEqual(changedFromDefaults({}), []);
  assert.deepEqual(changedFromDefaults({ font: 'modern', layout: 'pages', showAdult: true }), ['font', 'layout']);
});
