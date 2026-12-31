import assert from 'node:assert/strict';
import test from 'node:test';
import { cellMarks, deleteRow, insertCol, insertRow } from '@/lib/sheet/core';
import {
  reportTeamOfRow,
  weeksOfMonth,
  TEAM_COL_WIDTH,
  carryTexts,
  isBlankTeam,
  leaderIds,
  reportDayOf,
  reportDepts,
  shiftWeek,
  stackReport,
  teamSheet,
  teamTexts,
  submitterDepts,
  teamSettingChanges,
  topHeadId,
  weekRangeText,
  weekStartOf,
  weeklySheetId,
} from './engine';

const DEPTS = [
  { id: 'D100', name: '대표이사', parentId: null, order: 1, headUserId: 'U001' },
  { id: 'D200', name: 'AX본부', parentId: 'D100', order: 5, headUserId: 'U003' },
  { id: 'D210', name: '1팀', parentId: 'D200', order: 1, headUserId: 'U006' },
  { id: 'D220', name: '2팀', parentId: 'D200', order: 2, headUserId: 'U008' },
  { id: 'D270', name: '위원회', parentId: 'D100', order: 2, headUserId: null },
  { id: 'D250', name: '연구소', parentId: 'D270', order: 1, headUserId: 'U036' },
  { id: 'D260', name: '경영기획실', parentId: 'D270', order: 2, headUserId: 'U003' },
];

test('주의 월요일 — 일요일은 그 앞 월요일', () => {
  assert.equal(weekStartOf('2026-12-29'), '2026-12-28');
  assert.equal(weekStartOf('2026-12-28'), '2026-12-28');
  assert.equal(weekStartOf('2027-01-03'), '2026-12-28');
  assert.equal(shiftWeek('2026-12-28', 1), '2027-01-04');
  assert.equal(weekRangeText('2026-12-28'), '12/28~1/1');
});

test('결재 올리는 날 — 금요일, 쉬는 날이면 그 앞 일하는 날', () => {
  assert.equal(reportDayOf('2026-12-21', () => false), '2026-12-25');
  assert.equal(reportDayOf('2026-12-28', (d) => d === '2027-01-01'), '2026-12-31');
  assert.equal(reportDayOf('2026-12-28', (d) => d >= '2026-12-31'), '2026-12-30');
  assert.equal(reportDayOf('2026-12-28', () => true), null);
});

test('표를 쓰는 조직 — 아래에 부서가 없는 부서를 조직도 순서대로', () => {
  assert.deepEqual(reportDepts(DEPTS).map((d) => d.name), ['연구소', '경영기획실', '1팀', '2팀']);
});

test('표를 쓰는 조직 — 조직도가 임시로 만든 부서는 뺀다, 부서가 하나뿐이면 그 부서', () => {
  assert.deepEqual(reportDepts([...DEPTS, { id: 'dept:미지정', name: '미지정', parentId: null, order: 1000 }]).length, 4);
  assert.deepEqual(reportDepts([{ id: 'A', name: '본사', parentId: null }]).map((d) => d.id), ['A']);
});

test('팀장급 이상 — 부서장과, 아래에 부서를 둔 조직에 직접 속한 사람', () => {
  const users = [
    { id: 'U001', dept: '대표이사' },
    { id: 'U003', dept: 'AX본부' },
    { id: 'U006', dept: '1팀' },
    { id: 'U020', dept: '1팀' },
    { id: 'U017', dept: '경영기획실' },
    { id: 'U050', dept: '위원회' },
  ];
  assert.deepEqual([...leaderIds(DEPTS, users)].sort(), ['U001', 'U003', 'U006', 'U008', 'U036', 'U050']);
});

test('참조자 — 맨 위 부서의 부서장, 본인이면 없음', () => {
  assert.equal(topHeadId(DEPTS, 'U003'), 'U001');
  assert.equal(topHeadId(DEPTS, 'U001'), null);
  assert.equal(topHeadId([{ id: 'A', name: '본사', parentId: null }], 'U1'), null);
});

test('팀 표 — 머리 줄에 두 주의 기간, 그 아래 큰 칸 하나씩, 두 열 폭이 고정', () => {
  const s = teamSheet('2026-12-28', { left: '가\n나', right: '다' });
  assert.equal(s.rows.length, 2);
  assert.equal(s.rows[0][s.cols[0]], '금주 업무 내역 (12/28~1/1)');
  assert.equal(s.rows[0][s.cols[1]], '차주 업무 계획 (1/4~1/8)');
  // 예전 머리 글로 저장된 표도 머리 줄을 빼고 글만 읽는다
  const old = teamSheet('2026-12-28', { left: '가', right: '나' });
  old.rows[0][old.cols[0]] = '이번 주 업무 요약 (12/28~1/1)';
  old.rows[0][old.cols[1]] = '다음 주 예정 업무 (1/4~1/8)';
  assert.deepEqual(teamTexts(old), { left: '가', right: '나' });
  assert.equal(s.rows[1][s.cols[0]], '가\n나');
  assert.deepEqual(Object.values(s.colWidths), [TEAM_COL_WIDTH, TEAM_COL_WIDTH]);
  assert.deepEqual(teamTexts(s), { left: '가\n나', right: '다' });
  assert.equal(isBlankTeam(teamTexts(teamSheet('2026-12-28'))), true);
  assert.equal(isBlankTeam({ left: ' \n', right: '' }), true);
});

test('저장된 표에서 글 꺼내기 — 내용 줄이 여럿이면 줄바꿈으로 잇고, 머리 줄이 없거나 밀려도, 열이 더 있어도 놓치지 않는다', () => {
  const base = teamSheet('2026-12-28', { left: '한 일', right: '할 일' });
  let many = insertRow(base, 2);
  many.rows[2][many.cols[0]] = '둘째 줄';
  many = insertRow(many, 3);
  assert.deepEqual(teamTexts(many), { left: '한 일\n둘째 줄', right: '할 일' });
  assert.deepEqual(teamTexts(insertRow(base, 0)), { left: '\n한 일', right: '\n할 일' });
  assert.deepEqual(teamTexts(deleteRow(base, 0)), { left: '한 일', right: '할 일' });
  const wide = insertCol(base, 2);
  wide.rows[1][wide.cols[2]] = '셋째 열';
  assert.deepEqual(teamTexts(wide), { left: '한 일', right: '할 일\n셋째 열' });
});

test('결재용 표 — 팀마다 짙은 이름 줄, 팀 사이에 빈 줄, 값·서식·줄 높이·글 꾸밈을 줄 번호만 옮겨 담는다', () => {
  const a = teamSheet('2026-12-28', { left: 'A 이번 주', right: '', leftMarks: [{ s: 0, e: 1, b: true }] });
  const b = teamSheet('2026-12-28', { left: '', right: 'B 다음 주', rightMarks: [{ s: 2, e: 4, x: true }] });
  const out = stackReport([
    { title: '1팀 (팀장 가)', sheet: a },
    { title: '2팀', sheet: b },
  ]);
  const [l, r] = out.cols;
  // 이름·머리·내용 3줄씩 + 사이 빈 줄
  assert.equal(out.rows.length, 7);
  assert.equal(out.rows[0][l], '1팀 (팀장 가)');
  assert.equal(out.rows[2][l], 'A 이번 주');
  assert.equal(out.rowHeights['2'], a.rowHeights['1']);
  // 사이 빈 줄 — 글도 테두리도 없다
  assert.deepEqual(Object.values(out.rows[3]), ['', '']);
  assert.equal(out.styles[`3:${l}`], undefined);
  assert.equal(out.rows[4][l], '2팀');
  assert.equal(out.rows[6][r], 'B 다음 주');
  assert.deepEqual(out.merges, [
    { startRow: 0, startCol: 0, rowSpan: 1, colSpan: 2 },
    { startRow: 4, startCol: 0, rowSpan: 1, colSpan: 2 },
  ]);
  assert.equal(out.styles[`1:${l}`]?.bold, true);
  // 문서에서는 내용 글씨만 1pt 작게(머리 줄은 그대로)
  assert.equal(out.styles[`1:${l}`]?.fontSize, undefined);
  assert.equal(out.styles[`2:${l}`]?.fontSize, 8);
  assert.equal(a.styles[`1:${a.cols[0]}`]?.fontSize, undefined);
  assert.deepEqual(cellMarks(out, 2, l), [{ s: 0, e: 1, b: true }]);
  assert.deepEqual(cellMarks(out, 6, r), [{ s: 2, e: 4, x: true }]);
  assert.deepEqual(Object.values(out.colWidths), [TEAM_COL_WIDTH, TEAM_COL_WIDTH]);
});

test('글 꾸밈 — 표에 담았다 꺼내도 그대로, 지난주 예정 업무는 꾸밈과 함께 이번 주 왼쪽으로', () => {
  const texts = { left: '한 일', right: '할 일 둘', rightMarks: [{ s: 0, e: 3, i: true as const }] };
  assert.deepEqual(teamTexts(teamSheet('2026-12-21', texts)), texts);
  assert.deepEqual(carryTexts(texts), { left: '할 일 둘', right: '', leftMarks: [{ s: 0, e: 3, i: true }] });
  assert.deepEqual(carryTexts({ left: '가', right: '나' }), { left: '나', right: '' });
});

test('문서 번호 — 주와 부서로', () => {
  assert.equal(weeklySheetId('2026-12-28', 'D210'), 'WM-20261228-D210');
});

test('참조자 — 맨 위 부서가 여럿이면 정할 수 없어 넣지 않는다', () => {
  const flat = [
    { id: 'A', name: '1팀', parentId: null, order: 1, headUserId: 'U1' },
    { id: 'B', name: '2팀', parentId: null, order: 2, headUserId: 'U2' },
  ];
  assert.equal(topHeadId(flat, 'U9'), null);
});


test('팀 이름 — 끝의 팀은 떼고, 이름에 든 낱말로 그림 글자를 고른다', async () => {
  const { teamLabel, teamIcon } = await import('./engine');
  assert.equal(teamLabel('PMO팀'), 'PMO');
  assert.equal(teamLabel('경영기획실'), '경영기획실');
  assert.equal(teamLabel('팀'), '팀');
  assert.equal(teamIcon('기업부설연구소'), '🔬');
  // 회의에서 부르는 이름이 먼저, 맞는 것이 없으면 조직도 이름
  assert.equal(teamIcon('도입기업', 'AX솔루션기획팀'), '💼');
  assert.equal(teamIcon('가나다', 'PMO팀'), '📊');
  assert.equal(teamIcon('가나다'), '📁');
});

test('팀 순서 — 정한 순서대로, 정하지 않은 팀은 원래 순서로 뒤에', async () => {
  const { orderTeams } = await import('./engine');
  const blocks = ['A', 'B', 'C', 'D'].map((deptId) => ({ deptId }));
  const out = orderTeams(blocks, [{ deptId: 'C', order: 0 }, { deptId: 'A', order: 1 }, { deptId: 'D', order: null }]);
  assert.deepEqual(out.map((b) => b.deptId), ['C', 'A', 'B', 'D']);
});

test('결재에 올리는 사람 — 팀들 위 조직(본부)의 부서장, 없으면 팀의 부서장 누구나', () => {
  const d = (id: string, parentId: string | null, headUserId: string | null = null) => ({ id, name: id, parentId, headUserId });
  const heads = (depts: ReturnType<typeof d>[]) => submitterDepts(depts).map((x) => x.headUserId);
  // 대표이사 → 본부(부서장 있음)·위원회(부서장 없음) → 팀들: 본부장만
  assert.deepEqual(heads([d('TOP', null, 'CEO'), d('HQ', 'TOP', 'HEAD'), d('CM', 'TOP'), d('T1', 'HQ', 'L1'), d('T2', 'HQ', 'L2'), d('LAB', 'CM', 'L3')]), ['HEAD']);
  // 본부장 자리가 비면 팀장 누구나 — 참조로 받는 대표이사가 스스로 올리지는 않는다
  assert.deepEqual(heads([d('TOP', null, 'CEO'), d('HQ', 'TOP'), d('T1', 'HQ', 'L1'), d('T2', 'HQ', 'L2')]), ['L1', 'L2']);
  // 본부 여럿 — 본부장마다
  assert.deepEqual(heads([d('TOP', null, 'CEO'), d('H1', 'TOP', 'A'), d('H2', 'TOP', 'B'), d('T1', 'H1', 'L1'), d('T2', 'H2', 'L2')]), ['A', 'B']);
  // 맨 위 조직이 여럿(본부만 나란히) — 각 본부장
  assert.deepEqual(heads([d('H1', null, 'A'), d('H2', null, 'B'), d('T1', 'H1', 'L1'), d('T2', 'H2', 'L2')]), ['A', 'B']);
  // 팀들이 맨 위 조직 바로 아래 — 팀의 부서장
  assert.deepEqual(heads([d('TOP', null, 'CEO'), d('T1', 'TOP', 'L1'), d('T2', 'TOP', 'L2')]), ['L1', 'L2']);
  // 위 조직이 없는 회사 — 팀의 부서장
  assert.deepEqual(heads([d('T1', null, 'L1'), d('T2', null, 'L2')]), ['L1', 'L2']);
  // 부서가 하나뿐인 회사 — 그 부서장(참조 없이 스스로 올린다)
  assert.deepEqual(heads([d('T1', null, 'L1')]), ['L1']);
  // 조직도가 임시로 만든 부서(dept:)는 보지 않는다
  assert.deepEqual(heads([d('TOP', null, 'CEO'), d('T1', 'TOP', 'L1'), d('dept:임시', 'TOP', 'X')]), ['L1']);
});

test('팀 설정 — 바뀐 줄만 저장한다, 순서를 옮기면 모든 팀에 새 순서', () => {
  const base = [
    { deptId: 'A', label: '', reporterId: '', icon: '', order: null, updatedAt: '' },
    { deptId: 'B', label: '비', reporterId: '', icon: '', order: null, updatedAt: 't1' },
    { deptId: 'C', label: '', reporterId: '', icon: '', order: null, updatedAt: '' },
  ];
  const val = (b: (typeof base)[number]) => ({ deptId: b.deptId, label: b.label, reporterId: b.reporterId, icon: b.icon });
  // 아무것도 안 고쳤으면 저장할 것이 없다
  assert.deepEqual(teamSettingChanges(base, base.map(val)), []);
  // 한 줄만 고치면 그 줄만 — 순서는 저장된 그대로(null)
  assert.deepEqual(teamSettingChanges(base, [val(base[0]), { ...val(base[1]), icon: ' 🚀 ' }, val(base[2])]), [
    { deptId: 'B', label: '비', reporterId: '', icon: '🚀', order: null, baseUpdatedAt: 't1' },
  ]);
  // 순서를 옮기면 모든 팀에 새 순서
  assert.deepEqual(
    teamSettingChanges(base, [val(base[2]), val(base[0]), val(base[1])]).map((r) => [r.deptId, r.order]),
    [['C', 0], ['A', 1], ['B', 2]],
  );
  // 이미 순서가 있는 팀은 자리가 그대로면 건너뛴다
  const ordered = base.map((b, i) => ({ ...b, order: i }));
  assert.deepEqual(teamSettingChanges(ordered, [val(base[0]), val(base[2]), val(base[1])]).map((r) => r.deptId), ['C', 'B']);
});

test('그 달의 주들 — 월~금 가운데 하루라도 그 달에 든 주', () => {
  // 2026년 12월 1일은 화요일 — 11/30 주부터, 12/28 주(1/1 금)까지
  assert.deepEqual(weeksOfMonth(2026, 12), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  // 2026년 8월 1일은 토요일 — 주말만 걸친 7/27 주는 빼고 8/3 주부터. 8/31(월) 주 포함
  assert.deepEqual(weeksOfMonth(2026, 8), ['2026-08-03', '2026-08-10', '2026-08-17', '2026-08-24', '2026-08-31']);
  // 2027년 1월 1일은 금요일 — 12/28 주부터
  assert.equal(weeksOfMonth(2027, 1)[0], '2026-12-28');
});

test('이어 붙인 표의 줄 → 팀 — 내용 줄만 팀 번호를 낸다', () => {
  const stacked = stackReport([
    { title: 'A', sheet: teamSheet('2026-12-28', { left: 'a1', right: 'a2' }) },
    { title: 'B', sheet: teamSheet('2026-12-28', { left: 'b1', right: 'b2' }) },
    { title: 'C', sheet: teamSheet('2026-12-28', { left: 'c1', right: 'c2' }) },
  ]);
  const found = stacked.rows.map((row, r) => [reportTeamOfRow(r), row[stacked.cols[0]]] as const).filter(([k]) => k >= 0);
  assert.deepEqual(found, [[0, 'a1'], [1, 'b1'], [2, 'c1']]);
});
