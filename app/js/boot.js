// Runs before the page is drawn: which face to show first. Someone new at the plain address gets the
// front page (index.html); everyone else, and every link into the app, goes straight to the app.
(function () {
  var app = location.hash.length > 1 || location.search.length > 1;
  try {
    if (localStorage.getItem('osr.visited') || localStorage.getItem('osr.library')) app = true;
  } catch (e) {
    /* storage blocked: the front page is fine */
  }
  if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) app = true;
  if (/^#\/about/.test(location.hash)) app = false;
  document.documentElement.setAttribute('data-start', app ? 'app' : 'welcome');

  // The code of the app and of the screen that comes first, all at once instead of file after file
  // (written by tools/stamp-sw.mjs).
  var CODE = {
    app: 'app store library lib/library-merge novel lib/moves net open-link same-host lib/share stats backup file-store reading-settings autoscroll service permanence lists novel-cache checker config author-says pwa icons dom sheet preview pictures',
    welcome: 'views-welcome catalogs lib/directory stories views-lines text-view lib/serial-markdown first-line covers art money lib/offers views-account device views-connect account connect',
    home: 'views-home catalogs lib/directory stories views-lines text-view lib/serial-markdown first-line covers art club-shelves clubs views-stats',
    library: 'views-library alerts alert-list library-tools view-parts covers art connect views-connect money lib/offers account views-marks marks text-map views-home catalogs lib/directory stories views-lines text-view lib/serial-markdown first-line club-shelves clubs views-stats views-saved views-account device',
    novel: 'views-novel views-marks marks text-map covers art views-reviews reviews account connect views-account device views-connect money lib/offers text-view lib/serial-markdown views-saved alerts alert-list view-parts views-storage offline views-find find views-comments comments',
    open: 'views-library alerts alert-list library-tools view-parts covers art connect views-connect money lib/offers account views-marks marks text-map views-home catalogs lib/directory stories views-lines text-view lib/serial-markdown first-line club-shelves clubs views-stats views-saved views-account device',
    read: 'views-reader views-marks marks text-map covers art views-reviews reviews account connect views-account device views-connect money lib/offers text-view lib/serial-markdown speech find views-listen views-stats views-translate translate view-parts views-display pager gestures views-saved alerts alert-list offline reader-keys views-comments comments screen',
  };
  var screen = app ? (/^#\/(\w+)/.exec(location.hash) || ['', 'home'])[1] : 'welcome';
  function fetchCode() {
    (CODE.app + ' ' + (CODE[screen] || '')).trim().split(' ').forEach(function (name) {
      var link = document.createElement('link');
      link.rel = 'modulepreload';
      link.href = 'js/' + name + '.js';
      document.head.appendChild(link);
    });
  }
  // On the front page the words come first: code only once they are on the screen.
  if (app) fetchCode();
  else requestAnimationFrame(function () { setTimeout(fetchCode); });

  // A link to a story: connect to its author's site meanwhile.
  var story = /[?&]a=(https%3A%2F%2F[^&%]+)/i.exec(location.hash);
  if (app && story) {
    var ahead = document.createElement('link');
    ahead.rel = 'preconnect';
    ahead.href = decodeURIComponent(story[1]);
    ahead.crossOrigin = 'anonymous';
    document.head.appendChild(ahead);
  }

  // One of the app's own files didn't arrive (a bad connection, something that blocks it), so no button
  // on the page would do anything: say so. main.js sets data-ready once the app runs.
  function stuck(ev) {
    var page = document.documentElement;
    var el = ev.target;
    if ((el && el.tagName && el.tagName !== 'SCRIPT') || page.getAttribute('data-ready') || document.getElementById('not-loaded')) return;
    var box = document.createElement('div');
    var button = document.createElement('button');
    box.id = 'not-loaded';
    box.className = 'not-loaded';
    box.setAttribute('role', 'alert');
    box.appendChild(document.createTextNode('The app didn’t load fully. Check your connection. '));
    button.type = 'button';
    button.appendChild(document.createTextNode('Reload'));
    button.addEventListener('click', function () { location.reload(); });
    box.appendChild(button);
    document.body.insertBefore(box, document.body.firstChild);
  }
  window.addEventListener('error', stuck, true);
  window.addEventListener('unhandledrejection', stuck);
})();
