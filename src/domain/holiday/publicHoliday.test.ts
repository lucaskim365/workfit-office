import assert from 'node:assert/strict';
import test from 'node:test';
import type { Holiday } from './schema';
import { isCutOver, isYearPublished, mergeLegacyHolidays, toHoliday, unpublishedNotice, type PublicHolidayYear } from './publicHoliday';

const legacy = (id: string, date: string, name: string, isRecurring: boolean): Holiday =>
  ({ id, date, name, type: 'legal', isPaid: true, isRecurring });

// 운영 DB에서 실제로 겹친 모양 — CAPS 반복(md_0101, 날짜 없음 → 2026으로 채워짐)과 11/29 2027 불러오기(hol-20270101, 반복)
const prodLike = [
  legacy('md_0101', '2026-01-01', '신정', true),
  legacy('hol-20270101', '2027-01-01', '신정 (새해 첫날)', true),
  legacy('hol-20270207', '2027-02-07', '설날', false),
];

test('예전 표: 반복 공휴일이 두 벌이어도 그 해에는 날짜당 한 건만 남는다', () => {
  const r = mergeLegacyHolidays(prodLike, ['2027']);
  assert.deepEqual(r.map((h) => h.date), ['2027-01-01', '2027-02-07']);
});

test('예전 표: 여러 해를 펼치면 해마다 한 건씩, 비반복은 그 해에만', () => {
  const r = mergeLegacyHolidays(prodLike, ['2026', '2027']);
  assert.deepEqual(r.map((h) => h.date), ['2026-01-01', '2027-01-01', '2027-02-07']);
});

test('천문연 공휴일 → 화면용 공휴일: ID는 날짜 숫자, 대체공휴일 구분', () => {
  const h = toHoliday({ date: '2027-02-09', name: '설날 대체공휴일' });
  assert.equal(h.id, '20270209');
  assert.equal(h.type, 'substitute');
  assert.equal(h.isPaid, true);
  assert.equal(h.isRecurring, false);
  assert.equal(toHoliday({ date: '2027-02-07', name: '설날' }).type, 'legal');
});

const y = (year: string, count: number): PublicHolidayYear => ({ year, count, syncedAt: '2026-12-01T03:00:00.000Z' });

test('동기화된 연도가 하나라도 있으면 새 표로 전환', () => {
  assert.equal(isCutOver([]), false);
  assert.equal(isCutOver([y('2026', 20)]), true);
});

test('연도 공개 여부: 행이 없거나 0건이면 미공개', () => {
  const ys = [y('2026', 20), y('2027', 0)];
  assert.equal(isYearPublished(ys, '2026'), true);
  assert.equal(isYearPublished(ys, '2027'), false);
  assert.equal(isYearPublished(ys, '2028'), false);
});

test('미공개 연도 안내 문구', () => {
  assert.equal(unpublishedNotice('2028'), '2028년 공휴일은 아직 공개되지 않았어요. 공개되면 자동으로 반영돼요.');
});
