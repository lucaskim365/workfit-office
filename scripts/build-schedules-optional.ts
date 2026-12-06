/**
 * buildSchedules(구축 일정) — id 를 뺀 칸의 필수(required) 지정을 푼다. 한 번용, 재실행 안전.
 * [줄 추가]를 누르면 빈 줄을 바로 저장하기 때문(설계 2026-12-04, 사용자 결정 12-07).
 * 칸 이름·크기·데이터는 그대로, required 만 false 로.
 *
 * 실행: npx tsx scripts/build-schedules-optional.ts [--prod] [--dry-run]
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client, Databases } from 'node-appwrite';

const COLL = 'buildSchedules';
const KEYS = ['bizCategoryId', 'clientCompanyId', 'vendorCompanyId', 'content', 'startDate', 'endDate', 'status'];

function readEnv(key: string): string | undefined {
  if (process.env[key]) return process.env[key];
  const p = resolve(process.cwd(), '.env.local');
  if (!existsSync(p)) return undefined;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(new RegExp(`^${key}\\s*=\\s*"?([^"\\n]*)"?`));
    if (m) return m[1].trim();
  }
  return undefined;
}

async function main() {
  const isProd = process.argv.includes('--prod');
  const dryRun = process.argv.includes('--dry-run');
  const endpoint = readEnv('APPWRITE_ENDPOINT') ?? readEnv('VITE_APPWRITE_ENDPOINT');
  const projectId = isProd ? '6a6bf85e002acb7f71d6' : (readEnv('APPWRITE_PROJECT_ID') ?? readEnv('VITE_APPWRITE_PROJECT_ID'));
  const dbId = readEnv('APPWRITE_DATABASE_ID') ?? readEnv('VITE_APPWRITE_DATABASE_ID') ?? 'workfit';
  const apiKey = isProd
    ? (readEnv('APPWRITE_API_KEY_PROD') ?? readEnv('APPWRITE_API_KEY'))
    : (readEnv('APPWRITE_API_KEY') ?? readEnv('APPWRITE_API_KEY_DEV'));
  if (!endpoint || !projectId || !apiKey) throw new Error('APPWRITE_ENDPOINT / PROJECT_ID / API_KEY 누락(.env.local)');

  const dbs = new Databases(new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey));
  console.log(`▶ ${isProd ? '운영' : '개발'} project ${projectId} / ${COLL}${dryRun ? ' (dry-run)' : ''}`);
  for (const key of KEYS) {
    const a = (await dbs.getAttribute(dbId, COLL, key)) as unknown as { required: boolean; type: string };
    if (!a.required) {
      console.log(`  • ${key} 이미 선택 칸 — 건너뜀`);
      continue;
    }
    if (dryRun) {
      console.log(`  ~ ${key} 필수 → 선택 (예정)`);
      continue;
    }
    await dbs.updateStringAttribute(dbId, COLL, key, false, '');
    console.log(`  ✓ ${key} 필수 → 선택`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
