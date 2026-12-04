import test from 'node:test';
import assert from 'node:assert/strict';
import { Query } from 'node-appwrite';
import { applyQueries, createReads, isReadBusy } from './reads.js';

/** 조건을 실제처럼 적용하는 가짜 DB — 호출 수를 센다 */
function fakeDbs(data, { hang = false } = {}) {
  const calls = [];
  return {
    calls,
    listDocuments: (_db, collection, queries) => {
      calls.push(collection);
      if (hang) return new Promise(() => {});
      return Promise.resolve(applyQueries(data[collection] ?? [], queries));
    },
  };
}

const USERS = Array.from({ length: 230 }, (_, i) => ({ $id: `u${i}`, id: `U${i}`, name: `이름${i}` }));

test('조건 적용 — equal(여러 값·숫자)·범위·cursorAfter·limit', () => {
  const docs = [{ $id: 'a', empId: 1, date: '2026-10-01' }, { $id: 'b', empId: 2, date: '2026-10-02' }, { $id: 'c', empId: 1, date: '2026-11-01' }];
  assert.deepEqual(applyQueries(docs, [Query.equal('empId', 1)]).documents.map((d) => d.$id), ['a', 'c']);
  assert.deepEqual(applyQueries(docs, [Query.equal('$id', ['a', 'b']), Query.limit(1)]).documents.map((d) => d.$id), ['a']);
  assert.deepEqual(applyQueries(docs, [Query.greaterThanEqual('date', '2026-10-02'), Query.lessThanEqual('date', '2026-10-31')]).documents.map((d) => d.$id), ['b']);
  assert.deepEqual(applyQueries(docs, [Query.cursorAfter('a'), Query.limit(100)]).documents.map((d) => d.$id), ['b', 'c']);
  assert.equal(applyQueries(docs, [Query.search('name', 'x')]), null);
});

test('조직 컬렉션은 통째로 한 번만 읽고, 조건이 달라도 다시 묻지 않는다', async () => {
  const dbs = fakeDbs({ users: USERS });
  const reads = createReads().wrap(dbs);
  const one = await reads.listDocuments('db', 'users', [Query.equal('id', 'U7'), Query.limit(1)]);
  assert.deepEqual(one.documents.map((d) => d.name), ['이름7']);
  assert.equal(dbs.calls.length, 3); // 230건 = 3쪽
  const two = await reads.listDocuments('db', 'users', [Query.equal('name', ['이름200', '이름1'])]);
  assert.deepEqual(two.documents.map((d) => d.id), ['U1', 'U200']);
  assert.equal(dbs.calls.length, 3);
});

test('동시에 물어도 한 번만 읽는다', async () => {
  const dbs = fakeDbs({ users: USERS });
  const reads = createReads().wrap(dbs);
  await Promise.all([1, 2, 3, 4].map((i) => reads.listDocuments('db', 'users', [Query.equal('id', `U${i}`)])));
  assert.equal(dbs.calls.length, 3);
});

test('기억은 ttl 이 지나면 다시 읽는다', async () => {
  let t = 0;
  const dbs = fakeDbs({ users: USERS.slice(0, 5) });
  const reads = createReads({ ttlMs: 1000, now: () => t }).wrap(dbs);
  await reads.listDocuments('db', 'users', []);
  t = 999;
  await reads.listDocuments('db', 'users', []);
  assert.equal(dbs.calls.length, 1);
  t = 1000;
  await reads.listDocuments('db', 'users', []);
  assert.equal(dbs.calls.length, 2);
});

test('근태 기록은 같은 조건이면 기억하고, 적재 뒤 비우면 다시 읽는다', async () => {
  const dbs = fakeDbs({ attendance: [{ $id: 'a', empId: 1, date: '2026-10-01' }] });
  const store = createReads();
  const reads = store.wrap(dbs);
  const q = [Query.equal('empId', 1), Query.limit(100)];
  await reads.listDocuments('db', 'attendance', q);
  await reads.listDocuments('db', 'attendance', q);
  assert.equal(dbs.calls.length, 1);
  store.clear(['attendance']);
  await reads.listDocuments('db', 'attendance', q);
  assert.equal(dbs.calls.length, 2);
});

test('모르는 조건은 서버에 그대로 묻는다', async () => {
  const dbs = fakeDbs({ users: USERS.slice(0, 5) });
  dbs.listDocuments = (_db, collection, queries) => { dbs.calls.push(collection); return Promise.resolve({ documents: [], total: 0, asked: queries }); };
  const reads = createReads().wrap(dbs);
  const out = await reads.listDocuments('db', 'users', [Query.search('name', 'x')]);
  assert.equal(out.asked.length, 1);
});

test('되묻기가 제한 시간을 넘기면 포기하고, 실패는 기억하지 않는다', async () => {
  const hung = fakeDbs({}, { hang: true });
  const store = createReads({ callTimeoutMs: 20 });
  await assert.rejects(store.wrap(hung).listDocuments('db', 'users', []), isReadBusy);
  await assert.rejects(store.wrap(hung).listDocuments('db', 'attendance', []), isReadBusy);
  const ok = fakeDbs({ users: USERS.slice(0, 2) });
  assert.equal((await store.wrap(ok).listDocuments('db', 'users', [])).documents.length, 2);
});
