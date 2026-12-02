import assert from 'node:assert/strict';
import test from 'node:test';
import type { Holiday } from '@/domain/holiday/schema';
import type { PublicHoliday, PublicHolidayYear } from '@/domain/holiday/publicHoliday';
import { createHolidayRepo } from './holiday.repo';

const legacy = (id: string, date: string, name: string, isRecurring: boolean): Holiday =>
  ({ id, date, name, type: 'legal', isPaid: true, isRecurring });
const year = (y: string, count: number): PublicHolidayYear => ({ year: y, count, syncedAt: '2026-12-01T03:00:00.000Z' });

test('전환 전: 반복 공휴일이 두 벌이어도 그 해에는 한 건', async () => {
  const repo = createHolidayRepo({
    loadLegacy: async () => [legacy('md_0101', '2026-01-01', '신정', true), legacy('hol-20270101', '2027-01-01', '신정 (새해 첫날)', true)],
    loadPublic: async () => [],
    loadYears: async () => [],
  });
  const r = await repo.list('2027');
  assert.deepEqual(r.map((h) => h.date), ['2027-01-01']);
});

test('전환 전: 새 표가 아직 없어(404) 읽기가 실패해도 예전 표로 보여 준다', async () => {
  const repo = createHolidayRepo({
    loadLegacy: async () => [legacy('md_0301', '2026-03-01', '삼일절', true)],
    loadPublic: async () => { throw Object.assign(new Error('not found'), { code: 404 }); },
    loadYears: async () => { throw Object.assign(new Error('not found'), { code: 404 }); },
  });
  assert.deepEqual((await repo.list('2026')).map((h) => h.date), ['2026-03-01']);
  assert.deepEqual(await repo.yearStatuses(), []);
});

test('전환 후: 새 표만 읽고, 연도를 주면 그 연도만, 안 주면 전부(날짜순)', async () => {
  let legacyCalls = 0;
  const pub: PublicHoliday[] = [
    { date: '2027-01-01', name: '1월1일' },
    { date: '2026-12-25', name: '기독탄신일' },
    { date: '2026-01-01', name: '1월1일' },
  ];
  const repo = createHolidayRepo({
    loadLegacy: async () => { legacyCalls++; return [legacy('md_0101', '2026-01-01', '신정', true)]; },
    loadPublic: async () => pub,
    loadYears: async () => [year('2026', 2)],
  });
  assert.deepEqual((await repo.list('2026')).map((h) => h.date), ['2026-01-01', '2026-12-25']);
  assert.deepEqual((await repo.list()).map((h) => h.date), ['2026-01-01', '2026-12-25', '2027-01-01']);
  assert.equal((await repo.list('2026'))[0].id, '20260101');
  assert.equal(legacyCalls, 0);
});
