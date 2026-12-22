/* ==========================================================================
   찐맛집 PWA — app.js (프레임워크 없음 · 순수 ES5+ / 파일 하나)
   - 3축(맛·서비스·위생) 분리 리뷰 · 레이더 SVG + 막대
   - 지도 3종(네이버·카카오·구글) — 언어별 순서 자동 전환 (ko: N→K→G / 그 외: G→N→K)
   - 인터랙티브 지도 보기(Leaflet + OpenStreetMap 타일 · 3축 평균 점수 핀 · 전체 보기/내 위치)
   - 대표사진(로컬 WebP) · 우츄진라멘 무음 루프 움짤(MP4, 자동재생·모션 최소화 시 정지사진 폴백)
   - 좋아요 ♥ · 짧은 댓글(작성/삭제, 인라인 확인) · 리뷰 쓰기 · 검색/필터/정렬
   - 5개국어 UI · 라이트/다크 · localStorage 저장
   ========================================================================== */
(function () {
  'use strict';

  var PREFIX = 'jjinmatjip.v1.';
  var KEYS = {
    places: PREFIX + 'places',
    reviews: PREFIX + 'reviews',
    liked: PREFIX + 'liked',
    comments: PREFIX + 'comments',
    locale: PREFIX + 'locale',
    theme: PREFIX + 'theme'
  };

  var I18N = window.JJIN_I18N || {};
  var LANGS = window.JJIN_LANGS || [];
  var SEED_PLACES = (window.JJIN_SEED && window.JJIN_SEED.places) ? window.JJIN_SEED.places : [];

  var CATS = ['korean', 'japanese', 'chinese', 'western', 'cafe', 'bunsik', 'omakase', 'other'];
  var CAT_SUFFIX = { korean: 'Korean', japanese: 'Japanese', chinese: 'Chinese', western: 'Western', cafe: 'Cafe', bunsik: 'Bunsik', omakase: 'Omakase', other: 'Other' };
  var LOCALE_TAGS = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', 'zh-TW': 'zh-Hant-TW', de: 'de-DE' };
  var SORTS = [['latest', 'sortLatest'], ['taste', 'sortTaste'], ['service', 'sortService'], ['hygiene', 'sortHygiene'], ['balance', 'sortBalance']];
  var SEARCH_DEBOUNCE_MS = 250;

  /* 대표사진(로컬 WebP · 4:3 · 최대 800px) — 시드 4곳 실제 촬영 사진만 */
  var COVERS = {
    wuchuujin: './images/wuchuujin-cover.webp',
    wonil: './images/wonil-cover.webp',
    ilsin: './images/ilsin-cover.webp',
    jjukkumi: './images/jjukkumi-cover.webp'
  };
  /* 2.6초 무음 루프 움짤(카드·상세에서만 자동재생, 지도 팝업은 정지 대표사진) */
  var LOOPS = { wuchuujin: './images/wuchuujin-loop.mp4' };
  var OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  var DEFAULT_CENTER = [36.4, 127.6];

  var HEART_SVG = '<svg class="glyph heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7-4.4-9.1-8.4C1.4 8.6 3.5 5.2 7 5.2c2 0 3.7 1 5 2.7 1.3-1.7 3-2.7 5-2.7 3.5 0 5.6 3.4 4.1 6.7-2.1 4-9.1 8.4-9.1 8.4z"/></svg>';
  var CHEV_SVG = '<svg class="glyph chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var state = {
    locale: 'ko',
    theme: 'light',
    q: '',
    category: 'all',
    area: 'all',
    sort: 'latest',
    liked: [],
    userPlaces: [],
    userReviews: [],
    comments: {},
    openComments: {},
    openReviews: {},
    pendingDelete: null,
    pendingTimer: null,
    sheetOpen: false,
    lastFocus: null,
    form: { category: 'korean', scores: { taste: 3, service: 3, hygiene: 3 } },
    view: 'list',
    mapReady: false,
    mapError: false,
    map: null,
    mapLayer: null,
    mapMarkers: {},
    mapKey: '',
    mapIds: '',
    activePopupId: null,
    meMarker: null,
    meCircle: null,
    pickMode: false,
    pickCenter: null,
    draft: null,
    mediaObservers: [],
    searchTimer: null
  };

  var els = {};
  var toastTimer = null;

  /* ------------------------------ storage ------------------------------ */
  function readRaw(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function writeRaw(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* 무시 (사생활 모드 등) */ }
  }
  function readJSON(key, fallback) {
    var raw = readRaw(key);
    if (!raw) return fallback;
    try {
      var val = JSON.parse(raw);
      return val == null ? fallback : val;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, val) {
    try { writeRaw(key, JSON.stringify(val)); } catch (e) { /* 무시 */ }
  }

  /* ------------------------------ helpers ------------------------------ */
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function t(key, vars) {
    var dict = I18N[state.locale] || I18N.ko || {};
    var s = dict[key];
    if (s == null) s = (I18N.ko && I18N.ko[key] != null) ? I18N.ko[key] : key;
    if (vars) {
      s = String(s).replace(/\{(\w+)\}/g, function (m, k) {
        return (vars[k] != null) ? String(vars[k]) : m;
      });
    }
    return String(s);
  }
  function loc(value) {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    if (value[state.locale] != null && value[state.locale] !== '') return value[state.locale];
    if (value.ko != null && value.ko !== '') return value.ko;
    for (var k in value) {
      if (Object.prototype.hasOwnProperty.call(value, k) && typeof value[k] === 'string' && value[k] !== '') return value[k];
    }
    return '';
  }
  function localizedInput(text, locale) {
    var out = { ko: text };
    if (locale && locale !== 'ko') out[locale] = text;
    return out;
  }
  function normName(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ''); }
  function nameMatches(nameValue, typed) {
    var n = normName(typed);
    if (!n || nameValue == null) return false;
    if (typeof nameValue === 'string') return normName(nameValue) === n;
    for (var k in nameValue) {
      if (Object.prototype.hasOwnProperty.call(nameValue, k) && normName(nameValue[k]) === n) return true;
    }
    return false;
  }
  function catLabel(cat) { return t('cat' + (CAT_SUFFIX[cat] || 'Other')); }
  function icon(name, cls) {
    return '<svg class="glyph' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }
  function tagOf() { return LOCALE_TAGS[state.locale] || 'ko-KR'; }
  function fmtScore(v) {
    var n = Math.round((Number(v) || 0) * 10) / 10;
    try {
      return new Intl.NumberFormat(tagOf(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
    } catch (e) { return n.toFixed(1); }
  }
  function fmtPrice(p) {
    if (p == null) return '';
    try { return '₩' + new Intl.NumberFormat(tagOf()).format(p); } catch (e) { return '₩' + p; }
  }
  function fmtDate(iso) {
    try {
      return new Intl.DateTimeFormat(tagOf(), { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date(iso));
    } catch (e) { return String(iso || '').slice(0, 10); }
  }
  function cmp(a, b) { return a === b ? 0 : (a < b ? -1 : 1); }

  /* ------------------------------ theme ------------------------------ */
  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    var meta = document.getElementById('themeColorMeta');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#12100E' : '#FBF6EE');
    if (els.themeBtn) {
      els.themeBtn.setAttribute('aria-label', t(state.theme === 'dark' ? 'themeToLight' : 'themeToDark'));
    }
    /* SVG 요소는 .hidden 속성이 아니라 hidden 어트리뷰트를 직접 다룬다 */
    if (els.themeIconSun) {
      if (state.theme === 'dark') els.themeIconSun.removeAttribute('hidden');
      else els.themeIconSun.setAttribute('hidden', '');
    }
    if (els.themeIconMoon) {
      if (state.theme === 'dark') els.themeIconMoon.setAttribute('hidden', '');
      else els.themeIconMoon.removeAttribute('hidden');
    }
  }

  /* ------------------------------ places ------------------------------ */
  function getAllPlaces() {
    var out = [];
    SEED_PLACES.forEach(function (p) {
      var revs = (p.reviews || []).concat(state.userReviews.filter(function (r) { return r.placeId === p.id; }));
      out.push(Object.assign({}, p, { reviews: sortReviews(revs), seedPlace: true }));
    });
    state.userPlaces.forEach(function (p) {
      var revs = state.userReviews.filter(function (r) { return r.placeId === p.id; });
      out.push(Object.assign({}, p, { reviews: sortReviews(revs) }));
    });
    return out;
  }
  function sortReviews(revs) {
    return revs.slice().sort(function (a, b) {
      return new Date(a.date || a.createdAt).getTime() - new Date(b.date || b.createdAt).getTime();
    });
  }
  function findPlace(id) {
    var all = getAllPlaces();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function metrics(place) {
    var rs = place.reviews || [];
    var n = rs.length;
    var sum = { taste: 0, service: 0, hygiene: 0 };
    var latest = 0;
    rs.forEach(function (r) {
      sum.taste += Number(r.taste) || 0;
      sum.service += Number(r.service) || 0;
      sum.hygiene += Number(r.hygiene) || 0;
      var ts = new Date(r.date || r.createdAt).getTime();
      if (ts > latest) latest = ts;
    });
    var d = n || 1;
    var avg = { taste: sum.taste / d, service: sum.service / d, hygiene: sum.hygiene / d };
    var mn = Math.min(avg.taste, avg.service, avg.hygiene);
    var mx = Math.max(avg.taste, avg.service, avg.hygiene);
    return { n: n, taste: avg.taste, service: avg.service, hygiene: avg.hygiene, min: mn, spread: mx - mn, latest: latest };
  }

  function haystack(place) {
    var parts = [];
    ['name', 'area', 'region', 'menu', 'hours'].forEach(function (f) {
      var o = place[f];
      if (o && typeof o === 'object') Object.keys(o).forEach(function (k) { parts.push(o[k]); });
      else if (typeof o === 'string') parts.push(o);
    });
    if (place.address) parts.push(place.address);
    /* 카테고리명은 그 가게의 카테고리만 검색 대상에 넣는다(전체를 넣으면 어떤 검색어든 모든 가게가 매칭됨) */
    var ownCatKey = 'cat' + (CAT_SUFFIX[place.category] || 'Other');
    Object.keys(I18N).forEach(function (lang) {
      if (I18N[lang] && I18N[lang][ownCatKey]) parts.push(I18N[lang][ownCatKey]);
    });
    (place.reviews || []).forEach(function (r) {
      if (typeof r.memo === 'string') parts.push(r.memo);
      else if (r.memo) Object.keys(r.memo).forEach(function (k) { parts.push(r.memo[k]); });
    });
    return parts.join(' ');
  }

  function visiblePlaces(all) {
    var q = state.q.trim().toLowerCase().replace(/\s+/g, '');
    var list = all.filter(function (p) {
      if (state.category !== 'all' && p.category !== state.category) return false;
      if (state.area !== 'all' && ((p.area && p.area.ko) || '') !== state.area) return false;
      if (q) {
        var hay = haystack(p).toLowerCase().replace(/\s+/g, '');
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var mm = {};
    list.forEach(function (p) { mm[p.id] = metrics(p); });
    list.sort(function (a, b) {
      var ma = mm[a.id], mb = mm[b.id];
      switch (state.sort) {
        case 'taste': return cmp(mb.taste, ma.taste) || (mb.latest - ma.latest);
        case 'service': return cmp(mb.service, ma.service) || (mb.latest - ma.latest);
        case 'hygiene': return cmp(mb.hygiene, ma.hygiene) || (mb.latest - ma.latest);
        case 'balance': return cmp(mb.min, ma.min) || cmp(ma.spread, mb.spread) || (mb.latest - ma.latest);
        default: return (mb.latest - ma.latest) || cmp(ma.n, mb.n);
      }
    });
    return list;
  }

  /* ------------------------------ SVG radar ------------------------------ */
  function radarSVG(m) {
    var CX = 72, CY = 70, R = 42;
    var dirs = [[0, -1], [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)], [-Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]];
    function pt(i, frac) { return [CX + dirs[i][0] * R * frac, CY + dirs[i][1] * R * frac]; }
    function tri(f) {
      return [pt(0, f[0]), pt(1, f[1]), pt(2, f[2])].map(function (p) {
        return p[0].toFixed(1) + ',' + p[1].toFixed(1);
      }).join(' ');
    }
    var grid = [0.25, 0.5, 0.75, 1].map(function (f) {
      return '<polygon class="radar-ring" points="' + tri([f, f, f]) + '"/>';
    }).join('');
    var axes = [0, 1, 2].map(function (i) {
      var p = pt(i, 1);
      return '<line class="radar-axis" x1="' + CX + '" y1="' + CY + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '"/>';
    }).join('');
    var data = [Math.max(0, Math.min(1, m.taste / 5)), Math.max(0, Math.min(1, m.service / 5)), Math.max(0, Math.min(1, m.hygiene / 5))];
    var dots = [0, 1, 2].map(function (i) {
      var p = pt(i, data[i]);
      return '<circle class="radar-dot" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.2"/>';
    }).join('');
    var labels =
      '<text class="radar-label" x="' + CX + '" y="13" text-anchor="middle">' + esc(t('axisTaste')) + '</text>' +
      '<text class="radar-label" x="2" y="134" text-anchor="start">' + esc(t('axisHygiene')) + '</text>' +
      '<text class="radar-label" x="142" y="134" text-anchor="end">' + esc(t('axisService')) + '</text>';
    var aria = t('radarAria', { taste: fmtScore(m.taste), service: fmtScore(m.service), hygiene: fmtScore(m.hygiene) });
    return '<svg viewBox="0 0 144 140" role="img" aria-label="' + esc(aria) + '">' +
      grid + axes +
      '<polygon class="radar-data" points="' + tri(data) + '"/>' +
      dots + labels + '</svg>';
  }

  function barsHTML(m) {
    var rows = [['taste', 'axisTaste', m.taste], ['service', 'axisService', m.service], ['hygiene', 'axisHygiene', m.hygiene]];
    return rows.map(function (a) {
      var pct = Math.max(0, Math.min(100, (a[2] / 5) * 100));
      return '<div class="bar-row" data-axis="' + a[0] + '">' +
        '<span class="bar-label">' + esc(t(a[1])) + '</span>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(1) + '%"></div></div>' +
        '<span class="bar-val">' + esc(fmtScore(a[2])) + '</span>' +
      '</div>';
    }).join('');
  }

  /* ------------------------------ map links ------------------------------ */
  function mapUrls(place) {
    var isKo = state.locale === 'ko';
    var nameKo = (place.name && place.name.ko) || '';
    var areaKo = (place.area && place.area.ko) || '';
    var nameCur = isKo ? nameKo : (loc(place.name) || nameKo);
    var areaCur = isKo ? areaKo : (loc(place.area) || loc(place.region) || areaKo);
    var addr = place.address || '';
    var qAreaName = (areaCur + ' ' + nameCur).trim() || addr;
    var qName = nameCur || addr;
    var qNameArea = (nameCur + ' ' + areaCur).trim();
    if (!isKo && !areaCur && qNameArea && addr) qNameArea = qNameArea + ' ' + addr;
    if (!qNameArea) qNameArea = addr;
    var coords = hasCoords(place) ? (Number(place.lat).toFixed(6) + ',' + Number(place.lng).toFixed(6)) : '';
    return {
      naver: place.naverUrl || ('https://map.naver.com/p/search/' + encodeURIComponent(qAreaName)),
      kakao: place.kakaoUrl || ('https://map.kakao.com/link/search/' + encodeURIComponent(qName)),
      google: place.googleUrl || ('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(coords || qNameArea))
    };
  }
  function mapOrder() {
    /* KO: 네이버 → 카카오 → 구글 / EN·JA·ZH-TW·DE: 구글 → 네이버 → 카카오 */
    return state.locale === 'ko' ? ['naver', 'kakao', 'google'] : ['google', 'naver', 'kakao'];
  }
  function mapRowHTML(place) {
    var name = loc(place.name);
    var urls = mapUrls(place);
    var labels = { naver: t('mapNaver'), kakao: t('mapKakao'), google: t('mapGoogle') };
    var marks = {
      naver: '<span class="map-mark" aria-hidden="true">N</span>',
      kakao: icon('talk'),
      google: '<span class="map-mark g-mark" aria-hidden="true">G</span>'
    };
    return '<div class="map-row">' + mapOrder().map(function (k) {
      var label = labels[k];
      return '<a class="map-btn map-' + k + '" data-map="' + k + '" href="' + esc(urls[k]) + '" target="_blank" rel="noopener noreferrer" aria-label="' +
        esc(t('mapOpenAria', { service: label, place: name })) + '">' + marks[k] + '<span>' + esc(label) + '</span></a>';
    }).join('') + '</div>';
  }

  /* ------------------------------ 대표사진 / 루프 움짤 ------------------------------ */
  function coverOf(place) { return (place && COVERS[place.id]) || ''; }

  function mediaHTML(place) {
    var cover = coverOf(place);
    if (!cover) return '';
    var alt = loc(place.name);
    var loop = LOOPS[place.id];
    var broken = "this.parentNode.classList.add('is-broken')";
    if (loop) {
      return '<div class="card-media has-loop">' +
        '<img class="card-photo" src="' + esc(cover) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async" onerror="' + broken + '">' +
        '<span class="media-ph" aria-hidden="true">' + icon('bowl') + '</span>' +
        '<video class="card-loop" muted loop playsinline preload="metadata" poster="' + esc(cover) + '" aria-hidden="true" tabindex="-1" data-loop data-src="' + esc(loop) + '"></video>' +
      '</div>';
    }
    return '<div class="card-media">' +
      '<img class="card-photo" src="' + esc(cover) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async" onerror="' + broken + '">' +
      '<span class="media-ph" aria-hidden="true">' + icon('bowl') + '</span>' +
    '</div>';
  }

  function prefersReducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  /* 카드가 다시 그려질 때마다 루프 움짤 재생을 다시 연결한다. */
  function wireCardMedia() {
    state.mediaObservers.forEach(function (io) { try { io.disconnect(); } catch (e) {} });
    state.mediaObservers = [];
    var vids = els.feedList.querySelectorAll('video[data-loop]');
    var reduce = prefersReducedMotion();
    var offline = (typeof navigator !== 'undefined' && navigator.onLine === false);
    for (var i = 0; i < vids.length; i++) {
      (function (v) {
        var wrap = v.parentNode;
        function dropLoop() {
          if (wrap) { wrap.classList.remove('is-playing'); wrap.classList.remove('has-loop'); wrap.classList.add('no-loop'); }
          v.hidden = true;
          try { v.pause(); } catch (e) {}
        }
        v.addEventListener('error', dropLoop);
        if (reduce) { dropLoop(); return; }   /* 모션 최소화 설정이면 정지 대표사진 유지 */
        if (offline) return;                   /* 오프라인이면 영상 요청 없이 poster 대표사진 유지 */
        var src = v.getAttribute('data-src');
        if (src && !v.getAttribute('src')) { v.setAttribute('src', src); v.load(); }
        v.addEventListener('playing', function () {
          if (wrap) wrap.classList.add('is-playing');
        });
        function tryPlay() {
          if (state.view !== 'list' || v.hidden) return;
          var p = v.play();
          if (p && p.catch) p.catch(function () { /* 자동재생이 막히면 대표사진 유지 */ });
        }
        if ('IntersectionObserver' in window) {
          var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (en) {
              if (en.isIntersecting) tryPlay();
              else if (!v.paused) { try { v.pause(); } catch (e) {} }
            });
          }, { threshold: 0.2 });
          io.observe(v);
          state.mediaObservers.push(io);
        } else {
          tryPlay();
        }
      })(vids[i]);
    }
  }

  /* ------------------------------ 인터랙티브 지도 (Leaflet + OSM) ------------------------------ */
  function hasCoords(p) {
    if (!p || p.lat == null || p.lng == null || p.lat === '' || p.lng === '') return false;
    var lat = Number(p.lat), lng = Number(p.lng);
    if (!isFinite(lat) || !isFinite(lng)) return false;
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  }
  function avgScore(m) { return (m.taste + m.service + m.hygiene) / 3; }

  function miniAxesHTML(m) {
    var axes = [['taste', 'axisTaste', m.taste], ['service', 'axisService', m.service], ['hygiene', 'axisHygiene', m.hygiene]];
    return axes.map(function (a) {
      return '<span class="mini" data-axis="' + a[0] + '"><i></i>' + esc(t(a[1])) + ' ' + esc(fmtScore(a[2])) + '</span>';
    }).join('');
  }

  function latestDateHTML(m, extraClass) {
    if (!m || !m.n || !m.latest) return '';
    return '<p class="latest-date' + (extraClass ? ' ' + extraClass : '') + '">' + icon('clock') + '<span>' +
      esc(t('latestReview', { date: fmtDate(m.latest) })) + '</span></p>';
  }

  function popupHTML(place) {
    var m = metrics(place);
    var name = loc(place.name);
    var revs = place.reviews || [];
    var memo = revs.length ? loc(revs[revs.length - 1].memo) : '';
    var region = loc(place.region);
    var cover = coverOf(place);
    var photo = cover
      ? '<div class="jj-pop-photo"><img src="' + esc(cover) + '" alt="' + esc(name) + '" loading="lazy" decoding="async" onerror="this.parentNode.classList.add(\'is-broken\')"></div>'
      : '';
    return '<div class="jj-pop">' + photo +
      '<p class="jj-pop-meta" data-cat="' + esc(place.category) + '">' + esc(catLabel(place.category)) + (region ? ' · ' + esc(region) : '') + '</p>' +
      '<h3 class="jj-pop-name">' + esc(name) + '</h3>' +
      '<div class="jj-pop-axes">' + miniAxesHTML(m) + '</div>' +
      latestDateHTML(m, 'jj-pop-latest') +
      (memo ? '<p class="jj-pop-memo">' + esc(memo) + '</p>' : '') +
      mapRowHTML(place) +
      '<button type="button" class="jj-pop-detail" data-detail="' + esc(place.id) + '">' + icon('list') + '<span>' + esc(t('mapDetail')) + '</span></button>' +
    '</div>';
  }

  function pinIcon(place) {
    var avg = avgScore(metrics(place));
    return L.divIcon({
      className: 'jj-pin-wrap',
      html: '<div class="jj-pin"><span>' + esc(fmtScore(avg)) + '</span></div>',
      iconSize: [46, 56],
      iconAnchor: [23, 53],
      popupAnchor: [0, -46]
    });
  }

  function showMapFallback() {
    state.mapError = true;
    els.mapFallback.hidden = false;
    els.mapEmpty.hidden = true;
    if (els.mapCount) els.mapCount.textContent = '';
  }

  function ensureMap() {
    if (state.mapReady) return true;
    if (state.mapError) return false;
    if (!window.L || typeof window.L.map !== 'function') { showMapFallback(); return false; }
    try {
      var map = L.map(els.mapCanvas, {
        center: DEFAULT_CENTER,
        zoom: 7,
        minZoom: 3,
        maxZoom: 19,
        zoomControl: true,
        attributionControl: false,
        worldCopyJump: true
      });
      L.control.attribution({ position: 'bottomleft' }).addTo(map);
      var layer = L.tileLayer(OSM_TILE_URL, {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
      });
      var loaded = 0, errs = 0, notice = false;
      layer.on('tileload', function () {
        loaded++;
        if (notice) { notice = false; errs = 0; els.mapNotice.hidden = true; }
      });
      layer.on('tileerror', function () {
        errs++;
        if (!notice && loaded === 0 && errs >= 2) { notice = true; els.mapNotice.hidden = false; }
      });
      layer.addTo(map);
      map.on('move', updatePickCoords);
      state.map = map;
      state.mapLayer = layer;
      state.mapReady = true;
      window.addEventListener('online', function () {
        if (state.mapReady && state.mapLayer) state.mapLayer.redraw();
      });
      return true;
    } catch (e) {
      state.mapError = true;
      try { if (state.map) state.map.remove(); } catch (e2) {}
      state.map = null; state.mapLayer = null; state.mapReady = false;
      showMapFallback();
      return false;
    }
  }

  function setActivePin(id) {
    Object.keys(state.mapMarkers).forEach(function (pid) {
      var mk = state.mapMarkers[pid];
      var el = mk.getElement();
      if (pid === id) {
        if (el) el.classList.add('is-active');
        mk.setZIndexOffset(600);
      } else {
        if (el) el.classList.remove('is-active');
        mk.setZIndexOffset(0);
      }
    });
  }

  function fitMapBounds(animate) {
    if (!state.mapReady) return false;
    var pts = Object.keys(state.mapMarkers).map(function (id) { return state.mapMarkers[id].getLatLng(); });
    if (!pts.length) return false;
    if (pts.length === 1) {
      state.map.setView(pts[0], 16, { animate: !!animate });
    } else {
      state.map.fitBounds(L.latLngBounds(pts), { padding: [46, 46], maxZoom: 15, animate: !!animate });
    }
    return true;
  }

  function renderMap() {
    if (!state.mapReady) return;
    var all = getAllPlaces();
    var vis = visiblePlaces(all);
    var pinned = vis.filter(hasCoords);
    var noCoords = vis.length - pinned.length;
    els.mapCount.textContent = noCoords > 0
      ? t('mapCountPartial', { shown: pinned.length, none: noCoords })
      : t('mapCount', { n: pinned.length });
    els.mapEmpty.hidden = pinned.length > 0;
    var key = state.locale + '#' + pinned.map(function (p) {
      var m = metrics(p);
      return [p.id, m.n, m.taste, m.service, m.hygiene].join('~');
    }).join(',');
    if (key === state.mapKey) return;
    state.mapKey = key;
    var ids = pinned.map(function (p) { return p.id; }).join(',');
    var changedSet = ids !== state.mapIds;
    state.mapIds = ids;
    state.activePopupId = null;
    Object.keys(state.mapMarkers).forEach(function (id) { state.map.removeLayer(state.mapMarkers[id]); });
    state.mapMarkers = {};
    pinned.forEach(function (place) {
      var m = metrics(place);
      var marker = L.marker([Number(place.lat), Number(place.lng)], {
        icon: pinIcon(place),
        title: loc(place.name),
        keyboard: true,
        riseOnHover: true
      });
      marker.bindPopup(popupHTML(place), { className: 'jj-popup', minWidth: 264, maxWidth: 300, autoPanPadding: [24, 24] });
      marker.on('popupopen', function () { state.activePopupId = place.id; setActivePin(place.id); });
      marker.on('popupclose', function () {
        if (state.activePopupId === place.id) { state.activePopupId = null; setActivePin(null); }
      });
      marker.addTo(state.map);
      var el = marker.getElement();
      if (el) el.setAttribute('aria-label', t('mapPinAria', { place: loc(place.name), score: fmtScore(avgScore(m)) }));
      state.mapMarkers[place.id] = marker;
    });
    if (changedSet && pinned.length) fitMapBounds(false);
  }

  function updatePickCoords() {
    if (!state.mapReady) return;
    var c = state.map.getCenter();
    state.pickCenter = [c.lat, c.lng];
    if (els.pickCoords) els.pickCoords.textContent = c.lat.toFixed(6) + ', ' + c.lng.toFixed(6);
  }

  function setView(view) {
    view = (view === 'map' || view === 'log') ? view : 'list';
    state.view = view;
    var btns = els.viewSeg.querySelectorAll('button[data-view]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-checked', btns[i].getAttribute('data-view') === view ? 'true' : 'false');
    }
    if (els.myLogBtn) els.myLogBtn.setAttribute('aria-pressed', view === 'log' ? 'true' : 'false');
    els.feed.hidden = view !== 'list';
    els.mapSec.hidden = view !== 'map';
    if (els.myLogSec) els.myLogSec.hidden = view !== 'log';
    if (view === 'map') {
      if (ensureMap()) {
        renderMap();
        window.requestAnimationFrame(function () {
          if (!state.mapReady) return;
          state.map.invalidateSize();
          window.setTimeout(function () { if (state.mapReady) state.map.invalidateSize(); }, 140);
        });
        /* 지도 보기로 전환하면 지도가 화면에 들어오도록 부드럽게 이동 (고정 상단바 68px 보정) */
        try {
          var y = els.mapSec.getBoundingClientRect().top + window.pageYOffset - 68;
          if (Math.abs(window.pageYOffset - Math.max(0, y)) > 8) {
            window.scrollTo({ top: Math.max(0, y), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          }
        } catch (e) {}
      }
    } else {
      if (state.pickMode) endPick();
      if (view === 'log') renderMyLog();
    }
  }

  function openDetailFromMap(id) {
    var place = findPlace(id);
    if (!place) return;
    state.activePopupId = null;
    if (state.mapReady) state.map.closePopup();
    state.openReviews[id] = true;
    state.openComments[id] = true;
    setView('list');
    renderFeed();
    var card = findCardEl(id);
    if (card) {
      card.classList.add('just-added');
      window.setTimeout(function () { card.classList.remove('just-added'); }, 1800);
      try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { try { card.scrollIntoView(); } catch (e2) {} }
      var cmtBtn = card.querySelector('.act-comments');
      if (cmtBtn) { try { cmtBtn.focus({ preventScroll: true }); } catch (e3) { cmtBtn.focus(); } }
    }
  }

  function drawMe(lat, lng, acc) {
    if (state.meCircle) { state.map.removeLayer(state.meCircle); state.meCircle = null; }
    if (state.meMarker) { state.map.removeLayer(state.meMarker); state.meMarker = null; }
    var r = Math.max(15, Math.min(Number(acc) || 25, 300));
    state.meCircle = L.circle([lat, lng], {
      radius: r, stroke: true, color: '#2563EB', weight: 1, opacity: 0.45,
      fillColor: '#3B82F6', fillOpacity: 0.14, interactive: false
    }).addTo(state.map);
    state.meMarker = L.circleMarker([lat, lng], {
      radius: 7, stroke: true, color: '#FFFFFF', weight: 3,
      fillColor: '#2563EB', fillOpacity: 1, interactive: false
    }).addTo(state.map);
  }

  function locateMe() {
    if (!state.mapReady) { showToast(t('mapLoadFail')); return; }
    if (!navigator.geolocation) { showToast(t('mapLocateFail')); return; }
    showToast(t('mapLocating'));
    els.mapLocBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(function (pos) {
      els.mapLocBtn.disabled = false;
      var lat = pos.coords.latitude, lng = pos.coords.longitude;
      drawMe(lat, lng, pos.coords.accuracy);
      state.map.setView([lat, lng], Math.max(state.map.getZoom(), 15));
      showToast(t('mapLocateDone'));
    }, function (err) {
      els.mapLocBtn.disabled = false;
      showToast(t(err && err.code === 1 ? 'mapLocateDenied' : 'mapLocateFail'));
    }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 120000 });
  }

  function readDraft() {
    return {
      name: els.fName.value, region: els.fRegion.value, memo: els.fMemo.value,
      lat: els.fLat.value, lng: els.fLng.value,
      category: state.form.category,
      scores: { taste: state.form.scores.taste, service: state.form.scores.service, hygiene: state.form.scores.hygiene }
    };
  }
  function startPick() {
    state.draft = readDraft();
    closeSheet();
    setView('map');
    if (!state.mapReady) {
      setView('list');
      openSheet({ draft: true });
      showToast(t('mapLoadFail'));
      return;
    }
    state.pickMode = true;
    els.pickBar.hidden = false;
    els.pickCross.hidden = false;
    var lat = Number(state.draft.lat), lng = Number(state.draft.lng);
    if (state.draft.lat !== '' && state.draft.lng !== '' && isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      state.map.setView([lat, lng], Math.max(state.map.getZoom(), 16), { animate: false });
    }
    updatePickCoords();
    window.setTimeout(function () { if (state.mapReady) state.map.invalidateSize(); }, 80);
  }
  function endPick() {
    state.pickMode = false;
    if (els.pickBar) els.pickBar.hidden = true;
    if (els.pickCross) els.pickCross.hidden = true;
  }
  function confirmPick() {
    if (!state.pickMode || !state.mapReady) return;
    var c = state.pickCenter || [state.map.getCenter().lat, state.map.getCenter().lng];
    endPick();
    if (!state.draft) state.draft = {};
    state.draft.lat = c[0].toFixed(6);
    state.draft.lng = c[1].toFixed(6);
    setView('list');
    openSheet({ draft: true });
    showToast(t('mapPickDone'));
  }
  function cancelPick() {
    if (!state.pickMode) return;
    endPick();
    setView('list');
    openSheet({ draft: true });
  }

  function resetFilters() {
    cancelSearchRender();
    state.q = '';
    els.q.value = '';
    els.qClear.hidden = true;
    state.category = 'all';
    state.area = 'all';
    state.sort = 'latest';
    renderChips();
    renderFeed();
    els.q.focus();
  }

  /* ------------------------------ 검색 디바운스 · 내 기록 ------------------------------ */
  function cancelSearchRender() {
    if (state.searchTimer) { window.clearTimeout(state.searchTimer); state.searchTimer = null; }
  }
  function scheduleSearchRender() {
    cancelSearchRender();
    state.searchTimer = window.setTimeout(function () {
      state.searchTimer = null;
      renderFeed();
    }, SEARCH_DEBOUNCE_MS);
  }
  function searchInputHandler(e) {
    state.q = els.q.value;
    els.qClear.hidden = !els.q.value;
    if (e && e.isComposing) { cancelSearchRender(); return; }
    scheduleSearchRender();
  }
  function searchCompositionEndHandler() {
    state.q = els.q.value;
    els.qClear.hidden = !els.q.value;
    scheduleSearchRender();
  }
  function searchClearHandler() {
    cancelSearchRender();
    els.q.value = '';
    state.q = '';
    els.qClear.hidden = true;
    renderFeed();
    els.q.focus();
  }

  function myLogReviews() {
    return state.userReviews.slice().sort(function (a, b) {
      return new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime();
    });
  }
  function myLogScoresHTML(r) {
    var axes = [['taste', 'axisTaste'], ['service', 'axisService'], ['hygiene', 'axisHygiene']];
    return axes.map(function (a) {
      return '<span class="mini" data-axis="' + a[0] + '"><i></i>' + esc(t(a[1])) + ' ' + esc(fmtScore(r[a[0]])) + '</span>';
    }).join('');
  }
  function myLogItemHTML(r) {
    var place = findPlace(r.placeId);
    var name = place ? loc(place.name) : '';
    var region = place ? (loc(place.region) || loc(place.area)) : '';
    var when = fmtDate(r.createdAt || r.date);
    var chips = (place ? '<span class="meta-chip meta-cat" data-cat="' + esc(place.category) + '">' + esc(catLabel(place.category)) + '</span>' : '') +
      (region ? '<span class="meta-chip meta-area">' + esc(region) + '</span>' : '');
    var openBtn = place
      ? '<button type="button" class="btn-sm btn-plain mylog-open" data-log-open="' + esc(place.id) + '" aria-label="' +
        esc(t('myLogShowAria', { place: name })) + '">' + esc(t('myLogShowPlace')) + '</button>'
      : '';
    return '<li class="mylog-item" data-log-item="' + esc(r.id) + '">' +
      '<div class="mylog-item-head">' +
        '<h3 class="mylog-name">' + esc(name || loc(r.memo)) + '</h3>' +
        '<span class="mylog-date">' + esc(when) + '</span>' +
      '</div>' +
      (chips ? '<div class="place-meta">' + chips + '</div>' : '') +
      '<div class="mini-scores mylog-scores">' + myLogScoresHTML(r) + '</div>' +
      '<p class="mylog-memo">' + esc(loc(r.memo)) + '</p>' +
      (openBtn ? '<div class="mylog-actions">' + openBtn + '</div>' : '') +
    '</li>';
  }
  function renderMyLog() {
    var list = myLogReviews();
    var n = list.length;
    if (els.myLogTotal) els.myLogTotal.textContent = t('myLogCount', { n: n });
    if (els.myLogBtn) els.myLogBtn.setAttribute('aria-label', t('myLogAria', { n: n }));
    if (els.myLogList) {
      els.myLogList.innerHTML = n ? list.map(myLogItemHTML).join('') : '';
      els.myLogList.hidden = n === 0;
    }
    if (els.myLogEmpty) els.myLogEmpty.hidden = n > 0;
  }
  function openPlaceFromLog(id) {
    var place = findPlace(id);
    if (!place) return;
    cancelSearchRender();
    state.q = '';
    els.q.value = '';
    els.qClear.hidden = true;
    state.category = 'all';
    state.area = 'all';
    state.sort = 'latest';
    state.openReviews[id] = true;
    renderChips();
    setView('list');
    renderFeed();
    var card = findCardEl(id);
    if (card) {
      card.classList.add('just-added');
      window.setTimeout(function () { card.classList.remove('just-added'); }, 1800);
      try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { try { card.scrollIntoView(); } catch (e2) {} }
      var revBtn = card.querySelector('.act-reviews');
      if (revBtn) { try { revBtn.focus({ preventScroll: true }); } catch (e3) { try { revBtn.focus(); } catch (e4) {} } }
    }
  }

  /* ------------------------------ comments ------------------------------ */
  function commentsHTML(placeId) {
    var cmts = state.comments[placeId] || [];
    var items = cmts.map(function (c) {
      var confirming = state.pendingDelete && state.pendingDelete.placeId === placeId && state.pendingDelete.commentId === c.id;
      if (confirming) {
        return '<li class="comment-item confirming" data-cid="' + esc(c.id) + '">' +
          '<div class="comment-confirm"><span>' + esc(t('commentDeleteConfirm')) + '</span>' +
          '<div class="confirm-actions">' +
          '<button type="button" class="btn-sm btn-danger" data-act="comment-del-yes" data-id="' + esc(placeId) + '" data-cid="' + esc(c.id) + '">' + esc(t('commentDeleteYes')) + '</button>' +
          '<button type="button" class="btn-sm btn-plain" data-act="comment-del-no" data-id="' + esc(placeId) + '" data-cid="' + esc(c.id) + '">' + esc(t('commentDeleteNo')) + '</button>' +
          '</div></div></li>';
      }
      return '<li class="comment-item" data-cid="' + esc(c.id) + '">' +
        '<div class="comment-main"><p class="comment-text">' + esc(c.text) + '</p>' +
        '<button type="button" class="comment-del" data-act="comment-del" data-id="' + esc(placeId) + '" data-cid="' + esc(c.id) + '" aria-label="' + esc(t('commentDeleteAria')) + '">' + icon('trash') + '</button>' +
        '</div></li>';
    }).join('');
    var listOrEmpty = cmts.length
      ? '<ul class="comment-list">' + items + '</ul>'
      : '<p class="comments-empty">' + esc(t('commentsEmpty')) + '</p>';
    return listOrEmpty +
      '<form class="comment-form" data-place="' + esc(placeId) + '" novalidate>' +
        '<label class="sr-only" for="c-input-' + esc(placeId) + '">' + esc(t('commentInputLabel')) + '</label>' +
        '<input id="c-input-' + esc(placeId) + '" type="text" maxlength="80" autocomplete="off" placeholder="' + esc(t('commentPlaceholder')) + '" aria-describedby="c-err-' + esc(placeId) + '">' +
        '<button type="submit">' + esc(t('commentSubmit')) + '</button>' +
      '</form>' +
      '<p class="comment-err" id="c-err-' + esc(placeId) + '" hidden>' + esc(t('commentEmptyError')) + '</p>';
  }

  /* ------------------------------ card ------------------------------ */
  function cardHTML(place) {
    var m = metrics(place);
    var liked = state.liked.indexOf(place.id) !== -1;
    var likeCount = (Number(place.baseLikes) || 0) + (liked ? 1 : 0);
    var name = loc(place.name);
    var regionLabel = loc(place.region);
    var reviews = place.reviews;
    var nRev = reviews.length;
    var latest = nRev ? reviews[nRev - 1] : null;
    var latestMemo = latest ? loc(latest.memo) : '';
    var cmts = state.comments[place.id] || [];
    var cmtOpen = !!state.openComments[place.id];
    var revOpen = !!state.openReviews[place.id];

    var revCountKey = nRev === 1 ? 'reviewsClosedOne' : 'reviewsClosed';
    var revOpenKey = nRev === 1 ? 'reviewsOpenOne' : 'reviewsOpen';
    var revLabel = t(revCountKey, { n: nRev });
    var revAria = revOpen ? t(revOpenKey, { n: nRev }) : revLabel;
    var likeAria = t(liked ? 'likeOnAria' : 'likeOffAria', { place: name });
    var cmtAria = t(cmtOpen ? 'commentsOpenAria' : 'commentsClosedAria', { place: name });

    var meta = '<span class="meta-chip meta-cat" data-cat="' + esc(place.category) + '">' + esc(catLabel(place.category)) + '</span>' +
      (regionLabel ? '<span class="meta-chip meta-area">' + esc(regionLabel) + '</span>' : '') +
      '<span class="meta-chip meta-direct">' + esc(t('badgeDirect')) + '</span>';

    var address = place.address
      ? '<p class="place-addr">' + icon('pin') + '<span>' + esc(place.address) + '</span></p>'
      : '';

    var menu = loc(place.menu);
    var hours = loc(place.hours);
    var facts = '';
    if (menu) {
      facts += '<li>' + icon('bowl') + '<span><b class="fact-k">' + esc(t('menuLabel')) + '</b> ' + esc(menu) +
        (place.price != null ? ' · <b class="price">' + esc(fmtPrice(place.price)) + '</b>' : '') + '</span></li>';
    }
    if (hours) {
      facts += '<li>' + icon('clock') + '<span><b class="fact-k">' + esc(t('hoursLabel')) + '</b> ' + esc(hours) + '</span></li>';
    }
    if (facts) facts = '<ul class="facts">' + facts + '</ul>';

    var reviewItems = reviews.map(function (r) {
      var when = fmtDate(r.date || r.createdAt);
      var who = r.seed ? t('authorSeed') : '';
      var metaLine = who ? t('reviewDateAuthor', { date: when, author: who }) : when;
      var mini = ['taste', 'service', 'hygiene'].map(function (ax) {
        var axKey = ax === 'taste' ? 'axisTaste' : (ax === 'service' ? 'axisService' : 'axisHygiene');
        return '<span class="mini" data-axis="' + ax + '"><i></i>' + esc(t(axKey)) + ' ' + esc(fmtScore(r[ax])) + '</span>';
      }).join('');
      return '<li class="review-item">' +
        '<div class="review-meta"><span>' + esc(metaLine) + '</span><span class="mini-scores">' + mini + '</span></div>' +
        '<p class="review-memo">' + esc(loc(r.memo)) + '</p></li>';
    }).join('');

    return '<article class="card" data-card="' + esc(place.id) + '">' +
      mediaHTML(place) +
      '<header class="card-head"><div><h3 class="place-name">' + esc(name) + '</h3><div class="place-meta">' + meta + '</div></div></header>' +
      address +
      '<div class="metrics"><div class="radar">' + radarSVG(m) + '</div><div class="bars">' + barsHTML(m) + '</div></div>' +
      latestDateHTML(m) +
      (latestMemo ? '<p class="latest-memo"><span class="latest-memo-text">' + esc(latestMemo) + '</span></p>' : '') +
      facts +
      mapRowHTML(place) +
      '<footer class="card-foot">' +
        '<button type="button" class="act act-like" data-act="like" data-id="' + esc(place.id) + '" aria-pressed="' + (liked ? 'true' : 'false') + '" aria-label="' + esc(likeAria) + '">' +
          HEART_SVG + '<span class="act-label">' + esc(t('likeLabel')) + '</span><span class="act-num" data-like-count>' + likeCount + '</span></button>' +
        '<button type="button" class="act act-comments" data-act="comments" data-id="' + esc(place.id) + '" aria-expanded="' + (cmtOpen ? 'true' : 'false') + '" aria-controls="comments-' + esc(place.id) + '" aria-label="' + esc(cmtAria) + '">' +
          icon('talk') + '<span class="act-label">' + esc(t('commentLabel')) + '</span><span class="act-num" data-comment-count>' + cmts.length + '</span></button>' +
        '<button type="button" class="act act-reviews" data-act="reviews" data-id="' + esc(place.id) + '" aria-expanded="' + (revOpen ? 'true' : 'false') + '" aria-controls="reviews-' + esc(place.id) + '" aria-label="' + esc(revAria) + '">' +
          icon('list') + '<span class="act-label">' + esc(revLabel) + '</span>' + CHEV_SVG + '</button>' +
      '</footer>' +
      '<ul class="review-list" id="reviews-' + esc(place.id) + '"' + (revOpen ? '' : ' hidden') + '>' + reviewItems + '</ul>' +
      '<div class="comments" id="comments-' + esc(place.id) + '"' + (cmtOpen ? '' : ' hidden') + '>' + commentsHTML(place.id) + '</div>' +
    '</article>';
  }

  /* ------------------------------ render ------------------------------ */
  function renderStats(all) {
    var reviews = 0;
    all.forEach(function (p) { reviews += p.reviews.length; });
    els.heroStats.innerHTML =
      '<span class="stat">' + esc(t('statPlaces', { n: all.length })) + '</span>' +
      '<span class="stat">' + esc(t('statReviews', { n: reviews })) + '</span>';
  }

  function renderChips() {
    var all = getAllPlaces();
    var present = {};
    all.forEach(function (p) { present[p.category] = true; });
    if (state.category !== 'all' && !present[state.category]) state.category = 'all';
    var cats = CATS.filter(function (c) { return present[c]; });
    els.catChips.innerHTML =
      chipHTML('all', t('filterAll'), state.category === 'all', 'cat') +
      cats.map(function (c) { return chipHTML(c, catLabel(c), state.category === c, 'cat'); }).join('');

    var areaMap = {};
    all.forEach(function (p) {
      var k = (p.area && p.area.ko) || '';
      if (k && !areaMap[k]) areaMap[k] = loc(p.area) || k;
    });
    if (state.area !== 'all' && !areaMap[state.area]) state.area = 'all';
    els.areaChips.innerHTML =
      chipHTML('all', t('filterAll'), state.area === 'all', 'area') +
      Object.keys(areaMap).map(function (k) { return chipHTML(k, areaMap[k], state.area === k, 'area'); }).join('');

    els.sortSeg.innerHTML = SORTS.map(function (s) {
      return '<button type="button" role="radio" aria-checked="' + (state.sort === s[0] ? 'true' : 'false') + '" data-sort="' + s[0] + '">' + esc(t(s[1])) + '</button>';
    }).join('');
  }
  function chipHTML(value, label, active, kind) {
    return '<button type="button" class="chip" aria-pressed="' + (active ? 'true' : 'false') + '" data-' + kind + '="' + esc(value) + '">' + esc(label) + '</button>';
  }

  function renderFeed() {
    var all = getAllPlaces();
    renderStats(all);
    if (els.myLogCount) {
      var myN = state.userReviews.length;
      els.myLogCount.textContent = String(myN);
      els.myLogCount.hidden = myN === 0;
    }
    var list = visiblePlaces(all);
    if (list.length !== all.length) {
      els.shownCount.hidden = false;
      els.shownCount.textContent = t('shownCount', { shown: list.length, total: all.length });
    } else {
      els.shownCount.hidden = true;
      els.shownCount.textContent = '';
    }
    if (!list.length) {
      els.feedList.innerHTML = '';
      els.emptyState.hidden = false;
    } else {
      els.emptyState.hidden = true;
      els.feedList.innerHTML = list.map(cardHTML).join('');
    }
    wireCardMedia();
    if (state.mapReady) renderMap();
  }

  function applyStaticI18n() {
    document.title = t('docTitle');
    var meta = LANGS.filter(function (l) { return l.code === state.locale; })[0] || LANGS[0] || { htmlLang: 'ko' };
    document.documentElement.lang = meta.htmlLang;
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
    nodes = document.querySelectorAll('[data-i18n-ph]');
    for (var j = 0; j < nodes.length; j++) nodes[j].setAttribute('placeholder', t(nodes[j].getAttribute('data-i18n-ph')));
    nodes = document.querySelectorAll('[data-i18n-aria]');
    for (var k = 0; k < nodes.length; k++) nodes[k].setAttribute('aria-label', t(nodes[k].getAttribute('data-i18n-aria')));
    if (els.themeBtn) els.themeBtn.setAttribute('aria-label', t(state.theme === 'dark' ? 'themeToLight' : 'themeToDark'));
    if (els.myLogBtn) els.myLogBtn.setAttribute('aria-label', t('myLogAria', { n: state.userReviews.length }));
    renderSheetControls();
    updateMemoCount();
  }

  /* ------------------------------ sheet form ------------------------------ */
  function renderSheetControls() {
    els.catPick.innerHTML = CATS.map(function (c) {
      return '<button type="button" role="radio" class="cat-opt" data-cat-opt="' + c + '" aria-checked="' + (state.form.category === c ? 'true' : 'false') + '">' + esc(catLabel(c)) + '</button>';
    }).join('');

    var axes = [['taste', 'axisTaste'], ['service', 'axisService'], ['hygiene', 'axisHygiene']];
    els.scoreGroups.innerHTML = axes.map(function (a) {
      var val = state.form.scores[a[0]];
      var btns = [1, 2, 3, 4, 5].map(function (v) {
        return '<button type="button" role="radio" data-v="' + v + '" aria-checked="' + (val === v ? 'true' : 'false') + '" aria-label="' +
          esc(t(a[1]) + ' ' + t('scoreUnit', { v: v })) + '">' + v + '</button>';
      }).join('');
      return '<div class="score-axis" data-axis="' + a[0] + '">' +
        '<div class="score-head"><span class="score-name"><i></i><span>' + esc(t(a[1])) + '</span></span>' +
        '<output class="score-out" data-out="' + a[0] + '">' + esc(t('scoreUnit', { v: val })) + '</output></div>' +
        '<div class="score-btns" role="radiogroup" aria-label="' + esc(t(a[1])) + '" data-score-group="' + a[0] + '">' + btns + '</div>' +
      '</div>';
    }).join('');
  }
  function updateMemoCount() {
    if (!els.memoCount || !els.fMemo) return;
    els.memoCount.textContent = t('fieldMemoCount', { n: els.fMemo.value.length });
  }
  function resetForm() {
    state.form = { category: state.category !== 'all' ? state.category : 'korean', scores: { taste: 3, service: 3, hygiene: 3 } };
    if (els.fName) els.fName.value = '';
    if (els.fRegion) els.fRegion.value = '';
    if (els.fMemo) els.fMemo.value = '';
    if (els.fLat) els.fLat.value = '';
    if (els.fLng) els.fLng.value = '';
    if (els.errName) els.errName.hidden = true;
    if (els.errMemo) els.errMemo.hidden = true;
    if (els.errCoordPair) els.errCoordPair.hidden = true;
    if (els.errCoordRange) els.errCoordRange.hidden = true;
    if (els.fName) els.fName.removeAttribute('aria-invalid');
    if (els.fMemo) els.fMemo.removeAttribute('aria-invalid');
    if (els.fLat) els.fLat.removeAttribute('aria-invalid');
    if (els.fLng) els.fLng.removeAttribute('aria-invalid');
    renderSheetControls();
    updateMemoCount();
  }

  function applyDraftToSheet(d) {
    state.form = { category: d.category, scores: { taste: d.scores.taste, service: d.scores.service, hygiene: d.scores.hygiene } };
    els.fName.value = d.name || '';
    els.fRegion.value = d.region || '';
    els.fMemo.value = d.memo || '';
    els.fLat.value = d.lat || '';
    els.fLng.value = d.lng || '';
    els.errName.hidden = true;
    els.errMemo.hidden = true;
    els.errCoordPair.hidden = true;
    els.errCoordRange.hidden = true;
    els.fName.removeAttribute('aria-invalid');
    els.fMemo.removeAttribute('aria-invalid');
    els.fLat.removeAttribute('aria-invalid');
    els.fLng.removeAttribute('aria-invalid');
    renderSheetControls();
    updateMemoCount();
  }

  function openSheet(opts) {
    if (opts && opts.draft && state.draft) applyDraftToSheet(state.draft);
    else resetForm();
    state.draft = null;
    state.lastFocus = document.activeElement;
    state.sheetOpen = true;
    els.sheetBack.hidden = false;
    els.sheet.hidden = false;
    document.body.classList.add('sheet-open');
    els.sheet.scrollTop = 0;
    window.setTimeout(function () { if (els.fName) els.fName.focus(); }, 60);
  }
  function closeSheet() {
    state.sheetOpen = false;
    els.sheet.hidden = true;
    els.sheetBack.hidden = true;
    document.body.classList.remove('sheet-open');
    if (state.lastFocus && state.lastFocus.focus) {
      try { state.lastFocus.focus(); } catch (e) {}
    }
    state.lastFocus = null;
  }

  function saveReview(data) {
    var all = getAllPlaces();
    var existing = null;
    for (var i = 0; i < all.length; i++) {
      if (nameMatches(all[i].name, data.name)) { existing = all[i]; break; }
    }
    var placeId;
    if (existing) {
      placeId = existing.id;
      /* 좌표 없이 저장된 내가 만든 가게에 나중에 좌표를 붙여 넣을 수 있게 */
      if (data.lat != null && data.lng != null && existing.userCreated && !hasCoords(existing)) {
        var mine = state.userPlaces.filter(function (p) { return p.id === placeId; })[0];
        if (mine) { mine.lat = data.lat; mine.lng = data.lng; writeJSON(KEYS.places, state.userPlaces); }
      }
    } else {
      placeId = uid('p');
      state.userPlaces.push({
        id: placeId, category: data.category, address: '', phone: '', price: null,
        lat: data.lat != null ? data.lat : null, lng: data.lng != null ? data.lng : null,
        naverUrl: null, kakaoUrl: null, googleUrl: null, baseLikes: 0,
        name: localizedInput(data.name, state.locale),
        area: localizedInput(data.region || '', state.locale),
        region: localizedInput(data.region || '', state.locale),
        menu: { ko: '' }, hours: { ko: '' }, userCreated: true, createdAt: new Date().toISOString()
      });
      writeJSON(KEYS.places, state.userPlaces);
    }
    state.userReviews.push({
      id: uid('r'), placeId: placeId,
      taste: data.scores.taste, service: data.scores.service, hygiene: data.scores.hygiene,
      memo: localizedInput(data.memo, state.locale), createdAt: new Date().toISOString()
    });
    writeJSON(KEYS.reviews, state.userReviews);

    /* 저장 즉시 보이도록 검색·필터를 풀고 최신 정렬로 전환 */
    cancelSearchRender();
    state.q = '';
    els.q.value = '';
    els.qClear.hidden = true;
    state.category = 'all';
    state.area = 'all';
    state.sort = 'latest';
    state.openReviews[placeId] = true;

    closeSheet();
    renderChips();
    if (state.view !== 'list') setView('list');
    renderFeed();
    showToast(t('savedToast'));

    var card = findCardEl(placeId);
    if (card) {
      card.classList.add('just-added');
      window.setTimeout(function () { card.classList.remove('just-added'); }, 1800);
      try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { try { card.scrollIntoView(); } catch (e2) {} }
      var revBtn = card.querySelector('.act-reviews');
      if (revBtn) { try { revBtn.focus({ preventScroll: true }); } catch (e3) { try { revBtn.focus(); } catch (e4) {} } }
    }
  }

  /* ------------------------------ comments actions ------------------------------ */
  function findCardEl(id) {
    var cards = els.feedList ? els.feedList.children : [];
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-card') === id) return cards[i];
    }
    return null;
  }
  function focusCommentArea(placeId) {
    var input = document.getElementById('c-input-' + placeId);
    if (input) { try { input.focus(); } catch (e) {} return; }
    var card = findCardEl(placeId);
    var btn = card ? card.querySelector('[data-act="comments"]') : null;
    if (btn) { try { btn.focus(); } catch (e2) {} }
  }
  function refreshComments(placeId) {
    var box = document.getElementById('comments-' + placeId);
    if (box) box.innerHTML = commentsHTML(placeId);
    var card = findCardEl(placeId);
    var cnt = card ? card.querySelector('[data-act="comments"] [data-comment-count]') : null;
    if (cnt) cnt.textContent = String((state.comments[placeId] || []).length);
  }
  function clearPendingTimer() {
    if (state.pendingTimer) { window.clearTimeout(state.pendingTimer); state.pendingTimer = null; }
  }
  function addComment(placeId, text) {
    if (!state.comments[placeId]) state.comments[placeId] = [];
    state.comments[placeId].push({ id: uid('c'), text: text, at: new Date().toISOString() });
    writeJSON(KEYS.comments, state.comments);
    refreshComments(placeId);
    focusCommentArea(placeId);
    showToast(t('commentAdded'));
  }
  function armCommentDelete(placeId, cid) {
    clearPendingTimer();
    state.pendingDelete = { placeId: placeId, commentId: cid };
    refreshComments(placeId);
    var box = document.getElementById('comments-' + placeId);
    var yes = box ? box.querySelector('[data-act="comment-del-yes"]') : null;
    if (yes) yes.focus();
    state.pendingTimer = window.setTimeout(function () { disarmCommentDelete(placeId); }, 6000);
  }
  function disarmCommentDelete(placeId) {
    clearPendingTimer();
    if (!state.pendingDelete) return;
    var pid = state.pendingDelete.placeId;
    state.pendingDelete = null;
    refreshComments(pid);
    focusCommentArea(pid);
  }
  function deleteComment(placeId, cid) {
    clearPendingTimer();
    var arr = state.comments[placeId] || [];
    var next = arr.filter(function (c) { return c.id !== cid; });
    if (next.length) state.comments[placeId] = next; else delete state.comments[placeId];
    state.pendingDelete = null;
    writeJSON(KEYS.comments, state.comments);
    refreshComments(placeId);
    focusCommentArea(placeId);
    showToast(t('commentDeleted'));
  }

  function toggleLike(id) {
    var idx = state.liked.indexOf(id);
    var liked = idx === -1;
    if (liked) state.liked.push(id); else state.liked.splice(idx, 1);
    writeJSON(KEYS.liked, state.liked);
    var place = findPlace(id);
    if (!place) return;
    var count = (Number(place.baseLikes) || 0) + (liked ? 1 : 0);
    var name = loc(place.name);
    var btns = els.feedList.querySelectorAll('[data-act="like"][data-id="' + id + '"]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('aria-pressed', liked ? 'true' : 'false');
      btns[i].setAttribute('aria-label', t(liked ? 'likeOnAria' : 'likeOffAria', { place: name }));
      var n = btns[i].querySelector('[data-like-count]');
      if (n) n.textContent = String(count);
    }
  }
  function toggleComments(id, btn) {
    var place = findPlace(id);
    if (!place) return;
    var open = !state.openComments[id];
    if (open) state.openComments[id] = true; else delete state.openComments[id];
    var box = document.getElementById('comments-' + id);
    if (box) {
      if (open) { box.innerHTML = commentsHTML(id); box.hidden = false; } else { box.hidden = true; }
    }
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', t(open ? 'commentsOpenAria' : 'commentsClosedAria', { place: loc(place.name) }));
  }
  function toggleReviews(id, btn) {
    var place = findPlace(id);
    if (!place) return;
    var open = !state.openReviews[id];
    if (open) state.openReviews[id] = true; else delete state.openReviews[id];
    var box = document.getElementById('reviews-' + id);
    if (box) box.hidden = !open;
    var nRev = (place.reviews || []).length;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', t(open ? (nRev === 1 ? 'reviewsOpenOne' : 'reviewsOpen') : (nRev === 1 ? 'reviewsClosedOne' : 'reviewsClosed'), { n: nRev }));
  }

  function showToast(text) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.classList.add('show');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { els.toast.classList.remove('show'); }, 2200);
  }

  /* ------------------------------ events ------------------------------ */
  function bindEvents() {
    els.q.addEventListener('input', searchInputHandler);
    els.q.addEventListener('compositionend', searchCompositionEndHandler);
    els.qClear.addEventListener('click', searchClearHandler);

    els.catChips.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-cat]');
      if (!btn) return;
      state.category = btn.getAttribute('data-cat');
      renderChips();
      renderFeed();
    });
    els.areaChips.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-area]');
      if (!btn) return;
      state.area = btn.getAttribute('data-area');
      renderChips();
      renderFeed();
    });
    els.sortSeg.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-sort]');
      if (!btn) return;
      state.sort = btn.getAttribute('data-sort');
      renderChips();
      renderFeed();
    });

    els.emptyReset.addEventListener('click', resetFilters);

    els.viewSeg.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-view]');
      if (!btn) return;
      setView(btn.getAttribute('data-view'));
    });
    if (els.myLogBtn) {
      els.myLogBtn.addEventListener('click', function () {
        setView(state.view === 'log' ? 'list' : 'log');
      });
    }
    if (els.myLogList) {
      els.myLogList.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-log-open]') : null;
        if (!btn) return;
        openPlaceFromLog(btn.getAttribute('data-log-open'));
      });
    }
    if (els.myLogWrite) {
      els.myLogWrite.addEventListener('click', function () { openSheet(); });
    }
    els.mapFitBtn.addEventListener('click', function () { fitMapBounds(true); });
    els.mapLocBtn.addEventListener('click', locateMe);
    els.mapEmptyReset.addEventListener('click', resetFilters);
    els.mapToList.addEventListener('click', function () { setView('list'); });
    els.mapCanvas.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-detail]') : null;
      if (btn) openDetailFromMap(btn.getAttribute('data-detail'));
    });
    els.fPickOnMap.addEventListener('click', startPick);
    els.pickOk.addEventListener('click', confirmPick);
    els.pickCancel.addEventListener('click', cancelPick);

    els.langSelect.addEventListener('change', function () {
      var val = els.langSelect.value;
      if (!I18N[val]) return;
      state.locale = val;
      writeRaw(KEYS.locale, val);
      applyStaticI18n();
      renderChips();
      renderFeed();
      if (state.view === 'log') renderMyLog();
    });

    els.themeBtn.addEventListener('click', function () {
      var next = state.theme === 'dark' ? 'light' : 'dark';
      writeRaw(KEYS.theme, next);
      applyTheme(next);
    });

    els.fab.addEventListener('click', openSheet);
    els.sheetClose.addEventListener('click', closeSheet);
    els.sheetBack.addEventListener('click', closeSheet);

    els.reviewForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = els.fName.value.trim();
      var region = els.fRegion.value.trim();
      var memo = els.fMemo.value.trim();
      var ok = true;
      if (!name) {
        els.errName.hidden = false;
        els.fName.setAttribute('aria-invalid', 'true');
        ok = false;
      } else {
        els.errName.hidden = true;
        els.fName.removeAttribute('aria-invalid');
      }
      if (!memo) {
        els.errMemo.hidden = false;
        els.fMemo.setAttribute('aria-invalid', 'true');
        ok = false;
      } else {
        els.errMemo.hidden = true;
        els.fMemo.removeAttribute('aria-invalid');
      }
      var latRaw = els.fLat.value.trim();
      var lngRaw = els.fLng.value.trim();
      var lat = null, lng = null, coordOk = true;
      els.errCoordPair.hidden = true;
      els.errCoordRange.hidden = true;
      els.fLat.removeAttribute('aria-invalid');
      els.fLng.removeAttribute('aria-invalid');
      if ((latRaw === '') !== (lngRaw === '')) {
        els.errCoordPair.hidden = false;
        (latRaw === '' ? els.fLat : els.fLng).setAttribute('aria-invalid', 'true');
        coordOk = false;
      } else if (latRaw !== '') {
        lat = Number(latRaw);
        lng = Number(lngRaw);
        if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
          els.errCoordRange.hidden = false;
          els.fLat.setAttribute('aria-invalid', 'true');
          els.fLng.setAttribute('aria-invalid', 'true');
          coordOk = false;
        }
      }
      if (!ok) { (name ? els.fMemo : els.fName).focus(); return; }
      if (!coordOk) { els.fLat.focus(); return; }
      saveReview({
        name: name, region: region, category: state.form.category, memo: memo,
        scores: { taste: state.form.scores.taste, service: state.form.scores.service, hygiene: state.form.scores.hygiene },
        lat: lat, lng: lng
      });
    });

    function clearCoordErr() {
      els.errCoordPair.hidden = true;
      els.errCoordRange.hidden = true;
      els.fLat.removeAttribute('aria-invalid');
      els.fLng.removeAttribute('aria-invalid');
    }
    els.fLat.addEventListener('input', clearCoordErr);
    els.fLng.addEventListener('input', clearCoordErr);

    els.fName.addEventListener('input', function () {
      if (els.fName.value.trim()) { els.errName.hidden = true; els.fName.removeAttribute('aria-invalid'); }
    });
    els.fMemo.addEventListener('input', function () {
      updateMemoCount();
      if (els.fMemo.value.trim()) { els.errMemo.hidden = true; els.fMemo.removeAttribute('aria-invalid'); }
    });

    els.catPick.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-cat-opt]');
      if (!btn) return;
      state.form.category = btn.getAttribute('data-cat-opt');
      var opts = els.catPick.querySelectorAll('button[data-cat-opt]');
      for (var i = 0; i < opts.length; i++) opts[i].setAttribute('aria-checked', opts[i] === btn ? 'true' : 'false');
    });

    els.scoreGroups.addEventListener('click', function (e) {
      var btn = e.target.closest('.score-btns button[data-v]');
      if (!btn) return;
      var group = btn.closest('[data-score-group]');
      var axis = group.getAttribute('data-score-group');
      var v = Number(btn.getAttribute('data-v'));
      state.form.scores[axis] = v;
      var btns = group.querySelectorAll('button[data-v]');
      for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-checked', btns[i] === btn ? 'true' : 'false');
      var out = group.parentNode.querySelector('[data-out]');
      if (out) out.textContent = t('scoreUnit', { v: v });
    });

    els.feedList.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      var id = btn.getAttribute('data-id');
      if (act === 'like') toggleLike(id);
      else if (act === 'comments') toggleComments(id, btn);
      else if (act === 'reviews') toggleReviews(id, btn);
      else if (act === 'comment-del') armCommentDelete(id, btn.getAttribute('data-cid'));
      else if (act === 'comment-del-yes') deleteComment(id, btn.getAttribute('data-cid'));
      else if (act === 'comment-del-no') disarmCommentDelete(id);
    });
    els.feedList.addEventListener('submit', function (e) {
      var form = e.target.closest('.comment-form');
      if (!form) return;
      e.preventDefault();
      var placeId = form.getAttribute('data-place');
      var input = form.querySelector('input');
      var err = document.getElementById('c-err-' + placeId);
      var text = (input.value || '').trim();
      if (!text) {
        input.setAttribute('aria-invalid', 'true');
        if (err) err.hidden = false;
        input.focus();
        return;
      }
      input.removeAttribute('aria-invalid');
      if (err) err.hidden = true;
      addComment(placeId, text);
    });
    els.feedList.addEventListener('input', function (e) {
      var input = e.target.closest('.comment-form input');
      if (!input) return;
      if (input.value.trim()) {
        input.removeAttribute('aria-invalid');
        var form = input.closest('.comment-form');
        var err = document.getElementById('c-err-' + form.getAttribute('data-place'));
        if (err) err.hidden = true;
      }
    });

    document.addEventListener('keydown', function (e) {
      if (!state.sheetOpen && state.pickMode && e.key === 'Escape') { e.preventDefault(); cancelPick(); return; }
      if (!state.sheetOpen) return;
      if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
      if (e.key === 'Tab') {
        var focusables = els.sheet.querySelectorAll('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])');
        var list = [];
        for (var i = 0; i < focusables.length; i++) {
          if (!focusables[i].disabled && focusables[i].offsetParent !== null) list.push(focusables[i]);
        }
        if (!list.length) return;
        var first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });

    window.addEventListener('online', function () {
      var v = els.feedList.querySelector('video[data-loop]');
      if (v && !v.getAttribute('src') && v.parentNode && v.parentNode.classList.contains('has-loop')) wireCardMedia();
    });
  }

  /* ------------------------------ boot ------------------------------ */
  function detectLocale() {
    var saved = readRaw(KEYS.locale);
    if (saved && I18N[saved]) return saved;
    var nav = '';
    try { nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'ko'; } catch (e) { nav = 'ko'; }
    nav = String(nav).toLowerCase();
    if (nav.indexOf('ko') === 0) return 'ko';
    if (nav.indexOf('ja') === 0) return 'ja';
    if (nav.indexOf('zh') === 0) return 'zh-TW';
    if (nav.indexOf('de') === 0) return 'de';
    if (nav.indexOf('en') === 0) return 'en';
    return 'ko';
  }

  function loadStorage() {
    var up = readJSON(KEYS.places, []);
    state.userPlaces = Array.isArray(up) ? up : [];
    var ur = readJSON(KEYS.reviews, []);
    state.userReviews = Array.isArray(ur) ? ur : [];
    var lk = readJSON(KEYS.liked, []);
    state.liked = Array.isArray(lk) ? lk : [];
    var cm = readJSON(KEYS.comments, {});
    state.comments = (cm && typeof cm === 'object' && !Array.isArray(cm)) ? cm : {};
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* 오프라인 캐시 없이도 동작 */ });
    });
  }

  function init() {
    els = {
      q: document.getElementById('q'), qClear: document.getElementById('qClear'),
      catChips: document.getElementById('catChips'), areaChips: document.getElementById('areaChips'),
      sortSeg: document.getElementById('sortSeg'), langSelect: document.getElementById('langSelect'),
      themeBtn: document.getElementById('themeBtn'), themeIconSun: document.getElementById('themeIconSun'),
      themeIconMoon: document.getElementById('themeIconMoon'), heroStats: document.getElementById('heroStats'),
      shownCount: document.getElementById('shownCount'), feedList: document.getElementById('feedList'),
      emptyState: document.getElementById('emptyState'), emptyReset: document.getElementById('emptyReset'),
      fab: document.getElementById('fab'), sheetBack: document.getElementById('sheetBack'),
      sheet: document.getElementById('sheet'), sheetClose: document.getElementById('sheetClose'),
      reviewForm: document.getElementById('reviewForm'), fName: document.getElementById('fName'),
      fRegion: document.getElementById('fRegion'), fMemo: document.getElementById('fMemo'),
      errName: document.getElementById('errName'), errMemo: document.getElementById('errMemo'),
      memoCount: document.getElementById('memoCount'), catPick: document.getElementById('catPick'),
      scoreGroups: document.getElementById('scoreGroups'), toast: document.getElementById('toast'),
      viewSeg: document.getElementById('viewSeg'), feed: document.getElementById('feed'),
      mapSec: document.getElementById('mapSec'), mapCanvas: document.getElementById('mapCanvas'),
      mapCount: document.getElementById('mapCount'), mapFitBtn: document.getElementById('mapFitBtn'),
      mapLocBtn: document.getElementById('mapLocBtn'), mapNotice: document.getElementById('mapNotice'),
      mapEmpty: document.getElementById('mapEmpty'), mapEmptyReset: document.getElementById('mapEmptyReset'),
      mapFallback: document.getElementById('mapFallback'), mapToList: document.getElementById('mapToList'),
      pickBar: document.getElementById('pickBar'), pickCoords: document.getElementById('pickCoords'),
      pickOk: document.getElementById('pickOk'), pickCancel: document.getElementById('pickCancel'),
      pickCross: document.getElementById('pickCross'), fLat: document.getElementById('fLat'),
      fLng: document.getElementById('fLng'), errCoordPair: document.getElementById('errCoordPair'),
      errCoordRange: document.getElementById('errCoordRange'), fPickOnMap: document.getElementById('fPickOnMap'),
      myLogBtn: document.getElementById('myLogBtn'), myLogCount: document.getElementById('myLogCount'),
      myLogSec: document.getElementById('myLogSec'), myLogList: document.getElementById('myLogList'),
      myLogEmpty: document.getElementById('myLogEmpty'), myLogTotal: document.getElementById('myLogTotal'),
      myLogWrite: document.getElementById('myLogWrite')
    };

    state.locale = detectLocale();
    state.theme = (document.documentElement.getAttribute('data-theme') === 'dark') ? 'dark' : 'light';
    loadStorage();

    els.langSelect.value = state.locale;
    applyTheme(state.theme);
    applyStaticI18n();
    renderChips();
    renderFeed();
    if (els.myLogSec) renderMyLog();
    bindEvents();
    registerSW();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
