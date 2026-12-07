import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILD_STATUS_LABEL,
  buildScheduleSchema,
  datesReversed,
  defaultDisplayFrom,
  isOverdue,
  nameOf,
  newBuildScheduleId,
  sortSchedules,
  validateBuildSchedule,
  visibleSchedules,
  type BuildSchedule,
} from './schema';

const ok: BuildSchedule = buildScheduleSchema.parse({
  id: 'BLD-1',
  bizCategoryId: 'C1',
  clientCompanyId: 'A',
  vendorCompanyId: 'V',
  content: 'NEXPOMer 및 전처리',
  startDate: '2026-12-08',
  endDate: '2026-12-11',
  status: 'plan',
});
const row = (p: Partial<BuildSchedule>): BuildSchedule => ({ ...ok, ...p });

test('검사 — 필수 칸과 날짜 순서', () => {
  assert.deepEqual(validateBuildSchedule(ok), []);
  assert.ok(validateBuildSchedule(row({ bizCategoryId: '' })).includes('사업구분을 고르세요.'));
  assert.ok(validateBuildSchedule(row({ clientCompanyId: '' })).includes('도입기업을 고르세요.'));
  assert.ok(validateBuildSchedule(row({ vendorCompanyId: '' })).includes('발주처를 고르세요.'));
  assert.ok(validateBuildSchedule(row({ content: '  ' })).includes('구축 내용을 입력하세요.'));
  assert.ok(validateBuildSchedule(row({ startDate: '' })).includes('시작일을 입력하세요.'));
  assert.ok(validateBuildSchedule(row({ endDate: '' })).includes('종료일을 입력하세요.'));
  assert.ok(validateBuildSchedule(row({ startDate: '2026-12-10', endDate: '2026-12-09' })).includes('종료일이 시작일보다 앞섭니다.'));
});

test('지남 — 종료일 다음 날부터, 완료는 제외', () => {
  assert.equal(isOverdue({ endDate: '2026-12-04', status: 'doing' }, '2026-12-04'), false);
  assert.equal(isOverdue({ endDate: '2026-12-03', status: 'doing' }, '2026-12-04'), true);
  assert.equal(isOverdue({ endDate: '2026-12-03', status: 'done' }, '2026-12-04'), false);
  assert.equal(isOverdue({ endDate: '', status: 'plan' }, '2026-12-04'), false);
});

test('표시 시작일 — 종료일이 그 날 이후만, 비면 전체', () => {
  const rows = [row({ id: 'a', endDate: '2026-10-14' }), row({ id: 'b', endDate: '2026-10-15' }), row({ id: 'c', endDate: '2026-12-01' })];
  assert.deepEqual(visibleSchedules(rows, '2026-10-15').map((r) => r.endDate), ['2026-10-15', '2026-12-01']);
  assert.equal(visibleSchedules(rows, '').length, 3);
});

test('표시 시작일 — 종료일을 아직 안 적은 새 줄은 늘 보인다', () => {
  const rows = [row({ id: 'new', endDate: '' }), row({ id: 'old', endDate: '2026-10-01' })];
  assert.deepEqual(visibleSchedules(rows, '2026-11-01').map((r) => r.id), ['new']);
});

test('날짜 거꾸로 — 둘 다 적었고 종료일이 앞설 때만', () => {
  assert.equal(datesReversed({ startDate: '2026-12-10', endDate: '2026-12-09' }), true);
  assert.equal(datesReversed({ startDate: '2026-12-10', endDate: '2026-12-10' }), false);
  assert.equal(datesReversed({ startDate: '2026-12-10', endDate: '' }), false);
  assert.equal(datesReversed({ startDate: '', endDate: '2026-12-09' }), false);
});

test('정렬 — 사업구분 순서 → 도입기업 이름 → 시작일, 모르는 사업구분은 뒤', () => {
  const catOrder = new Map([['GOV', 10], ['COOP', 20]]);
  const names = new Map([['SG', '삼광기계'], ['SK', '신광테크']]);
  const rows = [
    row({ id: '1', bizCategoryId: 'X', clientCompanyId: 'SG', startDate: '2026-11-01' }),
    row({ id: '2', bizCategoryId: 'COOP', clientCompanyId: 'SK', startDate: '2026-12-01' }),
    row({ id: '3', bizCategoryId: 'COOP', clientCompanyId: 'SK', startDate: '2026-11-02' }),
    row({ id: '4', bizCategoryId: 'GOV', clientCompanyId: 'SK', startDate: '2026-12-08' }),
    row({ id: '5', bizCategoryId: 'GOV', clientCompanyId: 'SG', startDate: '2026-12-18' }),
  ];
  const sorted = sortSchedules(rows, catOrder, (id) => names.get(id) ?? '');
  assert.deepEqual(sorted.map((r) => r.id), ['5', '4', '3', '2', '1']);
});

test('기본 표시 시작일 — 한 달 전, 말일 보정', () => {
  assert.equal(defaultDisplayFrom('2026-12-04'), '2026-11-04');
  assert.equal(defaultDisplayFrom('2026-03-31'), '2026-02-28');
  assert.equal(defaultDisplayFrom('2026-01-15'), '2025-12-15');
});

test('이름 — 없으면 -', () => {
  assert.equal(nameOf(new Map([['a', '가']]), 'a'), '가');
  assert.equal(nameOf(new Map([['a', '가']]), 'b'), '-');
});

test('스키마 — null 칸은 빈 글자, 상태 기본 plan, 새 ID 접두', () => {
  const p = buildScheduleSchema.safeParse({ id: 'X', bizCategoryId: null, note: null });
  assert.ok(p.success);
  assert.equal(p.data!.note, '');
  assert.equal(p.data!.bizCategoryId, '');
  assert.equal(p.data!.status, 'plan');
  assert.match(newBuildScheduleId(), /^BLD-/);
  assert.equal(BUILD_STATUS_LABEL.doing, '진행 중');
});
