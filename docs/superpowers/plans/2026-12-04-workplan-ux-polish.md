# 업무계획 화면 다듬기 (1·2순위) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 월간 표를 주간 표 규칙에 맞추고, 날짜 바로 가기·범례·종류 거르기·일정 제목 검색·인쇄·단축키를 더한다.

**Architecture:** 거르기·검색·인쇄 글·단축키 판정은 화면과 무관한 순수 함수(`components/*.ts` + `*.test.ts`)로 두고, 화면(`WorkPlanScreen`)이 상태를 들고 두 표에 `TableFilter` 하나로 내려 준다. 칸 조립(`useDayEntryIndex`)은 부서 필터까지만 건 사람으로 하고, 검색·종류 거르기는 그 뒤에 적용한다.

**Tech Stack:** React 18 + TypeScript + Tailwind, lucide-react, 테스트는 `node:test` + `npx tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-04-workplan-ux-polish-design.md`

## Global Constraints

- 브랜치 `feature/workplan-view`. push·운영 배포 금지(사용자 지시 대기).
- 엑셀 받기는 만들지 않는다.
- DB 칸·컬렉션 추가 없음, 기존 데이터 쓰기 없음.
- 휴대폰 화면(`src/mobile/*`, `MobileWorkPlanEventSheet`)은 손대지 않는다.
- 화면 글에 개발용 글·"~에 저장되어 표시" 같은 안내문 금지.
- 칸에 색 바탕·굵은 글씨를 새로 늘리지 않는다(검색 형광만 예외: `bg-yellow-100 dark:bg-yellow-900/40`).
- 인쇄: 글자 축소·간격 압축 금지, A4 가로, 결재 문서 인쇄는 바뀌면 안 된다. 인쇄 모양은 커밋 전에 시험 PDF를 사용자에게 보여 준다.
- 빈 결과 글: `조건에 맞는 직원이 없습니다.`
- 검색칸 안내 글: `이름·부서·일정 검색`
- 범례 글: `▏업무 ▏회의 ▏외근·출장 ▏휴가 · 주황 이름 이번 주 미작성` (선은 `LINE_TONE_CLASS` 색)
- 종류 거르기 버튼 글·순서: `휴가` `외근·출장` `회의` `미작성` — 하나만, 다시 누르면 해제, 저장하지 않음.
- 단축키: `T` 오늘, `←` `→` 이전·다음, `1` `2` `3` 주간/월간/내 주간, `/` 검색칸.
- 커밋 메시지 끝: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- 각 작업 끝에 `npx tsc --noEmit` 통과.

## Review Focus

1. 한글 입력 상태에서 `T` 를 누르면 `e.key` 가 `ㅅ` — 그래도 '오늘'로 가야 한다. → Task 6 테스트.
2. 종류 거르기 중에도 미작성(주황 이름)은 **거르기 전 칸**으로 판정해야 한다. 거른 칸으로 판정하면 '휴가'를 고른 순간 휴가 없는 사람이 모두 주황이 된다. → Task 1 테스트(`memberVisible` 의 미작성은 원래 칸 기준) + Task 2·3 구현 지시.
3. 검색어 앞뒤 공백·영문 대소문자 — `" API "` 는 `api 설계` 와 맞아야 한다. → Task 1 테스트.
4. 결재 문서 인쇄가 그대로인지 — 가로 용지는 이름 붙은 페이지(`@page workplan`)로만. → Task 7 수동 확인.
5. 월간에서 달 경계에 걸친 주의 칸 상세 ‹ › — 다른 달 날짜로도 이동·표시되어야 한다(칸 데이터는 그 주 7일을 모두 갖고 있다). → Task 3 브라우저 확인.

---

### Task 1: 거르기·검색 순수 함수

**Files:**
- Create: `src/modules/gw/task/components/workPlanFilter.ts`
- Test: `src/modules/gw/task/components/workPlanFilter.test.ts`

**Interfaces:**
- Consumes: `entryKindOf`(entryKind.ts), `chipLook`(entryChipLook.ts), `isUnwrittenWeek`(teamWeekGroups.ts), `DayCell`/`DayEntry`, `User`.
- Produces:
  ```ts
  export type KindFilter = 'leave' | 'outside' | 'meeting' | 'unwritten';
  export const KIND_FILTER_OPTIONS: Array<{ id: KindFilter; label: string }>; // 휴가·외근·출장·회의·미작성 순
  export interface TableFilter {
    memberVisible: (member: User, weekDates: string[]) => boolean; // weekDates = 월~일 7일
    entryVisible: (entry: DayEntry) => boolean;
    hideMemo: boolean;
    keyword: string; // 소문자·trim
    active: boolean; // 거르기나 검색어가 있으면 true
  }
  export function normalizeKeyword(raw: string): string;
  export function entryMatches(entry: DayEntry, keyword: string): boolean; // entry.title 또는 chipLook(entry).label 에 포함(소문자 비교). keyword '' 이면 false
  export function makeTableFilter(o: { kind: KindFilter | null; keyword: string; cellOf: (id: string, date: string) => DayCell; today: string }): TableFilter;
  export function visibleCell(cell: DayCell, f: TableFilter): DayCell; // entries 를 entryVisible 로, hideMemo 면 memo null
  ```
  규칙: `outside` = entryKindOf 가 `outside`·`trip`. `meeting` = `meeting`. `leave` = `leave`. `unwritten`·null 이면 모든 일정 보임, hideMemo false. 종류(leave/outside/meeting)면 hideMemo true.
  `memberVisible`: 검색어가 있으면 (이름 또는 부서 포함) 또는 (그 주 칸 중 하나라도 `entryMatches` 또는 메모 포함)이어야 하고, 그리고 kind 조건 — `unwritten` 은 `isUnwrittenWeek(member.id, 원래 cellOf, today, weekDates)`, 종류는 그 주에 그 종류 일정이 하나라도 있음.

- [ ] **Step 1: 실패하는 테스트 작성** — `teamWeekGroups.test.ts` 처럼 가짜 `cellOf` 로:
  - `normalizeKeyword('  API ')` → `'api'`
  - `entryMatches(제목 'API 설계' 업무, 'api')` → true, `entryMatches(같은 것, '')` → false
  - `makeTableFilter({kind:'leave',...}).entryVisible(업무)` → false, `(휴가 일정)` → true, `.hideMemo` → true
  - `kind:'outside'` 는 출장(`OUTSIDE` + `outside.category 'TRIP'`)도 보인다
  - `memberVisible`: 이름이 안 맞아도 그 주 일정 제목이 맞으면 true, 메모에만 든 글자로도 true, 다른 주에만 있으면 false
  - `kind:'unwritten'`: 평일 칸이 비고 주가 지나지 않았으면 true. **같은 사람이 `kind:'leave'` 일 때 entryVisible 로 칸이 비어 보여도 미작성 판정에는 영향 없음**(memberVisible 이 원래 cellOf 를 쓴다)
  - `kind:null, keyword:''` → `active` false, 모든 사람 true
  - `visibleCell` 이 `kind:'meeting'` 에서 memo 를 null 로, 회의만 남김
- [ ] **Step 2: 실패 확인** — Run: `npx tsx --test src/modules/gw/task/components/workPlanFilter.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — 같은 명령 → PASS
- [ ] **Step 5: 커밋** — `feat(업무계획): 종류 거르기·일정 검색 판정 함수`

### Task 2: 화면 연결 + 주간 표에 거르기·검색

**Files:**
- Modify: `src/modules/gw/task/WorkPlanScreen.tsx`
- Modify: `src/modules/gw/task/components/WorkPlanTeamWeekTable.tsx`
- Modify: `src/modules/gw/task/components/EntryLine.tsx`

**Interfaces:**
- Consumes: Task 1 전부.
- Produces:
  - `WorkPlanTeamWeekTableProps` 에 `filter: TableFilter` 추가(`forceOpen` 은 유지, 화면이 `deptFilter !== 'all' || filter.active` 로 준다).
  - `EntryLine` 에 `highlight?: boolean` — true 면 `bg-yellow-100 dark:bg-yellow-900/40 rounded-sm`.
  - 화면 상태: `kindFilter: KindFilter | null`, `searchInputRef: RefObject<HTMLInputElement>`(Task 6이 씀).

- [ ] **Step 1: 화면 순서 바꾸기** — `scopedMembers` 를 검색어 없이 부서 필터만 건 `deptMembers` 로 바꾸고 `useDayEntryIndex({ members: deptMembers, ... })`. `tableFilter = useMemo(() => makeTableFilter({ kind: kindFilter, keyword: searchKeyword, cellOf, today }), ...)`. `WorkPlanDayPanel` 의 `members` 는 `deptMembers.filter(m => tableFilter.memberVisible(m, 그날이 든 주))`.
- [ ] **Step 2: 거르기 버튼** — `filters` 맨 앞에 `KIND_FILTER_OPTIONS` 알약 버튼(보기 전환과 같은 회색 바탕·흰 알약 모양, `aria-pressed`). 검색칸 안내 글 `이름·부서·일정 검색`, `ref={searchInputRef}`.
- [ ] **Step 3: 주간 표 적용** — 사람 목록은 `members.filter(m => filter.memberVisible(m, weekDates))` 로 묶음을 만든다(고정 '내 일정' 줄도). 칸 안 그리기·`weekSpans`·메모는 `visibleCell(cellOf(id, d), filter)` 로. **미작성(주황 이름)·묶음 요약은 원래 `cellOf` 그대로.** 일정 줄에 `highlight={filter.keyword !== '' && entryMatches(entry, filter.keyword)}`. 보일 사람이 하나도 없으면(묶음 0개·고정 줄 없음) `조건에 맞는 직원이 없습니다.`(지금 `조회된 직원이 없습니다.` 자리).
- [ ] **Step 4: 확인** — `npx tsc --noEmit` 통과, `npx tsx --test src/modules/gw/task` 통과. 개발 서버(3050)에서 주간: `휴가` 를 누르면 휴가 있는 사람만·칸에 휴가만, 다시 누르면 원래대로, 다른 사람 일정 제목으로 검색하면 그 사람 줄이 남고 형광.
- [ ] **Step 5: 커밋** — `feat(업무계획 주간): 종류 거르기·일정 제목 검색`

### Task 3: 월간 표를 주간 규칙에 맞추기 (A안) + 거르기

**Files:**
- Modify: `src/modules/gw/task/components/WorkPlanTeamMonthlyMatrix.tsx`
- Modify: `src/modules/gw/task/components/teamWeekGroups.ts`(+ `teamWeekGroups.test.ts`)
- Modify: `src/modules/gw/task/components/WorkPlanTeamWeekTable.tsx`(공용 이름 함수로 교체)
- Modify: `src/modules/gw/task/WorkPlanScreen.tsx`

**Interfaces:**
- Consumes: `TableFilter`, `visibleCell`, `entryMatches`(Task 1), `EntryLine.highlight`(Task 2).
- Produces:
  - `teamWeekGroups.ts`: `export const chairDisplayName = (m: User) => string`('위원장' 또는 이름), `export const chairDisplayRank = (m: User) => string`('위원회' 또는 `position || jobTitle || ''`).
  - 월간 props: `filter: TableFilter`, `onOpenCell: (member: User, date: string, anchor: HTMLElement) => void`, `selected: { userId: string; date: string } | null` 추가.
  - 화면: `cellPopover` 상태에 `weekDates: string[]`, `personDrawer` 상태를 `{ member: User; weekDates: string[] } | null` 로. 둘 다 `view === 'teamWeek' || view === 'team'` 에서 그린다.

- [ ] **Step 1: 테스트** — `teamWeekGroups.test.ts` 에 `chairDisplayName({name:'대표이사'})` → `'위원장'`, 일반 직원은 이름, `chairDisplayRank` 는 `'위원회'`/직급.
- [ ] **Step 2: 실패 확인** — `npx tsx --test src/modules/gw/task/components/teamWeekGroups.test.ts` → FAIL
- [ ] **Step 3: 공용 함수 구현** 후 주간 표의 `displayName`/`displayRank` 와 월간 표의 인라인 판단식(지금 594·612행 부근)을 이것으로 교체. 통과 확인.
- [ ] **Step 4: 월간 칸 누르기** — 내 칸: 복사 중이면 붙여넣기, (거르기 전 칸에) 일정·메모가 없으면 새 일정, 그 밖엔 `onOpenCell`. 남의 칸: `onOpenCell`. 날짜 머리 누르기는 지금처럼 `onOpenDay`. 열린 칸은 주간처럼 `outline outline-1 -outline-offset-1 outline-sky-400/70`.
- [ ] **Step 5: 월간 표시 맞추기**
  - `미작성` 배지 삭제, 이름 글을 `isUnwrittenWeek(member.id, cellOf, todayStr, weekDates)` 이면 `text-orange-700 dark:text-orange-300`(원래 cellOf).
  - 내 줄: 칸 하늘 바탕(`isMe` 분기) 삭제, 이름 칸만 하늘 바탕 유지 + `나`.
  - 오늘: `dayColBorderClass` 의 하늘 양옆 테두리 대신 일반 테두리, 오늘 칸 바탕 `bg-sky-50/60 dark:bg-sky-950/20`(빨강·파랑 바탕보다 우선).
  - 중요 일정 줄: 머리 `text-[11px] font-semibold text-amber-700 dark:text-amber-300`(바탕 없음), 내용 `text-[11px] text-rose-600 line-clamp-2 whitespace-pre-line`(굵기 일반), 빈 칸은 마우스를 올리면 `+ 등록`. 공휴일 이름은 그대로.
  - 화면에서 월간에 넘기던 `todayStr={initialDate ?? today}` 를 `today` 로(링크로 연 날이 '오늘'로 칠해지지 않게. 처음 달은 이미 `month` 상태가 정함).
- [ ] **Step 6: 월간 거르기·검색** — 주마다 `members.filter(m => filter.memberVisible(m, weekDates))`, 칸·여러 날 막대(`weekBarsOf`)·메모는 `visibleCell`, 형광은 Task 2와 같게. 한 주에 보일 사람이 없으면 그 주에 `조건에 맞는 직원이 없습니다.`
- [ ] **Step 7: 화면 연결** — 월간 `onOpenCell={(m, d, a) => setCellPopover({ member: m, date: d, anchor: a, weekDates: weekOf(d) })}`(`weekOf` = `mondayOf(d)` 부터 7일). 주간도 `weekDates: teamWeekDates` 로 같은 상태 모양. 상세 창의 '한 주 보기'는 `setPersonDrawer({ member, weekDates: cellPopover.weekDates })`, 주간 이름 누르기는 `teamWeekDates`.
- [ ] **Step 8: 확인** — `npx tsc --noEmit`, `npx tsx --test src/modules/gw/task`. 개발 서버: 월간에서 남의 칸 → 칸 옆 상세, 달 경계 주에서 ‹ › 로 다음 달 날짜까지 이동, '한 주 보기' 열림, 미작성은 주황 이름, 오늘 열 하늘 바탕.
- [ ] **Step 9: 커밋** — `feat(업무계획 월간): 주간과 같은 칸 상세·미작성·내 줄·오늘 표시, 종류 거르기·검색`

### Task 4: 색 범례

**Files:**
- Create: `src/modules/gw/task/components/WorkPlanLegend.tsx`
- Modify: `WorkPlanTeamWeekTable.tsx`, `WorkPlanTeamMonthlyMatrix.tsx`

**Interfaces:**
- Consumes: `LINE_TONE_CLASS`(EntryLine.tsx) — 선 색만 쓰려면 `border-l-2` + 해당 class 의 border 색.
- Produces: `export function WorkPlanLegend(): JSX.Element` — 한 줄, `text-[11px] text-ink3`, 항목마다 `border-l-2 pl-1` 짧은 선 + 글. 마지막 `· ` 뒤 `주황 이름` 은 `text-orange-700 dark:text-orange-300`, 이어서 ` 이번 주 미작성`.

- [ ] **Step 1: 구현** — 주간: `모두 펼치기 · 모두 접기` 줄을 `justify-between` 으로 바꾸고 왼쪽에 범례. 월간: 상단 고정 바 다음, 표 위에 같은 줄(스크롤을 따라오지 않음). 내 주간에는 없음.
- [ ] **Step 2: 확인** — `npx tsc --noEmit`, 개발 서버 주간·월간에서 한 줄로 보이고 다크 모드에서도 읽힘.
- [ ] **Step 3: 커밋** — `feat(업무계획): 색 범례 한 줄`

### Task 5: 날짜 바로 가기

**Files:**
- Create: `src/modules/gw/task/components/DateJumpPopover.tsx`
- Create: `src/modules/gw/task/components/dateJump.ts`, Test: `dateJump.test.ts`
- Modify: `WorkPlanTeamWeekTable.tsx`, `WorkPlanTeamMonthlyMatrix.tsx`, `WorkPlanMyWeek.tsx`

**Interfaces:**
- Consumes: `buildCalendarMonth`, `moveCalendarMonth`(`@/domain/calendarEvent/calendarDate`), `mondayOf`(WorkPlanMyWeek.tsx), `useHolidays`.
- Produces:
  - `dateJump.ts`: `export function monthWeeks(month: string): string[][]` — 월요일 시작 7일씩, 그 달 날짜가 든 주만.
  - `DateJumpPopover` props: `{ mode: 'week' | 'month'; value: string /* week: 월요일 YYYY-MM-DD, month: YYYY-MM */; today: string; onPick: (value: string) => void; children: ReactNode /* 지금 제목 글 */ }`. 제목을 버튼으로 감싸 누르면 아래에 창(`role="dialog"`, `aria-label="날짜 고르기"`). week 모드: `‹ 2026년 12월 ›` + 월~일 머리 + 날짜 칸(오늘 원 표시, 공휴일·일요일 빨강, 토요일 파랑, 지금 주 줄 옅은 하늘), 날짜를 누르면 `onPick(mondayOf(date))` 후 닫힘. month 모드: `‹ 2026년 ›` + 1~12월 3×4 칸(지금 달 강조), 누르면 `onPick('YYYY-MM')`. Esc·바깥 누르기로 닫힘. body zoom 을 고려해 위치는 제목 아래 `absolute`(포털 쓰지 않음).

- [ ] **Step 1: 테스트** — `monthWeeks('2026-12')` 첫 주가 `['2026-11-30', …, '2026-12-06']`, 마지막 주에 `'2026-12-31'` 포함, 주마다 7일.
- [ ] **Step 2: 실패 확인** — `npx tsx --test src/modules/gw/task/components/dateJump.test.ts` → FAIL
- [ ] **Step 3: 구현** 후 통과 확인.
- [ ] **Step 4: 세 보기에 붙이기** — 주간·내 주간 제목은 `mode="week"` → `onWeekChange`, 월간 제목(`2026년 12월`)은 `mode="month"` → `onMonthChange`.
- [ ] **Step 5: 확인** — `npx tsc --noEmit`, 개발 서버에서 세 보기 모두 제목 누르기 → 다른 달 날짜 → 그 주/달로 이동, Esc 로 닫힘, 창이 상단 고정 바 위에 보임(z-index).
- [ ] **Step 6: 커밋** — `feat(업무계획): 제목을 눌러 날짜·달 바로 가기`

### Task 6: 키보드 단축키

**Files:**
- Create: `src/modules/gw/task/components/shortcutKey.ts`, Test: `shortcutKey.test.ts`
- Modify: `src/modules/gw/task/WorkPlanScreen.tsx`

**Interfaces:**
- Consumes: Task 2의 `searchInputRef`, `setView`, `setWeekStart`, `setMonth`.
- Produces:
  ```ts
  export type ShortcutAction = 'today' | 'prev' | 'next' | 'viewTeamWeek' | 'viewTeam' | 'viewWeek' | 'search';
  export function shortcutOf(e: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean; target: { tagName?: string; isContentEditable?: boolean } | null; dialogOpen: boolean }): ShortcutAction | null;
  ```
  `t`·`T`·`ㅅ` → today, `ArrowLeft`/`ArrowRight` → prev/next, `1`/`2`/`3` → viewTeamWeek/viewTeam/viewWeek, `/` → search. Ctrl·Alt·Meta 중 하나라도, target 이 INPUT·TEXTAREA·SELECT·contentEditable, dialogOpen 이면 null.

- [ ] **Step 1: 테스트** — 위 매핑 각각, `ㅅ` → today, `ctrlKey:true` 의 `t` → null, `target:{tagName:'INPUT'}` → null, `target:{isContentEditable:true}` → null, `dialogOpen:true` → null, `'x'` → null.
- [ ] **Step 2: 실패 확인** — `npx tsx --test src/modules/gw/task/components/shortcutKey.test.ts` → FAIL
- [ ] **Step 3: 구현** 후 통과 확인.
- [ ] **Step 4: 화면 연결** — `document` keydown 에서 `dialogOpen = !!document.querySelector('[role="dialog"], [aria-modal="true"]')`, 결과가 있으면 `preventDefault`. today: 주 보기 `setWeekStart(mondayOf(today))`, 월간 `setMonth(today.slice(0,7))`. prev/next: 주 보기 ±7일, 월간 `moveCalendarMonth(month, ±1)`. search: `searchInputRef.current?.focus()`(내 주간에는 검색칸이 없으니 무시). 도움말 카드 맨 아래에 `<li><b>단축키</b> — T 오늘 · ←/→ 이전·다음 · 1/2/3 보기 · / 검색</li>`.
- [ ] **Step 5: 확인** — `npx tsc --noEmit`, 개발 서버에서 각 키 동작, 메모 편집 중·일정 창 열림 중 무반응, 한글 입력 상태 T.
- [ ] **Step 6: 커밋** — `feat(업무계획): 키보드 단축키`

### Task 7: 인쇄

**Files:**
- Create: `src/modules/gw/task/components/workPlanPrint.ts`, Test: `workPlanPrint.test.ts`
- Create: `src/modules/gw/task/components/WorkPlanPrintSheet.tsx`
- Modify: `src/index.css`(인쇄 규칙), `WorkPlanScreen.tsx`(버튼·인쇄 상태)

**Interfaces:**
- Consumes: `TableFilter`, `visibleCell`(Task 1), `chairDisplayName`/`chairDisplayRank`(Task 3), `groupRoster`·`chairToCommittee`, `chipLook`·`timeRangeOf`, `monthWeeks`(Task 5).
- Produces:
  ```ts
  export interface PrintTable { caption: string; head: string[]; rows: Array<{ lead: string[]; cells: string[][]; tone?: 'company' }> }
  export function cellLines(cell: DayCell, dayPrefix?: string): string[]; // 일정마다 `${timeRangeOf} ${chipLook.label}`(시각이 ''면 label만), 메모는 `메모: ${memo}`. dayPrefix('토 ' 등)를 일정 줄 앞에
  export function buildWeekPrint(o: { weekDates: string[]; members: User[]; cellOf; filter: TableFilter; companyText: (date: string) => string; deptOrder; compare }): PrintTable;
    // head: ['부서','이름','월 12/1',…,'금 12/5','토·일'], 첫 행 tone 'company' lead ['중요 일정',''], 부서는 그 부서 첫 사람 행에만
  export function buildMonthPrint(o: { month: string; members: User[]; cellOf; filter: TableFilter; companyText; compare }): PrintTable[];
    // 주마다 표 하나: caption '12월 1주차 (11/30 ~ 12/6)', head ['이름','월 11/30',…,'일 12/6'], 첫 행 중요 일정, 이어서 그 주 memberVisible 인 사람
  ```
  사람 거르기·칸 내용은 화면과 같게(`memberVisible`, `visibleCell`). 내 줄도 순서대로(고정하지 않음).

- [ ] **Step 1: 테스트** — `cellLines`: 시각 있는 업무 `'09:00~10:00 API 설계'`, 휴가는 시각 없이 label, 메모 `'메모: 자료 준비'` 가 마지막, dayPrefix `'토 '`. `buildWeekPrint`: head 길이 8, 첫 행이 중요 일정, 부서 글은 부서 첫 행에만, `kind:'leave'` 거르기면 휴가 없는 사람 행 없음. `buildMonthPrint('2026-12', …)` 표 5개, 첫 caption `'12월 1주차 (11/30 ~ 12/6)'`.
- [ ] **Step 2: 실패 확인** — `npx tsx --test src/modules/gw/task/components/workPlanPrint.test.ts` → FAIL
- [ ] **Step 3: 구현** 후 통과 확인.
- [ ] **Step 4: 인쇄 시트·CSS** — `WorkPlanPrintSheet({ title, tables })` 를 `document.body` 포털로, 루트 `className="workplan-print"`. 표는 테두리 1px, 칸 글 `white-space: pre-line`, 글 크기 11px(화면 기본과 같게, 축소 없음), `thead { display: table-header-group }`, `tr { break-inside: avoid }`. `index.css`: 화면에서 `.workplan-print { display: none }`. `@media print` 의 `.approval-print` 허용 규칙 세 곳에 `.workplan-print` 를 나란히 더하고, `.workplan-print { display: block; page: workplan }`, `@page workplan { size: A4 landscape; margin: 10mm }`(이름 붙은 페이지 — 결재 인쇄의 `@page` 는 건드리지 않음).
- [ ] **Step 5: 버튼** — 주간·월간 `filters` 끝(? 왼쪽)에 `인쇄` 버튼(lucide `Printer` + 글, 상단 바 버튼 모양). 누르면 `printing` 상태 true → 시트 그리기 → `requestAnimationFrame` 뒤 `window.print()` → `afterprint` 에서 false. 제목: `업무계획 12월 1주차 (12/1 ~ 12/7)` / `업무계획 2026년 12월`, 부서 필터가 있으면 ` · 개발팀` 덧붙임.
- [ ] **Step 6: 시험 PDF** — 개발 서버에서 주간·월간 각각 인쇄 미리보기를 PDF로 저장(또는 헤드리스 Chrome `--print-to-pdf`)해 **사용자에게 보여 주고 확인받는다.** 결재 문서 하나도 인쇄 미리보기로 이전과 같은지 확인.
- [ ] **Step 7: 확인** — `npx tsc --noEmit`, `npx tsx --test src/modules/gw/task`.
- [ ] **Step 8: 커밋**(사용자 확인 뒤) — `feat(업무계획): 주간·월간 인쇄(A4 가로, 화면 거르기 반영)`

### Task 8: 마무리 검증

- [ ] **Step 1:** `npx tsc --noEmit` → 오류 없음
- [ ] **Step 2:** 전체 테스트 — 메모리의 테스트 방법대로 `npx tsx --test` 전체 → 모두 통과(실패 수 0)
- [ ] **Step 3:** `npm run build` → 성공
- [ ] **Step 4:** 개발 서버(3050)에서 세 보기를 한 번씩 돌며 Review Focus 1~5 확인, 다크 모드 한 번.
- [ ] **Step 5:** `git log --oneline origin/main..HEAD` 로 이번 커밋 목록 정리해 사용자 검토 요청(push 하지 않음).
