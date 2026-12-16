import assert from 'node:assert/strict';
import test from 'node:test';
import { holidayDateSet, yearsBetween } from './holidayDates';

test('holidayDateSet: 공휴일 목록(천문연 동기화)의 날짜 중 대상 연도 것만 모은다', () => {
  const set = holidayDateSet([{ date: '2026-12-25' }, { date: '2027-02-09' }, { date: '2028-01-01' }], ['2026', '2027']);
  assert.equal(set.has('2026-12-25'), true);
  assert.equal(set.has('2027-02-09'), true); // 대체공휴일도 목록에 있으면 그대로
  assert.equal(set.has('2028-01-01'), false); // 대상 연도 밖
});

test('holidayDateSet: 코드에 적어 둔 공휴일로 채우지 않는다 — 목록에 없는 날은 휴일이 아니다', () => {
  const set = holidayDateSet([{ date: '2027-01-01' }], ['2027']);
  assert.equal(set.has('2027-02-08'), false);
  assert.equal(set.size, 1);
});

test('yearsBetween: 걸친 해', () => {
  assert.deepEqual(yearsBetween('2026-11-20', '2027-02-28'), ['2026', '2027']);
  assert.deepEqual(yearsBetween('2026-01-01', '2026-12-31'), ['2026']);
});
