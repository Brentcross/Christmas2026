// The TV and the MC console update themselves after the site changes: once a minute they check version.js (always
// fetched fresh), and when the build differs from the one this page loaded, they reload. Not while a video plays on
// the TV, nor while someone types on the MC (they try again a minute later). The game itself lives in the database,
// so a reload loses nothing; the MC passphrase is remembered for the tab.
(function () {
  var mine = window.FOR_UNTO_US_BUILD;
  if (!mine || !window.fetch) return;
  function busy() {
    var v = window.TV_VIDEOS || {};
    for (var k in v) if (v[k] && v[k].on) return true;
    var a = document.activeElement;
    return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }
  function check() {
    if (document.hidden) return;
    fetch('version.js?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      var m = /FOR_UNTO_US_BUILD = '([^']+)'/.exec(t || '');
      if (m && m[1] !== mine && !busy()) location.reload();
    }).catch(function () {});
  }
  setInterval(check, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
})();
