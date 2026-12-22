# 찐맛집 PWA MVP

종합 별점 없이 **맛 · 서비스 · 위생** 세 축만 따로 기록하는 모바일 맛집 지도(PWA).
프레임워크·외부 CDN 없이 순수 HTML/CSS/JS로만 동작한다.

## 핵심 기능
- **3축 분리 리뷰**: 가게별 3축 평균을 레이더 SVG + 막대 3개로 표시(종합 별점 없음).
- **지도 3종 버튼**: 네이버지도 · 카카오맵 · 구글 지도.
  - 한국어: `네이버 → 카카오 → 구글` / EN·JA·ZH-TW·DE: `구글 → 네이버 → 카카오` 로 순서가 자동 변경된다.
- **좋아요 ♥ 토글** · **짧은 댓글 작성/삭제**(인라인 삭제 확인, `alert/confirm/prompt` 미사용) — `localStorage` 저장.
- **검색 · 종류/지역 필터 · 정렬**(최신 / 맛 / 서비스 / 위생 / 밸런스=세 축 최솟값이 높고 편차가 작은 순).
- **+ 리뷰 쓰기** 바텀시트: 가게 이름·지역·종류·3축 점수(1~5)·한 줄 메모 → 저장 즉시 반영(같은 이름 가게면 리뷰가 합쳐짐).
- **5개국어 UI**: KO / EN / JA / ZH-TW / DE (`i18n.js`, `data.js`).
- **라이트/다크 모드**, 390×844 모바일 퍼스트 + 1280px 데스크톱 2열 그리드, `env(safe-area-inset-bottom)`.
- **PWA**: `manifest.json` + `sw.js` 앱 셸 오프라인 캐시 + 아이콘(192/512/maskable/svg).

## 파일
| 파일 | 역할 |
|---|---|
| `index.html` | 앱 껍데기 + 인라인 SVG 아이콘 스프라이트 |
| `styles.css` | 디자인 토큰(라이트/다크)·레이아웃·시트 |
| `app.js` | 상태·렌더·localStorage·i18n·레이더 SVG·이벤트 |
| `data.js` | 시드 맛집 4곳(실측 좌표·지도 링크·5개국어 이름/메뉴/메모) |
| `i18n.js` | 5개국어 UI 사전 (gpt-4o-mini 번역 + 검수) |
| `manifest.json`, `sw.js`, `icons/` | PWA 구성 |
| `DEPLOY_GUIDE.md` | Cloudflare Pages/GitHub Pages 무료 배포 · Supabase 전환 설계 · Capacitor 안드로이드 포장 |
| `verify_pwa_home.png`, `verify_pwa_en.png` | 390×844 검증 스크린샷 |

## 로컬 실행
```bash
cd work/jjinmatjip-pwa
python3 -m http.server 8080     # http://localhost:8080
```
서비스 워커·PWA 설치는 `localhost` 또는 HTTPS에서만 동작한다.

## 검증 (로컬 QA)
```bash
python3 work/jjinmatjip-pwa-verify/verify.py
# 결과 요약: work/jjinmatjip-pwa-verify/verify_report.txt
```
Playwright Chromium으로 390×844(라이트/다크)와 1280×800을 검사한다: 콘솔/페이지 에러 0, 가로 넘침 0, manifest·SW·오프라인 캐시, 5개국어 지도 버튼 순서, 좋아요·댓글·리뷰 작성·검색·정렬 회귀.

## 저장 키 (`localStorage`)
`jjinmatjip.v1.places` · `reviews` · `liked` · `comments` · `locale` · `theme`

## 참고
- 시드 4곳: 우츄진라멘 송내역점(부천) · 원일가마솥설렁탕(용인) · 일신홍두깨손칼국수(인천) · 쭈꾸미킹 용인점(용인). 개인 연락처 등 민감정보 없음.
- 시드 3축 점수·좋아요 수는 초기 예시값이며, 좋아요·댓글·새 리뷰는 이 기기의 브라우저에만 저장된다.
