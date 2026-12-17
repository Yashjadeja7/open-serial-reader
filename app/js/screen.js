// The screen while reading: full screen, and keeping it on (Screen Wake Lock).
//
// Keeping the screen on lasts while the reader is active: it lets the screen sleep after 10 minutes
// without a touch, a key or a scroll, unless the app is reading aloud or scrolling by itself. The
// browser drops the lock whenever the tab is hidden; it's asked for again when the tab comes back.

export const IDLE_MS = 10 * 60 * 1000;

export const canFullScreen = () => typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
export const isFullScreen = () => typeof document !== 'undefined' && Boolean(document.fullscreenElement);
export function toggleFullScreen() {
  if (isFullScreen()) return document.exitFullscreen().catch(() => {});
  return document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

export const canKeepScreenOn = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;

// Should the screen stay on right now?
export const shouldKeepOn = ({ visible, busy, idleFor, idleMs = IDLE_MS }) => Boolean(visible && (busy || idleFor < idleMs));

// Keep the screen on while it should be. Returns { check(), held(), stop() }.
// The browser parts are passed in, so this can be tested without a browser.
export function keepScreenOn({ wakeLock = navigator.wakeLock, doc = document, win = window, busy = () => false, idleMs = IDLE_MS, now = Date.now, every = 30000 } = {}) {
  let sentinel = null;
  let asking = false;
  let stopped = false;
  let lastActive = now();
  const want = () => !stopped && shouldKeepOn({ visible: doc.visibilityState === 'visible', busy: busy(), idleFor: now() - lastActive, idleMs });
  const release = () => {
    const s = sentinel;
    sentinel = null;
    if (s) s.release().catch(() => {});
  };
  async function check() {
    if (!want()) return release();
    if (sentinel || asking) return;
    asking = true;
    try {
      const s = await wakeLock.request('screen');
      s.addEventListener('release', () => sentinel === s && (sentinel = null));
      sentinel = s;
    } catch {
      /* not allowed now (battery saver, hidden tab): try again on the next check */
    }
    asking = false;
    if (!want()) release();
  }
  const active = () => {
    lastActive = now();
    if (!sentinel) check();
  };
  const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
  for (const e of ACTIVITY) win.addEventListener(e, active, { passive: true });
  doc.addEventListener('visibilitychange', check);
  const timer = setInterval(check, every);
  check();
  return {
    check,
    held: () => Boolean(sentinel),
    stop() {
      stopped = true;
      clearInterval(timer);
      for (const e of ACTIVITY) win.removeEventListener(e, active);
      doc.removeEventListener('visibilitychange', check);
      release();
    },
  };
}
