// ============================================================
// CUFintek — Service Worker (cangkang aplikasi GitHub Pages)
// ------------------------------------------------------------
// - Hanya menyimpan file milik GitHub Pages (index, ikon, manifest).
// - Halaman aplikasi dari Google Apps Script (iframe) TIDAK bisa
//   di-cache oleh SW (beda domain); mode offline di dalam aplikasi
//   ditangani oleh aplikasi itu sendiri (IndexedDB + antrean).
// - Mode maintenance diatur dari config.json, bukan dari file ini.
// - Naikkan CACHE_VERSION bila daftar aset di bawah berubah.
// ============================================================
const CACHE_VERSION = 'cufintek-shell-v6';
const STATIC_CACHE = CACHE_VERSION + '-static';
const RUNTIME_CACHE = CACHE_VERSION + '-runtime';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './config.json',
  './site.webmanifest',
  './favicon.ico',
  './logo-cufintek.webp',
  './favicon-96x96.png',
  './favicon.svg',
  './apple-touch-icon.png',
  './web-app-manifest-192x192.png',
  './web-app-manifest-512x512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await Promise.all(APP_SHELL_ASSETS.map(async (asset) => {
      try {
        await cache.add(new Request(asset, { cache: 'reload' }));
      } catch (err) {
        console.warn('Lewati aset gagal pre-cache:', asset, err);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k !== STATIC_CACHE && k !== RUNTIME_CACHE)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

function fetchDenganBatasWaktu(request, ms) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), ms) : null;
  return fetch(request, { cache: 'no-store', signal: controller ? controller.signal : undefined })
    .finally(() => { if (timer) clearTimeout(timer); });
}

// Jaringan dulu (dengan batas waktu), jatuh ke cache bila gagal.
async function networkFirst(request, cacheKey, cacheName, ms) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetchDenganBatasWaktu(request, ms);
    if (res && res.ok) await cache.put(cacheKey, res.clone());
    return res;
  } catch (err) {
    const cached = (await cache.match(cacheKey, { ignoreSearch: true })) ||
                   (await caches.match(cacheKey, { ignoreSearch: true }));
    if (cached) return cached;
    throw err;
  }
}

// Cache dulu, perbarui di latar belakang.
async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request).then(async (res) => {
    if (res && res.ok) await cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  if (cached) return cached;
  const res = await network;
  return res || new Response('Offline - aset belum tersedia.', {
    status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;     // GAS, CDN, dll: tidak disentuh
  if (url.searchParams.has('ping')) return;            // cek koneksi asli dari index.html

  if (request.mode === 'navigate') {
    // Halaman cangkang dari cache dulu (langsung tampil), diperbarui di latar belakang.
    // Perubahan index.html terpakai pada pembukaan berikutnya.
    event.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match('./index.html');
      const segar = fetchDenganBatasWaktu(request, 8000).then(async (res) => {
        if (res && res.ok) await cache.put('./index.html', res.clone());
        return res;
      }).catch(() => null);
      if (cached) { event.waitUntil(segar); return cached; }
      const res = await segar;
      return res || new Response('<h3 style="font-family:sans-serif">Offline — halaman belum tersimpan di perangkat.</h3>', {
        status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    })());
    return;
  }

  if (url.pathname.endsWith('/config.json')) {
    event.respondWith(
      networkFirst(request, './config.json', RUNTIME_CACHE, 3500).catch(() =>
        new Response(JSON.stringify({ offline: true }), {
          status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' }
        }))
    );
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
