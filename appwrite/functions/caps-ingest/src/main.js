/**
 * Appwrite Function — CAPS 근태 인제스트 수신.
 *
 * 사내 C# 에이전트가 ACCESS.mdb에서 뽑은 최근 N일 창을 주기적으로 POST한다.
 * 기존 Vercel 함수(api/ingest.ts, Firestore)를 Appwrite로 이관한 것이며,
 * 검증·ID 결정·멱등 규칙은 `server/caps/**`(TypeScript, 단위 테스트 보유)와 동일하다.
 * 배포 번들이 저장소 코드를 import할 수 없어 계약을 여기에 다시 적었다 —
 * **server/caps를 고치면 이 파일도 같이 고쳐야 한다.**
 *
 * 원본 계약: jwheo/CommuteRef/db_decryption/docs/ingest-api-and-schema.md
 *
 * 호출(에이전트 IngestUrl):
 *   POST https://<appwrite>/v1/functions/caps-ingest/executions
 *   헤더: x-caps-timestamp(유닉스초), x-caps-signature(hex HMAC-SHA256)
 *   서명 대상: `${timestamp}.${rawBody}` — **파싱 전 원문 문자열**
 *
 * 필요 env(함수 설정):
 *   CAPS_INGEST_SECRET   — 에이전트 secret.txt와 같은 값(secret 처리)
 *   APPWRITE_DATABASE_ID — 기본 'workfit'
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Client, Databases, Query } from 'node-appwrite';
import { z } from 'zod';
import { resolveUserId } from './token.js';
import { affiliationOf, headDepts, matchesExecMapping, memberUserIds } from './scope.js';
import { commuteScopeFromAuthz, givesCommuteView, toAssignment, toDept, toPosition, toRole, toUser } from './authz.js';
import { createReads, isReadBusy, withCallTimeout } from './reads.js';

/** 조회가 읽은 것을 잠깐 기억해 두는 곳 — 실행 사이에 남는다(같은 런타임 프로세스). reads.js */
const reads = createReads();

/* ------------------------------------------------------------------ 계약 §2 인증 */

const TIMESTAMP_SKEW_SEC = 300;

/** 서명 검증. 반환값은 로그용이며 응답 본문에는 싣지 않는다(계약 §6). */
function verifyRequest(secret, timestamp, signature, rawBody, nowSec) {
  if (!secret || !timestamp || !signature) return 'missing';
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return 'missing';
  // 재전송 방지. 시계가 5분 넘게 어긋난 요청은 서명이 맞아도 받지 않는다.
  if (Math.abs(nowSec - ts) > TIMESTAMP_SKEW_SEC) return 'stale';

  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  const left = Buffer.from(expected, 'utf8');
  const right = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
  // timingSafeEqual은 길이가 다르면 던진다. 길이 차이 자체는 비밀이 아니므로 먼저 거른다.
  if (left.length !== right.length) return 'mismatch';
  return timingSafeEqual(left, right) ? 'ok' : 'mismatch';
}

/* ------------------------------------------------------------------ 계약 §3 스키마 */

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이 아닙니다');
const monthDay = z.string().regex(/^\d{2}-\d{2}$/, 'MM-DD 형식이 아닙니다');
const isoDateTime = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'ISO8601 일시가 아닙니다');

const CAPS_STATUS = [
  'normal', 'late', 'holiday_work', 'off', 'absent', 'missing_out', 'missing_in', 'unknown',
];

const payloadSchema = z.object({
  source: z.literal('caps'),
  generatedAt: isoDateTime,
  windowStart: dateOnly,
  attendance: z.array(z.object({
    empId: z.number().int(),
    name: z.string(),
    date: dateOnly,
    inAt: isoDateTime.nullable(),
    outAt: isoDateTime.nullable(),
    basicMin: z.number().int(),
    overMin: z.number().int(),
    nightMin: z.number().int(),
    lateMin: z.number().int(),
    totalMin: z.number().int(),
    status: z.enum(CAPS_STATUS),
    // raw는 원본 코드 보존용이라 모르는 키도 통과시킨다(status 재해석 안전망).
    raw: z.looseObject({
      decision: z.number().int(),
      inTime: z.number().int(),
      outTime: z.number().int(),
    }),
  })),
  employees: z.array(z.object({
    empId: z.number().int(),
    name: z.string(),
    active: z.boolean(),
    retireDate: dateOnly.nullable(),
  })),
  holidays: z.array(z.object({
    date: dateOnly.nullable(),
    monthDay: monthDay.nullable(),
    recurring: z.boolean(),
    name: z.string(),
  }).refine(
    (row) => (row.recurring ? row.monthDay !== null : row.date !== null),
    '반복 공휴일은 monthDay, 특정일 공휴일은 date가 필요합니다',
  )),
});

/** 계약 §6의 400 응답 detail 형식("attendance[3].date ...")으로 zod 오류를 줄인다. */
function formatIssue(error) {
  const issue = error.issues?.[0];
  if (!issue) return 'invalid payload';
  const path = issue.path
    .map((part) => (typeof part === 'number' ? `[${part}]` : `.${String(part)}`))
    .join('')
    .replace(/^\./, '');
  return path ? `${path} ${issue.message}` : issue.message;
}

/* ------------------------------------------------------------------ 계약 §4 문서 ID */

/** attendance 문서 ID: `{empId}_{YYYYMMDD}`. */
const attendanceDocId = (empId, date) => `${empId}_${date.replaceAll('-', '')}`;

/** holidays 문서 ID: 반복 `md_{MMDD}` / 특정일 `{YYYYMMDD}`. */
const holidayDocId = (h) =>
  h.recurring && h.monthDay ? `md_${h.monthDay.replace('-', '')}` : (h.date ?? '').replaceAll('-', '');

/* ------------------------------------------------------------------ 저장 */

/**
 * 멱등 저장. 에이전트가 최근 N일 창을 통째로 다시 보내므로 몇 번을 받아도 결과가 같아야 한다.
 * 삭제는 하지 않는다(창 밖 데이터 보호).
 * Appwrite에는 map 타입이 없어 중첩 객체(raw·counts)는 JSON 문자열로 저장한다.
 *
 * 받은 줄의 대부분은 지난번과 같다. 저장된 것을 먼저 읽어 **새 줄·바뀐 줄만** 쓴다 — 줄마다 생성·수정을
 * 시도하면 한 번 적재에 요청이 200번을 넘고, 그동안 실행이 서버 작업자를 붙잡아 다른 요청이 밀린다(reads.js).
 * 그래서 `updatedAt` 은 "마지막으로 받은 때"가 아니라 "내용이 마지막으로 바뀐 때"다.
 */
async function upsert(dbs, DB, collection, id, data, log) {
  try {
    await dbs.createDocument(DB, collection, id, data);
  } catch (e) {
    if (e?.code !== 409) {
      log(`${collection}/${id} 생성 실패: ${e.message}`);
      throw e;
    }
    await dbs.updateDocument(DB, collection, id, data);
  }
}

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T/;

/** 저장된 값과 보낼 값이 같은가. 일시는 표기(시간대·밀리초)가 달라도 같은 순간이면 같다. */
function sameStoredValue(stored, next) {
  if (stored == null || next == null) return stored == null && next == null;
  if (stored === next) return true;
  if (typeof stored === 'string' && typeof next === 'string' && ISO_DATETIME.test(stored) && ISO_DATETIME.test(next)) {
    return Date.parse(stored) === Date.parse(next);
  }
  return false;
}

/** 저장된 문서가 보낼 내용과 같은가 — `updatedAt` 은 내용이 아니다. */
const sameStored = (doc, data) => Object.keys(data).every((key) => key === 'updatedAt' || sameStoredValue(doc[key], data[key]));

/** 컬렉션의 문서를 $id 로 찾을 수 있게 */
const byDocId = (docs) => new Map(docs.map((d) => [d.$id, d]));

async function storePayload(dbs, DB, payload, now, log) {
  const stamp = now.toISOString();
  const dates = payload.attendance.map((row) => row.date).sort();

  // 이미 저장된 것 — 직원·공휴일은 전부, 근태는 받은 날짜 범위만
  const [employees, attendance, holidays] = await Promise.all([
    listAll(dbs, DB, 'employees', [], log).then(byDocId),
    dates.length
      ? listAll(dbs, DB, 'attendance', [Query.greaterThanEqual('date', dates[0]), Query.lessThanEqual('date', dates[dates.length - 1])], log, 20000).then(byDocId)
      : new Map(),
    listAll(dbs, DB, 'holidays', [], log).then(byDocId),
  ]);

  let written = 0;
  /** 없으면 만들고, 내용이 다르면 고치고, 같으면 건너뛴다. */
  const save = async (collection, existing, id, data) => {
    const doc = existing.get(id);
    if (doc && sameStored(doc, data)) return;
    if (doc) await dbs.updateDocument(DB, collection, id, data);
    // 읽은 뒤에 생겼거나 조회 상한 밖에 있던 문서일 수 있다 — 생성이 겹치면 수정으로 넘어간다
    else await upsert(dbs, DB, collection, id, data, log);
    // 같은 문서를 가리키는 줄이 한 번 더 오면 방금 쓴 것과 비교한다 — 마지막 줄이 남는다(줄마다 덮어쓸 때와 같은 결과)
    existing.set(id, { ...doc, ...data });
    written++;
  };

  for (const row of payload.employees) {
    await save('employees', employees, String(row.empId), {
      empId: row.empId,
      name: row.name,
      active: row.active,
      retireDate: row.retireDate,
      updatedAt: stamp,
    });
  }

  for (const row of payload.attendance) {
    await save('attendance', attendance, attendanceDocId(row.empId, row.date), {
      empId: row.empId,
      date: row.date,
      inAt: row.inAt,
      outAt: row.outAt,
      basicMin: row.basicMin,
      overMin: row.overMin,
      nightMin: row.nightMin,
      lateMin: row.lateMin,
      totalMin: row.totalMin,
      status: row.status,
      raw: JSON.stringify(row.raw),
      updatedAt: stamp,
    });
  }

  for (const row of payload.holidays) {
    const id = holidayDocId(row);
    // 스키마가 걸러주지만 ID가 비면 저장하지 않는다.
    if (id === '' || id === 'md_') continue;
    await save('holidays', holidays, id, {
      recurring: row.recurring,
      monthDay: row.monthDay,
      date: row.date,
      name: row.name,
    });
  }

  const counts = {
    attendance: payload.attendance.length,
    employees: payload.employees.length,
    holidays: payload.holidays.length,
  };

  // 실행 메타는 마지막에. 본문 저장이 실패하면 여기까지 오지 않아 lastRunAt이 남지 않는다.
  const meta = { lastRunAt: stamp, windowStart: payload.windowStart, counts: JSON.stringify(counts), lastError: null };
  try {
    // 첫 적재가 아니면 이미 있다 — 수정부터 해서 요청을 하나로
    await dbs.updateDocument(DB, 'syncMeta', 'caps', meta);
  } catch (e) {
    if (e?.code !== 404) throw e;
    await upsert(dbs, DB, 'syncMeta', 'caps', meta, log);
  }

  log(`stored: 받은 ${counts.attendance + counts.employees + counts.holidays}줄 중 ${written}줄 씀`);
  return counts;
}

/* ------------------------------------------------------------------ 엔트리포인트 */

/** http로 주입된 엔드포인트를 https로 고정한다. 위 주석의 301 함정 대응. */
function normalizeEndpoint(value) {
  const raw = String(value || '').trim();
  if (raw === '') return raw;
  return raw.startsWith('http://') ? `https://${raw.slice('http://'.length)}` : raw;
}

/** 조회 응답 규약 — 메일 Function과 같다. 성공은 `{data}`, 실패는 `{error:{code,message}}`. */
const readFail = (res, code, message, status) => res.json({ error: { code, message } }, status);

/**
 * 전 직원 근태를 볼 수 있는 직급·직책.
 *
 * `position`(직급)과 `jobTitle`(직책) 어느 쪽에 적혀 있어도 인정한다 — 조직마다 대표를
 * 직급에 두기도 하고 직책에 두기도 한다. 부분 일치라 '대표이사'·'상무이사'·'위원장님'처럼
 * 접미어가 붙어도 걸린다. 인사가 바뀌어도 코드를 고칠 일이 없는 것이 이 방식의 목적이다.
 */
const FULL_ACCESS_TITLES = ['대표', '상무', '전무', '위원장', '부사장', '사장', '이사', '임원'];

/**
 * 직급으로는 안 걸리지만 전 직원 근태를 봐야 하는 사람(인사·총무 담당).
 * 레거시 호환용 백업 명단.
 */
const FULL_ACCESS_USER_IDS = new Set([
  'U003', // 손승원
  'U011', // 김승기
  'U012', // 홍채원
  'U018', // 허진욱
]);

/** 직급·직책이 전체 열람 대상인지. */
function hasFullAccessTitle(user) {
  const text = `${user?.position ?? ''} ${user?.jobTitle ?? ''}`;
  return FULL_ACCESS_TITLES.some((title) => text.includes(title));
}

/**
 * 요청자의 열람 범위.
 *
 * 1. 시스템 역할 그룹: roleMappings/roleGroups 컬렉션에서 'EXEC'(임원) 또는 'OPERATOR'(운영자/관리자)에 바인딩된 사용자 -> 전사 열람 (`empIds: null`)
 * 2. 임원 직급(대표, 상무 등) 또는 레거시 화이트리스트 -> 전사 열람 (`empIds: null`)
 * 3. 부서장(`departments.headUserId` 또는 팀장 직책) -> 소속 부서 임직원만 (`empIds: Set(...)`)
 * 4. 일반 사원 -> 본인만
 */
/**
 * 값 목록 중 하나와 같은 문서 전부 — Appwrite 는 equal 한 번에 값을 100개까지 받으므로 나눠 묻는다.
 * 값이 없으면 묻지 않는다.
 */
async function listWhereIn(dbs, DB, collection, key, values, log) {
  const unique = [...new Set(values.filter(Boolean))];
  const out = [];
  for (let i = 0; i < unique.length; i += 100) {
    out.push(...(await listAll(dbs, DB, collection, [Query.equal(key, unique.slice(i, i + 100))], log)));
  }
  return out;
}

/**
 * 인명관리 프로필의 소속을 이름으로 풀 때 쓰는 기준정보 — 그 프로필들이 가리키는 부서·직급·직책만.
 * ID 를 채운 프로필은 ID 로, 아직 안 채운 예전 프로필은 이름 칸으로 찾는다(scope.js storedIds 와 같은 규칙).
 */
async function mastersOf(dbs, DB, profiles, log) {
  const hasIds = (p) => Boolean(p.deptId || p.positionId || p.jobTitleId);
  const withIds = profiles.filter(hasIds);
  const legacy = profiles.filter((p) => !hasIds(p));
  const pick = async (collection, idKey, nameKey) => {
    const [byId, byName] = await Promise.all([
      listWhereIn(dbs, DB, collection, '$id', withIds.map((p) => p[idKey]), log),
      listWhereIn(dbs, DB, collection, 'name', legacy.map((p) => p[nameKey]), log),
    ]);
    return [...byId, ...byName];
  };
  const [depts, positions, jobTitles] = await Promise.all([
    pick('departments', 'deptId', 'dept'),
    pick('positions', 'positionId', 'position'),
    pick('jobTitles', 'jobTitleId', 'jobTitle'),
  ]);
  return { depts, positions, jobTitles };
}

/**
 * 요청자의 열람 범위를 정하는 데 필요한 것만 조회한다.
 *
 * 예전에는 요청마다 직원·계정·인명관리·부서·직급·직책을 **전량** 받아 그 안에서 찾았다. 화면이 열릴 때 요청
 * 4~5개가 한꺼번에 오면 같은 전량 조회가 30번 넘게 몰려 일부가 30초 동기 실행 한도에 걸려 실패했다
 * (운영 2026-10-29 13시대: 조회 77건 중 54건). 판정 규칙은 그대로 두고, 각 단계에 걸리는 문서만 조건으로 묻는다.
 *   - 일반 사원: 내 계정·내 인명관리·내 소속 기준정보·내 이름의 직원·임원/운영자 매핑
 *   - 부서장: 위 + 내가 맡은 부서, 그 부서의 인명관리·계정·직원
 * 직원(employees)과는 예전처럼 이름이 같은지로 잇는다(이름 앞뒤 공백까지 같아야 한다).
 */
/**
 * 새 권한 체계(authRoles·authAssignments)로 정한 열람 범위. 역할이 없거나(옮기기 전) 못 읽으면 null — 예전 규칙으로 간다.
 * 판정은 authz.js(웹 앱 판정 엔진과 같은 규칙)가 하고, 여기서는 범위 안 부서의 직원을 찾는다.
 */
async function authzViewerScope(dbs, DB, me, aff, myEmployees, myEmpId, myName, log) {
  /*
    전량 조회는 하지 않는다(요청이 몰리면 30초 한도에 걸린다 — caps-ingest-read.test). 판정에 쓰이는 것만 조건으로 묻는다.
    역할은 종류 조건으로 전부(웹 앱처럼 하나라도 있으면 새 체계), 지정은 열람을 주는 역할 것만,
    부서는 내 부서·겸직·맡은 부서·지정에 나온 부서와 그 하위 부서만, 직급은 직급 지정이 있을 때 그 직급과 내 직급만.
  */
  let roleDocs;
  try {
    roleDocs = await listAll(dbs, DB, 'authRoles', [Query.equal('kind', ['super', 'base', 'custom'])], log);
  } catch (err) {
    // 서버가 바빠 못 읽은 것은 '역할 없음'이 아니다 — 예전 규칙으로 넘어가면 범위가 달라진다
    if (isReadBusy(err)) throw err;
    log(`authRoles 조회 스킵/실패 — 예전 규칙: ${err?.message || err}`);
    return null;
  }
  if (roleDocs.length === 0) return null;
  const roles = roleDocs.map(toRole);
  const viewRoleIds = roles.filter((r) => r.use && r.kind !== 'base' && givesCommuteView(r)).map((r) => r.id);
  const assignments = (viewRoleIds.length ? await listWhereIn(dbs, DB, 'authAssignments', 'roleId', viewRoleIds, log) : []).map(toAssignment);
  const user = toUser(me, aff);

  const deptById = new Map();
  const keep = (docs) => {
    const fresh = [];
    for (const d of docs) {
      const x = toDept(d);
      if (!deptById.has(x.id)) {
        deptById.set(x.id, { x, raw: d });
        fresh.push(x.id);
      }
    }
    return fresh;
  };
  const seedIds = [
    user.deptId,
    ...user.assignments.map((a) => a?.deptId),
    ...assignments.filter((a) => a.targetType === 'DEPT').map((a) => a.targetId),
    ...assignments.flatMap((a) => (a.scopeType === 'DEPTS' ? a.scopeDeptIds : [])),
  ];
  const [byIds, byDeptName, headed] = await Promise.all([
    listWhereIn(dbs, DB, 'departments', '$id', seedIds, log),
    listWhereIn(dbs, DB, 'departments', 'name', [user.dept], log),
    listAll(dbs, DB, 'departments', [Query.equal('headUserId', me.id)], log),
  ]);
  // 하위 부서 — 아는 부서들의 자식을 더 나오지 않을 때까지(부서 단계만큼만 묻는다)
  for (let frontier = keep([...byIds, ...byDeptName, ...headed]); frontier.length; ) {
    frontier = keep(await listWhereIn(dbs, DB, 'departments', 'parentId', frontier, log));
  }
  const positionTargets = assignments.filter((a) => a.targetType === 'POSITION').map((a) => a.targetId);
  const posDocs = positionTargets.length
    ? [
        ...(await listWhereIn(dbs, DB, 'positions', '$id', positionTargets, log)),
        ...(await listWhereIn(dbs, DB, 'positions', 'name', [user.position], log)),
      ]
    : [];
  const deptDocs = [...deptById.values()].map((v) => v.raw);
  const org = { depts: [...deptById.values()].map((v) => v.x), positions: posDocs.map(toPosition) };
  const sc = commuteScopeFromAuthz({ user, roles, assignments, org });
  const uid = me.id;
  if (sc.all) {
    log(`scope uid=${uid} kind=admin (authz 전사) empId=${myEmpId ?? '(없음)'}`);
    return { empIds: null, kind: 'admin', deptNames: [], myEmpId, myName };
  }
  if (sc.deptIds.size === 0) {
    const empIds = new Set(myEmployees.map((e) => Number(e.empId)));
    log(`scope uid=${uid} kind=self (authz) 대상 ${empIds.size}명 empId=${myEmpId ?? '(없음)'}`);
    return { empIds, kind: 'self', deptNames: [], myEmpId, myName };
  }
  const deptIds = [...sc.deptIds];
  const deptNames = org.depts.filter((d) => sc.deptIds.has(d.id)).map((d) => d.name);
  // 범위 안 부서의 인명관리 — 부서 ID 로만 찾는다(이름 칸은 옛 사본)
  const profiles = await listWhereIn(dbs, DB, 'employeeProfiles', 'deptId', deptIds, log);
  const memberIds = memberUserIds(profiles, deptIds, { depts: deptDocs, positions: [], jobTitles: [] });
  memberIds.add(uid);
  const members = await listWhereIn(dbs, DB, 'users', 'id', [...memberIds], log);
  const employees = await listWhereIn(dbs, DB, 'employees', 'name', members.map((u) => String(u.name).trim()), log);
  const empIds = new Set(employees.map((e) => Number(e.empId)));
  log(`scope uid=${uid} kind=head (authz) 부서=${deptNames.join(',')} 대상 ${empIds.size}명 empId=${myEmpId ?? '(없음)'}`);
  return { empIds, kind: 'head', deptNames, myEmpId, myName };
}

async function resolveViewerScope(dbs, DB, uid, log) {
  const [me, myProfiles, execMappings] = await Promise.all([
    dbs.listDocuments(DB, 'users', [Query.equal('id', uid), Query.limit(1)]).then((r) => r.documents[0]),
    dbs.listDocuments(DB, 'employeeProfiles', [Query.equal('userId', uid), Query.limit(1)]).then((r) => r.documents),
    // EXEC(임원)·OPERATOR(시스템 관리자) 매핑. 못 읽으면 이 단계만 건너뛴다
    dbs
      .listDocuments(DB, 'roleMappings', [Query.equal('roleCode', ['EXEC', 'OPERATOR']), Query.limit(100)])
      .then((r) => r.documents)
      .catch((err) => {
        if (isReadBusy(err)) throw err;
        log(`roleMappings 조회 스킵/실패: ${err?.message || err}`);
        return [];
      }),
  ]);
  const myName = me ? String(me.name).trim() : '';

  // 소속은 인명관리(기준정보 ID)로 판단한다 — 계정의 dept·position·jobTitle 칸은 옛 사본이라 보지 않는다.
  const [masters, myEmployees] = await Promise.all([
    mastersOf(dbs, DB, myProfiles, log),
    myName ? listWhereIn(dbs, DB, 'employees', 'name', [myName], log) : [],
  ]);
  const aff = affiliationOf(uid, myProfiles, masters);
  const myEmpId = myEmployees.length > 0 ? Number(myEmployees[0].empId) : null;

  // 0. 새 권한 체계로 옮겼으면(authRoles 에 역할이 있으면) 그것만 본다 — 화면과 같은 판정. 아래 예전 규칙은 쓰지 않는다
  if (me) {
    const viaAuthz = await authzViewerScope(dbs, DB, me, aff, myEmployees, myEmpId, myName, log);
    if (viaAuthz) return viaAuthz;
  }

  // 1. roleMappings 컬렉션에서 EXEC(임원) 또는 OPERATOR(시스템 관리자) 매핑 검사
  if (execMappings.some((m) => matchesExecMapping(m, { uid, empNo: me?.empNo, myName, aff }))) {
    log(`scope uid=${uid} kind=admin (roleMappings EXEC/OPERATOR matched) empId=${myEmpId ?? '(없음)'}`);
    return { empIds: null, kind: 'admin', deptNames: [], myEmpId, myName };
  }

  // 2. 직급/직책에 임원 명칭 포함 또는 레거시 화이트리스트
  if (FULL_ACCESS_USER_IDS.has(uid) || hasFullAccessTitle(aff)) {
    log(`scope uid=${uid} kind=admin (title/whitelist matched) empId=${myEmpId ?? '(없음)'}`);
    return { empIds: null, kind: 'admin', deptNames: [], myEmpId, myName };
  }
  if (!me) return { empIds: new Set(), kind: 'self', deptNames: [], myEmpId: null, myName: '' };

  // 3. 부서장이면 맡은 부서(인명관리 부서 ID 기준) 소속 전원, 아니면 나 하나.
  const headed = await listAll(dbs, DB, 'departments', [Query.equal('headUserId', uid)], log);
  const { deptIds, deptNames } = headDepts({ uid, aff, depts: headed, me });
  if (deptIds.length === 0) {
    const empIds = new Set(myEmployees.map((e) => Number(e.empId)));
    log(`scope uid=${uid} kind=self 부서=- 대상 ${empIds.size}명 empId=${myEmpId ?? '(없음)'}`);
    return { empIds, kind: 'self', deptNames: [], myEmpId, myName };
  }

  // 맡은 부서의 인명관리 — 부서 ID 로만 찾는다(이름 칸은 옛 사본)
  const profiles = await listWhereIn(dbs, DB, 'employeeProfiles', 'deptId', deptIds, log);
  const headedMasters = { depts: [...headed, ...masters.depts], positions: [], jobTitles: [] };
  const memberIds = memberUserIds(profiles, deptIds, headedMasters);
  const members = await listWhereIn(dbs, DB, 'users', 'id', [...memberIds], log);
  const memberNames = members.map((u) => String(u.name).trim());
  const employees = await listWhereIn(dbs, DB, 'employees', 'name', memberNames, log);

  const empIds = new Set(employees.map((e) => Number(e.empId)));
  log(`scope uid=${uid} kind=head 부서=${deptNames.join(',')} 대상 ${empIds.size}명 empId=${myEmpId ?? '(없음)'}`);
  return { empIds, kind: 'head', deptNames, myEmpId, myName };
}

/** 한 번에 가져올 수 있는 상한. Appwrite `limit`의 최댓값이다. */
const PAGE = 100;

/**
 * 전량 조회 — 커서로 끝까지 넘긴다.
 *
 * `limit`만 크게 잡으면 그 수를 넘긴 순간부터 **조용히 잘린다.** 직원이 늘면 목록 끝사람이
 * 아무 표시 없이 사라지고, 근태는 "그날 안 온 사람"과 구분이 안 된다. 잘림을 만들지 않는다.
 * 안전장치로 상한을 둔다 — 넘으면 잘린 사실을 로그에 남긴다.
 */
async function listAll(dbs, DB, collection, queries, log, cap = 5000) {
  const out = [];
  let cursor = null;
  for (;;) {
    const page = await dbs.listDocuments(DB, collection, [
      ...queries,
      Query.limit(PAGE),
      ...(cursor ? [Query.cursorAfter(cursor)] : []),
    ]);
    out.push(...page.documents);
    if (page.documents.length < PAGE) break;
    if (out.length >= cap) {
      log(`⚠ ${collection} 조회가 상한(${cap})에 걸려 잘렸다. 화면이 전부를 보여주지 못한다.`);
      break;
    }
    cursor = page.documents[page.documents.length - 1].$id;
  }
  return out;
}

/** 근태 한 줄 — 화면에 내려주는 모양(조회 요청 모두 같다). */
const toRecord = (d) => ({
  empId: Number(d.empId),
  date: String(d.date),
  inAt: d.inAt ?? null,
  outAt: d.outAt ?? null,
  basicMin: Number(d.basicMin ?? 0),
  overMin: Number(d.overMin ?? 0),
  nightMin: Number(d.nightMin ?? 0),
  lateMin: Number(d.lateMin ?? 0),
  totalMin: Number(d.totalMin ?? 0),
  status: String(d.status || 'unknown'),
});

/** 열람 범위 중 화면에 알려줄 것 */
const viewerOf = (scope) => ({ empId: scope.myEmpId, name: scope.myName, kind: scope.kind, deptNames: scope.deptNames });

const canSeeIn = (scope) => (empId) => scope.empIds === null || scope.empIds.has(Number(empId));

/** 볼 수 있는 직원. 관리자만 전 직원을 받는다. 나머지는 볼 수 있는 사번만 묻는다(대개 본인 1명). */
async function readEmployees(dbs, DB, scope, log) {
  const rows = scope.empIds === null
    ? await listAll(dbs, DB, 'employees', [], log)
    : (await listWhereIn(dbs, DB, 'employees', 'empId', [...scope.empIds], log)).filter((d) => canSeeIn(scope)(d.empId));
  return rows.map((d) => ({
    empId: Number(d.empId),
    name: String(d.name ?? ''),
    active: Boolean(d.active),
    retireDate: d.retireDate ?? null,
  }));
}

/**
 * 한 직원의 한 달. 권한 확인은 부르는 쪽이 한다.
 * `idx_empId_date`를 그대로 타는 질의다. 전건을 받아 화면에서 거르면 근태처럼
 * 직원×일수로 늘어나는 데이터에서 조회 상한에 먼저 걸린다.
 */
async function readMonth(dbs, DB, empId, month, log) {
  const rows = await listAll(dbs, DB, 'attendance', [
    Query.equal('empId', empId),
    Query.greaterThanEqual('date', `${month}-01`),
    Query.lessThanEqual('date', `${month}-31`),
  ], log);
  return rows.map(toRecord);
}

/**
 * 한 달치 전 직원 중 볼 수 있는 것. 직원 수 × 일수라 셋 중 가장 크다(300명이면 6천 건대). 그래도
 * 커서로 전량을 가져온다 — 집계 화면에서 잘리면 합계가 조용히 틀린다.
 */
async function readMonthAll(dbs, DB, scope, month, log) {
  const rows = await listAll(dbs, DB, 'attendance', [
    Query.greaterThanEqual('date', `${month}-01`),
    Query.lessThanEqual('date', `${month}-31`),
  ], log, 20000);
  return rows.filter((d) => canSeeIn(scope)(d.empId)).map(toRecord);
}

/**
 * 그룹웨어 화면의 근태 조회.
 *
 * 신원은 `widdy-login`이 발급한 서명 토큰에서만 나온다. 본문의 사용자 ID를 믿으면 아무나
 * 남의 근태를 열 수 있다. 검증 실패는 익명 강등이 아니라 401이다.
 *
 * ⚠ 지금은 **인증된 사용자면 전 직원 근태를 조회할 수 있다.** `userMap`(empId↔uid)이 비어
 * 있어 "내 근태"를 가릴 근거가 없기 때문이다. 매핑이 채워지면 여기서 본인·관리자만 통과하게
 * 좁혀야 한다 — 그 전까지는 화면 노출 범위로 관리한다.
 */
async function handleAppRead({ req, res, log, error, endpoint, projectId, apiKey, DB }) {
  let body;
  try {
    // 빈 본문에서 bodyJson은 접근하는 순간 던진다. 새면 본문 없는 500이 되고 호출부가 성공으로 오해한다.
    body = req.bodyJson || {};
  } catch {
    return readFail(res, 'INVALID_INPUT', '요청을 읽지 못했습니다.', 400);
  }

  const uid = resolveUserId(body);
  const action = String(body.action || '(없음)');
  log(`read action=${action} uid=${uid || '(미인증)'} endpoint=${endpoint}`);
  if (!uid) return readFail(res, 'UNAUTHORIZED', '로그인이 필요합니다. 다시 로그인해 주세요.', 401);

  const payload = body.payload || {};
  const dbs = reads.wrap(new Databases(new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey)));

  try {
    /*
      볼 수 있는 범위를 **서버에서** 정한다. 화면이 보내는 값으로 정하면 요청을 고쳐 남의
      근태를 열 수 있다. null이면 제한 없음(관리자).
    */
    const scope = await resolveViewerScope(dbs, DB, uid, log);
    const canSee = canSeeIn(scope);

    switch (action) {
      /*
        화면이 자기 권한을 스스로 판정하지 않게 서버가 알려준다. 같은 규칙을 프런트에
        복제해 두면 언젠가 한쪽만 바뀌어 어긋난다 — 판정은 여기 한 곳에만 둔다.
        `empId`는 "내 근태"가 쓸 본인 사번이고, 이름이 안 맞으면 null이다.
      */
      case 'viewerScope': {
        return res.json({ data: viewerOf(scope) });
      }

      case 'listEmployees': {
        return res.json({ data: await readEmployees(dbs, DB, scope, log) });
      }

      case 'listMonth': {
        const empId = Number(payload.empId);
        const month = String(payload.month || '');
        if (!Number.isInteger(empId) || !/^\d{4}-\d{2}$/.test(month)) {
          return readFail(res, 'INVALID_INPUT', '사번과 조회 월(YYYY-MM)이 필요합니다.', 400);
        }
        if (!canSee(empId)) return readFail(res, 'FORBIDDEN', '이 직원의 근태를 볼 권한이 없습니다.', 403);
        return res.json({ data: await readMonth(dbs, DB, empId, month, log) });
      }

      case 'listDay': {
        const date = String(payload.date || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          return readFail(res, 'INVALID_INPUT', '조회 날짜(YYYY-MM-DD)가 필요합니다.', 400);
        }
        /*
          하루치 전 직원. `idx_empId_date`는 empId가 앞이라 날짜만으로는 못 탄다 —
          `idx_date`를 따로 둔다(프로비저닝 스크립트 참조).
          직원이 몇 명이든 전량을 가져온다 — 잘리면 "그날 안 온 사람"과 구분이 안 된다.
        */
        const rows = (await listAll(dbs, DB, 'attendance', [Query.equal('date', date)], log)).filter((d) => canSee(d.empId));
        return res.json({ data: rows.map(toRecord) });
      }

      case 'listMonthAll': {
        const month = String(payload.month || '');
        if (!/^\d{4}-\d{2}$/.test(month)) {
          return readFail(res, 'INVALID_INPUT', '조회 월(YYYY-MM)이 필요합니다.', 400);
        }
        return res.json({ data: await readMonthAll(dbs, DB, scope, month, log) });
      }

      /*
        화면을 열 때 필요한 것을 한 번에 — 내 열람 범위·볼 수 있는 직원·내 한 달(·관리자면 전 직원 한 달).
        따로 부르면 요청 4~5개가 동시에 서버 작업자를 붙잡고 기다려, 함수가 DB 를 읽을 작업자가 모자라
        30초씩 멈췄다(개발 서버 실측: DB 를 읽는 동기 실행 동시 8개는 0.2초, 16개는 7개가 30초 멈춤.
        DB 를 안 읽는 실행은 24개도 0.2초). 응답 내용은 각 요청과 같다.
        myMonth: 내 사번을 모르거나 볼 수 없으면 null. monthAll: includeAll 이 아니면 null.
      */
      case 'bootstrap': {
        const month = String(payload.month || '');
        if (!/^\d{4}-\d{2}$/.test(month)) {
          return readFail(res, 'INVALID_INPUT', '조회 월(YYYY-MM)이 필요합니다.', 400);
        }
        const myEmpId = scope.myEmpId;
        const [employees, myMonth, monthAll] = await Promise.all([
          readEmployees(dbs, DB, scope, log),
          myEmpId !== null && canSee(myEmpId) ? readMonth(dbs, DB, myEmpId, month, log) : null,
          payload.includeAll ? readMonthAll(dbs, DB, scope, month, log) : null,
        ]);
        return res.json({ data: { viewer: viewerOf(scope), employees, myMonth, monthAll } });
      }

      default:
        return readFail(res, 'UNKNOWN_ACTION', `알 수 없는 요청입니다: ${action}`, 400);
    }
  } catch (e) {
    // 서버가 바빠 되묻기가 제한 시간을 넘겼다 — 붙잡고 기다리지 않고 바로 돌려보낸다(화면이 한 번 다시 묻는다)
    if (isReadBusy(e)) {
      log(`read action=${action} busy`);
      return readFail(res, 'BUSY', '근태 서버가 잠시 바쁩니다. 잠시 후 다시 시도해 주세요.', 503);
    }
    // 원문에는 컬렉션·키 정보가 섞일 수 있어 로그에만 남긴다.
    error(`caps read(${action}): ${e?.message || e}`);
    return readFail(res, 'INTERNAL', '근태 조회 중 오류가 발생했습니다.', 500);
  }
}

export default async ({ req, res, log, error }) => {
  if (req.method !== 'POST') {
    return res.json({ ok: false, error: 'method_not_allowed' }, 405);
  }

  /*
    ⚠ Appwrite가 주입하는 `APPWRITE_FUNCTION_API_ENDPOINT`는 평문 http다. 서버가 https로
    301 하면서 POST가 GET으로 바뀌어 문서 생성이 조용히 목록 조회로 둔갑한다(예외도 안 난다).
    메일 Function에서 며칠을 태운 함정이라 여기서도 https를 우선하고 마지막에 강제한다.
  */
  const endpoint = normalizeEndpoint(process.env.APPWRITE_ENDPOINT || process.env.APPWRITE_FUNCTION_API_ENDPOINT);
  const projectId = process.env.APPWRITE_FUNCTION_PROJECT_ID || process.env.APPWRITE_PROJECT_ID;
  const apiKey = req.headers['x-appwrite-key'] || process.env.APPWRITE_API_KEY;
  const DB = process.env.APPWRITE_DATABASE_ID || 'workfit';

  /*
    두 종류의 호출이 한 함수로 들어온다.

    - 사내 에이전트의 **적재**: HMAC 서명 헤더를 붙인다(아래 기존 경로)
    - 그룹웨어 화면의 **조회**: `widdy-login`이 발급한 토큰을 본문에 싣는다

    서명 헤더 유무로 가른다. 조회를 같은 함수에 두는 이유는 배포·시크릿·DB 접근을 한 벌로
    유지하기 위해서다. 근태 컬렉션은 서버 전용 권한이라 브라우저가 직접 못 읽는다 —
    이 조회 경로가 유일한 통로다.
  */
  if (!req.headers['x-caps-signature']) {
    return handleAppRead({ req, res, log, error, endpoint, projectId, apiKey, DB });
  }

  // 서명 대상은 파싱 전 원문이다. req.bodyRaw를 쓰고 절대 재직렬화하지 않는다.
  const rawBody = req.bodyRaw ?? '';
  const verdict = verifyRequest(
    process.env.CAPS_INGEST_SECRET ?? '',
    req.headers['x-caps-timestamp'],
    req.headers['x-caps-signature'],
    rawBody,
    Math.floor(Date.now() / 1000),
  );
  if (verdict !== 'ok') {
    // 401 본문은 최소화한다 — 서명이 왜 틀렸는지는 공격자에게도 힌트가 된다.
    log(`unauthorized: ${verdict}`);
    return res.json({ ok: false, error: 'unauthorized' }, 401);
  }

  let parsedJson;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return res.json({ ok: false, error: 'invalid_payload', detail: 'body is not valid JSON' }, 400);
  }

  const parsed = payloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return res.json({ ok: false, error: 'invalid_payload', detail: formatIssue(parsed.error) }, 400);
  }

  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  // 읽기·쓰기 한 번마다 제한 시간 — 서버가 막히면 한도까지 붙잡히지 않고 실패로 끝난다(다음 전송이 채운다)
  const dbs = withCallTimeout(new Databases(client));

  try {
    const upserted = await storePayload(dbs, DB, parsed.data, new Date(), log);
    log(`ingested ${JSON.stringify(upserted)}`);
    return res.json({ ok: true, upserted });
  } catch (e) {
    if (isReadBusy(e)) {
      log('ingest busy');
      return res.json({ ok: false, error: 'busy' }, 503);
    }
    error(`ingest failed: ${e.message}`);
    // 실패 사유를 syncMeta에 남긴다(계약 §4). 이것마저 실패하면 응답만 남긴다.
    try {
      await upsert(dbs, DB, 'syncMeta', 'caps', { lastError: e.message }, log);
    } catch {
      /* noop — 대응은 5xx를 본 에이전트의 재시도가 한다. */
    }
    return res.json({ ok: false, error: 'internal' }, 500);
  } finally {
    // 적재로 바뀐 것은 조회가 기억해 둔 사본을 버린다 — 새 기록이 바로 보인다
    reads.clear(['employees', 'attendance', 'holidays']);
  }
};
