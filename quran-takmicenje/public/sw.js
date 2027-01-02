// Da se stranica otvara kao aplikacija i kad nema mreže: uvijek se prvo pita
// mreža, a sačuvana kopija služi samo kad mreža ne odgovara.
const CACHE = "ramazan-1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Podaci se nikad ne čuvaju: brojevi i nalog dolaze samo s mreže.
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/"))
    return;
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      } catch (error) {
        const saved = await caches.match(request, { ignoreSearch: request.mode === "navigate" });
        if (saved) return saved;
        throw error;
      }
    })(),
  );
});
