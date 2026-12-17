// The #/preview screen: a writing desk opened this window to show the author their novel as readers
// will see it (the steps are in preview.js). The novel file goes through the same checks as any other.

import { h, clear } from './dom.js';
import { state, link } from './app.js';
import { openBundleFile } from './bundle-view.js';
import { judgePreviewMessage, trustedDesks, readyMessage, openedMessage, failedMessage, ASK_EVERY_MS, WAIT_MS } from './preview.js';

let stopListening = () => {};

export function renderPreview(root) {
  stopListening();
  const status = h('div', { class: 'preview-status', 'aria-live': 'polite' });
  clear(root, h('section', { class: 'card preview-card' }, h('h1', {}, 'Preview'), status));
  const say = (...content) => clear(status, ...content);
  const library = () => h('p', {}, h('a', { href: link('library') }, 'Go to your Library'));
  const nothing = () => say(h('p', {}, 'Nothing arrived. Go back to your writing desk and press ', h('strong', {}, 'Preview in Serial Reader'), ' again.'), library());

  const opener = window.opener;
  if (!opener) return nothing();
  say(h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Waiting for your writing desk…'));

  const trusted = trustedDesks(state.config);
  const started = Date.now();
  let done = false;
  const ask = () => {
    try {
      opener.postMessage(readyMessage(), '*'); // only says "ready"; the desk checks where it came from
    } catch {
      /* the desk window has gone */
    }
  };
  const timer = setInterval(() => {
    if (Date.now() - started < WAIT_MS) return ask();
    stop();
    nothing();
  }, ASK_EVERY_MS);

  const onMessage = (event) => {
    if (done) return;
    const verdict = judgePreviewMessage(event, { opener, trusted });
    if (verdict.action === 'ignore') return;
    done = true;
    clearInterval(timer);
    const reply = (message) => {
      try {
        event.source.postMessage(message, verdict.origin);
      } catch {
        /* the desk window has gone */
      }
    };
    if (verdict.action === 'refuse') {
      reply(failedMessage(verdict.reason));
      return say(h('p', { class: 'problem' }, verdict.reason), library());
    }
    const open = () =>
      openBundleFile(new Blob([verdict.bytes], { type: 'application/zip' }), status, {
        preview: true,
        onOpened: () => reply(openedMessage()),
        onFailed: (reason) => {
          reply(failedMessage(reason));
          say(h('p', { class: 'problem' }, reason), library());
        },
      });
    if (verdict.trusted) return open();
    // A writing desk this app wasn't set up with: the reader decides.
    say(
      h('p', {}, 'A writing desk at ', h('strong', {}, new URL(verdict.origin).host), ' wants to show you a preview of a novel. Open it?'),
      h(
        'p',
        { class: 'actions' },
        h('button', { type: 'button', class: 'primary', onclick: open }, 'Open the preview'),
        h('button', { type: 'button', onclick: () => { reply(failedMessage('You chose not to open it.')); say(h('p', {}, 'The preview was not opened.'), library()); } }, 'No thanks'),
      ),
    );
  };

  function stop() {
    clearInterval(timer);
    window.removeEventListener('message', onMessage);
    window.removeEventListener('hashchange', stop);
  }
  stopListening = stop;
  window.addEventListener('message', onMessage);
  window.addEventListener('hashchange', stop);
  ask();
}
