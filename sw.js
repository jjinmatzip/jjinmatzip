/* 찐맛집 PWA — 서비스 워커 (앱 셸 오프라인 캐시)
   상대 경로만 사용 → GitHub Pages 하위 경로(/repo/) 배포에서도 그대로 동작.
   캐시 버전을 올리면 activate 단계에서 이전 캐시를 자동 삭제한다.
   v2: Leaflet 로컬 vendor/ 를 셸 캐시에 포함 · 지도 타일은 외부 출처 패스스루 ·
       루프 움짤(.mp4)은 선캐시하지 않고 패스스루(설치 속도 보호).
   v4: 무워터마크 대표사진 · 사진 업로드 필수 · 3축 별점 필수 · 태그 간편 리뷰 · OSM 검색.
   v5: 대표사진·앱 자산 ?v=5 캐시 버스팅 · 원일 갈비탕 루프 움짤 추가 · 리뷰 시트 지도 검색 3버튼.
   v6: ?v=6 캐시 버스팅 · 시트 z-index 격리(지도가 시트 위로 뜨던 버그) · 라이트 대비·터치 타깃 44px.
   v7: ?v=7 캐시 버스팅 · 저장된 선택이 없을 때 기본 테마를 다크(dark)로 시작. */
var CACHE_VERSION = 'jjinmatjip-shell-v7';
var SHELL_FILES = [
  './',
  './index.html',
  './styles.css?v=7',
  './app.js?v=7',
  './data.js?v=7',
  './i18n.js?v=7',
  './manifest.json',
  './vendor/leaflet.css?v=1.9.4',
  './vendor/leaflet.js?v=1.9.4',
  './vendor/images/marker-icon.png',
  './vendor/images/marker-icon-2x.png',
  './vendor/images/marker-shadow.png',
  './vendor/images/layers.png',
  './vendor/images/layers-2x.png',
  /* 대표사진 4곳(4:3 WebP · 장당 32~115KB)만 선캐시. 루프 움짤(mp4)은 선캐시하지 않는다. · v7: ?v=7로 구버전 캐시 우회 */
  './images/wuchuujin-cover.webp?v=7',
  './images/wonil-cover.webp?v=7',
  './images/ilsin-cover.webp?v=7',
  './images/jjukkumi-cover.webp?v=7',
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

  /* 외부 출처(OpenStreetMap 지도 타일 등): 가로채지 않고 네트워크로 그대로 보낸다.
     지도 타일을 캐시하면 저장 공간이 빠르게 불어나므로 패스스루(브라우저 기본 캐시에 맡김). */
  if (url.origin !== self.location.origin) return;

  /* 루프 움짤(.mp4/.webm): 설치 때 선캐시하지 않는다. Range 요청이 많은 미디어라 SW가 끼어들지 않고
     그대로 네트워크로 보낸다. 오프라인이면 <video>가 poster 대표사진으로 자연스럽게 폴백한다. */
  if (/\.(mp4|webm)$/i.test(url.pathname)) return;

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

  /* 정적 자산(대표사진 webp 포함): 캐시 우선 → 없으면 네트워크(성공 시 캐시에 추가) */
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
