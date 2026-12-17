// Service worker: działanie offline.
const V = "ck-v16";
const SHELL = ["./", "index.html", "style.css", "app.js", "data.js", "terrain.js", "prop-worker.js", "clutter.png", "export.js", "manifest.webmanifest",
  "vendor/leaflet.js", "vendor/leaflet.css", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V && !k.startsWith("ck-tiles")).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
async function trim(cacheName, max) {
  const c = await caches.open(cacheName); const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  // kafelki mapy i terenu: najpierw cache (oglądane miejsca działają offline)
  if (u.hostname === "tile.openstreetmap.org" || u.hostname === "s3.amazonaws.com") {
    const name = u.hostname === "s3.amazonaws.com" ? "ck-tiles-terrain" : "ck-tiles-osm";
    e.respondWith(caches.open(name).then(async (c) => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === "opaque") { c.put(e.request, r.clone()); trim(name, name === "ck-tiles-osm" ? 2500 : 400); }
      return r;
    }));
    return;
  }
  if (u.origin !== location.origin) return;
  // API: sieć, a bez sieci ostatnia odpowiedź
  if (u.pathname.startsWith("/api/")) {
    if (u.pathname === "/api/planes") return;
    e.respondWith(fetch(e.request).then((r) => { const cl = r.clone(); caches.open(V).then((c) => c.put("/api/reports", cl)); return r; })
      .catch(() => caches.match("/api/reports").then((r) => r || new Response('{"reports":[]}', { headers: { "content-type": "application/json" } }))));
    return;
  }
  // aplikacja: sieć najpierw (świeże dane), bez sieci cache
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const cl = r.clone(); caches.open(V).then((c) => c.put(e.request, cl)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))));
});
