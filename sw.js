/* 찐맛집 PWA — 서비스 워커 (앱 셸 오프라인 캐시)
   상대 경로만 사용 → GitHub Pages 하위 경로(/repo/) 배포에서도 그대로 동작.
   캐시 버전을 올리면 activate 단계에서 이전 캐시를 자동 삭제한다. */
var CACHE_VERSION = 'jjinmatjip-shell-v1';
var SHELL_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './data.js',
  './i18n.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', function (event) {
  var scope = self.registration.scope;
  var urls = SHELL_FILES.map(function (p) { return new URL(p, scope).href; });
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(function (cache) { return cache.addAll(urls); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE_VERSION; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  /* 페이지 이동: 네트워크 우선 → 실패(오프라인) 시 캐시된 index.html */
  if (req.mode === 'navigate') {
    var indexUrl = new URL('./index.html', self.registration.scope).href;
    event.respondWith(
      fetch(req)
        .then(function (res) {
          var copy = res.clone();
          caches.open(CACHE_VERSION).then(function (cache) { cache.put(req, copy); });
          return res;
        })
        .catch(function () {
          return caches.match(indexUrl).then(function (hit) {
            return hit || caches.match(new URL('./', self.registration.scope).href);
          });
        })
    );
    return;
  }

  /* 정적 자산: 캐시 우선 → 없으면 네트워크(성공 시 캐시에 추가) */
  event.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE_VERSION).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      });
    })
  );
});
