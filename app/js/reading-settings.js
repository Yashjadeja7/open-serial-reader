// How chapters look: theme, font, sizes, spacing and scroll or page-turn. Plain functions, so the rules
// are tested without a browser; app.js applies them to the page as CSS variables and data attributes.
// Book and Modern use the app's own fonts (fonts/, kept offline with the rest of the app); every choice is
// a list that ends in fonts the device has.

export const THEMES = [
  { value: 'system', label: 'Same as my device' },
  { value: 'light', label: 'Light' },
  { value: 'sepia', label: 'Sepia' },
  { value: 'dark', label: 'Dark' },
  { value: 'black', label: 'Black' },
];

// The colour of the browser's own bars for each theme (meta theme-color); matches --bg in styles.css.
export const THEME_COLORS = { light: '#ffffff', sepia: '#f6ecd6', dark: '#101013', black: '#000000' };

export const FONTS = [
  { value: 'book', label: 'Book', stack: "'Literata', 'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif" },
  { value: 'modern', label: 'Modern', stack: "'Figtree', system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif" },
  // Wide letters, open shapes and clear differences between I, l and 1: often easier with dyslexia.
  { value: 'legible', label: 'Easy to read', stack: "Verdana, Tahoma, 'Atkinson Hyperlegible', 'Trebuchet MS', 'DejaVu Sans', sans-serif" },
  { value: 'device', label: 'Device', stack: 'ui-serif, serif' },
];

export const WIDTHS = [
  { value: 'narrow', label: 'Narrow', rem: 32 },
  { value: 'medium', label: 'Medium', rem: 38 },
  { value: 'wide', label: 'Wide', rem: 46 },
];

export const LIMITS = {
  textSize: { min: 0.8, max: 1.8, step: 0.05 },
  lineHeight: { min: 1.3, max: 2.2, step: 0.05 },
};

export const READING_DEFAULTS = {
  theme: 'system',
  font: 'book',
  textSize: 1,
  lineHeight: 1.7,
  width: 'medium',
  paragraphs: 'spaced', // spaced | indented
  justify: false,
  layout: 'scroll', // scroll | pages
  comicPages: 'auto', // auto | one | scroll: a comic with pages (two side by side where they fit)
};

const oneOf = (value, list, fallback) => (list.some((x) => x.value === value) ? value : fallback);
// Inside the limits, on a whole step (so 1.7000000001 doesn't happen), rounded to hundredths.
const clampStep = (value, { min, max, step }, fallback) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const stepped = Math.round((Math.min(max, Math.max(min, n)) - min) / step) * step + min;
  return Math.round(stepped * 100) / 100;
};

// Any saved settings (possibly from an older version, or hand-edited) -> valid reading settings.
export function normalizeReading(s = {}) {
  return {
    theme: oneOf(s.theme, THEMES, READING_DEFAULTS.theme),
    font: oneOf(s.font, FONTS, READING_DEFAULTS.font),
    textSize: clampStep(s.textSize ?? READING_DEFAULTS.textSize, LIMITS.textSize, READING_DEFAULTS.textSize),
    lineHeight: clampStep(s.lineHeight ?? READING_DEFAULTS.lineHeight, LIMITS.lineHeight, READING_DEFAULTS.lineHeight),
    width: oneOf(s.width, WIDTHS, READING_DEFAULTS.width),
    paragraphs: s.paragraphs === 'indented' ? 'indented' : 'spaced',
    justify: s.justify === true,
    layout: s.layout === 'pages' ? 'pages' : 'scroll',
    comicPages: ['one', 'scroll'].includes(s.comicPages) ? s.comicPages : 'auto',
  };
}

// One step bigger or smaller (the A− and A+ buttons), staying inside the limits.
export function stepSetting(s, key, direction) {
  const lim = LIMITS[key];
  const now = normalizeReading(s)[key];
  return clampStep(now + direction * lim.step * (key === 'textSize' ? 2 : 1), lim, now);
}

// The page's CSS variables and data attributes for these settings.
export function readingStyle(s) {
  const r = normalizeReading(s);
  return {
    vars: {
      '--text-scale': String(r.textSize),
      '--read-font': FONTS.find((f) => f.value === r.font).stack,
      '--read-leading': String(r.lineHeight),
      '--measure': `${WIDTHS.find((w) => w.value === r.width).rem}rem`,
    },
    attrs: {
      'data-theme': r.theme === 'system' ? null : r.theme,
      'data-paragraphs': r.paragraphs,
      'data-justify': r.justify ? 'on' : null,
      'data-layout': r.layout,
    },
  };
}

// The theme actually showing: 'system' becomes light or dark from the device.
export const shownTheme = (theme, prefersDark) => (theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme);
export const isDarkTheme = (theme) => theme === 'dark' || theme === 'black';

// Text size as the reader sees it: "100%".
export const percent = (n) => `${Math.round(n * 100)}%`;

// The reading settings that differ from the defaults (for "Reset" being worth showing).
export const changedFromDefaults = (s) => Object.keys(READING_DEFAULTS).filter((k) => normalizeReading(s)[k] !== READING_DEFAULTS[k]);
