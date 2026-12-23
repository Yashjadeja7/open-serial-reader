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
