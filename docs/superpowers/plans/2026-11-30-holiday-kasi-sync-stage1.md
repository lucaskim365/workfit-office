# 공휴일 천문연 동기화 — 1단계(인증키 전) 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 인증키 없이도 지금 보이는 공휴일 중복을 없애고, 인증키만 넣으면 천문연 데이터로 자동 전환되도록 새 표·동기화 함수·화면을 준비한다.

**Architecture:** 모든 화면은 `useHolidays → holidayRepo.list()` 한 곳으로 공휴일을 읽는다. 이 한 곳이 "동기화된 연도가 있으면 새 표(`publicHolidays`), 없으면 예전 표를 날짜 기준으로 합쳐서"를 고른다. 동기화는 새 Appwrite Function `holiday-sync`가 천문연 API를 월별로 불러 날짜 ID로 덮어쓴다.

**Tech Stack:** React + TanStack Query, Appwrite(Function: node-22, node-appwrite), 시험은 `npx tsx --test`(앱)·`node --test`(함수).

**Spec:** `docs/superpowers/specs/2026-11-30-holiday-kasi-sync-design.md`

## Global Constraints

- 기존 `holidays` 컬렉션 데이터는 읽기만 한다. 지우거나 고치지 않는다.
- `caps-ingest` 함수는 수정하지 않는다.
- 새 문서 ID: `publicHolidays` = `YYYYMMDD`, `publicHolidayYears` = `YYYY`.
- 같은 날 휴일이 여럿이면 이름을 `·`로 잇는다.
- 안내 문구(그대로): `{연도}년 공휴일은 아직 공개되지 않았어요. 공개되면 자동으로 반영돼요.`
- 동기화 실패 문구(화면): `동기화에 실패했어요. 잠시 뒤 다시 시도해 주세요.`
- 인증키 환경변수: `KASI_SERVICE_KEY`(함수에만). 브라우저 코드에 키가 들어가면 안 된다.
- "올해"는 한국 시간(KST) 기준.
- 운영 DB 쓰기(표 생성 포함)와 운영 배포는 이 계획 범위 밖 — 사용자 확인 후.

## Review Focus

1. 천문연 응답 항목이 1개(객체)·0개(빈 문자열)일 때 — 빈 연도는 "미공개"(count 0)로, 1개는 그대로 저장. → Task 2 시험.
2. 인증키 오류처럼 응답이 JSON이 아닐 때(XML 오류 본문) — 그 연도는 실패로 처리하고 기존 문서를 지우지 않는다. → Task 2·3 시험.
3. 전환 전 반복 공휴일(`md_0101`, 날짜 없음)과 `hol-20270101`(반복)이 같은 해에 겹칠 때 — 한 건만 남는다. → Task 1 시험.
4. 연도를 지정하지 않은 조회(근태·연차 계산) — 전환 후 저장된 전 연도를 돌려준다. → Task 4 시험.
5. 새 표가 없는 환경(404) — 예전 표 경로로 동작하고 안내 문구는 뜨지 않는다. → Task 4 시험.

---

### Task 1: 공휴일 순수 규칙 (합치기·전환 판단·미공개 판단)

**Files:**
- Create: `src/domain/holiday/publicHoliday.ts`
- Test: `src/domain/holiday/publicHoliday.test.ts`

**Interfaces:**
- Produces:
  - `interface PublicHoliday { date: string; name: string }` (date `YYYY-MM-DD`)
  - `interface PublicHolidayYear { year: string; count: number; syncedAt: string }`
  - `toHoliday(p: PublicHoliday): Holiday` — `id` = 날짜 숫자만(`20270207`), `type` = 이름에 `대체`가 있으면 `'substitute'`, 아니면 `'legal'`, `isPaid: true`, `isRecurring: false`
  - `mergeLegacyHolidays(items: Holiday[], years: string[]): Holiday[]` — 반복 공휴일을 각 연도로 옮기고, 비반복은 그 연도들에 든 것만 남긴 뒤, **날짜당 한 건**(먼저 온 것), 날짜순
  - `isCutOver(years: PublicHolidayYear[]): boolean` — 동기화된 연도가 하나라도 있으면 true
  - `isYearPublished(years: PublicHolidayYear[], year: string): boolean` — 그 연도 행이 있고 `count > 0`
  - `unpublishedNotice(year: string): string` — Global Constraints의 문구

- [ ] **Step 1: 실패하는 시험 작성** — `publicHoliday.test.ts`
  - `mergeLegacyHolidays`: `md_0101`(반복, date `2026-01-01`) + `hol-20270101`(반복, date `2027-01-01`) + `hol-20270207`(비반복) → years `['2027']` → 결과 날짜 `['2027-01-01','2027-02-07']`, 길이 2
  - 같은 입력, years `['2026','2027']` → `2026-01-01`·`2027-01-01` 각 1건, `2027-02-07` 1건
  - `toHoliday({date:'2027-02-09', name:'설날 대체공휴일'})` → `{ id:'20270209', type:'substitute', isPaid:true, isRecurring:false }`
  - `isCutOver([])` false / `isCutOver([{year:'2026',count:20,...}])` true
  - `isYearPublished(ys,'2028')` false(행 없음), count 0 → false, count 20 → true
  - `unpublishedNotice('2028')` === `'2028년 공휴일은 아직 공개되지 않았어요. 공개되면 자동으로 반영돼요.'`
- [ ] **Step 2: 실행해 실패 확인** — `npx tsx --test src/domain/holiday/publicHoliday.test.ts` → 모듈 없음으로 FAIL
- [ ] **Step 3: 구현** — `publicHoliday.ts`
- [ ] **Step 4: 실행해 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `feat(공휴일): 예전 표 날짜 합치기·전환·미공개 판단 규칙`

### Task 2: 천문연 응답 해석·동기화 계획 (함수 순수 모듈)

**Files:**
- Create: `appwrite/functions/holiday-sync/src/kasi.js`
- Test: `appwrite/functions/holiday-sync/src/kasi.test.mjs`

**Interfaces:**
- Produces:
  - `parseKasiResponse(text: string): Array<{date: string, name: string}>` — `response.header.resultCode !== '00'` 또는 JSON 아님이면 `KasiError` throw. `items`가 `''`/없음 → `[]`, `item`이 객체면 배열로. `isHoliday === 'Y'`만. `locdate`(숫자/문자) → `YYYY-MM-DD`.
  - `class KasiError extends Error { code: string }`
  - `mergeByDate(items) → Array<{id, date, name}>` — 같은 날짜 이름을 `·`로(같은 이름은 한 번), `id` = `YYYYMMDD`, 날짜순
  - `planYearSync(year: string, fetched: Array<{id,date,name}>, existingIds: string[]) → { upserts, deletes }` — `deletes` = 그 연도(`id`가 `year`로 시작) 기존 ID 중 fetched에 없는 것
  - `targetYears(now: Date, requested?: string) → string[]` — KST 올해·내년, `requested`가 `^\d{4}$`이고 2000~2100이면 추가, 중복 제거·오름차순
  - `kasiUrl(key: string, year: string, month: string) → string` — `https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?serviceKey=…&solYear=…&solMonth=MM&numOfRows=100&_type=json` (키는 `encodeURIComponent`)

- [ ] **Step 1: 실패하는 시험 작성** — `kasi.test.mjs` (`node:test`)
  - 정상 2건(배열) → 2건, `locdate: 20260101` → `'2026-01-01'`
  - `item`이 객체 1개 → 1건
  - `items: ''` → `[]`
  - `isHoliday: 'N'` 항목 제외
  - `resultCode: '30'` → `KasiError`
  - XML 본문(`<OpenAPI_ServiceResponse>…SERVICE_KEY_IS_NOT_REGISTERED_ERROR…`) → `KasiError`
  - `mergeByDate`: `2025-05-05` 어린이날 + 부처님오신날 → 1건 `'어린이날·부처님오신날'`, id `'20250505'`
  - `planYearSync('2026', [20260101], ['20260101','20260928','20270101'])` → deletes `['20260928']`(2027 문서는 건드리지 않음)
  - `targetYears(new Date('2026-12-31T16:00:00Z'))` → `['2027','2028']`(KST 2027-01-01) / `targetYears(new Date('2026-11-30T00:00:00Z'), '2030')` → `['2026','2027','2030']` / `'abc'` 무시
- [ ] **Step 2: 실행해 실패 확인** — `node --test appwrite/functions/holiday-sync/src/` → FAIL
- [ ] **Step 3: 구현** — `kasi.js` (ESM, 의존성 없음)
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `feat(공휴일 동기화): 천문연 응답 해석·연도별 동기화 계획`

### Task 3: `holiday-sync` 함수 본체·새 표 스키마

**Files:**
- Create: `appwrite/functions/holiday-sync/src/main.js`, `appwrite/functions/holiday-sync/src/token.js`(mail 함수의 `verifyToken` 복사), `appwrite/functions/holiday-sync/appwrite.json`, `appwrite/functions/holiday-sync/package.json`, `appwrite/functions/holiday-sync/README.md`
- Create: `appwrite/functions/holiday-sync/src/sync.test.mjs`
- Modify: `scripts/appwrite-schema.ts` (컬렉션 2개 추가), `package.json` (`"appwrite:schema:holiday": "tsx scripts/appwrite-schema.ts --only=publicHolidays,publicHolidayYears --new-only"`)

**Interfaces:**
- Consumes: Task 2 전부
- Produces:
  - `runSync({ years, fetchText, listIds, upsert, remove, writeYear, now }) → { ok: boolean, years: Array<{year, count, ok, error?}> }` — DB·네트워크를 주입받는 순수 흐름(`main.js`에서 export). 연도마다: 1~12월 `fetchText` → 하나라도 실패하면 그 연도는 `ok:false`, **쓰기·삭제 없음**. 성공하면 `upsert`·`remove`·`writeYear({year,count,syncedAt})`.
  - 함수 요청: 본문 `{ token?, year? }`. 응답 `{ ok, years }`. 트리거 헤더 `x-appwrite-trigger === 'schedule'`이면 토큰 없이 실행, 아니면 `verifyToken(token, process.env.WIDDY_TOKEN_SECRET)` 실패 시 401 `{ ok:false, error:'unauthorized' }`.
  - 스키마: `publicHolidays` = `S('date',10,true)`, `S('name',200,true)`, `S('syncedAt',40)`, 인덱스 `IX('phDate',['date'])` / `publicHolidayYears` = `S('year',4,true)`, `INT('count',true)`, `S('syncedAt',40)`. 둘 다 `permissions: [Permission.read(Role.any())]`.
  - `appwrite.json`: `$id` `holiday-sync`, runtime `node-22.0`, `schedule` `"0 3 1 * *"`(UTC 매월 1일 03:00 = KST 12:00), `execute: ["any"]`, scopes `documents.read`,`documents.write`, timeout 60. `projectId`는 개발 프로젝트(`6a8288390007f641306d`).

- [ ] **Step 1: 실패하는 시험 작성** — `sync.test.mjs`
  - 2026 성공(월별 가짜 응답) + 기존 ID `['20260928']` → upsert 들어옴, `remove('20260928')`, `writeYear({year:'2026', count:N})`
  - 2027의 5월 `fetchText`가 throw → 2027 `ok:false`, 2027에 대한 upsert·remove·writeYear 호출 0회, 2026은 정상
  - 12개월 응답이 모두 0건 → `writeYear({year, count:0})`(미공개 기록)이고 **지우지 않는다**(빈 응답 한 번에 받아 둔 공휴일이 사라지면 안 됨 — 설계 §4 "응답에 없는 날짜 삭제"의 예외). 시험: 기존 `['20280101']`, 응답 0건 → remove 0회, writeYear count 0
- [ ] **Step 2: 실패 확인** — `node --test appwrite/functions/holiday-sync/src/` → FAIL
- [ ] **Step 3: 구현** — `main.js`(`runSync` + Appwrite 핸들러: node-appwrite `Databases`, 동적 키 `x-appwrite-key`), `token.js`, `appwrite.json`, `package.json`(`node-appwrite` ^17), README(환경변수 `KASI_SERVICE_KEY`·`WIDDY_TOKEN_SECRET`, 배포·첫 동기화 방법), 스키마 2개, `package.json` 스크립트
- [ ] **Step 4: 통과 확인** — `node --test appwrite/functions/holiday-sync/src/` PASS, `npx tsc --noEmit` 0
- [ ] **Step 5: 개발 DB에 새 표 생성** — `npm run appwrite:schema:holiday` (개발 기본값). 기대: 두 컬렉션 생성 로그. 운영은 하지 않는다.
- [ ] **Step 6: 커밋** — `feat(공휴일 동기화): holiday-sync 함수·publicHolidays 표`

### Task 4: 읽는 쪽 전환 (`holidayRepo`·`useHolidays`)

**Files:**
- Modify: `src/data/holiday/holiday.repo.ts` (전면 교체)
- Create: `src/data/holiday/holidaySync.gateway.ts`
- Modify: `src/features/holiday/useHolidays.ts`
- Modify: `src/modules/gw/task/components/WorkPlanTeamMonthlyMatrix.tsx:30,167-183` (코드 표 폴백 제거 → DB 목록만)
- Delete: `src/domain/holiday/koreaHolidays.ts`
- Test: `src/data/holiday/holiday.repo.test.ts`

**Interfaces:**
- Consumes: Task 1 전부
- Produces:
  - `createHolidayRepo(deps: { loadLegacy(): Promise<Holiday[]>; loadPublic(): Promise<PublicHoliday[]>; loadYears(): Promise<PublicHolidayYear[]> })` → `{ list(year?: string): Promise<Holiday[]>; yearStatuses(): Promise<PublicHolidayYear[]> }`
    - 전환 후: 새 표 → `toHoliday`, `year` 지정 시 그 연도만, 미지정이면 전부, 날짜순
    - 전환 전: `mergeLegacyHolidays(legacy, year ? [year] : ['2025','2026','2027'])`(예전 'all' 범위 유지 — 전환까지만 쓰는 경로)
    - `loadYears`/`loadPublic` 실패(404 포함) → 빈 배열로 보고 예전 경로
    - 결과를 `localStorage['workfit_holidays_v2']`에 쓸 때 **연도 미지정 조회 결과만** 쓴다(마지막 본 연도로 덮어쓰지 않게)
  - `export const holidayRepo` — 실제 Appwrite 백엔드(`holidays`·`publicHolidays`·`publicHolidayYears`, `createCrudBackend`, seed `[]`)
  - `syncPublicHolidays(year?: string): Promise<{ ok: boolean; years: Array<{year: string; count: number; ok: boolean}> }>` — `holiday-sync` 실행, 토큰은 `getWiddyToken()`
  - `useHolidays(year?)`(그대로), `useHolidayYearStatuses()` → `PublicHolidayYear[]`, `useSyncPublicHolidays()` mutation(성공 시 `['holidays']`·`['holidayYears']` 무효화). 기존 create/update/delete/reset/import 훅 삭제.

- [ ] **Step 1: 실패하는 시험 작성** — `holiday.repo.test.ts` (가짜 deps)
  - 전환 전: legacy에 반복 `md_0101`·`hol-20270101` → `list('2027')`에 `2027-01-01` 1건
  - 전환 전 + `loadYears`가 throw(404) → 예전 경로, 에러 없이 결과
  - 전환 후: years `[2026]`, public 2026·2027 혼합 → `list('2026')` 2026만, `list()` 전부
  - 전환 후에는 legacy를 부르지 않는다(가짜 `loadLegacy` 호출 0회)
- [ ] **Step 2: 실패 확인** — `npx tsx --test src/data/holiday/holiday.repo.test.ts` → FAIL
- [ ] **Step 3: 구현** — 위 파일들
- [ ] **Step 4: 통과 확인** — 시험 PASS, `npx tsc --noEmit` 0 (HolidayScreen이 삭제된 훅을 써서 깨지면 Task 5에서 고치므로, 이 단계에서는 HolidayScreen의 import만 임시로 맞춘다 — Task 5와 한 커밋으로 묶어도 된다)
- [ ] **Step 5: 커밋** — `feat(공휴일): 동기화된 연도가 있으면 새 표, 없으면 예전 표를 날짜 기준으로 합쳐 읽기`

### Task 5: 공휴일 관리 화면 조회 전용 + 동기화 버튼 + 안내

**Files:**
- Modify: `src/modules/base/holiday/HolidayScreen.tsx`
- Create: `src/features/holiday/UnpublishedYearNotice.tsx`

**Interfaces:**
- Consumes: Task 1 `isCutOver`·`isYearPublished`·`unpublishedNotice`, Task 4 훅
- Produces: `<UnpublishedYearNotice years={string[]} />` — 전환 후이고 미공개 연도가 있으면 연도마다 한 줄(Global Constraints 문구), 아니면 `null`. 작은 회색 안내 줄(경고색 아님).

- [ ] **Step 1: 화면 변경**
  - 제거: 추가·수정·삭제 버튼과 폼 모달, "대한민국 공휴일 불러오기", "초기화"
  - 유지: 연도 선택, 목록, CSV 내보내기
  - 추가(전환 후만): "마지막 동기화: YYYY-MM-DD HH:mm"(보고 있는 연도의 `syncedAt`, KST) + "지금 동기화" 버튼(권한 `admin.holiday` 관리 보유자만 — 기존 화면의 관리 권한 확인 방식 그대로). 실패 시 Global Constraints 실패 문구.
  - 연도 선택 옵션: 전환 후에는 동기화된 연도 + 올해·내년, 전환 전에는 기존 그대로
  - 보고 있는 연도에 `<UnpublishedYearNotice years={[year]} />`
- [ ] **Step 2: 확인** — `npx tsc --noEmit` 0, 앱 띄워 공휴일 관리 화면 스크린샷(개발 DB는 전환 전이므로 예전 목록·중복 없음·버튼 없음 확인)
- [ ] **Step 3: 커밋** — `feat(공휴일 관리): 조회 전용 전환, 동기화 버튼·미공개 연도 안내`

### Task 6: 캘린더·휴가 기간 선택에 미공개 연도 안내

**Files:**
- Modify: `src/modules/gw/calendar/CalendarScreen.tsx` (달력 위, 보고 있는 달의 연도)
- Modify: `src/mobile/MobileCalendarScreen.tsx` (같음)
- Modify: `src/modules/gw/approval/formFields/CalendarRangePicker.tsx` (선택 기간의 시작·끝 연도)

**Interfaces:**
- Consumes: Task 5 `<UnpublishedYearNotice years={…} />`

- [ ] **Step 1: 세 화면에 안내 넣기** — 기간은 시작·끝 연도를 중복 없이 넘긴다
- [ ] **Step 2: 확인** — `npx tsc --noEmit` 0. 전환 전이라 화면에는 안 보이는 것이 정상. 전환 후 모양은 Task 1 시험과 컴포넌트 조건으로 보장(2단계에서 실제 확인)
- [ ] **Step 3: 커밋** — `feat(공휴일): 캘린더·휴가 기간 선택에 미공개 연도 안내`

### Task 7: 전체 검증

- [ ] `npx tsc --noEmit` → 0
- [ ] `npx tsx --test "src/**/*.test.ts" "src/**/*.test.tsx"` → fail 0
- [ ] `node --test appwrite/functions/holiday-sync/src/` → fail 0
- [ ] `npx vite build` → 성공
- [ ] 개발 서버(3050)로 공휴일 관리·캘린더·근태 화면 확인: 반복 공휴일 중복 없음
