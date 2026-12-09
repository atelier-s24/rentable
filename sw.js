"use strict";
// Change ce numéro à chaque nouvelle version pour que le téléphone récupère la mise à jour.
const CACHE = "rentable-v3.0.0";
const V = "3.0.0";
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

// Copie locale d'abord (la bulle s'affiche tout de suite, même avec un mauvais réseau),
// puis mise à jour en arrière-plan depuis le serveur. Seuls les fichiers de l'appli sont concernés :
// la météo, les prix du carburant et la base ADEME passent directement.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(new URL("./", self.location).pathname)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const copie = await c.match(e.request);
    const reseau = fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" })
      .then((res) => { if (res.ok && res.type === "basic") c.put(e.request, res.clone()); return res; })
      .catch(() => null);
    if (copie) { e.waitUntil(reseau); return copie; }
    return (await reseau) || (await c.match("index.html")) || Response.error();
  }));
});
