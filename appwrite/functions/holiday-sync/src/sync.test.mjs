import assert from 'node:assert/strict';
import test from 'node:test';
import { runSync } from './sync.js';

const NOW = new Date('2026-12-01T03:00:00Z');
const page = (items) =>
  JSON.stringify({ response: { header: { resultCode: '00', resultMsg: 'NORMAL SERVICE.' }, body: { items, numOfRows: 100, pageNo: 1, totalCount: 0 } } });
const one = (locdate, dateName) => ({ item: { dateKind: '01', dateName, isHoliday: 'Y', locdate, seq: 1 } });

/** 호출 기록을 남기는 가짜 DB·네트워크 */
function fakes({ months = {}, failMonth = null, existing = [] } = {}) {
  const calls = { upsert: [], remove: [], writeYear: [] };
  return {
    calls,
    deps: {
      now: NOW,
      fetchText: async (year, month) => {
        if (failMonth && failMonth.year === year && failMonth.month === month) throw new Error('network down');
        return page(months[`${year}-${month}`] ?? '');
      },
      listIds: async (year) => existing.filter((id) => id.startsWith(year)),
      upsert: async (doc) => calls.upsert.push(doc),
      remove: async (id) => calls.remove.push(id),
      writeYear: async (y) => calls.writeYear.push(y),
    },
  };
}

test('성공한 연도: 받은 공휴일을 쓰고, 응답에 없는 그 연도 문서를 지우고, 연도 상태를 남긴다', async () => {
  const { calls, deps } = fakes({ months: { '2026-1': one(20260101, '1월1일') }, existing: ['20260101', '20260928'] });
  const r = await runSync({ ...deps, years: ['2026'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.years, [{ year: '2026', count: 1, ok: true }]);
  assert.deepEqual(calls.upsert, [{ id: '20260101', date: '2026-01-01', name: '1월1일' }]);
  assert.deepEqual(calls.remove, ['20260928']);
  assert.deepEqual(calls.writeYear, [{ year: '2026', count: 1, syncedAt: NOW.toISOString() }]);
});

test('한 달이라도 실패한 연도는 아무것도 쓰거나 지우지 않는다 — 다른 연도는 정상', async () => {
  const { calls, deps } = fakes({
    months: { '2026-1': one(20260101, '1월1일'), '2027-1': one(20270101, '1월1일') },
    failMonth: { year: '2027', month: 5 },
    existing: ['20270101'],
  });
  const r = await runSync({ ...deps, years: ['2026', '2027'] });
  assert.equal(r.ok, false);
  assert.equal(r.years[1].year, '2027');
  assert.equal(r.years[1].ok, false);
  assert.ok(calls.upsert.every((d) => d.id.startsWith('2026')));
  assert.deepEqual(calls.remove, []);
  assert.deepEqual(calls.writeYear.map((y) => y.year), ['2026']);
});

test('12개월이 모두 0건이면 미공개(count 0)로 기록하고 기존 문서는 지우지 않는다', async () => {
  const { calls, deps } = fakes({ existing: ['20280101'] });
  const r = await runSync({ ...deps, years: ['2028'] });
  assert.deepEqual(r.years, [{ year: '2028', count: 0, ok: true }]);
  assert.deepEqual(calls.remove, []);
  assert.deepEqual(calls.writeYear, [{ year: '2028', count: 0, syncedAt: NOW.toISOString() }]);
});

test('응답이 JSON이 아니면(인증키 오류) 그 연도는 실패', async () => {
  const { calls, deps } = fakes();
  const r = await runSync({ ...deps, years: ['2026'], fetchText: async () => '<OpenAPI_ServiceResponse><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></OpenAPI_ServiceResponse>' });
  assert.equal(r.years[0].ok, false);
  assert.match(r.years[0].error, /SERVICE_KEY_IS_NOT_REGISTERED_ERROR/);
  assert.deepEqual(calls.writeYear, []);
});
