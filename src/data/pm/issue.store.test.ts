import assert from 'node:assert/strict';
import test from 'node:test';
import type { IssueOrg } from '@/domain/pm/issue';
import type { PmIssueInput } from '@/domain/pm/schema';
import { issueConfirmMake, issueReplyMake } from '@/features/pm/usePm';
import { issueFormResync, issueResyncBase } from '@/domain/pm/issue';
import type { PmIssue } from '@/domain/pm/schema';
import { createPmStore, pmBase, PmLatestError } from './pm.store';
import { reread, seededDb } from './pmTestStores';

/**
 * 이슈 개선 I-1 (설계 11장 · 통과 조건 RI-0 I-1) — 저장 계층: 옛 이슈 문서 · 수정 창이 목록을 덮지 않음 · 회신 · 확인 = 최신 값 위에 더하기.
 * 테스트용 작은 데이터 (§0.1-1). 오늘 = 2026-12-01.
 */
const TODAY = '2026-12-01';
const AT = `${TODAY}T10:00:00`;
const MEM: Record<string, string[]> = { u1: ['D10'], u2: ['D20'], u3: ['D20'] };
const ORG: IssueOrg = { deptsOf: (u) => MEM[u] ?? [], parentOf: () => '', deptName: (d) => ({ D10: '개발팀', D20: '영업팀' }[d] ?? '') };
const OLD: PmIssueInput = { projectId: 'P2', title: '통신 끊김', cat: '기타', sev: '높음', status: '열림', ownerId: 'u2', watchIds: [], date: '2026-11-20', equip: '', taskId: '', desc: '', action: '' };
const COOP: PmIssueInput = { ...OLD, projectId: '', title: '견적 검토 요청', ownerId: '', date: TODAY, fromDept: 'D10', toDept: 'D20', prio: '당일' };
const reply = (id: string, ok: '가능' | '불가', me: string) => issueReplyMake(id, { ok, why: ok === '불가' ? '인력 없음' : '', plan: '' }, me, ORG, AT, TODAY);

test('1-3 · S-03 새 칸이 없는 옛 이슈 문서: 읽으면 빈 칸 · 읽기만으로 쓰기 0 · 한 이슈를 고치면 다른 이슈 문서는 그대로', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  await A.addIssue(OLD, 'u1', '2026-11-20');
  await A.addIssue({ ...OLD, title: '둘째' }, 'u1', '2026-11-21');
  const coll = db.data.get('pmIssues')!;
  for (const [k, r] of [...coll]) {
    const { fromDept: _a, toDept: _b, prio: _c, dueDate: _d, replies: _e, confirms: _f, files: _g, ...old } = JSON.parse(r.body);
    coll.set(k, { ...r, body: JSON.stringify(old) });
  }
  const w0 = db.stats.writes;
  const B = createPmStore(TODAY, { db });
  await B.refresh();
  const s = B.peek().snap;
  assert.deepEqual(s.issues.map((i) => [i.id, i.toDept, i.prio, i.replies.length, i.confirms.length, i.files.length]), [['I-002', '', '', 0, 0, 0], ['I-001', '', '', 0, 0, 0]]);
  assert.equal(db.stats.writes, w0, '읽기만 → 쓰기 0');
  // 1-4 옛 이슈를 제목만 고쳐 저장 — 다른 칸 그대로 · 새 칸 빈 값 · 다른 이슈 문서 그대로
  const i1 = s.issues.find((i) => i.id === 'I-001')!;
  const { id: _i, by: _b, at: _a, esc: _e, replies: _r, confirms: _c, files: _f, ...v } = i1;
  await B.updateIssue('I-001', { ...v, title: '통신 끊김 (고침)' });
  const body = (id: string) => JSON.parse([...coll.values()].find((r) => JSON.parse(r.body).id === id)!.body);
  const after = body('I-001');
  assert.deepEqual([after.title, after.sev, after.status, after.ownerId, after.date, after.at, after.by, after.esc, after.toDept, after.prio], ['통신 끊김 (고침)', '높음', '열림', 'u2', '2026-11-20', '2026-11-20', 'u1', false, '', '']);
  assert.equal('toDept' in body('I-002'), false, '안 고친 이슈 문서는 그대로');
});

test('1-26 ~ 1-30 · 1-10 회신 · 확인은 최신 이슈에 한 줄 더함 · 수정 창 저장은 목록을 안 덮음 · 윗선 보고는 우선순위 · 회신 그대로', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(COOP, 'u1', TODAY);
  assert.deepEqual([i.id, i.projectId, i.toDept, i.prio, i.replies, i.confirms, i.files], ['I-001', '', 'D20', '당일', [], [], []]);
  await s.latest('updateIssue', reply(i.id, '가능', 'u2'));
  await s.latest('updateIssue', issueConfirmMake(i.id, { how: '통화', withId: 'u2', memo: '' }, 'u1', ORG, AT));
  let x = (await s.snapshot()).issues[0];
  assert.deepEqual([x.status, x.replies.map((r) => [r.ok, r.by, r.dept, r.at]), x.confirms.map((c) => [c.how, c.by])], ['대응중', [['가능', 'u2', 'D20', AT]], [['통화', 'u1']]]);
  // 수정 창은 목록 칸 없이 저장 — 회신 · 확인이 남음
  const { id: _i, by: _b, at: _a, esc: _e, replies: _r, confirms: _c, files: _f, ...v } = x;
  await s.updateIssue(x.id, { ...v, desc: '내용 고침' });
  x = (await s.snapshot()).issues[0];
  assert.deepEqual([x.desc, x.replies.length, x.confirms.length], ['내용 고침', 1, 1]);
  // 윗선 보고 = 심각도만
  await s.escalateIssue(x.id);
  x = (await s.snapshot()).issues[0];
  assert.deepEqual([x.sev, x.esc, x.prio, x.replies.length, x.status], ['긴급', true, '당일', 1, '대응중']);
  // 저장 함수도 막음: 요청자 회신 · 상관없는 사람 확인
  await assert.rejects(s.latest('updateIssue', reply(i.id, '가능', 'u1')), (e) => e instanceof PmLatestError && /회신/.test((e as Error).message));
  await assert.rejects(s.latest('updateIssue', issueConfirmMake(i.id, { how: '통화', withId: '', memo: '' }, 'u9', ORG, AT)), PmLatestError);
  await assert.rejects(s.latest('updateIssue', reply('I-999', '가능', 'u2')), /찾을 수 없습니다/);
});

test('S-29 · S-30 두 창이 동시에: 회신 둘 다 남음 · 회신과 확인이 서로를 덮지 않음 (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const B = createPmStore(TODAY, { db });
  await A.refresh();
  const i = await A.addIssue(COOP, 'u1', TODAY);
  await B.refresh();
  await A.refresh();
  // A 가 회신하는 동안 B 는 아직 옛 값 — B 의 회신 · 확인이 A 를 덮지 않음
  await A.latest('updateIssue', reply(i.id, '가능', 'u2'));
  await B.latest('updateIssue', reply(i.id, '불가', 'u3'));
  await B.latest('updateIssue', issueConfirmMake(i.id, { how: '대면', withId: 'u1', memo: '' }, 'u3', ORG, AT));
  const x = (await reread(db, TODAY)).issues.find((y) => y.id === i.id)!;
  assert.deepEqual(x.replies.map((r) => [r.ok, r.by]), [['가능', 'u2'], ['불가', 'u3']]);
  assert.deepEqual(x.confirms.map((c) => c.by), ['u3']);
  assert.equal(x.status, '대응중');
});

/** 수정 창이 넘기는 값 · 비교 칸 (IssueFormModal 과 같음) */
const formOf = (i: PmIssue): PmIssueInput => { const { id: _i, by: _b, at: _a, esc: _e, replies: _r, confirms: _c, files: _f, ...x } = i; return x; };
const KEYS = ['projectId', 'title', 'cat', 'sev', 'status', 'ownerId', 'watchIds', 'by', 'date', 'at', 'equip', 'taskId', 'desc', 'action', 'esc', 'fromDept', 'toDept', 'prio', 'dueDate'] as const;

test("RI-1 꼭-2 (B-1 · B-3) 같은 창에서 '가능' 회신 뒤 [저장] — 창이 최신 이슈로 다시 맞춰 막히지 않고 대응중 유지 (DB 가짜 · 메모리)", async () => {
  for (const mode of ['db', 'memory'] as const) {
    const db = seededDb(TODAY);
    const A = mode === 'db' ? createPmStore(TODAY, { db }) : createPmStore(TODAY);
    await A.refresh();
    const i = await A.addIssue(COOP, 'u1', TODAY);
    const opened = (await A.snapshot()).issues.find((y) => y.id === i.id)!;
    let v = formOf(opened);
    let base = [pmBase('issues', opened.id, opened, KEYS)];
    await A.latest('updateIssue', reply(i.id, '가능', 'u2'));
    // 창: 회신 저장 뒤 상태 값 · 기준표(처음 연 값 + 최신 상태)를 다시 맞춤
    const latest = A.peek().snap.issues.find((y) => y.id === i.id)!;
    v = issueFormResync(v, opened, latest);
    base = [pmBase('issues', latest.id, issueResyncBase(opened, latest), KEYS)];
    await A.withBase(base).updateIssue(i.id, { ...v, action: '견적 검토 시작' });
    const x = mode === 'db' ? (await reread(db, TODAY)).issues.find((y) => y.id === i.id)! : (await A.snapshot()).issues[0];
    assert.deepEqual([x.status, x.action, x.replies.length], ['대응중', '견적 검토 시작', 1], mode);
  }
});

test("RI-1 사소-3 updateIssue(…, 'take') 에 목록이 없으면 지금 목록을 그대로 둠 (빈 목록으로 덮지 않음)", async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(COOP, 'u1', TODAY);
  await s.latest('updateIssue', reply(i.id, '가능', 'u2'));
  const cur = (await s.snapshot()).issues[0];
  await s.updateIssue(i.id, formOf(cur), 'take');
  assert.equal((await s.snapshot()).issues[0].replies.length, 1);
});

test('RI-1 재확인 R-꼭-1 (K-3) 창을 열어 둔 사이 남이 제목 · 내용을 고침 → 같은 창에서 회신 · 확인 → [저장] = 막히고 남의 고침 남음 (DB 가짜)', async () => {
  for (const act of ['가능 회신', '송수신 확인'] as const) {
    const db = seededDb(TODAY);
    const A = createPmStore(TODAY, { db });
    const B = createPmStore(TODAY, { db });
    await A.refresh();
    const i0 = await A.addIssue(COOP, 'u1', TODAY);
    await B.refresh();
    const opened = (await B.snapshot()).issues.find((x) => x.id === i0.id)!; // B(수신 팀 u2)가 창을 엶
    const cur = (await A.snapshot()).issues.find((x) => x.id === i0.id)!;
    await A.updateIssue(i0.id, { ...formOf(cur), title: '견적 검토 요청 (A 가 고침)', desc: 'A 가 더 적은 내용' }); // 그 사이 요청자 A 가 고침
    await B.latest('updateIssue', act === '가능 회신' ? reply(i0.id, '가능', 'u2') : issueConfirmMake(i0.id, { how: '통화', withId: 'u1', memo: '' }, 'u2', ORG, AT));
    const latest = B.peek().snap.issues.find((x) => x.id === i0.id)!;
    const v = issueFormResync(formOf(opened), opened, latest);
    const base = [pmBase('issues', opened.id, issueResyncBase(opened, latest), KEYS)];
    await assert.rejects(B.withBase(base).updateIssue(i0.id, { ...v, action: 'B 가 적은 조치' }), /먼저 고쳤습니다/, act);
    const x = (await reread(db, TODAY)).issues.find((y) => y.id === i0.id)!;
    assert.deepEqual([x.title, x.desc], ['견적 검토 요청 (A 가 고침)', 'A 가 더 적은 내용'], act);
  }
});
