"use strict";
// Change ce numéro à chaque nouvelle version pour que le téléphone récupère la mise à jour.
const CACHE = "rentable-v2.0.0";
const V = "2.0.0";
const FILES = ["./", "index.html", "style.css?v=" + V, "calc.js?v=" + V, "app.js?v=" + V, "bulle.html", "bulle.js?v=" + V, "manifest.webmanifest",
               "logo-180.png", "logo-192.png", "logo-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("rentable-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Réseau d'abord (mises à jour immédiates), copie locale si hors ligne. Seuls les fichiers de l'appli sont concernés :
// la météo et les prix du carburant passent directement.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL("./", self.location).pathname)) return;
  e.respondWith(
    fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" })
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: false }).then((r) => r || caches.match("index.html")))
  );
});
