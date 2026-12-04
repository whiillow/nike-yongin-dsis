/* Yongin DSIS kiosk shell. Same-origin GET only. Not registered from file://. */
const CACHE = 'yongin-dsis-v23-20261204-1221';
const SHELL = ['./index.html', './manifest.json', './products.json'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/api/refresh')) return; // network only
  event.respondWith(networkFirst(request));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok && fresh.type === 'basic' && isShell(new URL(request.url))) {
      cache.put(request, fresh.clone());
    }
    return fresh;
  } catch (err) {
    const cached = await caches.match(request) || (request.mode === 'navigate' ? await caches.match('./index.html') : null);
    if (cached) return cached;
    throw err;
  }
}

function isShell(url) {
  const name = url.pathname.split('/').pop();
  return name === '' || name === 'index.html' || name === 'manifest.json' || name === 'products.json';
}
