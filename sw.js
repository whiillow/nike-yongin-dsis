/* Yongin DSIS kiosk shell. Same-origin GET only. Not registered from file://. */
const CACHE = 'yongin-dsis-v110-shell';
// own cache: every sync renames CACHE, and the cutouts/lookbooks must survive that.
const HD_CACHE = 'yongin-dsis-hd-v60';
const CATALOGS = ['nike_kr_smallsize_catalog.json', 'nike_kr_bigsize_catalog.json', 'nike_kr_af1_catalog.json', 'nike_kr_equipment_catalog.json'];
const BRAND_LOGOS = [
  './assets/brands/sculpt-acg.png',
  './assets/brands/official-nikeskims-tight.png',
  './assets/brands/sculpt-goretex.png',
  './assets/brands/sculpt-af1-v28-stack2.png',
  './assets/brands/sculpt-run-v19-volt.png'
];
// A newly installed worker must not seed its offline shell with the previous page from HTTP cache.
const SHELL = [new Request('./index.html', {cache: 'reload'}), './manifest.json', ...CATALOGS, ...BRAND_LOGOS];
const LOOKBOOK = ['./lookbook/index.html', './lookbook/lookbook.css', './lookbook/lookbook.js'];
const LOOKBOOK_PATH = new URL('./lookbook/', self.location.href).pathname;
const WINTER_IMAGES = [
  'IO9004-010', 'IO9004-010-back', 'IO9004-010-hood', 'IO9004-010-hem', 'IO9004-010-packable',
  'IO9125-507', 'IO9125-507-back', 'IO9125-507-baffle', 'IO9125-507-hood', 'IO9125-507-packable',
  'CW2288-111', 'CW2288-111-pair', 'CW2288-111-top', 'CW2288-111-heel', 'CW2288-111-outsole',
  'HQ0458-004', 'HQ0458-004-side', 'HQ0458-004-top', 'HQ0458-004-heel', 'HQ0458-004-outsole'
].map(view => './lookbook/images/' + view + '.webp');
const LOOKBOOK_IMAGES = [
  'BV1021-023', 'BV1021-112', 'BV1021-022',
  'DD8959-100', 'DD8959-001', 'IX7363-104',
  'IV4311-102', 'IV4311-100', 'HQ0458-202'
].flatMap(sku => ['.png', '-1.jpg', '-2.jpg', '-3.jpg', '-4.jpg'].map(suffix => './lookbook/images/' + sku + suffix));
const ACTION_PHOTOS = [
  'IB1873-008', 'HM6803-005', 'HJ1102-001', 'IM5546-800',
  'IM5811-102', 'IO1485-102', 'HJ4564-100', 'IB4469-102',
  'FD6574-121', 'FZ2155-121', 'IF7052-103', 'FV5552-125',
  'IH7421-100', 'IO1745-600', 'IO8110-600', 'IO8206-300',
  'HJ1875-010', 'II7406-002', 'IV5066-001',
  'DD0559-010', 'FB7933-010', 'FD3000-010', 'FD3004-010',
  'FD3008-010', 'FD7544-010-men', 'FD7544-010', 'FN4173-010-women',
  'FN4173-010', 'HJ4186-010', 'HV4099-010', 'IB4376-627-women',
  'IB4376-627', 'IB4394-010-women', 'IB4394-010', 'IF5888-100',
  'II5121-082-women', 'II5121-082', 'IV4315-010', 'IZ8072-010'
].map(sku => './assets/action/' + sku + '.webp');
const CATALOG_CUTOUTS = [
  ...['CW2288-111', 'CW2288-001', 'HJ1102-001', 'IB1873-008',
      'IO4244-500', 'HM6803-005', 'CJ9179-200', 'DR8882-100', 'CZ0270-103',
      'HM6804-500', 'IF2894-002', 'IM9467-003', 'IO4862-300', 'FV5552-125',
      'IM5811-102', 'IO4244-201', 'II7406-002',
      'IO1877-200', 'HQ7002-005', 'IQ0456-100', 'IQ1394-001', 'IO7932-002']
    .map(sku => './assets/hd/' + sku + '-1200.webp'),
  // Remaining sport guides and rotating home shoes available without live stock.
  ...['IO1485-102', 'HJ4564-100', 'IB4469-102', 'FD6574-121', 'FZ2155-121', 'IF7052-103',
      'IH7421-100', 'IO1745-600', 'IO8110-600', 'IO8206-300', 'HJ1875-010', 'IV5066-001',
      'FD2722-002', 'FQ7262-403', 'IX3952-200', 'FN0228-001', 'DV5456-106', 'DH2920-111', 'DH2920-001',
      // Event Picks, including filtered and default shelves.
      'HM6803-116', 'DD8959-100', 'FZ7372-200', 'BQ5485-700', 'IH4498-101', 'IH4491-101',
      'II5121-082', 'IB4376-320', 'FN4173-010', 'SX7676-100', 'SX7664-010', 'DD0559-010',
      'SX6910-010', 'IZ7440-480', 'II5121-529', 'SX7664-964', 'SX7664-100',
      'CT3011-100', 'HM6831-082', 'HV7024-633', 'DX7066-091', 'HA2829-023', 'II5122-012',
      'HF0547-011', 'HV9435-101', 'FB3341-017', 'FZ6793-236', 'JA1041-012', 'IZ2744-300', 'JA3424-010']
    .map(sku => './assets/hd/' + sku + '.webp'),
  './assets/hd/IR2245-417.webp',
  ...['wear', 'full', 'back'].map(angle => './assets/model-cutout/IR2245-417-' + angle + '.webp'),
  './assets/hd/IB1873-008.webp',
  './assets/hd/catalog-CT8012-900.webp',
  './assets/hd/catalog-HJ1102-001.webp',
  './assets/hd/catalog-HM5737-004.webp',
  './assets/hd/catalog-IM3072-001.webp',
  './assets/hd/catalog-IM5546-800.webp',
  './assets/hd/catalog-IO3696-105.webp',
  './assets/hd/catalog-IO7854-004.webp',
  './assets/hd/catalog-IO7855-701.webp',
  './assets/hd/catalog-IO7933-002.webp',
  './assets/hd/catalog-IQ5700-900.webp',
  './assets/hd/catalog-IU1869-002.webp',
  './assets/hd/catalog-IU1869-003.webp',
  './assets/hd/catalog-IU1869-101.webp',
  './assets/hd/catalog-IU7360-002.webp',
  './assets/hd/catalog-IZ1800-200.webp'
];
// These paths previously served models. Revalidate them in the persistent HD cache on upgrade.
const REVISED_CUTOUTS = [
  'IZ8072-010', 'IF5888-100', 'FN3860-010', 'HV4099-010', 'FB7933-010', 'FN3732-010',
  'FZ0635-010', 'IX1935-063', 'IZ4051-015', 'IR2247-010', 'IM8162-010', 'HJ2253-010',
  'FD3000-010', 'FD3004-010', 'FD3008-010', 'FD3006-010', 'IZ7619-010', 'HV4099-100',
  'FN3732-063', 'IX1935-001', 'IB4394-010', 'FD7544-010', 'DN2555-010', 'IV4315-010', 'HJ4186-010'
].map(sku => './assets/hd/' + sku + '.webp');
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

async function installShell() {
  const [shell, photos] = await Promise.all([caches.open(CACHE), caches.open(HD_CACHE)]);
  await Promise.all([shell.addAll(SHELL), photos.addAll(CUTOUTS)]);
  // Gallery files can arrive separately. One missing photo must not block activation.
  await Promise.allSettled([
    ...WINTER_IMAGES.map(path => photos.add(new Request(path, {cache: 'no-cache'}))),
    ...REVISED_CUTOUTS.map(path => photos.add(new Request(path, {cache: 'no-cache'}))),
    ...CATALOG_CUTOUTS.map(async path => {
      if (!await photos.match(path)) await photos.add(path);
    }),
    ...ACTION_PHOTOS.map(path => photos.add(path))
  ]);
  // A partial rollout must not prevent the kiosk and the original slides from working offline.
  try {
    const missing = await Promise.all(LOOKBOOK_IMAGES.map(async path => await photos.match(path) ? null : path));
    await photos.addAll(missing.filter(Boolean));
    await shell.addAll(LOOKBOOK.map(path => new Request(path, {cache: 'reload'})));
  } catch {
    // Missing lookbook assets retry on demand. The dialog handles a failed load.
  }
  await self.skipWaiting();
}
self.addEventListener('install', event => event.waitUntil(installShell()));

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
  // The lookbook asks for current availability. Never serve or store a timestamped catalog.
  if (url.search && CATALOGS.includes(url.pathname.split('/').pop())) return;
  if (url.pathname.includes('/assets/brands/')) {
    event.respondWith(cacheFirst(request, CACHE));
    return;
  }
  // Never substitute the main app for a missing iframe. Its scripts and styling ship together.
  if (url.pathname.startsWith(LOOKBOOK_PATH)) {
    const photo = url.pathname.startsWith(LOOKBOOK_PATH + 'images/');
    event.respondWith(cacheFirst(request, photo ? HD_CACHE : CACHE));
    return;
  }
  event.respondWith(/\/assets\/(hd|lookbook|action|model-cutout)\//.test(url.pathname) ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request, cacheName = HD_CACHE) {
  const cache = await caches.open(cacheName);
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
    const cached = await cache.match(request) || (request.destination === 'document' ? await cache.match('./index.html') : null);
    if (cached) return cached;
    throw err;
  }
}

function isShell(url) {
  const name = url.pathname.split('/').pop();
  return name === '' || name === 'index.html' || name === 'manifest.json' || CATALOGS.includes(name);
}
