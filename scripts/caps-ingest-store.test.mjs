import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/**
 * caps-ingest 적재(storePayload) — 저장된 것과 비교해 새 줄·바뀐 줄만 쓰는지, 그러고도 저장 결과가 같은지.
 * 가짜 DB 는 문서를 메모리에 두고 쓰기 요청을 기록한다. 일시 칸은 실제 서버처럼 UTC 표기로 바꿔 돌려준다.
 */
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const strip = (source) => source.replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');

function fixture({ busyOn = null } = {}) {
  const Query = {
    limit: (n) => JSON.stringify({ method: 'limit', values: [n] }),
    cursorAfter: (id) => JSON.stringify({ method: 'cursorAfter', values: [id] }),
    greaterThanEqual: (attribute, value) => JSON.stringify({ method: 'greaterThanEqual', attribute, values: [value] }),
    lessThanEqual: (attribute, value) => JSON.stringify({ method: 'lessThanEqual', attribute, values: [value] }),
    equal: (attribute, value) => JSON.stringify({ method: 'equal', attribute, values: [value].flat() }),
  };
  const anything = new Proxy(function () {}, { get: () => anything, apply: () => anything });
  const context = vm.createContext({ z: anything, Query, console, setTimeout, clearTimeout, resolveUserId: () => null, Client: class {}, Databases: class {} });
  const main = read('appwrite/functions/caps-ingest/src/main.js').replace(/^import [\s\S]*?;\r?\n/gm, '').replace('export default async', 'const entry = async');
  vm.runInContext(`${strip(read('appwrite/functions/caps-ingest/src/scope.js'))}\n${strip(read('appwrite/functions/caps-ingest/src/authz.js'))}\n${strip(read('appwrite/functions/caps-ingest/src/reads.js'))}\n${main}\nglobalThis.storePayload = storePayload;`, context);

  const store = new Map(); // `${collection}/${id}` → 문서
  const writes = [];
  const DATETIME = new Set(['inAt', 'outAt', 'updatedAt', 'lastRunAt']);
  const asStored = (data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, DATETIME.has(k) && v ? new Date(v).toISOString().replace('Z', '+00:00') : v]));
  const busy = (op) => { if (busyOn === op) throw Object.assign(new Error('read timed out'), { name: 'ReadBusyError' }); };
  const dbs = {
    listDocuments: async (_db, collection, raw) => {
      busy('read');
      const queries = raw.map((q) => JSON.parse(q));
      let rows = [...store.entries()].filter(([key]) => key.startsWith(`${collection}/`)).map(([, doc]) => doc);
      for (const q of queries) {
        if (q.method === 'greaterThanEqual') rows = rows.filter((r) => r[q.attribute] >= q.values[0]);
        if (q.method === 'lessThanEqual') rows = rows.filter((r) => r[q.attribute] <= q.values[0]);
      }
      const after = queries.find((q) => q.method === 'cursorAfter');
      if (after) rows = rows.slice(rows.findIndex((r) => r.$id === after.values[0]) + 1);
      const limit = queries.find((q) => q.method === 'limit');
      return { documents: limit ? rows.slice(0, limit.values[0]) : rows };
    },
    createDocument: async (_db, collection, id, data) => {
      busy('write');
      if (store.has(`${collection}/${id}`)) throw Object.assign(new Error('exists'), { code: 409 });
      writes.push(`create ${collection}/${id}`);
      store.set(`${collection}/${id}`, { $id: id, ...asStored(data) });
    },
    updateDocument: async (_db, collection, id, data) => {
      busy('write');
      if (!store.has(`${collection}/${id}`)) throw Object.assign(new Error('missing'), { code: 404 });
      writes.push(`update ${collection}/${id}`);
      store.set(`${collection}/${id}`, { ...store.get(`${collection}/${id}`), ...asStored(data) });
    },
  };
  const ingest = (payload, at = '2026-12-07T00:00:00.000Z') => context.storePayload(dbs, 'workfit', payload, new Date(at), () => {});
  const taken = () => { const out = writes.splice(0); return out; };
  return { ingest, store, taken };
}

const row = (empId, date, over = {}) => ({
  empId, name: '', date, inAt: `${date}T08:55:00+09:00`, outAt: `${date}T18:05:00+09:00`,
  basicMin: 480, overMin: 0, nightMin: 0, lateMin: 0, totalMin: 480, status: 'normal', raw: { decision: 2, inTime: 535, outTime: 1085 }, ...over,
});
const payload = (over = {}) => ({
  source: 'caps', generatedAt: '2026-12-07T00:00:00Z', windowStart: '2026-12-03',
  attendance: [row(1, '2026-12-03'), row(1, '2026-12-04'), row(2, '2026-12-04')],
  employees: [{ empId: 1, name: '홍길동', active: true, retireDate: null }, { empId: 2, name: '김철수', active: true, retireDate: null }],
  holidays: [{ date: '2026-12-25', monthDay: null, recurring: false, name: '성탄절' }, { date: null, monthDay: '01-01', recurring: true, name: '신정' }],
  ...over,
});

test('처음에는 전부 만든다', async () => {
  const { ingest, taken, store } = fixture();
  assert.deepEqual(JSON.parse(JSON.stringify(await ingest(payload()))), { attendance: 3, employees: 2, holidays: 2 });
  assert.equal(taken().filter((w) => w.startsWith('create')).length, 8); // 근태 3 + 직원 2 + 공휴일 2 + 실행 메타
  assert.equal(store.get('attendance/1_20261203').raw, '{"decision":2,"inTime":535,"outTime":1085}');
  assert.equal(store.get('holidays/md_0101').name, '신정');
});

test('같은 내용을 다시 받으면 실행 메타만 쓴다 — updatedAt 도 그대로', async () => {
  const { ingest, taken, store } = fixture();
  await ingest(payload());
  taken();
  await ingest(payload(), '2026-12-07T00:05:00.000Z');
  assert.deepEqual(taken(), ['update syncMeta/caps']);
  assert.equal(store.get('attendance/1_20261203').updatedAt, '2026-12-07T00:00:00.000+00:00');
  assert.equal(store.get('syncMeta/caps').lastRunAt, '2026-12-07T00:05:00.000+00:00');
});

test('바뀐 줄·새 줄만 쓴다', async () => {
  const { ingest, taken, store } = fixture();
  await ingest(payload());
  taken();
  const next = payload();
  next.attendance[1] = row(1, '2026-12-04', { outAt: null, status: 'missing_out' }); // 값 → 비움
  next.attendance[2] = row(2, '2026-12-04', { raw: { decision: 9, inTime: 535, outTime: 1085 } }); // 원본 코드만
  next.attendance.push(row(2, '2026-12-05')); // 새 날짜
  next.employees[1] = { ...next.employees[1], active: false, retireDate: '2026-12-31' };
  next.holidays[0] = { ...next.holidays[0], name: '성탄절(대체)' };
  await ingest(next, '2026-12-07T00:05:00.000Z');
  assert.deepEqual(taken(), ['update employees/2', 'update attendance/1_20261204', 'update attendance/2_20261204', 'create attendance/2_20261205', 'update holidays/20261225', 'update syncMeta/caps']);
  assert.equal(store.get('attendance/1_20261204').outAt, null);
  assert.equal(store.get('attendance/1_20261204').updatedAt, '2026-12-07T00:05:00.000+00:00');
});

test('일시 표기만 다르면(같은 순간) 쓰지 않는다', async () => {
  const { ingest, taken } = fixture();
  await ingest(payload());
  taken();
  const next = payload();
  next.attendance[0] = row(1, '2026-12-03', { inAt: '2026-12-02T23:55:00.000Z', outAt: '2026-12-03T09:05:00+00:00' });
  await ingest(next);
  assert.deepEqual(taken(), ['update syncMeta/caps']);
});

test('받은 창 밖의 저장분은 건드리지 않는다(삭제 없음)', async () => {
  const { ingest, taken, store } = fixture();
  await ingest(payload());
  taken();
  await ingest(payload({ attendance: [row(2, '2026-12-04')], windowStart: '2026-12-04' }));
  assert.deepEqual(taken(), ['update syncMeta/caps']);
  assert.ok(store.has('attendance/1_20261203'));
});

test('서버가 바빠 읽거나 쓰지 못하면 실패로 끝난다 — 실행 메타를 남기지 않는다', async () => {
  const reading = fixture({ busyOn: 'read' });
  await assert.rejects(reading.ingest(payload()), { name: 'ReadBusyError' });
  assert.equal(reading.store.size, 0);
  const writing = fixture({ busyOn: 'write' });
  await assert.rejects(writing.ingest(payload()), { name: 'ReadBusyError' });
  assert.equal(writing.store.has('syncMeta/caps'), false);
});

test('같은 문서를 가리키는 줄이 두 번 오면 마지막 줄이 남는다 — 다시 받아도 그대로', async () => {
  const { ingest, taken, store } = fixture();
  const twice = () => payload({ attendance: [row(1, '2026-12-03', { status: 'late', lateMin: 5 }), row(1, '2026-12-03')] });
  await ingest(twice());
  assert.equal(store.get('attendance/1_20261203').status, 'normal');
  taken();
  await ingest(twice());
  assert.equal(store.get('attendance/1_20261203').status, 'normal');
  assert.deepEqual(taken(), ['update attendance/1_20261203', 'update attendance/1_20261203', 'update syncMeta/caps']);
});
