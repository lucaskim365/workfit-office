// 대체휴무 원장(substituteHolidayLedger) kind 선택지에 ADJUST 하나만 더한다(GRANT·REVOKE 그대로). 문서는 건드리지 않는다.
// 실행: node scripts/add-substitute-adjust-kind.mjs [--prod]   — 개발 먼저, 운영은 지시 뒤
import { readFileSync } from 'node:fs';

const env = readFileSync('.env.local', 'utf8');
const get = (k) => (env.match(new RegExp('^' + k + '\s*=\s*"?([^"\n\r]*)', 'm')) || [])[1]?.trim();
const isProd = process.argv.includes('--prod');
const [project, key] = isProd
  ? ['6a6bf85e002acb7f71d6', get('APPWRITE_API_KEY_PROD')]
  : [get('VITE_APPWRITE_PROJECT_ID'), get('APPWRITE_API_KEY')];
const name = isProd ? '운영' : '개발';
const ep = `${get('VITE_APPWRITE_ENDPOINT')}/databases/workfit/collections/substituteHolidayLedger/attributes`;
const H = { 'X-Appwrite-Project': project, 'X-Appwrite-Key': key, 'Content-Type': 'application/json' };

const cur = await (await fetch(`${ep}/kind`, { headers: H, signal: AbortSignal.timeout(15000) })).json();
if (!Array.isArray(cur.elements)) {
  console.log(name, 'kind 칸을 읽지 못함', cur.message ?? cur);
  process.exit(1);
}
console.log(name, '지금', cur.elements.join(','));
if (cur.elements.includes('ADJUST')) {
  console.log(name, '이미 있음');
  process.exit(0);
}
const r = await fetch(`${ep}/enum/kind`, {
  method: 'PATCH',
  headers: H,
  body: JSON.stringify({ elements: [...cur.elements, 'ADJUST'], required: cur.required, default: cur.default ?? null }),
  signal: AbortSignal.timeout(15000),
});
const j = await r.json();
console.log(name, 'patch', r.status, (j.elements ?? []).join(',') || j.message);
process.exit(r.ok ? 0 : 1);
