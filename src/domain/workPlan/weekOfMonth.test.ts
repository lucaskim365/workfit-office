import assert from 'node:assert/strict';
import test from 'node:test';
import { weekOfMonth, weekOfMonthLabel } from './weekOfMonth';

test('weekOfMonth — 수요일이 든 달의 주차 (2026-10-01 목요일 → 그 주는 9월)', () => {
  // 9/28(월)~10/4(일): 수요일 9/30 이 9월이라 9월 5주차
  assert.deepEqual(weekOfMonth('2026-10-01'), { year: 2026, month: 9, week: 5 });
  assert.deepEqual(weekOfMonth('2026-09-28'), { year: 2026, month: 9, week: 5 });
  assert.deepEqual(weekOfMonth('2026-10-04'), { year: 2026, month: 9, week: 5 });
  assert.deepEqual(weekOfMonth('2026-10-05'), { year: 2026, month: 10, week: 1 });
  assert.deepEqual(weekOfMonth('2026-10-20'), { year: 2026, month: 10, week: 3 });
  assert.deepEqual(weekOfMonth('2026-10-31'), { year: 2026, month: 10, week: 4 });
});

test('weekOfMonth — 달이 바뀌는 주, 6주차·건너뜀 없음', () => {
  // 2026-12-01 화요일: 11/30~12/6 은 수요일 12/2 라 12월 1주차(예전엔 11월 6주차 → 다음 주 12월 2주차로 건너뜀)
  assert.equal(weekOfMonthLabel('2026-11-30'), '12월 1주차');
  assert.equal(weekOfMonthLabel('2026-12-07'), '12월 2주차');
  assert.equal(weekOfMonthLabel('2026-11-23'), '11월 4주차');
  // 2027-01-01 금요일: 12/28~1/3 은 수요일 12/30 이라 12월 5주차, 1/4 부터 1월 1주차
  assert.deepEqual(weekOfMonth('2027-01-01'), { year: 2026, month: 12, week: 5 });
  assert.equal(weekOfMonthLabel('2027-01-04'), '1월 1주차');
});

test('weekOfMonth — 1일이 월요일·수요일·일요일인 달', () => {
  assert.deepEqual(weekOfMonth('2026-06-01'), { year: 2026, month: 6, week: 1 }); // 월요일
  assert.deepEqual(weekOfMonth('2026-06-08'), { year: 2026, month: 6, week: 2 });
  assert.deepEqual(weekOfMonth('2026-04-01'), { year: 2026, month: 4, week: 1 }); // 수요일 — 그 주는 4월 1주차
  assert.deepEqual(weekOfMonth('2026-11-01'), { year: 2026, month: 10, week: 4 }); // 일요일 — 그 주 수요일은 10/28
  assert.deepEqual(weekOfMonth('2026-11-02'), { year: 2026, month: 11, week: 1 });
});

test('weekOfMonth — 한 해 모든 월요일이 1주차부터 빠짐없이 이어진다', () => {
  let prev: { month: number; week: number } | null = null;
  for (let t = Date.UTC(2026, 0, 5); t < Date.UTC(2028, 0, 1); t += 7 * 86_400_000) {
    const w = weekOfMonth(new Date(t).toISOString().slice(0, 10))!;
    assert.ok(w.week >= 1 && w.week <= 5, `${w.month}월 ${w.week}주차`);
    if (prev) assert.ok(w.month === prev.month ? w.week === prev.week + 1 : w.week === 1);
    prev = w;
  }
});

test('weekOfMonth — 잘못된 날짜는 null', () => {
  assert.equal(weekOfMonth(''), null);
  assert.equal(weekOfMonth('2026-13-01'), null);
});
