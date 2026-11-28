// h('p', { class: 'x', onclick: fn }, 'text', childElement) -> an element.
// Text is always added as text (never as HTML), so data from novel files can't inject markup.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v; // set through the style object, which the page's safety policy allows
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === undefined || c === null || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

export const domainOf = (address) => {
  try {
    return new URL(address).hostname;
  } catch {
    return '';
  }
};

// External links always open outside the app, showing their domain (core §9, text 7.3).
export const externalLink = (address, text) =>
  h('a', { href: address, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'external' }, text, h('span', { class: 'domain' }, ` (${domainOf(address)})`));

export function toast(message) {
  const t = h('div', { class: 'toast', role: 'status' }, message);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}
