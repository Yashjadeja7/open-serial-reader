// Keyboard shortcuts while reading, and the list "?" shows.
//
//   → ←          next or previous page (turning pages), else next or previous chapter
//   Space        down a screen (Shift + Space, Page Up: back up)
//   B L A F T    bookmark, listen, scroll by itself, full screen, chapters
//   + −          faster or slower, while scrolling by itself; else bigger or smaller pages of a comic
//   ?            the list of shortcuts
// Right-to-left novels swap the arrows. Nothing happens while typing, with Ctrl, Alt or Cmd held, or
// inside a panel (except "?"), and Space still presses a focused button.

const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const LETTERS = { b: 'bookmark', l: 'listen', a: 'autoscroll', f: 'fullscreen', t: 'contents', '+': 'faster', '=': 'faster', '-': 'slower' };

// The action for a keydown event, or null.
export function keyAction(ev, { rtl = false } = {}) {
  if (!ev || ev.defaultPrevented || ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return null;
  const t = ev.target && ev.target.nodeType === 1 ? ev.target : null;
  if (t && (TYPING.has(t.tagName) || t.isContentEditable)) return null;
  if (ev.key === '?') return 'shortcuts';
  if (t && t.closest('.sheet, .side-panel, dialog')) return null;
  switch (ev.key) {
    case 'ArrowRight':
      return rtl ? 'back' : 'forward';
    case 'ArrowLeft':
      return rtl ? 'forward' : 'back';
    case ' ':
    case 'Spacebar':
      if (t && t.closest('button, a, summary, audio, video, [role="button"]')) return null;
      return ev.shiftKey ? 'screen-back' : 'screen-forward';
    case 'PageDown':
      return 'screen-forward';
    case 'PageUp':
      return 'screen-back';
    default:
      return LETTERS[ev.key.length === 1 ? ev.key.toLowerCase() : ''] || null;
  }
}

// The list for the "?" sheet, in the novel's own word for chapters.
export function shortcutList(words = { one: 'chapter', Many: 'Chapters' }) {
  return [
    ['→ ←', `Next or previous page when turning pages, else next or previous ${words.one}`],
    ['Space', 'Down a screen (with Shift: back up)'],
    ['B', 'Bookmark this spot'],
    ['L', 'Listen, pause, go on'],
    ['A', 'Scroll by itself; + and − change the speed'],
    ['+ −', 'Zoom, in a comic with pages'],
    ['F', 'Full screen'],
    ['T', words.Many],
    ['?', 'This list'],
    ['Esc', 'Close a panel'],
  ];
}
