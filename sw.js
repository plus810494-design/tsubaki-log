// オフライン用：アプリ本体をキャッシュし、まずキャッシュを返す。開くたびに裏で最新を取り直す（次に開いたとき更新される）
const CACHE = 'farm-app-v13';
const ASSETS = [
  'index.html',
  'manifest.webmanifest',
  'config.js',
  'js/api.js',
  'js/app.js',
  'js/consent-text.js',
  'js/env.js',
  'js/fields.js',
  'js/flow.js',
  'js/parse.js',
  'js/records.js',
  'js/reminder.js',
  'js/store.js',
  'js/sync.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-192.png',
  'icons/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // ブラウザのHTTPキャッシュ（古い版）を使わず、必ず取り直す
      return c.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(e.request, { ignoreSearch: true }).then(function (hit) {
        var net = fetch(e.request).then(function (res) {
          if (res && res.ok && res.type === 'basic') cache.put(e.request, res.clone());
          return res;
        });
        // 圏外ではキャッシュ、キャッシュも無ければ入口のページ
        return hit ? (net.catch(function () {}), hit) : net.catch(function () { return cache.match('index.html'); });
      });
    })
  );
});
