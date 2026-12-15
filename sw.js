/* Yongin DSIS kiosk shell. Same-origin GET only. Not registered from file://. */
const CACHE = 'yongin-dsis-v60-shell';
// own cache: every sync renames CACHE, and the cutouts/lookbooks must survive that.
const HD_CACHE = 'yongin-dsis-hd-v58';
const SHELL = ['./index.html', './manifest.json']; // products.json never existed: addAll failed, so the worker never installed

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE && key !== HD_CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/api/refresh') || url.pathname.endsWith('/nike_kr_live_stock.json') || url.pathname.endsWith('/nike_kr_bigsize_catalog.json') || url.pathname.endsWith('/nike_kr_af1_catalog.json')) return; // network only
  event.respondWith(url.pathname.includes('/assets/hd/') || url.pathname.includes('/assets/lookbook/') ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request) {
  const cache = await caches.open(HD_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh.ok) cache.put(request, fresh.clone());
  return fresh;
}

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
  return name === '' || name === 'index.html' || name === 'manifest.json';
}
