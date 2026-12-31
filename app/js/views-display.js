// "Aa": how chapters look. The same controls appear in the reading view's sheet (changes show live on
// the chapter behind it) and in Settings (with a sample paragraph). The rules are in reading-settings.js.

import { h, clear } from './dom.js';
import { state, updateSettings } from './app.js';
import { THEMES, FONTS, WIDTHS, READING_DEFAULTS, normalizeReading, stepSetting, percent, changedFromDefaults } from './reading-settings.js';

const THEME_SHORT = { system: 'Auto', light: 'Light', sepia: 'Sepia', dark: 'Dark', black: 'Black' };

// A row of buttons where one is chosen.
function choices(label, key, options, render = (o) => o.label) {
  const current = normalizeReading(state.settings)[key];
  return h(
    'div',
    { class: 'choice-group', role: 'group', 'aria-label': label },
    options.map((o) => h('button', { type: 'button', class: 'choice', 'aria-pressed': String(o.value === current), dataset: { value: String(o.value) }, onclick: () => updateSettings({ [key]: o.value }) }, render(o))),
  );
}

function stepper(label, key, shown, smaller, bigger) {
  const value = normalizeReading(state.settings)[key];
  const at = (dir) => stepSetting(state.settings, key, dir) === value;
  return h(
    'div',
    { class: 'stepper', role: 'group', 'aria-label': label },
    h('button', { type: 'button', 'aria-label': smaller.label, disabled: at(-1) || null, onclick: () => updateSettings({ [key]: stepSetting(state.settings, key, -1) }) }, smaller.glyph),
    h('output', { 'aria-live': 'polite', 'aria-label': `${label}: ${shown(value)}` }, shown(value)),
    h('button', { type: 'button', 'aria-label': bigger.label, disabled: at(1) || null, onclick: () => updateSettings({ [key]: stepSetting(state.settings, key, 1) }) }, bigger.glyph),
  );
}

const row = (label, control, cls = '') => h('div', { class: `display-row ${cls}` }, h('span', { class: 'display-label' }, label), control);

// The controls. Redraws itself whenever a setting changes (here, in another tab, or by a shortcut).
// comic: only what matters for pictures. Letters, spacing and turning pages mean nothing there.
// pages: a comic with pages, which can be shown in three ways.
const FOR_PICTURES = ['theme', 'width', 'comicPages'];
export function readingControls({ comic = false, pages = false } = {}) {
  const box = h('div', { class: 'display-controls' });
  const draw = () => {
    const focused = document.activeElement && box.contains(document.activeElement) ? focusKey(document.activeElement) : null;
    const r = normalizeReading(state.settings);
    const changed = changedFromDefaults(state.settings).filter((k) => (pages || k !== 'comicPages') && (!comic || FOR_PICTURES.includes(k)));
    clear(
      box,
      row(
        'Colours',
        choices('Colours', 'theme', THEMES, (o) => [h('span', { class: `theme-swatch theme-${o.value}`, 'aria-hidden': 'true' }, 'Aa'), h('span', { class: 'choice-text' }, THEME_SHORT[o.value])]),
        'themes',
      ),
      comic ? null : row('Font', choices('Font', 'font', FONTS, (o) => h('span', { class: 'font-sample', style: `font-family: ${o.stack}` }, o.label)), 'fonts'),
      comic ? null : row('Text size', stepper('Text size', 'textSize', percent, { glyph: 'A−', label: 'Smaller text' }, { glyph: 'A+', label: 'Larger text' })),
      comic ? null : row('Line spacing', stepper('Line spacing', 'lineHeight', (v) => v.toFixed(2).replace(/0$/, ''), { glyph: '−', label: 'Less space between lines' }, { glyph: '+', label: 'More space between lines' })),
      pages ? row('Pages', choices('Pages', 'comicPages', [{ value: 'auto', label: 'Two if they fit' }, { value: 'one', label: 'One at a time' }, { value: 'scroll', label: 'Scroll' }])) : null,
      pages && comic && r.comicPages !== 'scroll' ? null : row('Width', choices(comic ? 'Width of the pictures' : 'Width of the text', 'width', WIDTHS), 'only-wide'),
      comic ? null : row('Paragraphs', choices('Paragraphs', 'paragraphs', [{ value: 'spaced', label: 'Space between' }, { value: 'indented', label: 'Indent' }])),
      comic ? null : row('Reading', choices('Reading', 'layout', [{ value: 'scroll', label: 'Scroll' }, { value: 'pages', label: 'Turn pages' }])),
      comic ? null : h('label', { class: 'check display-check' }, h('input', { type: 'checkbox', checked: r.justify, onchange: (ev) => updateSettings({ justify: ev.target.checked }) }), 'Even line ends (justified, with hyphens)'),
      changed.length ? h('button', { type: 'button', class: 'link-button reset', onclick: () => updateSettings(Object.fromEntries(changed.map((k) => [k, READING_DEFAULTS[k]]))) }, 'Reset to defaults') : null,
    );
    if (focused) {
      const again = box.querySelector(focused);
      if (again) again.focus({ preventScroll: true });
    }
  };
  draw();
  const onChange = () => (box.isConnected ? draw() : window.removeEventListener('osr-settings', onChange));
  window.addEventListener('osr-settings', onChange);
  return box;
}

// Keeps keyboard focus on the same control after a redraw.
function focusKey(el) {
  const group = el.closest('[role="group"]');
  if (!group) return el.type === 'checkbox' ? 'input[type="checkbox"]' : el.classList.contains('reset') ? '.reset' : null;
  const label = group.getAttribute('aria-label');
  const which = el.dataset.value ? `[data-value="${el.dataset.value}"]` : `button[aria-label="${el.getAttribute('aria-label')}"]`;
  return `[aria-label="${label}"] ${which}`;
}

// For Settings: the controls with a sample paragraph that shows the result.
export function readingSettingsCard() {
  return h(
    'section',
    { class: 'card reading-settings' },
    h('h2', {}, 'How chapters look'),
    h('div', { class: 'reading-preview chapter-text', 'aria-label': 'Sample text' }, h('p', {}, 'It was a dark and stormy night; the rain fell in torrents, except at occasional intervals, when it was checked by a violent gust of wind which swept up the streets.'), h('p', {}, 'The same choices are under Aa while you read.')),
    readingControls(),
  );
}

