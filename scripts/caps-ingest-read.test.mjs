import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/**
 * caps-ingest 조회의 열람 범위(resolveViewerScope) — 필요한 문서만 조건으로 묻고도 예전 규칙과 같은 결과를 내는지.
 * 가짜 DB 는 equal·limit·cursorAfter 를 실제처럼 적용하고, 조건 없는 전량 조회가 있었는지 기록한다.
 * 조건은 실제 SDK 와 같은 모양(JSON 문자열)으로 만든다 — 화면 조회(handleAppRead)가 거치는 reads.js 가 그 모양을 읽는다.
 */
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const DATA = {
  users: [
    { $id: 'a1', id: 'U001', name: '홍길동', empNo: '1001' },
    { $id: 'a2', id: 'U002', name: '김임원', empNo: '1002' },
    { $id: 'a3', id: 'U033', name: '이부장', empNo: '1003' },
    { $id: 'a4', id: 'U004', name: '박팀장', empNo: '1004' },
    { $id: 'a5', id: 'U005', name: '최사원', empNo: '1005' },
    { $id: 'a6', id: 'U006', name: '정상무', empNo: '1006' },
    { $id: 'a7', id: 'U007', name: '옛사원', empNo: '1007' },
  ],
  employeeProfiles: [
    { $id: 'p1', userId: 'U001', deptId: 'D1', positionId: 'P1', jobTitleId: null },
    { $id: 'p3', userId: 'U033', deptId: 'D1', positionId: 'P1', jobTitleId: null },
    { $id: 'p4', userId: 'U004', deptId: 'D2', positionId: 'P1', jobTitleId: 'J1' },
    { $id: 'p5', userId: 'U005', deptId: 'D2', positionId: 'P1', jobTitleId: null },
    { $id: 'p6', userId: 'U006', deptId: 'D9', positionId: 'P9', jobTitleId: null },
    // ID 를 아직 안 채운 예전 프로필 — 본인 소속은 이름 칸으로 풀지만, 부서 소속자 조회(ID 기준)에는 잡히지 않는다
    { $id: 'p7', userId: 'U007', dept: '개발1팀', position: '사원', jobTitle: '' },
  ],
  departments: [
    { $id: 'D1', name: '개발1팀', headUserId: 'U033' },
    { $id: 'D2', name: '개발2팀', headUserId: null },
    { $id: 'D9', name: '경영지원', headUserId: null },
  ],
  positions: [{ $id: 'P1', name: '사원' }, { $id: 'P9', name: '상무이사' }],
  jobTitles: [{ $id: 'J1', name: '팀장' }],
  employees: [
    { $id: 'e1', empId: 11, name: '홍길동' },
    { $id: 'e3', empId: 13, name: '이부장' },
    { $id: 'e4', empId: 14, name: '박팀장' },
    { $id: 'e5', empId: 15, name: '최사원' },
    { $id: 'e7', empId: 17, name: '옛사원' },
  ],
  roleMappings: [{ $id: 'r1', roleCode: 'EXEC', targetType: 'USER', targetId: 'U002' }],
  attendance: [
    { $id: 'a11', empId: 11, date: '2026-10-01', inAt: '09:00', status: 'normal' },
    { $id: 'a12', empId: 11, date: '2026-10-02', inAt: '09:05', status: 'late' },
    { $id: 'a13', empId: 13, date: '2026-10-01', inAt: '08:50', status: 'normal' },
    { $id: 'a14', empId: 11, date: '2026-09-30', inAt: '09:00', status: 'normal' },
  ],
};

function fixture(data = DATA, { busy = [] } = {}) {
  const calls = [];
  const Query = {
    equal: (attribute, value) => JSON.stringify({ method: 'equal', attribute, values: Array.isArray(value) ? value : [value] }),
    limit: (n) => JSON.stringify({ method: 'limit', values: [n] }),
    cursorAfter: (id) => JSON.stringify({ method: 'cursorAfter', values: [id] }),
    greaterThanEqual: (attribute, value) => JSON.stringify({ method: 'greaterThanEqual', attribute, values: [value] }),
    lessThanEqual: (attribute, value) => JSON.stringify({ method: 'lessThanEqual', attribute, values: [value] }),
  };
  let uid = null;
  const extra = {
    resolveUserId: () => uid,
    Client: class { setEndpoint() { return this; } setProject() { return this; } setKey() { return this; } },
    Databases: class { constructor() { return dbs; } },
  };
  // 적재 경로의 스키마(zod)는 이 테스트와 상관없다 — 어떤 호출·속성이든 받아 주는 자리 표시
  const anything = new Proxy(function () {}, { get: () => anything, apply: () => anything });
  const context = vm.createContext({ z: anything, Query, console, setTimeout, clearTimeout, ...extra });
  const scope = read('appwrite/functions/caps-ingest/src/scope.js').replace(/^export /gm, '');
  const authz = read('appwrite/functions/caps-ingest/src/authz.js').replace(/^export /gm, '');
  const reads = read('appwrite/functions/caps-ingest/src/reads.js').replace(/^import [\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');
  const source = read('appwrite/functions/caps-ingest/src/main.js')
    .replace(/^import [\s\S]*?;\r?\n/gm, '')
    .replace('export default async', 'const entry = async');
  vm.runInContext(`${scope}\n${authz}\n${reads}\n${source}\nglobalThis.resolveViewerScope = resolveViewerScope; globalThis.handleAppRead = handleAppRead;`, context);
  const dbs = {
    listDocuments: async (_db, coll, raw) => {
      // 서버가 바빠 제한 시간 안에 못 읽은 경우(reads.js ReadBusyError)
      if (busy.includes(coll)) throw Object.assign(new Error('read timed out'), { name: 'ReadBusyError' });
      const queries = raw.map((q) => JSON.parse(q));
      const filters = queries.filter((q) => q.method === 'equal');
      calls.push({ coll, filtered: filters.length > 0 });
      let rows = (data[coll] ?? []).filter((r) => filters.every((f) => f.values.includes(r[f.attribute])));
      for (const q of queries) {
        if (q.method === 'greaterThanEqual') rows = rows.filter((r) => r[q.attribute] >= q.values[0]);
        if (q.method === 'lessThanEqual') rows = rows.filter((r) => r[q.attribute] <= q.values[0]);
      }
      const after = queries.find((q) => q.method === 'cursorAfter');
      if (after) rows = rows.slice(rows.findIndex((r) => r.$id === after.values[0]) + 1);
      const limit = queries.find((q) => q.method === 'limit');
      return { documents: limit ? rows.slice(0, limit.values[0]) : rows };
    },
  };
  const resolve = async (uid) => {
    const s = await context.resolveViewerScope(dbs, 'workfit', uid, () => {});
    return { kind: s.kind, empIds: s.empIds === null ? null : [...s.empIds].sort(), deptNames: [...s.deptNames], myEmpId: s.myEmpId };
  };
  /** 화면 조회 요청 하나를 그대로 보낸다 — { status, body } */
  const request = async (who, action, payload = {}) => {
    uid = who;
    let out;
    const res = { json: (body, status = 200) => { out = { status, body: JSON.parse(JSON.stringify(body)) }; return out; } };
    await context.handleAppRead({ req: { bodyJson: { action, payload } }, res, log: () => {}, error: () => {}, endpoint: '', projectId: '', apiKey: '', DB: 'workfit' });
    return out;
  };
  return { resolve, calls, request };
}

test('일반 사원: 본인만', async () => {
  const { resolve } = fixture();
  assert.deepEqual(await resolve('U001'), { kind: 'self', empIds: [11], deptNames: [], myEmpId: 11 });
});

test('임원·운영자 매핑에 있으면 전사(직원 데이터가 없어도)', async () => {
  const { resolve } = fixture();
  assert.deepEqual(await resolve('U002'), { kind: 'admin', empIds: null, deptNames: [], myEmpId: null });
});

test('직급이 임원 명칭(상무이사)이면 전사', async () => {
  const { resolve } = fixture();
  assert.equal((await resolve('U006')).kind, 'admin');
});

test('부서장(headUserId): 맡은 부서 전원 — 소속자는 부서 ID 로만 찾는다(ID 없는 예전 프로필은 빠진다)', async () => {
  const { resolve } = fixture();
  assert.deepEqual(await resolve('U033'), { kind: 'head', empIds: [11, 13], deptNames: ['개발1팀'], myEmpId: 13 });
});

test('부서장 지정이 없어도 팀장 직책이면 자기 부서 전원', async () => {
  const { resolve } = fixture();
  assert.deepEqual(await resolve('U004'), { kind: 'head', empIds: [14, 15], deptNames: ['개발2팀'], myEmpId: 14 });
});

test('예전 프로필(ID 없음)도 이름 칸으로 소속을 풀어 본인 범위', async () => {
  const { resolve } = fixture();
  assert.deepEqual(await resolve('U007'), { kind: 'self', empIds: [17], deptNames: [], myEmpId: 17 });
});

test('모르는 계정은 아무것도 못 본다', async () => {
  const { resolve } = fixture();
  assert.deepEqual(await resolve('U999'), { kind: 'self', empIds: [], deptNames: [], myEmpId: null });
});

test('어떤 경우에도 조건 없는 전량 조회를 하지 않는다', async () => {
  for (const uid of ['U001', 'U002', 'U033', 'U004', 'U006', 'U007', 'U999']) {
    const { resolve, calls } = fixture();
    await resolve(uid);
    assert.deepEqual(calls.filter((c) => !c.filtered).map((c) => c.coll), [], uid);
  }
});

test('bootstrap: 한 번에 받는 내용이 따로 받을 때(viewerScope·listEmployees·listMonth)와 같다 — 일반 사원', async () => {
  const { request } = fixture();
  const boot = await request('U001', 'bootstrap', { month: '2026-10', includeAll: false });
  assert.equal(boot.status, 200);
  assert.deepEqual(boot.body.data.viewer, (await request('U001', 'viewerScope')).body.data);
  assert.deepEqual(boot.body.data.employees, (await request('U001', 'listEmployees')).body.data);
  assert.deepEqual(boot.body.data.myMonth, (await request('U001', 'listMonth', { empId: 11, month: '2026-10' })).body.data);
  assert.deepEqual(boot.body.data.myMonth.map((r) => r.date), ['2026-10-01', '2026-10-02']);
  assert.equal(boot.body.data.monthAll, null);
});

test('bootstrap: includeAll 이어도 볼 수 있는 사람 것만 — 일반 사원은 남의 근태가 안 섞인다', async () => {
  const { request } = fixture();
  const boot = await request('U001', 'bootstrap', { month: '2026-10', includeAll: true });
  assert.deepEqual(boot.body.data.monthAll.map((r) => r.empId), [11, 11]);
  assert.deepEqual(boot.body.data.monthAll, (await request('U001', 'listMonthAll', { month: '2026-10' })).body.data);
});

test('bootstrap: 관리자는 전 직원·전 직원 한 달, 내 사번이 없으면 내 한 달은 null', async () => {
  const { request } = fixture();
  const boot = await request('U002', 'bootstrap', { month: '2026-10', includeAll: true });
  assert.equal(boot.body.data.viewer.kind, 'admin');
  assert.equal(boot.body.data.employees.length, 5);
  assert.equal(boot.body.data.myMonth, null);
  assert.deepEqual(boot.body.data.monthAll.map((r) => r.empId).sort(), [11, 11, 13]);
});

test('bootstrap: 조회 월 형식이 틀리면 400', async () => {
  const { request } = fixture();
  assert.equal((await request('U001', 'bootstrap', { month: '2026/10' })).status, 400);
});

/* ── 새 권한 체계로 옮긴 뒤(authRoles 에 역할이 있으면) — 예전 매핑·직급·명단은 보지 않고 역할·지정만 본다 ── */
const AUTHZ = {
  ...DATA,
  authRoles: [
    { $id: 'ROLE-SUPER', id: 'ROLE-SUPER', kind: 'super', use: true, permissions: '[]' },
    { $id: 'ROLE-BASE', id: 'ROLE-BASE', kind: 'base', use: true, permissions: '["commute.self"]' },
    { $id: 'ROLE-HEAD', id: 'ROLE-HEAD', kind: 'custom', use: true, permissions: '["commute.view"]' },
    { $id: 'ROLE-HR', id: 'ROLE-HR', kind: 'custom', use: true, permissions: '["commute.manage"]' },
  ],
  authAssignments: [
    { $id: 'a-s', roleId: 'ROLE-SUPER', targetType: 'DEPT', targetId: 'D9', targetSub: false, scopeType: 'ALL', scopeDeptIds: '[]', scopeSub: true },
    { $id: 'a-h', roleId: 'ROLE-HEAD', targetType: 'DEPT_HEAD', targetId: '', scopeType: 'OWN_DEPT', scopeDeptIds: '[]', scopeSub: false },
    { $id: 'a-r', roleId: 'ROLE-HR', targetType: 'USER', targetId: 'U005', scopeType: 'DEPTS', scopeDeptIds: '["D1"]', scopeSub: true },
  ],
  departments: [...DATA.departments, { $id: 'D11', name: '개발1팀 1파트', parentId: 'D1', headUserId: null }],
  // 운영 인명관리처럼 부서 ID 와 이름을 함께 둔다(웹 앱은 부서 이름 칸으로 소속을 본다)
  employeeProfiles: [...DATA.employeeProfiles.map((p) => (p.$id === 'p6' ? { ...p, dept: '경영지원' } : p)), { $id: 'p8', userId: 'U008', deptId: 'D11', dept: '개발1팀 1파트', positionId: 'P1', jobTitleId: null }],
  users: [...DATA.users, { $id: 'a8', id: 'U008', name: '하위원', empNo: '1008' }],
  employees: [...DATA.employees, { $id: 'e8', empId: 18, name: '하위원' }],
};

test('새 체계: 예전 임원 매핑(U002)은 더는 전사가 아니다 — 역할 지정만 본다', async () => {
  const { resolve } = fixture(AUTHZ);
  assert.equal((await resolve('U002')).kind, 'self');
});

test('새 체계: 최고 관리자 부서 지정 — 그 부서 소속(U006, D9)은 전사', async () => {
  const { resolve } = fixture(AUTHZ);
  assert.equal((await resolve('U006')).kind, 'admin');
});

test('새 체계: 소속은 부서 ID 로 본다 — 이름 칸이 옛 부서여도 지금 부서로 판정', async () => {
  // 부서를 옮긴 사람 — 이름 칸은 옛 부서 그대로 남는다
  const moved = (userId, deptId, dept) => ({ ...AUTHZ, employeeProfiles: AUTHZ.employeeProfiles.map((p) => (p.userId === userId ? { ...p, deptId, dept } : p)) });
  // 최고 관리자 지정 부서(D9)로 옮겨 온 사람은 전사, 그 부서에서 나간 사람은 본인만
  assert.equal((await fixture(moved('U001', 'D9', '개발1팀')).resolve('U001')).kind, 'admin');
  assert.equal((await fixture(moved('U006', 'D2', '경영지원')).resolve('U006')).kind, 'self');
});

test('새 체계: 부서장 역할 — 맡은 부서만(하위 미포함)', async () => {
  const { resolve } = fixture(AUTHZ);
  assert.deepEqual(await resolve('U033'), { kind: 'head', empIds: [11, 13], deptNames: ['개발1팀'], myEmpId: 13 });
});

test('새 체계: 지정 조직(하위 포함) — 관리 권한이 열람을 포함, 본인도 보인다', async () => {
  const { resolve } = fixture(AUTHZ);
  const s = await resolve('U005');
  assert.equal(s.kind, 'head');
  assert.deepEqual(s.deptNames.sort(), ['개발1팀', '개발1팀 1파트']);
  assert.deepEqual(s.empIds, [11, 13, 15, 18]);
});

test('새 체계: 아무 역할도 안 맞으면 본인만', async () => {
  const { resolve } = fixture(AUTHZ);
  assert.deepEqual(await resolve('U001'), { kind: 'self', empIds: [11], deptNames: [], myEmpId: 11 });
});

test('새 체계에서도 조건 없는 전량 조회를 하지 않는다', async () => {
  for (const uid of ['U001', 'U002', 'U033', 'U004', 'U005', 'U006', 'U007', 'U008', 'U999']) {
    const { resolve, calls } = fixture(AUTHZ);
    await resolve(uid);
    assert.deepEqual(calls.filter((c) => !c.filtered).map((c) => c.coll), [], uid);
  }
});

test('같은 조회를 다시 받아도 DB 에 다시 묻지 않는다(읽은 것을 기억)', async () => {
  const { request, calls } = fixture(AUTHZ);
  const first = await request('U033', 'bootstrap', { month: '2026-10', includeAll: true });
  const asked = calls.length;
  const again = await request('U033', 'bootstrap', { month: '2026-10', includeAll: true });
  assert.deepEqual(again, first);
  assert.equal(calls.length, asked);
  // 다른 사람이 물어도 조직·권한·직원은 같은 사본을 쓴다 — 그 사람의 근태 기록만 새로 읽는다
  await request('U001', 'listMonth', { empId: 11, month: '2026-10' });
  assert.deepEqual(calls.slice(asked).map((c) => c.coll), ['attendance']);
});

test('서버가 바빠 권한을 못 읽으면 예전 규칙으로 넘어가지 않고 실패한다', async () => {
  // U002 는 예전 임원 매핑으로는 전사 — 새 체계 역할을 못 읽었다고 그 규칙을 쓰면 안 된다
  await assert.rejects(fixture(AUTHZ, { busy: ['authRoles'] }).resolve('U002'), { name: 'ReadBusyError' });
  await assert.rejects(fixture(DATA, { busy: ['roleMappings'] }).resolve('U002'), { name: 'ReadBusyError' });
  const out = await fixture(AUTHZ, { busy: ['authRoles'] }).request('U002', 'viewerScope');
  assert.equal(out.status, 503);
  assert.equal(out.body.error.code, 'BUSY');
});
