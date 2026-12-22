# 찐맛집 PWA MVP

종합 별점 없이 **맛 · 서비스 · 위생** 세 축만 따로 기록하는 모바일 맛집 지도(PWA).
프레임워크·외부 CDN 없이 동작한다(지도 라이브러리 Leaflet 1.9.4는 `vendor/`에 포함, 지도 타일만 OpenStreetMap에서 불러옴).

> **라이브 주소 (GitHub Pages):** https://jjinmatzip.github.io/jjinmatzip/
>
> 휴대폰에서 위 주소를 열고 **홈 화면에 추가**하면 앱처럼 설치됩니다(HTTPS + 서비스 워커 오프라인 캐시).

## 핵심 기능
- **3축 분리 리뷰**: 가게별 3축 평균을 레이더 SVG + 막대 3개로 표시(종합 별점 없음).
- **지도 보기 / 목록 보기 토글**: Leaflet + OpenStreetMap 타일 인터랙티브 지도.
  - 3축 평균 점수(`4.3`)가 적힌 커스텀 핀 · 핀 클릭 팝업(대표사진·3축·한 줄 요약·외부 지도 3종·`상세·댓글 보기`).
  - `전체 보기`(fitBounds) · `내 위치`(권한 허용 시 파란 점) · 검색·필터와 실시간 연동 · 다크 모드 타일 반전.
- **대표사진**: 시드 4곳 실제 촬영 사진(4:3 WebP 800×600, `images/`)을 카드 상단·지도 팝업 상단에 표시.
  - 우츄진라멘은 2.6초 무음 루프 움짤(`images/wuchuujin-loop.mp4`, 720×540·20fps·462KB)을 카드에서 자동재생(지도 팝업은 정지사진). `prefers-reduced-motion`·로드 실패 시 포스터 사진으로 폴백.
- **지도 3종 버튼**: 네이버지도 · 카카오맵 · 구글 지도.
  - 한국어: `네이버 → 카카오 → 구글` / EN·JA·ZH-TW·DE: `구글 → 네이버 → 카카오` 로 순서가 자동 변경된다.
- **좋아요 ♥ 토글** · **짧은 댓글 작성/삭제**(인라인 삭제 확인, `alert/confirm/prompt` 미사용) — `localStorage` 저장.
- **검색 · 종류/지역 필터 · 정렬**(최신 / 맛 / 서비스 / 위생 / 밸런스=세 축 최솟값이 높고 편차가 작은 순).
- **+ 리뷰 쓰기** 바텀시트: 가게 이름·지역·(선택) 위치 좌표·종류·3축 점수(1~5)·한 줄 메모 → 저장 즉시 반영(같은 이름 가게면 리뷰가 합쳐짐). 좌표는 `지도에서 고르기`로 지도 중앙을 찍어 채울 수 있고, 비워 두어도 저장된다.
- **5개국어 UI**: KO / EN / JA / ZH-TW / DE (`i18n.js`, `data.js`).
- **라이트/다크 모드**, 390×844 모바일 퍼스트 + 1280px 데스크톱 2열 그리드, `env(safe-area-inset-bottom)`.
- **PWA**: `manifest.json` + `sw.js`(v2) 앱 셸 오프라인 캐시 + 아이콘(192/512/maskable/svg). 지도 타일·루프 MP4는 캐시하지 않고 패스스루.

## 파일
| 파일 | 역할 |
|---|---|
| `index.html` | 앱 껍데기 + 인라인 SVG 아이콘 스프라이트 |
| `styles.css` | 디자인 토큰(라이트/다크)·레이아웃·시트·지도/핀/팝업 |
| `app.js` | 상태·렌더·localStorage·i18n·레이더 SVG·Leaflet 지도·대표사진/루프 재생·이벤트 |
| `data.js` | 시드 맛집 4곳(실측 좌표·지도 링크·5개국어 이름/메뉴/메모) |
| `i18n.js` | 5개국어 UI 사전 (gpt-4o-mini 번역 + 검수) |
| `vendor/leaflet.js`, `vendor/leaflet.css`, `vendor/images/` | Leaflet 1.9.4 (BSD-2-Clause, 로컬 벤더링 · SW 셸 캐시) |
| `images/*-cover.webp` | 시드 4곳 대표사진 (800×600 WebP) |
| `images/wuchuujin-loop.mp4` | 우츄진라멘 2.6초 무음 루프 움짤 (H.264 yuv420p, 462KB) |
| `manifest.json`, `sw.js`, `icons/` | PWA 구성 |
| `.nojekyll`, `_headers` | GitHub Pages 그대로 서빙 / Cloudflare Pages 캐시 헤더(무시됨) |

## 로컬 실행
```bash
cd work/jjinmatjip-pwa
python3 -m http.server 8080     # http://localhost:8080
```
서비스 워커·PWA 설치는 `localhost` 또는 HTTPS에서만 동작한다.

## 검증 (로컬 QA)
Playwright Chromium으로 390×844(라이트/다크)와 1280×800을 검사한다: 콘솔/페이지 에러 0, 가로 넘침 0, manifest·SW·오프라인 캐시, 지도 보기(타일·핀 4개·팝업·확대/축소·이동·필터 연동·내 위치·다크 모드), 대표사진·루프 움짤 재생·폴백, 좌표 선택 저장, 5개국어, 좋아요·댓글·리뷰 작성·검색·정렬 회귀. 검증 스크립트·스크린샷은 저장소에 포함하지 않는다.

## 저장 키 (`localStorage`)
`jjinmatjip.v1.places` · `reviews` · `liked` · `comments` · `locale` · `theme`

## 참고
- 시드 4곳: 우츄진라멘 송내역점(부천) · 원일가마솥설렁탕(용인) · 일신홍두깨손칼국수(인천) · 쭈꾸미킹 용인점(용인). 개인 연락처 등 민감정보 없음.
- 시드 3축 점수·좋아요 수는 초기 예시값이며, 좋아요·댓글·새 리뷰는 이 기기의 브라우저에만 저장된다.
- 지도 데이터 © OpenStreetMap contributors (ODbL) · Leaflet © Vladimir Agafonkin (BSD-2-Clause).
