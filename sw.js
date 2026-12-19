/* Yongin DSIS kiosk shell. Same-origin GET only. Not registered from file://. */
const CACHE = 'yongin-dsis-v80-shell';
// own cache: every sync renames CACHE, and the cutouts/lookbooks must survive that.
const HD_CACHE = 'yongin-dsis-hd-v59';
const CATALOGS = ['nike_kr_smallsize_catalog.json', 'nike_kr_bigsize_catalog.json', 'nike_kr_af1_catalog.json'];
const SHELL = ['./index.html', './manifest.json', ...CATALOGS];
const CUTOUTS = [
  // Refresh Journey Run in place without discarding other cached cutouts.
  new Request('./assets/hd/FN0228-113.webp', {cache: 'reload'}),
  './assets/hd/HM6803-021.webp',
  './assets/hd/HF1078-002.webp',
  './assets/hd/378341-013.webp',
  './assets/hd/HJ9351-001.webp',
  './assets/hd/HV4696-300.webp',
  // screensaver: full-bleed campaign photos + LOW THRU studio shots, so it runs offline
  './assets/lookbook/camp-01-studio.webp',
  './assets/lookbook/camp-02-running.webp',
  './assets/lookbook/camp-03-winter.webp',
  './assets/lookbook/camp-04-acg.webp',
  './assets/lookbook/CJ9179-200.webp',
  './assets/lookbook/IR2245-010.webp',
  './assets/lookbook/IZ4051-015.webp',
  './assets/lookbook/lowthru-HM6803-021.webp',
  './assets/lookbook/lowthru-HF1078-002.webp',
  './assets/lookbook/lowthru-378341-013.webp',
  './assets/lookbook/lowthru-HJ9351-001.webp',
  './assets/lookbook/lowthru-HV4696-300.webp'
];

self.addEventListener('install', event => {
  event.waitUntil(Promise.all([
    caches.open(CACHE).then(cache => cache.addAll(SHELL)),
    caches.open(HD_CACHE).then(cache => cache.addAll(CUTOUTS))
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('yongin-dsis-') && key !== CACHE && key !== HD_CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/api/refresh') || url.pathname.endsWith('/nike_kr_live_stock.json')) return; // network only
  event.respondWith(url.pathname.includes('/assets/hd/') || url.pathname.includes('/assets/lookbook/') ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request) {
  const cache = await caches.open(HD_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh.ok) await cache.put(request, fresh.clone()).catch(() => {});
  return fresh;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok && fresh.type === 'basic' && isShell(new URL(request.url))) {
      await cache.put(request, fresh.clone()).catch(() => {});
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
  return name === '' || name === 'index.html' || name === 'manifest.json' || CATALOGS.includes(name);
}
