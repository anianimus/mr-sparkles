// Runs before the first paint: picks the screen to show and starts downloading the map tile
// you were last in, so it is here before the app is. Keep in step with src/data/tileUrl.ts.
(function () {
  var h = document.documentElement;
  function get(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function json(k) {
    try { return JSON.parse(get(k) || 'null'); } catch (e) { return null; }
  }
  // Only the iPhone app walks for real; a browser walks the demo (ADR 0013). Capacitor puts
  // window.Capacitor on the page before any script runs.
  var cap = window.Capacitor, sim = !(cap && cap.isNativePlatform && cap.isNativePlatform());
  // The demo walk keeps its own records, apart from real ones.
  var sfx = sim ? '-ny' : '';
  window.__wl = { sim: sim, sfx: sfx, tapped: 0, slide: 0, app: null };
  // The map's worker comes down alongside the app instead of after it (see vite.config.ts).
  var wk = '%WL_WORKER%';
  if (wk) fetch(wk).then(function (r) { return r.arrayBuffer(); }).catch(function () {});
  if (get('wl-walking' + sfx)) h.classList.add('wl-walking');
  // Before its first walk, the demo opens where that walk starts (written in by vite.config.ts).
  var pos = json('wl-pos' + sfx) || (sim ? JSON.parse('%WL_DEMO%') : null);
  if (!pos || !isFinite(pos.lon) || !isFinite(pos.lat)) return;
  h.classList.add('wl-has-map');
  var t = get('wl-tiles');
  if (!t || !/^https:\/\/tiles\.openfreemap\.org\/[\w./-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(t)) t = '%WL_TILES%';
  var z = 14, n = 1 << z, lat = (pos.lat * Math.PI) / 180;
  var fx = ((pos.lon + 180) / 360) * n, fy = ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n;
  var x = Math.floor(fx), y = Math.floor(fy), edge = 250 / ((40075016.686 * Math.cos(lat)) / n);
  var pre = (window.__wlPrefetch = {});
  for (var dx = -1; dx <= 1; dx++) {
    for (var dy = -1; dy <= 1; dy++) {
      if ((dx < 0 && fx - x > edge) || (dx > 0 && x + 1 - fx > edge)) continue;
      if ((dy < 0 && fy - y > edge) || (dy > 0 && y + 1 - fy > edge)) continue;
      var key = z + '/' + (x + dx) + '/' + (y + dy);
      pre[key] = fetch(t.replace('{z}', z).replace('{x}', x + dx).replace('{y}', y + dy), { credentials: 'omit' })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.arrayBuffer();
        });
      pre[key].catch(function () {});
    }
  }
})();
