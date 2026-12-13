/**
 * 조회용 DB 읽기 — 읽은 것을 잠깐 기억해, 조회 요청이 서버에 되묻는 횟수를 줄인다.
 *
 * 동기 실행은 끝날 때까지 서버 작업자를 붙잡는데, 함수가 DB 를 읽는 요청도 같은 작업자들이 받는다. 조회가
 * 겹치면 서로 상대가 붙잡은 작업자를 기다리다 30초 한도에서야 풀린다. 되묻지 않는 실행은 겹쳐도 멈추지 않는다.
 *
 *   - 조직·권한·직원(SNAPSHOT): 컬렉션을 통째로 읽어 두고 조건은 여기서 가린다 — 누가 묻든 같은 사본을 쓴다.
 *     권한·소속을 바꾸면 최대 ttlMs 뒤에 반영된다.
 *   - 그 밖(근태 기록 등): 같은 조건의 조회 결과를 기억한다. 적재가 끝나면 비운다(clear).
 *     비우지 못한 경우(다른 프로세스가 적재를 받음 등)에도 recordTtlMs 뒤에는 새로 읽는다.
 *   - 한 번 되묻는 데 callTimeoutMs 를 넘기면 포기한다(ReadBusyError) — 서로 기다리는 상태가 한도까지 가지 않고 풀린다.
 */
import { Query } from 'node-appwrite';

const SNAPSHOT = new Set(['users', 'employeeProfiles', 'departments', 'positions', 'jobTitles', 'authRoles', 'authAssignments', 'roleMappings', 'employees']);
const SNAPSHOT_PAGE = 100;
/** 통째로 읽어 둘 수 있는 크기. 넘으면 그 컬렉션은 조건 조회로 돌아간다. */
const SNAPSHOT_CAP = 5000;

export class ReadBusyError extends Error {
  constructor() {
    super('read timed out');
    this.name = 'ReadBusyError';
  }
}

export const isReadBusy = (error) => error?.name === 'ReadBusyError';

/** 조회 조건(Query 문자열) → { method, attribute, values }. 읽지 못하면 null */
function parseQuery(query) {
  try {
    const q = typeof query === 'string' ? JSON.parse(query) : query;
    return q && typeof q.method === 'string' ? { method: q.method, attribute: q.attribute, values: q.values ?? [] } : null;
  } catch {
    return null;
  }
}

const fieldOf = (doc, attribute) => doc[attribute];
const same = (a, b) => a === b || (a != null && b != null && String(a) === String(b));

const FILTERS = {
  equal: (doc, q) => q.values.some((v) => same(fieldOf(doc, q.attribute), v)),
  greaterThanEqual: (doc, q) => fieldOf(doc, q.attribute) >= q.values[0],
  lessThanEqual: (doc, q) => fieldOf(doc, q.attribute) <= q.values[0],
};

/** 사본에 조건을 적용한다. 모르는 조건이 있으면 null — 부르는 쪽이 서버에 그대로 묻는다. */
export function applyQueries(docs, queries) {
  const parsed = queries.map(parseQuery);
  if (parsed.some((q) => !q || !(q.method in FILTERS || q.method === 'limit' || q.method === 'cursorAfter'))) return null;
  let rows = docs.filter((doc) => parsed.every((q) => !(q.method in FILTERS) || FILTERS[q.method](doc, q)));
  const total = rows.length;
  const after = parsed.find((q) => q.method === 'cursorAfter');
  if (after) {
    const at = rows.findIndex((doc) => doc.$id === after.values[0]);
    if (at < 0) return null;
    rows = rows.slice(at + 1);
  }
  const limit = parsed.find((q) => q.method === 'limit');
  return { documents: limit ? rows.slice(0, Number(limit.values[0])) : rows, total };
}

/** 제한 시간을 넘기면 ReadBusyError 로 끝낸다. 늦게 온 응답은 버린다. */
function timedCall(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ReadBusyError()), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/**
 * 적재용 창구 — 읽기·쓰기 한 번마다 제한 시간을 둔다(기억하지 않는다). 서버가 막혔을 때 실행이 한도까지
 * 붙잡히지 않고 실패로 끝나, 에이전트의 다음 전송이 이어서 채운다(적재는 몇 번을 받아도 결과가 같다).
 */
export function withCallTimeout(dbs, ms = 3000) {
  return {
    listDocuments: (...args) => timedCall(dbs.listDocuments(...args), ms),
    createDocument: (...args) => timedCall(dbs.createDocument(...args), ms),
    updateDocument: (...args) => timedCall(dbs.updateDocument(...args), ms),
  };
}

export function createReads({ ttlMs = 60_000, recordTtlMs = 2 * 60_000, callTimeoutMs = 3000, now = Date.now } = {}) {
  /** key → { collection, expires, promise } */
  const cache = new Map();

  /** 기억해 둔 것이 있으면 그것을, 없으면 읽는다. 읽는 중이면 같이 기다린다. 실패는 기억하지 않는다. */
  const remember = (key, collection, ttl, load) => {
    const hit = cache.get(key);
    if (hit && hit.expires > now()) return hit.promise;
    const promise = load();
    const entry = { collection, expires: now() + ttl, promise };
    cache.set(key, entry);
    promise.catch(() => {
      if (cache.get(key) === entry) cache.delete(key);
    });
    return promise;
  };

  const timed = (promise) => timedCall(promise, callTimeoutMs);

  /** 컬렉션 전체. 너무 크면 null */
  const loadAll = async (dbs, DB, collection) => {
    const out = [];
    let cursor = null;
    for (;;) {
      const page = await timed(dbs.listDocuments(DB, collection, [Query.limit(SNAPSHOT_PAGE), ...(cursor ? [Query.cursorAfter(cursor)] : [])]));
      out.push(...page.documents);
      if (page.documents.length < SNAPSHOT_PAGE) return out;
      if (out.length >= SNAPSHOT_CAP) return null;
      cursor = page.documents[page.documents.length - 1].$id;
    }
  };

  const direct = (dbs, DB, collection, queries, ttl) =>
    remember(`q:${collection}:${JSON.stringify(queries)}`, collection, ttl, () => timed(dbs.listDocuments(DB, collection, queries)));

  return {
    /** dbs 와 같은 listDocuments 를 가진 읽기 전용 창구 */
    wrap(dbs) {
      return {
        async listDocuments(DB, collection, queries = []) {
          if (!SNAPSHOT.has(collection)) return direct(dbs, DB, collection, queries, recordTtlMs);
          const all = await remember(`all:${collection}`, collection, ttlMs, () => loadAll(dbs, DB, collection));
          return (all && applyQueries(all, queries)) ?? direct(dbs, DB, collection, queries, ttlMs);
        },
      };
    },
    /** 적재로 바뀐 컬렉션의 기억을 비운다 */
    clear(collections) {
      for (const [key, entry] of cache) if (collections.includes(entry.collection)) cache.delete(key);
    },
  };
}
