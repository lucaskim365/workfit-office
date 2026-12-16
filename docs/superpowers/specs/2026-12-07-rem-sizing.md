# 화면 크기 — 전체 확대(zoom) 대신 실제 크기(rem)

작성 2026-12-07 · 브랜치 `hongchaerish/feature/rem-sizing` · **운영 배포는 사용자 확인 뒤**

## 왜
데스크톱 화면은 `body { zoom: 1.48 }`로 전체를 키워 왔다. 그래서 좌표·vh 보정 코드가 곳곳에 흩어졌고(`/ var(--font-scale)`), 사용자는 "배율 없이 처음부터 크기가 그렇게 보이도록" 바꾸기를 원했다(방식 A).

## 바꾼 것
- `html { font-size: calc(16px * var(--font-scale, 1.48)) }`, body 의 zoom 은 지웠다. 설정 › 글자 크기는 그대로 `--font-scale`을 바꾼다. 모바일 PWA 는 1(= 16px).
- 모든 크기를 rem 으로 바꿨다. 기본값(1.48)에서 보이는 크기는 예전과 같다.
  - Tailwind 임의 값 `-[Npx]` 약 6,300개 → `-[N/16 rem]`(1px 이하 선은 px 그대로).
  - 인라인 스타일 숫자 → `rem()`/`len()` (`src/shared/lib/uiScale.ts`). 표(`src/lib/sheet`)는 독립 모듈이라 자체 `sheetRem`/`sheetScreenScale`(style.ts).
  - 아이콘 `size={N}` → index.css `@layer base` 규칙이 rem 으로 키운다(클래스로 정한 크기가 우선).
- 배율 보정 코드 정리
  - `calc(100vh / var(--font-scale))` → `100vh`.
  - 마우스 좌표로 띄우는 메뉴: 화면 px 그대로(나누기 제거) 또는 디자인 단위로 계산 후 rem 으로 그림(DateInput·ColumnFilter·ProfileCard 등).
- PDF 캡처(`pdf.ts`)는 사본의 `--font-scale`을 1로 둬 예전과 같은 크기로 뜬다. 인쇄는 html 글자 크기가 그대로 남아 예전(body zoom 이 인쇄에도 남던 것)과 같다.

## 남는 차이
- 1px 테두리·Tailwind 기본 그림자는 배율을 따르지 않아 조금 가늘어 보일 수 있다.
- 따로 만든 인쇄 창(HTML 문자열, pm 보고서 등)은 원래 px·mm 라 영향 없음.
