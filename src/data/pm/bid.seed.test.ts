import assert from 'node:assert/strict';
import test from 'node:test';
import { bidMd, bidSites } from '@/domain/pm/bid';
import { siteCtxOf, type SiteInputs } from '@/domain/pm/site';
import { createPmStore } from './pm.store';
import { seededDb } from './pmTestStores';

/** 수주 단계 관리 (설계 9장) — 내장 데이터 · 저장 계층(가짜 DB) 에서 새 칸 2개 · 수주 중 목록 (통과 조건 R1-0 5-4 · 6-4 · 6-5 · S-33) */
const TODAY = '2026-11-30';

test('5-4 · S-33 내장 데이터 12개 사업 · 오늘 11-30 → 수주 중 0 · 수행 중 12 · 수주 예상 MD 모두 0', async () => {
  const snap = await createPmStore(TODAY).snapshot();
  const liveMap = new Map();
  const X: SiteInputs = { tasks: snap.tasks, liveMap, plans: snap.plans, gov: snap.gov, planChecks: snap.planChecks, govLinks: snap.govLinks, agreements: snap.agreements, baselines: snap.baselines, issues: snap.issues };
  const cs = snap.projects.map((p) => siteCtxOf(p, X, TODAY)).filter((c) => c.ts.length || c.p.start);
  assert.equal(cs.length, 12);
  const s = bidSites(cs, TODAY);
  assert.deepEqual([s.bid.length, s.run.length, s.drop.length], [0, 12, 0]);
  assert.deepEqual(s.run.map((c) => c.p.id), cs.map((c) => c.p.id), '순서 그대로');
  const md = bidMd(cs);
  assert.ok(md.sites.every((x) => x.md === 0 && x.nNoMd === 0 && x.n === 0));
  assert.deepEqual([md.md, md.people.length], [0, 0]);
  assert.ok(snap.projects.every((p) => p.annDate === '' && p.selDate === ''));
});

test('6-5 새 칸이 없는 옛 사업 문서: 읽으면 빈 칸 · 읽기만으로 쓰기 0 · 한 사업을 고치면 그 문서 + 이력만', async () => {
  const db = seededDb(TODAY);
  const coll = db.data.get('pmProjects')!;
  for (const [k, r] of [...coll]) {
    const { annDate: _a, selDate: _s, ...old } = JSON.parse(r.body);
    coll.set(k, { ...r, body: JSON.stringify(old) });
  }
  const w0 = db.stats.writes;
  const s = createPmStore(TODAY, { db });
  await s.refresh();
  const snap = s.peek().snap;
  assert.equal(snap.projects.length, 12);
  assert.ok(snap.projects.every((p) => p.annDate === '' && p.selDate === ''));
  assert.equal(db.stats.writes, w0, '읽기만 → 쓰기 0');
  const p2 = snap.projects.find((p) => p.id === 'P2')!;
  await s.updateProject({ ...p2, annDate: '2026-02-02', selDate: '2026-03-10' }, 'u1');
  assert.equal(db.stats.writes - w0, 2, '사업 문서 1 + 변경 이력 1');
  const body = (id: string) => JSON.parse([...coll.values()].find((r) => JSON.parse(r.body).id === id)!.body);
  assert.deepEqual([body('P2').annDate, body('P2').selDate], ['2026-02-02', '2026-03-10']);
  assert.equal('annDate' in body('P3'), false, '안 고친 사업 문서는 그대로');
});

test('6-4 선정 결과 기록 · 지우기는 새 칸을 바꾸지 않음 (선정 기록일로 대신하지 않음)', async () => {
  const s = createPmStore(TODAY);
  const p = (await s.snapshot()).projects.find((x) => x.id === 'P2')!;
  await s.updateProject({ ...p, annDate: '2026-02-02', selDate: '' }, 'u1');
  await s.setBidResult('P2', '선정', 'u1', '2026-03-10');
  let q = (await s.snapshot()).projects.find((x) => x.id === 'P2')!;
  assert.deepEqual([q.bidRes, q.bidAt?.date, q.annDate, q.selDate], ['선정', '2026-03-10', '2026-02-02', '']);
  await s.updateProject({ ...q, selDate: '2026-03-09' }, 'u1');
  await s.setBidResult('P2', '', 'u1', '2026-03-11');
  q = (await s.snapshot()).projects.find((x) => x.id === 'P2')!;
  assert.deepEqual([q.bidRes, q.annDate, q.selDate], ['', '2026-02-02', '2026-03-09']);
});
