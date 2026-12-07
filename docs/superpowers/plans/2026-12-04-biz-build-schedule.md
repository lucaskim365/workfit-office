# 구축 일정관리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사업관리 › 구축 일정관리(`/biz/build`) 화면 — 인프라팀이 구축 일정을 적고 임원이 상태 색으로 진행을 본다.

**Architecture:** 새 컬렉션 `buildSchedules` 하나를 `createCrudBackend`로 읽고 쓴다. 정렬·거르기·검사는 `src/domain/buildSchedule/`의 순수 함수(테스트 대상), 화면은 `src/modules/biz/build/`에서 `_biz.tsx` 공용 틀을 쓴다. 권한은 `biz.build.view/manage` 한 쌍.

**Tech Stack:** React + TanStack Query, zod, Appwrite(crudBackend), Tailwind, 테스트 `node:test` + `npx tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-04-biz-build-schedule-design.md`

## Global Constraints

- 기존 결재 문서·서식·다른 컬렉션은 읽기만. 새 데이터는 `buildSchedules`에만.
- 화면에 ID·내부 코드·“~에 저장되어 표시” 같은 안내문 금지. 화면 설명은 한 줄.
- 상태 값 `plan`·`doing`·`done`·`delay` ↔ 글자 `계획`·`진행 중`·`완료`·`지연`. 색: 진행 중 파랑, 완료 초록, 지연 빨강, 계획 색 없음(상태 칸 전체 칠함, 다크 모드에서 읽힐 것).
- 날짜는 `YYYY-MM-DD` 문자열.
- 운영 DB 생성·`origin main` push 금지(사용자 지시 대기). 개발 DB 생성만.
- 검증: `npx tsx --test <파일>`, `npx tsc --noEmit`, `npm run build`.

## Review Focus

1. 회사·사업구분이 사용 안 함(use=false)이 되거나 목록에서 사라진 줄 — 표에는 이름(없으면 `-`)이 보이고 화면이 깨지지 않아야 한다 → Task 1 `nameOf` 테스트.
2. 종료일이 비었거나 시작일보다 앞선 입력 — 저장이 막히고 이유가 보여야 한다 → Task 1 `validateBuildSchedule` 테스트.
3. 표시 시작일 칸을 비운 경우 — 전체가 보여야 한다 → Task 1 `visibleSchedules` 테스트.
4. 저장소(localStorage)가 막힌 브라우저 — 기본 표시 시작일로 그냥 동작 → Task 4에서 try/catch.
5. 오늘이 종료일과 같은 날 — 아직 “지남”이 아니다 → Task 1 `isOverdue` 테스트.

---

### Task 1: 도메인 — 스키마·정렬·거르기·검사

**Files:**
- Create: `src/domain/buildSchedule/schema.ts`
- Test: `src/domain/buildSchedule/schema.test.ts`

**Interfaces:**
- Produces:
  - `BUILD_STATUSES = ['plan','doing','done','delay'] as const`, `type BuildStatus`, `BUILD_STATUS_LABEL: Record<BuildStatus,string>`
  - `buildScheduleSchema` (zod, 설계 §4.2 칸 그대로; 문자열은 `z.preprocess(v => v ?? '', z.string())`, `status` 기본 `'plan'`), `type BuildSchedule`
  - `newBuildScheduleId(): string` → `BLD-` 접두
  - `validateBuildSchedule(s: BuildSchedule): string[]` — 오류 글 목록
  - `isOverdue(s: Pick<BuildSchedule,'endDate'|'status'>, today: string): boolean`
  - `visibleSchedules(rows: BuildSchedule[], from: string): BuildSchedule[]` — `endDate >= from`(from 비면 전체)
  - `sortSchedules(rows: BuildSchedule[], catOrder: Map<string,number>, clientName: (id:string)=>string): BuildSchedule[]` — 사업구분 order(없으면 맨 뒤) → 도입기업 이름(`localeCompare('ko')`) → startDate → id
  - `defaultDisplayFrom(today: string): string` — 한 달 전 같은 날(달 끝 넘치면 그 달 말일)
  - `nameOf(map: Map<string,string>, id: string): string` — 없으면 `'-'`

- [ ] **Step 1: 실패 테스트 작성** (`schema.test.ts`, 아래 단정 포함)

```ts
test('검사 — 필수 칸과 날짜 순서', () => {
  assert.deepEqual(validateBuildSchedule(ok), []);
  assert.ok(validateBuildSchedule({ ...ok, bizCategoryId: '' }).includes('사업구분을 고르세요.'));
  assert.ok(validateBuildSchedule({ ...ok, clientCompanyId: '' }).includes('도입기업을 고르세요.'));
  assert.ok(validateBuildSchedule({ ...ok, vendorCompanyId: '' }).includes('발주처를 고르세요.'));
  assert.ok(validateBuildSchedule({ ...ok, content: '  ' }).includes('구축 내용을 입력하세요.'));
  assert.ok(validateBuildSchedule({ ...ok, startDate: '' }).includes('시작일을 입력하세요.'));
  assert.ok(validateBuildSchedule({ ...ok, endDate: '' }).includes('종료일을 입력하세요.'));
  assert.ok(validateBuildSchedule({ ...ok, startDate: '2026-12-10', endDate: '2026-12-09' }).includes('종료일이 시작일보다 앞섭니다.'));
});
test('지남 — 종료일 다음 날부터, 완료는 제외', () => {
  assert.equal(isOverdue({ endDate: '2026-12-04', status: 'doing' }, '2026-12-04'), false);
  assert.equal(isOverdue({ endDate: '2026-12-03', status: 'doing' }, '2026-12-04'), true);
  assert.equal(isOverdue({ endDate: '2026-12-03', status: 'done' }, '2026-12-04'), false);
});
test('표시 시작일 — 종료일이 그 날 이후만, 비면 전체', () => {
  // rows: endDate 2026-10-14, 2026-10-15, 2026-12-01
  assert.deepEqual(visibleSchedules(rows, '2026-10-15').map(r => r.endDate), ['2026-10-15', '2026-12-01']);
  assert.equal(visibleSchedules(rows, '').length, 3);
});
test('정렬 — 사업구분 순서 → 도입기업 이름 → 시작일, 모르는 사업구분은 뒤', () => { /* 4줄로 순서 단정 */ });
test('기본 표시 시작일 — 한 달 전, 말일 보정', () => {
  assert.equal(defaultDisplayFrom('2026-12-04'), '2026-11-04');
  assert.equal(defaultDisplayFrom('2026-03-31'), '2026-02-28');
  assert.equal(defaultDisplayFrom('2026-01-15'), '2025-12-15');
});
test('이름 — 없으면 -', () => { assert.equal(nameOf(new Map([['a','가']]), 'b'), '-'); });
test('스키마 — null 칸은 빈 글자, 상태 기본 plan', () => { /* safeParse 결과 단정 */ });
```

- [ ] **Step 2:** `npx tsx --test src/domain/buildSchedule/schema.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3:** `schema.ts` 구현 (위 Interfaces). 감사 칸은 `masters.ts`의 `audit`와 같은 모양.
- [ ] **Step 4:** 같은 명령 → PASS
- [ ] **Step 5:** 커밋 `feat: 구축 일정관리 — 일정 스키마·정렬·거르기`

### Task 2: 저장소·훅·Appwrite 칸 정의 (+ 개발 DB 생성)

**Files:**
- Create: `src/data/buildSchedule/buildSchedule.repo.ts`, `src/features/buildSchedule/useBuildSchedules.ts`
- Modify: `scripts/appwrite-schema.ts` (`bizCategories` 정의 뒤에 `buildSchedules` 추가)

**Interfaces:**
- Consumes: Task 1 `buildScheduleSchema`, `BuildSchedule`
- Produces:
  - `buildScheduleRepo.list(): Promise<BuildSchedule[]>`
  - `buildScheduleRepo.save({ item, isNew, actorId }): Promise<BuildSchedule>` — 감사 칸 채움(`masters.repo.ts`의 `createMasterRepo`와 같은 규칙, 새 줄은 `insert`)
  - `buildScheduleRepo.remove(id: string): Promise<void>`
  - 훅: `useBuildSchedules()`(queryKey `['buildSchedules']`), `useSaveBuildSchedule()`, `useRemoveBuildSchedule()` — 둘 다 끝나면 `['buildSchedules']` 무효화

- [ ] **Step 1:** repo 작성 — `createCrudBackend<BuildSchedule>({ coll: 'buildSchedules', parse: safeParse, idOf: x => x.id, seed: [] })`.
- [ ] **Step 2:** 훅 작성 (`useCompanies.ts`의 모양 그대로).
- [ ] **Step 3:** `appwrite-schema.ts`에 컬렉션 추가 — `name: '구축 일정'`, 속성: `S('id',64,true)`, `S('bizCategoryId',64,true)`, `S('clientCompanyId',64,true)`, `S('vendorCompanyId',64,true)`, `S('content',2000,true)`, `S('startDate',10,true)`, `S('endDate',10,true)`, `S('status',16,true)`, `S('note',1000)`, 감사 칸 4개(`bizCategories`와 같은 크기). 인덱스 없음. 권한은 `bizCategories`와 같은 방식.
- [ ] **Step 4:** `npm run appwrite:schema -- --only=buildSchedules --new-only --dry-run` → 새 컬렉션 1개만 만든다는 출력 확인. 확인 후 `--dry-run` 빼고 개발 DB에 실행. **`--prod` 금지.**
- [ ] **Step 5:** `npx tsc --noEmit` → 오류 0. 커밋 `feat: 구축 일정관리 — 저장소·훅·컬렉션 정의`

### Task 3: 권한·메뉴·주소 등록

**Files (Modify):**
- `src/domain/authz/permissions.ts:94` 아래 — `...pair('biz.build', '구축 일정관리', 'biz', '구축 일정을 본다', '구축 일정을 추가·수정·삭제한다')`
- `src/domain/authz/legacy.ts:47` 아래 — `S_BIZ_BUILD: { access: ['biz.build.view'], update: ['biz.build.manage'] }`
- `src/domain/authz/screenPerms.ts:41` — `S_BIZ_BUILD: '/biz/build'`
- `src/domain/roleGroup/schema.ts:80` 아래 — `{ id: 'S_BIZ_BUILD', name: '구축 일정관리', url: '/biz/build', category: 'BIZ', desc: '스마트공장 구축 일정과 진행 상태', supportedActions: ['access', 'update'] }`
- `src/app/menu-tree.ts:32` 아래 — `{ id: 'S_BIZ_BUILD', name: '구축 일정관리', url: '/biz/build', icon: '◷', order: 30, use: true }`
- `src/app/App.tsx:109` 아래 — `'/biz/build': lazy(() => import('@/modules/biz/build/BizBuildScreen'))` (Task 4 전까지는 빈 화면 `export default function BizBuildScreen(){ return null }` 파일을 둬서 타입이 통과하게)

- [ ] **Step 1:** 위 6곳 수정 + 임시 화면 파일 생성.
- [ ] **Step 2:** 권한·메뉴 관련 기존 테스트 실행: `npx tsx --test src/domain/authz/*.test.ts src/app/*.test.ts src/domain/roleGroup/*.test.ts` → 전부 PASS (개수 고정 테스트가 깨지면 새 항목을 반영해 고친다).
- [ ] **Step 3:** `npx tsc --noEmit` → 오류 0. 커밋 `feat: 구축 일정관리 — 메뉴·권한 등록`

### Task 4: 화면·입력 창

**Files:**
- Create/replace: `src/modules/biz/build/BizBuildScreen.tsx`, `src/modules/biz/build/BuildScheduleFormModal.tsx`

**Interfaces:**
- Consumes: Task 1 전부, Task 2 훅, `useBizCategories()`·`useCompanies()`(`@/features/company/useCompanies`), `useAuthz().canManage('biz.build.manage')`, `useAuth`류 현재 사용자 id(BizPurchaseScreen이 쓰는 방식), `_biz.tsx`의 `BizHead`·`BizListCard`·`BizEmptyRow`·`bizTh`·`bizTd`, `Modal`, `DateInput`, `Field`, `TextField`, `SelectField`.

화면 결정:
- `BizHead group="사업 관리" title="구축 일정관리" desc="구축 일정과 진행 상태를 봅니다."`
- 거르기 줄: 표시 시작일(`DateInput`, 기본 `defaultDisplayFrom(오늘)`, localStorage 키 `bizBuild.displayFrom`, 읽기·쓰기 모두 try/catch) · 사업구분(전체+목록) · 상태(전체+4개) · 검색(도입기업·발주처·구축 내용·비고, 바로 거름). manage면 오른쪽에 [+ 일정 추가].
- 표 칸: 순번 · 사업구분 · 도입기업 · 발주처 · 구축 내용 · 시작일 · 종료일 · 상태 · 비고. 순서 = `visibleSchedules` → 다른 거르기 → `sortSchedules`. 페이지 나누기 없음.
- 구축 내용·비고 `whitespace-pre-wrap break-words`. 상태 칸 `<td>` 배경을 상태 색으로(계획은 배경 없음), 글자 가운데.
- `isOverdue`면 종료일 글자 빨강(`text-err` 계열 토큰).
- manage면 줄 클릭 → 수정 창, 아니면 클릭 반응 없음(커서도 기본).
- 회사·사업구분 이름은 `use=false` 포함 전체에서 찾는다(`nameOf`). 고르기 목록에는 `use=true`만, 단 수정 중인 줄의 현재 값은 목록에 남긴다.

입력 창 결정:
- 칸: 사업구분(SelectField), 도입기업·발주처(검색 고르기 — `SiteFormModal.tsx`의 datalist 방식, 고른 이름을 id로 바꿔 저장; 목록에 없는 이름이면 오류 “목록에서 고르세요.”), 구축 내용(textarea 4줄), 시작일·종료일(DateInput), 상태(SelectField, 새 줄 기본 계획), 비고(textarea 2줄).
- 저장 시 `validateBuildSchedule` 오류를 창 안에 보이고 막는다. 저장 실패는 창 안에 오류 글.
- 수정 창에만 [삭제] — `confirm('이 일정을 삭제할까요?')` 뒤 `remove`.

- [ ] **Step 1:** 입력 창 작성. **Step 2:** 화면 작성.
- [ ] **Step 3:** `npx tsc --noEmit` 오류 0, `npm run build` 성공.
- [ ] **Step 4:** run-app 스킬로 개발 서버(3050) 띄워 확인 — 일정 2줄 추가(하나는 종료일 지남·진행 중), 상태 색, 표시 시작일 거르기, 수정·삭제, 다크 모드 화면 캡처. 시험으로 넣은 줄은 끝나고 삭제.
- [ ] **Step 5:** 커밋 `feat: 사업관리 구축 일정관리 화면`

### Task 5: 마무리 검증

- [ ] `npx tsx --test` 전체(`package.json`의 테스트 방식대로) → 전부 PASS
- [ ] `npm run build` → 성공
- [ ] 사용자에게 보고: 운영 반영 단계(운영 컬렉션 생성 `--prod` → 배포)는 지시 대기, 사업구분 기준정보에 엑셀 이름 추가 필요.
