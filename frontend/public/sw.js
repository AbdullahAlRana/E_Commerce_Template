const SHELL_CACHE = 'everyday-shell-v2';
// The empty app page. Store pages arrive with their own content, so only this one fits any address (the register at /pos relies on it offline).
const SHELL = '/index.csr.html';
const STATIC_CACHE = 'everyday-static-v1';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.add(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => ![SHELL_CACHE, STATIC_CACHE].includes(key)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        // Keep the offline page in step with the version just loaded.
        if (response.ok) event.waitUntil(caches.open(SHELL_CACHE).then(cache => cache.add(SHELL)).catch(() => undefined));
        return response;
      } catch {
        return (await caches.match(SHELL)) || Response.error();
      }
    })());
    return;
  }

  if (!['script', 'style', 'font', 'image'].includes(request.destination)) return;
  event.respondWith((async () => {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(request);
    const update = fetch(request).then(response => {
      if (response.ok) void cache.put(request, response.clone());
      return response;
    }).catch(() => null);
    return cached || (await update) || Response.error();
  })());
});
