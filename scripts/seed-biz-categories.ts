/**
 * 사업구분 초기값(정부일반·부처협업·구매조건부·제조AI·자체구축, 부처협업 아래 K방산·조선해양·식품의약품 안전원)을 넣는다.
 * 없는 것만 만든다 — 같은 번호나 같은 이름이 이미 있으면 건너뛴다(관리자가 바꾼 이름·사용 여부 보존).
 * 이미 있는 항목은 짧은 이름이 비어 있을 때만 초기값의 짧은 이름을 채운다(관리자가 적은 짧은 이름은 두고).
 *
 *   npx tsx scripts/seed-biz-categories.ts --dry-run          (개발, 출력만)
 *   npx tsx scripts/seed-biz-categories.ts                    (개발 적용)
 *   npx tsx scripts/seed-biz-categories.ts --prod --dry-run   (운영, 출력만)
 *   npx tsx scripts/seed-biz-categories.ts --prod             (운영 적용 — 사용자 지시 후)
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client, Databases, Query } from 'node-appwrite';
import { INITIAL_BIZ_CATEGORIES } from '../src/domain/company/masters';

function readEnv(key: string): string | undefined {
  if (process.env[key]) return process.env[key];
  const p = resolve(process.cwd(), '.env.local');
  if (!existsSync(p)) return undefined;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(new RegExp(`^${key}\s*=\s*"?([^"\n]*)"?`));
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
  if (!endpoint || !projectId || !apiKey) {
    console.error('필수 env 누락: APPWRITE_ENDPOINT / PROJECT_ID / API_KEY');
    process.exit(1);
  }
  const dbs = new Databases(new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey));
  console.log(`대상: ${isProd ? '운영' : '개발'} (${projectId})${dryRun ? ' — 출력만' : ''}`);
  const now = new Date().toISOString();
  const have = (await dbs.listDocuments(dbId, 'bizCategories', [Query.limit(500)])).documents as unknown as { $id: string; id: string; name: string; shortName?: string | null }[];
  const norm = (v: string) => v.replace(/\s+/g, '').toLowerCase();
  for (const c of INITIAL_BIZ_CATEGORIES) {
    const same = have.find((h) => h.id === c.id || norm(h.name) === norm(c.name));
    if (same) {
      if (c.shortName && !same.shortName) {
        console.log(`  ~ ${c.name} — 짧은 이름 '${c.shortName}' 채움`);
        if (!dryRun) await dbs.updateDocument(dbId, 'bizCategories', same.$id, { shortName: c.shortName });
      } else console.log(`  = ${c.name} — 이미 있음(${same.id}), 건너뜀`);
      continue;
    }
    console.log(`  + ${c.parentId ? `${INITIAL_BIZ_CATEGORIES.find((p) => p.id === c.parentId)?.name} › ` : ''}${c.name}`);
    if (dryRun) continue;
    await dbs.createDocument(dbId, 'bizCategories', c.id, { ...c, shortName: c.shortName ?? '', use: true, note: '', createdBy: '시스템', createdAt: now, updatedBy: '시스템', updatedAt: now });
  }
  console.log(dryRun ? '출력만 — 바꾼 것 없음' : '완료');
}

main().catch((e) => { console.error(e); process.exit(1); });
