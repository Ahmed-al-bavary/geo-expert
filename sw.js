var CACHE = "geo-expert-v40";
var FLAGS = "geo-flags-v1";
var MAPS = "geo-map-v1";
var SHELL = ["./", "index.html", "manifest.webmanifest"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE && k !== FLAGS && k !== MAPS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
/* Flag images: kept in their own cache (survives app updates), served from the phone first. */
function isFlag(u) {
  return (u.hostname === "cdn.jsdelivr.net" && u.pathname.indexOf("/npm/flag-icons@") === 0) || u.hostname === "flagcdn.com";
}
function isMap(u) { return u.hostname === "cdn.jsdelivr.net" && u.pathname.indexOf("/npm/world-atlas@") === 0; }
function flagResp(req, store) {
  return caches.open(store || FLAGS).then(function (c) {
    return c.match(req.url).then(function (hit) {
      if (hit) return hit;
      return fetch(req.url, { mode: "cors" }).then(function (res) {
        if (res.ok) c.put(req.url, res.clone());
        return res;
      }).catch(function () { return fetch(req); });
    });
  });
}
var busy = false;
function say(m) { return self.clients.matchAll().then(function (cs) { cs.forEach(function (c) { c.postMessage(m); }); }); }
function grab(c, url) {
  return fetch(url, { mode: "cors" }).then(function (r) { if (!r.ok) throw 0; return c.put(url, r); });
}
function prefetch(items) {
  if (busy) return Promise.resolve();
  busy = true;
  return caches.open(FLAGS).then(function (c) {
    return Promise.all(items.map(function (it) {
      return c.match(it[0]).then(function (h) { return h || c.match(it[1]); }).then(function (h) { return h ? null : it; });
    })).then(function (list) {
      var todo = list.filter(Boolean), i = 0, done = items.length - todo.length;
      function one(it) {
        return grab(c, it[0]).catch(function () { return grab(c, it[1]).catch(function () {}); }).then(function () { done++; });
      }
      function next() {
        if (i >= todo.length) return;
        var batch = todo.slice(i, i + 6); i += 6;
        return Promise.all(batch.map(one)).then(function () { return say({ type: "flagprog", done: done, total: items.length }); }).then(next);
      }
      return say({ type: "flagprog", done: done, total: items.length }).then(next);
    });
  }).then(function () { busy = false; return say({ type: "flagdone" }); }, function () { busy = false; return say({ type: "flagdone" }); });
}
function prefetchMap(url) {
  return caches.open(MAPS).then(function (c) { return c.match(url).then(function (h) { return h || grab(c, url); }); }).catch(function () {});
}
self.addEventListener("message", function (e) {
  var m = e.data;
  if (m && m.type === "flags" && Array.isArray(m.items)) {
    var jobs = [];
    if (typeof m.map === "string" && m.map.indexOf("https://cdn.jsdelivr.net/npm/world-atlas@") === 0) jobs.push(prefetchMap(m.map));
    jobs.push(prefetch(m.items));
    e.waitUntil(Promise.all(jobs).then(function () { return say({ type: "flagdone" }); }));
  }
});
/* Everything else: cache first, refreshed in the background, so the app opens offline after one online visit. */
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var u = new URL(e.request.url);
  if (isFlag(u)) { e.respondWith(flagResp(e.request)); return; }
  if (isMap(u)) { e.respondWith(flagResp(e.request, MAPS)); return; }
  e.respondWith(caches.match(e.request).then(function (hit) {
    var net = fetch(e.request).then(function (res) {
      if (res && (res.ok || (res.type === "opaque" && e.request.destination !== "image"))) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
