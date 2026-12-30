import assert from 'node:assert/strict';
import test from 'node:test';
import { cellMarks, deleteRow, insertCol, insertRow } from '@/lib/sheet/core';
import {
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
  assert.equal(s.rows[0][s.cols[0]], '이번 주 업무 요약 (12/28~1/1)');
  assert.equal(s.rows[0][s.cols[1]], '다음 주 예정 업무 (1/4~1/8)');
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
