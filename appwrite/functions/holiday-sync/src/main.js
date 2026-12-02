/**
 * Appwrite Function — 한국천문연구원 특일 정보 API로 공휴일을 받아 `publicHolidays`·`publicHolidayYears`에 쓴다.
 * 설계: docs/superpowers/specs/2026-11-30-holiday-kasi-sync-design.md
 *
 * 실행 경로
 * - 스케줄(매월 1일 03:00 UTC): 토큰 없이 올해·내년을 동기화.
 * - 화면의 "지금 동기화": POST { token, year? } — widdy-login 서명 토큰이 있어야 한다(없으면 401).
 *   요청 연도(2000~2100)가 있으면 올해·내년에 더해 그 연도도 받는다.
 *
 * 필요 env: KASI_SERVICE_KEY(공공데이터포털 **Decoding** 인증키 — 함수에만 둔다, 브라우저 노출 금지),
 *   AUTH_TOKEN_SECRET(또는 MAIL_TOKEN_SECRET / WIDDY_TOKEN_SECRET), APPWRITE_DATABASE_ID(기본 'workfit').
 */
import { Client, Databases, Query } from 'node-appwrite';
import { kasiUrl, targetYears } from './kasi.js';
import { runSync } from './sync.js';
import { resolveUserId } from './token.js';

const DB = process.env.APPWRITE_DATABASE_ID || 'workfit';
const HOLIDAYS = 'publicHolidays';
const YEARS = 'publicHolidayYears';

/** 내부 호스트는 리다이렉트가 없다. mail Function과 같은 판단 — 평문 http가 정상이다. */
const INTERNAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|appwrite|traefik|.*\.local|.*\.internal)$/i;

/** 평문 http 엔드포인트를 https로 — 301이 POST를 GET으로 바꾸는 함정을 피한다(calendar-reminder와 같음). */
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

/** 있으면 고치고, 없으면(404) 만든다 */
async function upsertDoc(db, collection, id, data) {
  try {
    await db.updateDocument(DB, collection, id, data);
  } catch (e) {
    if (e?.code !== 404) throw e;
    await db.createDocument(DB, collection, id, data);
  }
}

export default async ({ req, res, log, error }) => {
  const isSchedule = req.headers['x-appwrite-trigger'] === 'schedule';

  let body = {};
  if (!isSchedule) {
    try {
      body = req.bodyJson || {};
    } catch {
      body = {};
    }
    if (!resolveUserId(body)) return res.json({ ok: false, error: 'unauthorized' }, 401);
  }

  const key = process.env.KASI_SERVICE_KEY || '';
  if (!key) {
    error('holiday-sync: KASI_SERVICE_KEY 없음');
    return res.json({ ok: false, error: 'no_service_key' }, 500);
  }

  const now = new Date();
  const years = targetYears(now, body.year == null ? undefined : String(body.year));
  const db = databases(req);
  const syncedAt = now.toISOString();

  const result = await runSync({
    years,
    now,
    fetchText: async (year, month) => {
      const r = await fetch(kasiUrl(key, year, month));
      if (!r.ok) throw new Error(`천문연 HTTP ${r.status}`);
      return r.text();
    },
    listIds: async (year) => {
      const page = await db.listDocuments(DB, HOLIDAYS, [
        Query.greaterThanEqual('date', `${year}-01-01`),
        Query.lessThanEqual('date', `${year}-12-31`),
        Query.limit(100),
      ]);
      return page.documents.map((d) => d.$id);
    },
    upsert: (doc) => upsertDoc(db, HOLIDAYS, doc.id, { date: doc.date, name: doc.name, syncedAt }),
    remove: (id) => db.deleteDocument(DB, HOLIDAYS, id),
    writeYear: (y) => upsertDoc(db, YEARS, y.year, { year: y.year, count: y.count, syncedAt: y.syncedAt }),
  });

  log(`holiday-sync(${isSchedule ? 'schedule' : 'manual'}): ${result.years.map((y) => `${y.year}=${y.ok ? y.count : `실패(${y.error})`}`).join(', ')}`);
  return res.json(result, result.ok ? 200 : 502);
};
