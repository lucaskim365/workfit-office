#!/usr/bin/env node
/**
 * 운영 → 개발: 사용자·조직 정보만 복사(개인정보·알림 토큰·비밀번호는 가려서).
 *
 *   node scripts/copy-prod-org-to-dev.mjs              # 미리 보기(아무것도 쓰지 않음)
 *   node scripts/copy-prod-org-to-dev.mjs --apply      # 개발 DB 에 실제 반영
 *   node scripts/copy-prod-org-to-dev.mjs --restore <백업.json>   # 개발 DB 를 복사 전 상태로 되돌림
 *
 * ── 운영 보호 ──────────────────────────────────────────────
 *  · 운영은 읽기만 한다. 운영 호출은 prodGet() 하나뿐이고 GET 으로 고정, 경로도 컬렉션 읽기만 허용한다.
 *  · 쓰기(만들기·지우기·함수 설정)는 devRequest() 하나로만 하고, 매번 개발 프로젝트 ID 인지 확인한다.
 *    개발 프로젝트 ID 가 운영 ID 와 같거나 기대한 개발 ID 가 아니면 시작하지 않는다.
 *
 * ── 개발에 넣기 전에 바꾸는 것 ──────────────────────────────
 *  · 알림 토큰(fcmToken·fcmTokens·fcmTokensRecall 등 이름에 fcm/token 이 든 칸) 비움 — 실제 휴대폰으로 알림이 가지 않게
 *  · 비밀번호 → 개발 공용 비밀번호(DEV_COMMON_PASSWORD, 기본 mes1234)
 *  · 주민번호·전화·주소·개인 이메일·비상 연락처 비움
 *  · 직인·서명·사진 주소 비움(운영 파일을 개발에서 지우거나 실제 직인을 찍지 않게), 열린 대화방 비움
 *
 * ── 개발에서 하는 일 ────────────────────────────────────────
 *  1) 개발의 대상 컬렉션 현재 문서를 백업 파일로 저장
 *  2) 알림 발송·일정 알림 함수를 잠시 끔(끝나면 원래대로)
 *  3) 대상 컬렉션 문서를 모두 지우고, 가린 운영 문서를 같은 ID 로 만든다
 *  4) 확인 — 문서 수, 토큰·주민번호가 남지 않았는지
 *  결재 문서·서식·업무계획·메신저 등 다른 컬렉션은 건드리지 않는다.
 *  개발의 마스터 계정(admin)은 지우지도 덮어쓰지도 않는다(KEEP_DEV).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PROD_PROJECT_ID = '6a6bf85e002acb7f71d6';
const DEV_PROJECT_ID = '6a8288390007f641306d';
const DATABASE_ID = 'workfit';

/** 옮길 컬렉션 — 사용자·조직·인사 정보만 */
const COLLECTIONS = [
  'users',
  'departments',
  'departmentMembers',
  'positions',
  'jobTitles',
  'roleGroups',
  'roleMappings',
  'employeeProfiles',
  'attendanceTargets',
  'birthdaySettings',
];

/**
 * 개발에만 있고 그대로 둘 문서 — 지우지도 덮어쓰지도 않는다.
 * admin: 개발의 마스터 계정(운영에는 없음, 잠금 복구용). users 에만 있다.
 */
const KEEP_DEV = { users: new Set(['admin']) };

/** 옮기는 동안 끌 개발 함수 — 알림을 보내는 것들 */
const PAUSE_FUNCTIONS = ['push-notifications', 'calendar-reminder'];

/** 컬렉션별로 비우거나 바꿀 칸(개발에 그 칸이 있을 때만) */
const MASKS = {
  users: (devPasswordHash) => ({
    password: devPasswordHash,
    fcmToken: '',
    fcmTokens: [],
    fcmTokensRecall: [],
    sealUrl: '',
    signUrl: '',
    photoUrl: '',
    photoThumbUrl: '',
    activeChatRoomId: null,
  }),
  employeeProfiles: () => ({
    rrn: null,
    phone: null,
    address: null,
    personalEmail: null,
    emergencyPhone: null,
  }),
};
/** 어느 컬렉션이든 이 이름의 칸은 비운다 — 새로 생긴 토큰 칸도 놓치지 않게 */
const ALWAYS_EMPTY = /fcm|token/i;

// ── 설정 읽기 ───────────────────────────────────────────────
function readEnv() {
  const path = resolve(process.cwd(), '.env.local');
  if (!existsSync(path)) throw new Error('.env.local 이 없습니다 — 저장소 폴더에서 실행하세요.');
  const map = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?/.exec(line);
    if (m) map[m[1]] = m[2].trim();
  }
  return map;
}

const env = readEnv();
const ENDPOINT = (env.VITE_APPWRITE_ENDPOINT || '').replace(/\/$/, '');
const devProject = env.APPWRITE_PROJECT_ID_DEV || env.VITE_APPWRITE_PROJECT_ID;
const devKey = env.APPWRITE_API_KEY_DEV || env.APPWRITE_API_KEY;
const prodKey = env.APPWRITE_API_KEY_PROD;

if (!ENDPOINT || !devProject || !devKey || !prodKey) throw new Error('.env.local 에 endpoint·개발 프로젝트·개발 키·운영 키가 모두 있어야 합니다.');
if (devProject === PROD_PROJECT_ID) throw new Error('개발 프로젝트 ID 가 운영 ID 입니다 — 중단합니다.');
if (devProject !== DEV_PROJECT_ID) throw new Error(`개발 프로젝트 ID 가 예상(${DEV_PROJECT_ID})과 다릅니다(${devProject}) — 중단합니다.`);
if (devKey === prodKey) throw new Error('개발 키와 운영 키가 같습니다 — 중단합니다.');

const q = (method, values) => encodeURIComponent(JSON.stringify({ method, values }));

// ── 운영: 읽기 전용 ──────────────────────────────────────────
/** 운영 호출은 이것 하나뿐 — GET 고정, 컬렉션 읽기 경로만 */
async function prodGet(path) {
  if (!/^\/databases\/workfit\/collections\/[A-Za-z0-9_]+(\/documents(\?.*)?)?$/.test(path)) {
    throw new Error(`운영 읽기 경로가 아닙니다: ${path}`);
  }
  const res = await fetch(ENDPOINT + path, {
    method: 'GET',
    headers: { 'X-Appwrite-Project': PROD_PROJECT_ID, 'X-Appwrite-Key': prodKey },
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`운영 읽기 실패 ${res.status} ${path}: ${body.message}`);
  return body;
}

// ── 개발: 읽기·쓰기 ─────────────────────────────────────────
async function devRequest(method, path, body) {
  // 한 번 더 — 어떤 경우에도 운영 프로젝트로 쓰지 않는다
  if (devProject === PROD_PROJECT_ID) throw new Error('운영으로 쓰기 시도 — 중단');
  const res = await fetch(ENDPOINT + path, {
    method,
    headers: { 'X-Appwrite-Project': devProject, 'X-Appwrite-Key': devKey, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return {};
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`개발 ${method} 실패 ${res.status} ${path}: ${json.message}`);
  return json;
}

async function listAll(get, coll) {
  const out = [];
  for (let off = 0; ; off += 100) {
    const d = await get(`/databases/${DATABASE_ID}/collections/${coll}/documents?queries[]=${q('limit', [100])}&queries[]=${q('offset', [off])}`);
    out.push(...d.documents);
    if (d.documents.length < 100) return out;
  }
}
const devGet = (path) => devRequest('GET', path);

const stripMeta = (doc) => Object.fromEntries(Object.entries(doc).filter(([k]) => !k.startsWith('$')));

/** 운영 문서 → 개발에 넣을 몸통: 개발에 있는 칸만, 가릴 칸은 가린다 */
function toDevBody(coll, doc, devKeys, devPasswordHash) {
  const body = {};
  for (const [k, v] of Object.entries(stripMeta(doc))) {
    if (!devKeys.has(k)) continue;
    body[k] = ALWAYS_EMPTY.test(k) ? (Array.isArray(v) ? [] : typeof v === 'string' ? '' : null) : v;
  }
  const mask = MASKS[coll]?.(devPasswordHash) ?? {};
  for (const [k, v] of Object.entries(mask)) if (devKeys.has(k)) body[k] = v;
  return body;
}

// ── 함수 잠시 끄기 ──────────────────────────────────────────
const FN_FIELDS = ['name', 'runtime', 'execute', 'events', 'schedule', 'timeout', 'enabled', 'logging', 'entrypoint', 'commands', 'scopes', 'buildSpecification', 'runtimeSpecification', 'deploymentRetention'];
async function setFunctionEnabled(fn, enabled) {
  const body = Object.fromEntries(FN_FIELDS.filter((k) => fn[k] !== undefined).map((k) => [k, fn[k]]));
  body.enabled = enabled;
  const after = await devRequest('PUT', `/functions/${fn.$id}`, body);
  // 끄고 켜는 것 말고는 바뀌면 안 된다
  for (const k of ['events', 'schedule', 'scopes', 'entrypoint', 'runtime', 'timeout']) {
    if (JSON.stringify(after[k]) !== JSON.stringify(fn[k])) throw new Error(`함수 ${fn.$id} 의 ${k} 가 바뀌었습니다 — 확인 필요`);
  }
  if (after.enabled !== enabled) throw new Error(`함수 ${fn.$id} 켜짐 상태가 바뀌지 않았습니다`);
}

// ── 개발 대상 컬렉션 비우고 채우기 ──────────────────────────
async function replaceDevCollection(coll, bodiesById) {
  const keep = KEEP_DEV[coll] ?? new Set();
  const current = await listAll(devGet, coll);
  for (const d of current) {
    if (keep.has(d.$id)) continue;
    await devRequest('DELETE', `/databases/${DATABASE_ID}/collections/${coll}/documents/${d.$id}`);
  }
  for (const [id, data] of bodiesById) {
    if (keep.has(id)) continue; // 남겨 둔 문서는 덮어쓰지 않는다
    await devRequest('POST', `/databases/${DATABASE_ID}/collections/${coll}/documents`, { documentId: id, data });
  }
}
/** 그 컬렉션에서 개발에 남겨 둔 문서 수 — 확인 때 운영 수에 더한다 */
const keptCount = (coll, devDocs) => devDocs.filter((d) => KEEP_DEV[coll]?.has(d.$id)).length;

async function devAttrKeys(coll) {
  const c = await devGet(`/databases/${DATABASE_ID}/collections/${coll}`);
  return { keys: new Set(c.attributes.filter((a) => a.status === 'available').map((a) => a.key)), required: c.attributes.filter((a) => a.required).map((a) => a.key) };
}

async function withFunctionsPaused(work) {
  const paused = [];
  try {
    for (const id of PAUSE_FUNCTIONS) {
      const fn = await devGet(`/functions/${id}`);
      if (fn.enabled) {
        await setFunctionEnabled(fn, false);
        paused.push(fn);
        console.log(`  개발 함수 끔: ${fn.name}`);
      }
    }
    return await work();
  } finally {
    for (const fn of paused) {
      try {
        await setFunctionEnabled(fn, true);
        console.log(`  개발 함수 다시 켬: ${fn.name}`);
      } catch (e) {
        console.error(`  ⚠ ${fn.name} 다시 켜기 실패 — 콘솔에서 켜 주세요: ${e.message}`);
      }
    }
  }
}

// ── 실행 ────────────────────────────────────────────────────
async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const restoreIdx = args.indexOf('--restore');

  if (restoreIdx >= 0) {
    const file = args[restoreIdx + 1];
    if (!file || !existsSync(file)) throw new Error('되돌릴 백업 파일 경로를 주세요.');
    const backup = JSON.parse(readFileSync(file, 'utf8'));
    if (backup.devProject !== DEV_PROJECT_ID) throw new Error('개발 프로젝트 백업이 아닙니다.');
    console.log(`개발 DB 를 백업(${backup.takenAt})으로 되돌립니다.`);
    await withFunctionsPaused(async () => {
      for (const coll of COLLECTIONS) {
        const docs = backup.collections[coll] ?? [];
        const { keys } = await devAttrKeys(coll);
        const bodies = new Map(docs.map((d) => [d.$id, Object.fromEntries(Object.entries(stripMeta(d)).filter(([k]) => keys.has(k)))]));
        await replaceDevCollection(coll, bodies);
        console.log(`  ${coll}: ${bodies.size}건 되돌림`);
      }
    });
    return;
  }

  const devPassword = env.DEV_COMMON_PASSWORD || process.env.DEV_COMMON_PASSWORD || 'mes1234';
  const devPasswordHash = createHash('sha256').update(devPassword).digest('hex');

  console.log(apply ? '■ 반영 모드 — 개발 DB 에 씁니다(운영은 읽기만)' : '■ 미리 보기 — 아무것도 쓰지 않습니다(반영은 --apply)');
  const plan = [];
  for (const coll of COLLECTIONS) {
    const prodDocs = await listAll(prodGet, coll);
    const devDocs = await listAll(devGet, coll);
    const { keys, required } = await devAttrKeys(coll);
    const prodKeys = new Set(prodDocs.flatMap((d) => Object.keys(stripMeta(d))));
    const dropped = [...prodKeys].filter((k) => !keys.has(k));
    // 남겨 둘 ID 가 운영에도 있으면 개발 것을 그대로 둔다(운영 문서는 넣지 않음)
    const bodies = new Map(prodDocs.filter((d) => !KEEP_DEV[coll]?.has(d.$id)).map((d) => [d.$id, toDevBody(coll, d, keys, devPasswordHash)]));
    const kept = keptCount(coll, devDocs);
    const missingRequired = [...bodies.values()].filter((b) => required.some((k) => b[k] === undefined || b[k] === null || b[k] === '')).length;
    plan.push({ coll, prodDocs, devDocs, bodies });
    console.log(
      `  ${coll.padEnd(18)} 개발 ${String(devDocs.length).padStart(4)}건 → ${bodies.size + kept}건(운영 ${bodies.size}${kept ? ` + 개발에 남김 ${kept}` : ''})` +
        (dropped.length ? ` · 개발에 없는 칸이라 빠짐: ${dropped.join(', ')}` : '') +
        (missingRequired ? ` · ⚠ 필수 칸 빈 문서 ${missingRequired}건` : ''),
    );
  }

  // 가렸는지 스스로 확인 — 하나라도 남으면 반영하지 않는다
  const users = plan.find((p) => p.coll === 'users');
  const leakedToken = [...users.bodies.values()].filter((b) => (b.fcmTokens?.length ?? 0) > 0 || b.fcmToken || (b.fcmTokensRecall?.length ?? 0) > 0).length;
  const realPassword = [...users.bodies.values()].filter((b) => b.password && b.password !== devPasswordHash).length;
  const profiles = plan.find((p) => p.coll === 'employeeProfiles');
  const leakedPii = [...profiles.bodies.values()].filter((b) => b.rrn || b.phone || b.address || b.personalEmail || b.emergencyPhone).length;
  const leakedFile = [...users.bodies.values()].filter((b) => b.sealUrl || b.signUrl || b.photoUrl || b.photoThumbUrl).length;
  console.log(`  가림 확인: 토큰 남은 사용자 ${leakedToken} · 실제 비밀번호 ${realPassword} · 개인정보 남은 인사 정보 ${leakedPii} · 파일 주소 남은 사용자 ${leakedFile}`);
  if (leakedToken || realPassword || leakedPii || leakedFile) throw new Error('가리지 못한 값이 있습니다 — 반영하지 않습니다.');

  if (!apply) {
    console.log(`\n개발 로그인 비밀번호는 모두 "${devPassword}" 가 됩니다. 반영하려면 --apply 를 붙여 다시 실행하세요.`);
    return;
  }

  // 1) 개발 현재 문서 백업
  const backupFile = join(tmpdir(), `workfit-dev-org-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(
    backupFile,
    JSON.stringify({ devProject: DEV_PROJECT_ID, takenAt: new Date().toISOString(), collections: Object.fromEntries(plan.map((p) => [p.coll, p.devDocs])) }, null, 1),
  );
  console.log(`  개발 백업: ${backupFile}`);

  // 2)·3) 함수 끄고 바꿔 넣기
  await withFunctionsPaused(async () => {
    for (const p of plan) {
      await replaceDevCollection(p.coll, p.bodies);
      console.log(`  ${p.coll}: ${p.bodies.size}건 넣음`);
    }
  });

  // 4) 확인
  let ok = true;
  for (const p of plan) {
    const n = (await listAll(devGet, p.coll)).length;
    const want = p.bodies.size + keptCount(p.coll, p.devDocs);
    if (n !== want) { ok = false; console.error(`  ⚠ ${p.coll}: 개발 ${n}건 ≠ 기대 ${want}건`); }
  }
  const devUsers = (await listAll(devGet, 'users')).filter((u) => !KEEP_DEV.users.has(u.$id));
  const tokenLeft = devUsers.filter((u) => (u.fcmTokens?.length ?? 0) > 0 || u.fcmToken).length;
  const devProfiles = await listAll(devGet, 'employeeProfiles');
  const rrnLeft = devProfiles.filter((p) => p.rrn).length;
  if (tokenLeft || rrnLeft) { ok = false; console.error(`  ⚠ 토큰 남음 ${tokenLeft} · 주민번호 남음 ${rrnLeft}`); }
  console.log(ok ? '\n완료 — 개발 DB 의 사용자·조직이 운영과 같아졌습니다(가린 칸 제외).' : '\n⚠ 확인에서 문제가 나왔습니다. 위 내용을 보고 필요하면 --restore 로 되돌리세요.');
  console.log(`되돌리기: node scripts/copy-prod-org-to-dev.mjs --restore "${backupFile}"`);
}

main().catch((e) => {
  console.error(`\n중단: ${e.message}`);
  process.exit(1);
});
