// A very small stand-in for the browser's document, just enough for text-view.js.
// toHtml() prints elements the way the shared text vectors write them, leaving out the app's own
// decorations (data-* attributes, lazy loading, link target, and elements marked data-ui).

const SKIP_ATTRS = new Set(['loading', 'referrerpolicy', 'target', 'rel']);
const VOID = new Set(['br', 'hr', 'img']);
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

class Node {
  constructor(tag, text) {
    this.tagName = tag ? tag.toUpperCase() : null;
    this.text = text;
    this.attrs = [];
    this.children = [];
  }
  appendChild(c) {
    this.children.push(c);
    return c;
  }
  setAttribute(k, v) {
    const a = this.attrs.find((x) => x[0] === k);
    if (a) a[1] = String(v);
    else this.attrs.push([k, String(v)]);
  }
  getAttribute(k) {
    const a = this.attrs.find((x) => x[0] === k);
    return a ? a[1] : null;
  }
  get textContent() {
    return this.text ?? this.children.map((c) => c.textContent).join('');
  }
}

export const fakeDocument = {
  createElement: (tag) => new Node(tag),
  createTextNode: (text) => new Node(null, text),
};

export function toHtml(nodes) {
  return nodes
    .map((n) => {
      if (n.tagName === null) return esc(n.text);
      if (n.getAttribute('data-ui') && n.tagName === 'SPAN') return '';
      const tag = n.tagName.toLowerCase();
      const attrs = n.attrs
        .filter(([k]) => !k.startsWith('data-') && !SKIP_ATTRS.has(k))
        .map(([k, v]) => ` ${k}="${esc(v)}"`)
        .join('');
      return VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${toHtml(n.children)}</${tag}>`;
    })
    .join('');
}

// Every element and text node in a tree, for safety checks.
export function* walk(nodes) {
  for (const n of nodes) {
    yield n;
    yield* walk(n.children);
  }
}
