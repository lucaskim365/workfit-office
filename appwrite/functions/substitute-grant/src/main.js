/**
 * Appwrite Function — 휴일근무 사전 신청서를 근무 다음 날 실제 근태로 대체휴무 지급.
 * 설계: docs/superpowers/specs/2026-12-11-holiday-work-actual-substitute-design.md
 *
 * 매일 07:00(한국) 스케줄로만 돈다. 결재 문서(approvalDocs)는 읽기만 하고,
 * 원장(substituteHolidayLedger)에 줄을 넣고(줄 id 가 근거 문서라 두 번 들어가지 않음) 알림(notifications)을 만든다.
 * 알림이 만들어지면 push-notifications 함수가 휴대폰으로도 보낸다.
 *
 * 근태 찾기: 기안자 users.name = employees.name → empId → attendance `{empId}_{YYYYMMDD}`.
 * 근태가 아직 없으면 넣지 않고 다음 날 다시 본다(관리자 콘솔 › 연차 관리에 '지급 대기'로 보인다).
 *
 * 필요 env: APPWRITE_API_KEY(없으면 실행 키 헤더), APPWRITE_DATABASE_ID(기본 'workfit').
 */
import { Client, Databases, Query } from 'node-appwrite';
import { actualMinutesOf, kstDate, planDateOf, planGrants } from './grant.js';

const DB = process.env.APPWRITE_DATABASE_ID || 'workfit';
const PAGE = 100;
/** 근무일이 이만큼 지난 사전 신청서까지만 본다(결재 문서는 만든 때로 거른다) */
const LOOKBACK_DAYS = 180;

const INTERNAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|appwrite|traefik|.*\.local|.*\.internal)$/i;

/** 평문 http 엔드포인트를 https로 — holiday-sync 와 같음 */
function normalizeEndpoint(raw) {
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' || INTERNAL_HOST.test(url.hostname)) return raw;
    url.protocol = 'https:';
    return url.toString().replace(/\/$/, '');
  } catch {
    return raw;
  }
}

function databases(req) {
  const projectId = process.env.APPWRITE_FUNCTION_PROJECT_ID || process.env.APPWRITE_PROJECT_ID;
  const endpoint = normalizeEndpoint(process.env.APPWRITE_ENDPOINT || process.env.APPWRITE_FUNCTION_API_ENDPOINT);
  const key = process.env.APPWRITE_API_KEY || req.headers['x-appwrite-key'];
  return new Databases(new Client().setEndpoint(endpoint).setProject(projectId).setKey(key));
}

async function listAll(db, collection, queries) {
  const out = [];
  let cursor = null;
  for (;;) {
    const page = await db.listDocuments(DB, collection, [...queries, Query.limit(PAGE), ...(cursor ? [Query.cursorAfter(cursor)] : [])]);
    out.push(...page.documents);
    if (page.documents.length < PAGE) break;
    cursor = page.documents[page.documents.length - 1].$id;
  }
  return out;
}

/** 결재 문서 한 건 — payload(JSON)가 정본 */
function docOf(raw) {
  let payload = {};
  try {
    payload = typeof raw.payload === 'string' ? JSON.parse(raw.payload) : raw.payload || {};
  } catch {
    payload = {};
  }
  return {
    id: raw.id || raw.$id,
    docNo: raw.docNo ?? payload.docNo ?? '',
    docType: raw.docType ?? payload.docType ?? '',
    status: raw.status ?? payload.status ?? '',
    drafterId: raw.drafterId ?? payload.drafterId ?? '',
    fieldValues: payload.fieldValues || {},
  };
}

const LEDGER_KEYS = ['id', 'userId', 'kind', 'minutes', 'sourceDocId', 'sourceDocNo', 'workDate', 'expiresOn', 'workMinutes', 'createdAt', 'createdBy', 'note'];
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

export default async ({ req, res, log, error }) => {
  if (req.headers['x-appwrite-trigger'] !== 'schedule') return res.json({ ok: false, error: 'schedule_only' }, 403);

  const db = databases(req);
  const now = new Date();
  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86400_000).toISOString();

  const [rawDocs, rawLedger] = await Promise.all([
    listAll(db, 'approvalDocs', [Query.equal('status', ['완료', '시행대기']), Query.greaterThan('$createdAt', since)]),
    listAll(db, 'substituteHolidayLedger', []),
  ]);
  const docs = rawDocs.map(docOf).filter((d) => planDateOf(d) && planDateOf(d) < kstDate(now));
  const ledger = rawLedger.map((d) => pick(d, LEDGER_KEYS));

  // 기안자 → 이름 → CAPS 직원 번호 → 근태
  const drafterIds = [...new Set(docs.map((d) => d.drafterId).filter(Boolean))];
  const users = drafterIds.length ? await listAll(db, 'users', [Query.equal('id', drafterIds)]) : [];
  const nameOf = new Map(users.map((u) => [u.id, String(u.name ?? '').trim()]));
  const names = [...new Set([...nameOf.values()].filter(Boolean))];
  const employees = names.length ? await listAll(db, 'employees', [Query.equal('name', names)]) : [];
  const empIdOf = new Map(employees.map((e) => [String(e.name).trim(), Number(e.empId)]));

  const attendance = new Map();
  for (const doc of docs) {
    const empId = empIdOf.get(nameOf.get(doc.drafterId) ?? '');
    if (empId == null) continue;
    const id = `${empId}_${planDateOf(doc).replaceAll('-', '')}`;
    if (attendance.has(id)) continue;
    try {
      attendance.set(id, await db.getDocument(DB, 'attendance', id));
    } catch (e) {
      if (e?.code !== 404) throw e;
      attendance.set(id, null);
    }
  }
  const actualOf = (doc) => {
    const empId = empIdOf.get(nameOf.get(doc.drafterId) ?? '');
    if (empId == null) return null;
    return actualMinutesOf(attendance.get(`${empId}_${planDateOf(doc).replaceAll('-', '')}`));
  };

  const { entries, notices, waiting } = planGrants({ docs, ledger, actualOf, now });

  let written = 0;
  const wrote = new Set();
  for (const e of entries) {
    try {
      await db.createDocument(DB, 'substituteHolidayLedger', e.id, e);
      written++;
      wrote.add(e.id);
    } catch (err) {
      if (err?.code === 409) continue; // 이미 있음 — 다른 실행이 먼저 넣었다
      error(`원장 ${e.id} 쓰기 실패: ${err.message}`);
    }
  }

  // 원장에 실제로 들어간 건만 알린다. 알림 시각은 앱과 같은 한국 시각 표기(YYYY-MM-DDTHH:mm:ss)
  const stamp = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 19);
  let notified = 0;
  for (const n of notices) {
    if (!wrote.has(n.entryId)) continue;
    try {
      await db.createDocument(DB, 'notifications', 'unique()', {
        userId: n.userId,
        type: '시스템',
        title: n.title,
        text: n.text,
        senderName: '근태',
        linkUrl: '/gw/commute',
        read: false,
        createdAt: stamp,
      });
      notified++;
    } catch (err) {
      error(`알림 ${n.userId} 실패: ${err.message}`);
    }
  }

  log(`substitute-grant: 사전 신청 ${docs.length}건 · 원장 ${written}줄 · 알림 ${notified}건 · 근태 대기 ${waiting.length}건`);
  return res.json({ ok: true, docs: docs.length, written, notified, waiting: waiting.length });
};
