/**
 * 공휴일 한 번 채우기 — 함수(holiday-sync)와 같은 runSync를 이 PC에서 서버 키로 돌린다.
 * 배포 직후 첫 채우기나, 함수 실행이 막혔을 때 확인용.
 *
 * 실행: node scripts/holiday-sync-once.mjs [--prod] [--year=2030]
 * 필요 env (.env.local): VITE_APPWRITE_ENDPOINT · VITE_APPWRITE_PROJECT_ID · APPWRITE_API_KEY(--prod: APPWRITE_API_KEY_PROD) · KASI_SERVICE_KEY
 *
 * 쓰는 곳은 publicHolidays·publicHolidayYears 두 표뿐이다(예전 holidays 표는 건드리지 않는다).
 */
import { readFileSync, existsSync } from 'node:fs';
import { kasiUrl, targetYears } from '../appwrite/functions/holiday-sync/src/kasi.js';
import { runSync } from '../appwrite/functions/holiday-sync/src/sync.js';

const { Client, Databases, Query } = await import('node-appwrite');

const envText = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
function env(key) {
  if (process.env[key]) return process.env[key];
  const m = envText.match(new RegExp(`^${key}\\s*=\\s*"?([^"\\n\\r]*)"?`, 'm'));
  return m ? m[1].trim() : undefined;
}

const IS_PROD = process.argv.includes('--prod');
const requested = process.argv.find((a) => a.startsWith('--year='))?.slice(7);
const ENDPOINT = env('APPWRITE_ENDPOINT') ?? env('VITE_APPWRITE_ENDPOINT');
const PROJECT = IS_PROD ? '6a6bf85e002acb7f71d6' : (env('APPWRITE_PROJECT_ID') ?? env('VITE_APPWRITE_PROJECT_ID'));
const API_KEY = IS_PROD ? env('APPWRITE_API_KEY_PROD') : (env('APPWRITE_API_KEY') ?? env('APPWRITE_API_KEY_DEV'));
const DB = env('APPWRITE_DATABASE_ID') ?? env('VITE_APPWRITE_DATABASE_ID') ?? 'workfit';
const KEY = env('KASI_SERVICE_KEY');

const missing = Object.entries({ ENDPOINT, PROJECT, API_KEY, KASI_SERVICE_KEY: KEY }).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) {
  console.error(`✗ 필수 설정 누락: ${missing.join(', ')}`);
  process.exit(1);
}

const db = new Databases(new Client().setEndpoint(ENDPOINT).setProject(PROJECT).setKey(API_KEY));
const now = new Date();
const syncedAt = now.toISOString();
const years = targetYears(now, requested);

async function upsertDoc(collection, id, data) {
  try {
    await db.updateDocument(DB, collection, id, data);
  } catch (e) {
    if (e?.code !== 404) throw e;
    await db.createDocument(DB, collection, id, data);
  }
}

console.log(`▶ project ${PROJECT}${IS_PROD ? '  [운영]' : ''} / 대상 연도 ${years.join(', ')}`);
const result = await runSync({
  years,
  now,
  fetchText: async (year, month) => {
    const r = await fetch(kasiUrl(KEY, year, month));
    if (!r.ok) throw new Error(`천문연 HTTP ${r.status}`);
    return r.text();
  },
  listIds: async (year) => {
    const page = await db.listDocuments(DB, 'publicHolidays', [
      Query.greaterThanEqual('date', `${year}-01-01`),
      Query.lessThanEqual('date', `${year}-12-31`),
      Query.limit(100),
    ]);
    return page.documents.map((d) => d.$id);
  },
  upsert: (doc) => upsertDoc('publicHolidays', doc.id, { date: doc.date, name: doc.name, syncedAt }),
  remove: (id) => db.deleteDocument(DB, 'publicHolidays', id),
  writeYear: (y) => upsertDoc('publicHolidayYears', y.year, { year: y.year, count: y.count, syncedAt: y.syncedAt }),
});
for (const y of result.years) console.log(`  ${y.year}: ${y.ok ? `${y.count}건` : `실패 — ${y.error}`}`);
process.exit(result.ok ? 0 : 1);
