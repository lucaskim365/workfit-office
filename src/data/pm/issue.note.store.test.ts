import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { performance } from 'node:perf_hooks';
import type { IssueOrg } from '@/domain/pm/issue';
import { issueCommentCounts, issueTalk, nextIssueId } from '@/domain/pm/issue';
import { pmIssueNoteSchema, type PmIssue, type PmIssueInput } from '@/domain/pm/schema';
import { issueConfirmMake, issueNoteMake, issueReplyMake } from '@/features/pm/usePm';
import { createPmStore, pmBase, type PmStore } from './pm.store';
import { PM_COLLS, snapshotRows, type PmKindDef } from './pmDb';
import { createFakePmDb, type FakePmDb } from './pmDb.fake';
import { checkedDbStore, reread, seededDb } from './pmTestStores';

/**
 * 이슈 개선 I-2 (설계 11장 '댓글 · 기록 줄' · 통과 조건 RI-0 2-1 ~ 2-13 · S-33 ~ S-39) — 저장 계층.
 * 댓글 · 기록 줄 = `pmIssues` 의 종류 'note' 문서 (스냅숏 따로 칸 issueNotes). 메모리판 · 가짜 DB 둘 다. DB 쓰기 0 (가짜 DB 만).
 */
const TODAY = '2026-12-01';
const AT = `${TODAY}T10:00:00`;
const MEM: Record<string, string[]> = { u1: ['D10'], u2: ['D20'], u3: ['D20'] };
const ORG: IssueOrg = { deptsOf: (u) => MEM[u] ?? [], parentOf: () => '', deptName: (d) => ({ D10: '개발팀', D20: '영업팀' }[d] ?? '') };
const OLD: PmIssueInput = { projectId: 'P2', title: '통신 끊김', cat: '기타', sev: '높음', status: '열림', ownerId: 'u2', watchIds: [], date: '2026-11-20', equip: '', taskId: '', desc: '', action: '' };
const COOP: PmIssueInput = { ...OLD, projectId: '', title: '견적 검토 요청', ownerId: '', date: TODAY, fromDept: 'D10', toDept: 'D20', prio: '당일' };
const ID_RE = /^I-\d{3}#[0-9a-z]{8}$/;
const note = (s: PmStore, id: string, text: string, me: string) => s.latest('updateIssue', issueNoteMake(id, text, me));
const noteRows = (db: FakePmDb) => [...db.data.get('pmIssues')!.values()].filter((r) => r.kind === 'note');
const issueRow = (db: FakePmDb, id: string) => db.data.get('pmIssues')!.get(id)!;
const formOf = (i: PmIssue): PmIssueInput => { const { id: _i, by: _b, at: _a, esc: _e, replies: _r, confirms: _c, files: _f, ...v } = i; return v; };
const MODES = [['메모리', () => createPmStore(TODAY)], ['DB 가짜', () => checkedDbStore(TODAY)]] as const;

test('2-1 · 2-8 · 2-13 댓글 1건 = pmIssues 의 종류 note 문서 1건 · 이슈 문서 쓰기 0 · id = <번호>#<무작위 8자리> · 해결 · 옛 이슈에도 됨', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const i = await A.addIssue(COOP, 'u1', TODAY);
  const body0 = issueRow(db, i.id).body;
  const w0 = db.stats.writes;
  await note(A, i.id, '견적서 오늘 보냅니다', 'u2');
  assert.equal(db.stats.writes - w0, 1, '쓰기 1건 = 댓글 문서');
  assert.equal(issueRow(db, i.id).body, body0, '이슈 문서 그대로');
  const rows = noteRows(db);
  assert.deepEqual(rows.map((r) => [r.kind, ID_RE.test(r.id), r.id.startsWith('I-001#'), r.projectId]), [['note', true, true, ''], ['note', true, true, '']], '등록 기록 줄 1 + 댓글 1');
  const s = (await reread(db, TODAY));
  assert.equal(s.issues.length, 1);
  assert.deepEqual(issueTalk(s.issueNotes, i.id).map((n) => [n.sys, n.text, n.by]), [['등록', '견적 검토 요청', 'u1'], ['', '견적서 오늘 보냅니다', 'u2']]);
  // 해결된 이슈 · 옛 이슈에도 댓글 됨 (2-13)
  await A.updateIssue(i.id, { ...formOf(A.peek().snap.issues[0]), status: '해결', action: '보냄' }, 'keep', 'u1');
  await note(A, i.id, '해결 뒤 댓글', 'u1');
  const o = await A.addIssue(OLD, 'u1', '2026-11-20');
  await note(A, o.id, '옛 이슈 댓글', 'u3');
  const s2 = await reread(db, TODAY);
  assert.deepEqual([...issueCommentCounts(s2.issueNotes)], [['I-002', 1], ['I-001', 2]]);
  // 댓글을 고치거나 지우는 저장 함수는 없음 — 수정 창 저장은 댓글을 건드리지 않음
  const n0 = noteRows(db).map((r) => r.body).sort();
  await A.updateIssue(o.id, { ...formOf(A.peek().snap.issues.find((x) => x.id === o.id)!), desc: '고침' }, 'keep', 'u1');
  assert.deepEqual(noteRows(db).map((r) => r.body).sort(), n0);
});

for (const [label, mk] of MODES) {
  test(`2-2 · 2-12 댓글 문서가 이슈 목록에 안 섞임: 이슈 3 + 댓글 5 → 이슈 3 · 다음 번호 I-004 · 카드 댓글 수 = 사람이 쓴 댓글만 [${label}]`, async () => {
    const s = mk();
    for (const t of ['하나', '둘', '셋']) await s.addIssue({ ...COOP, title: t }, 'u1', TODAY);
    for (const k of [1, 2, 3, 4, 5]) await note(s, k <= 3 ? 'I-001' : 'I-003', `댓글 ${k}`, 'u2');
    const snap = await s.snapshot();
    assert.deepEqual(snap.issues.map((i) => i.id), ['I-003', 'I-002', 'I-001']);
    assert.equal(snap.issueNotes.length, 8, '등록 기록 줄 3 + 댓글 5');
    assert.equal(nextIssueId(snap.issues, snap.issueNotes), 'I-004');
    assert.deepEqual([...issueCommentCounts(snap.issueNotes)].sort(), [['I-001', 3], ['I-003', 2]]);
    assert.equal((await s.addIssue({ ...COOP, title: '넷' }, 'u1', TODAY)).id, 'I-004');
  });
}

test('2-3 · S-34 두 사람이 동시에 댓글 (서로의 댓글을 못 읽은 화면): 둘 다 저장 · 막힘 안내 0 · 시각순 (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const i = await A.addIssue(COOP, 'u1', TODAY);
  const B = createPmStore(TODAY, { db });
  await B.refresh();
  db.setWriteDelay(5);
  await Promise.all([note(A, i.id, 'A 댓글', 'u1'), note(B, i.id, 'B 댓글', 'u2')]);
  db.setWriteDelay(0);
  const s = await reread(db, TODAY);
  assert.deepEqual(issueTalk(s.issueNotes, i.id).filter((n) => !n.sys).map((n) => n.text).sort(), ['A 댓글', 'B 댓글']);
  const talk = issueTalk(s.issueNotes, i.id);
  assert.deepEqual(talk.map((n) => n.at), [...talk.map((n) => n.at)].sort(), '시각순');
});

for (const [label, mk] of MODES) {
  test(`2-4 · S-35 같은 사람이 [등록]을 연달아 두 번 (같은 1/1000초): id 가 겹치지 않음 · 번호 겹침 글 없음 [${label}]`, async () => {
    mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 1, 10) });
    try {
      const s = mk();
      const i = await s.addIssue(COOP, 'u1', TODAY);
      await Promise.all([note(s, i.id, '같은 글', 'u2'), note(s, i.id, '같은 글', 'u2')]);
      const ns = (await s.snapshot()).issueNotes.filter((n) => !n.sys);
      assert.equal(ns.length, 2);
      assert.notEqual(ns[0].id, ns[1].id);
      assert.ok(ns.every((n) => ID_RE.test(n.id) && n.at === ns[0].at), '같은 시각 · 다른 id');
    } finally { mock.timers.reset(); }
  });
}

test('2-5 · S-36 두 사람이 동시에 등록해 번호를 다시 받음 (I-001 → I-002): 등록 기록 줄의 번호 · id 앞머리도 최종 번호 · 남의 I-001 에 내 기록 없음 (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const B = createPmStore(TODAY, { db });
  await A.refresh(); await B.refresh();
  await A.addIssue({ ...COOP, title: 'A 요청' }, 'u1', TODAY);
  const b = await B.addIssue({ ...COOP, title: 'B 요청' }, 'u2', TODAY);
  assert.equal(b.id, 'I-002');
  const s = await reread(db, TODAY);
  assert.deepEqual(s.issueNotes.map((n) => [n.issueId, n.id.split('#')[0], n.sys, n.text, n.by]).sort(), [['I-001', 'I-001', '등록', 'A 요청', 'u1'], ['I-002', 'I-002', '등록', 'B 요청', 'u2']]);
});

test('2-6 회신 · 확인 · 상태 → 기록 줄 1건씩, 이슈 저장과 한 묶음 · 내용만 고침 = 0 · 저장이 막히면(남이 먼저 고침) 기록 줄도 0 (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const i = await A.addIssue(COOP, 'u1', TODAY);
  const sys = async () => (await reread(db, TODAY)).issueNotes.filter((n) => n.sys).map((n) => n.sys).sort();
  await A.latest('updateIssue', issueReplyMake(i.id, { ok: '가능', why: '', plan: '' }, 'u2', ORG, AT, TODAY));
  assert.deepEqual(await sys(), ['등록', '상태', '회신'], "'가능' 회신 = 회신 줄 + 열림 → 대응중 상태 줄");
  await A.latest('updateIssue', issueConfirmMake(i.id, { how: '대면', withId: 'u2', memo: '' }, 'u1', ORG, AT));
  assert.deepEqual(await sys(), ['등록', '상태', '확인', '회신']);
  const cur = () => A.peek().snap.issues.find((x) => x.id === i.id)!;
  await A.withBase([pmBase('issues', i.id, cur())]).updateIssue(i.id, { ...formOf(cur()), desc: '내용만 고침' }, 'keep', 'u1');
  assert.deepEqual(await sys(), ['등록', '상태', '확인', '회신'], '내용만 고친 저장 → 0');
  // 남이 먼저 고침 → 내 저장 막힘 → 기록 줄 0
  const base = [pmBase('issues', i.id, cur())];
  const B = createPmStore(TODAY, { db });
  await B.refresh();
  const bi = B.peek().snap.issues.find((x) => x.id === i.id)!;
  await B.updateIssue(i.id, { ...formOf(bi), title: 'B 가 고친 제목' }, 'keep', 'u2');
  const n0 = noteRows(db).length;
  await assert.rejects(A.withBase(base).updateIssue(i.id, { ...formOf(cur()), status: '해결', action: '끝' }, 'keep', 'u1'), /먼저 고쳤습니다/);
  assert.equal(noteRows(db).length, n0, '막힌 저장 → 기록 줄 0');
  // 상태만 바꿈 → 상태 줄 1
  await A.refresh();
  await A.withBase([pmBase('issues', i.id, cur())]).updateIssue(i.id, { ...formOf(cur()), status: '해결', action: '끝' }, 'keep', 'u1');
  const st = (await reread(db, TODAY)).issueNotes.filter((n) => n.sys === '상태').map((n) => [n.text, n.by]);
  assert.deepEqual(st, [['대응중 → 해결', 'u1'], ['열림 → 대응중', 'u2']]);
  // 윗선 보고가 열림 → 대응중으로 바꾸면 상태 줄
  const o = await A.addIssue(OLD, 'u1', '2026-11-20');
  await A.escalateIssue(o.id, 'u3');
  assert.deepEqual((await reread(db, TODAY)).issueNotes.filter((n) => n.issueId === o.id && n.sys === '상태').map((n) => [n.text, n.by]), [['열림 → 대응중', 'u3']]);
});

for (const [label, mk] of MODES) {
  test(`2-7 · S-37 삭제 [결정 ⓑ]: 협조 요청 · 댓글 붙은 옛 이슈는 저장 함수도 막음 · 댓글 없는 옛 이슈는 삭제 · 지운 번호를 새 이슈가 다시 받지 않아 옛 기록이 안 붙음 [${label}]`, async () => {
    const s = mk();
    const r = await s.addIssue(COOP, 'u1', TODAY);
    await assert.rejects(s.removeIssue(r.id), /협조 요청은 삭제하지 않습니다/);
    const o1 = await s.addIssue(OLD, 'u1', '2026-11-20');
    await note(s, o1.id, '봤습니다', 'u2');
    await assert.rejects(s.removeIssue(o1.id), /댓글 · 첨부가 있는 이슈는 삭제하지 않습니다/);
    const o2 = await s.addIssue({ ...OLD, title: '지울 옛 이슈' }, 'u1', '2026-11-21');
    await s.updateIssue(o2.id, { ...formOf((await s.snapshot()).issues[0]), status: '대응중' }, 'keep', 'u1');
    await s.removeIssue(o2.id);
    const snap = await s.snapshot();
    assert.deepEqual(snap.issues.map((x) => x.id), ['I-002', 'I-001']);
    assert.equal(snap.issueNotes.filter((n) => n.issueId === 'I-003').length, 2, '지운 이슈의 기록 줄(등록 · 상태)은 남음 — 지우지 않음');
    const n = await s.addIssue({ ...COOP, title: '새 요청' }, 'u1', TODAY);
    assert.equal(n.id, 'I-004', '지운 I-003 을 다시 쓰지 않음');
    assert.deepEqual(issueTalk((await s.snapshot()).issueNotes, 'I-004').map((x) => [x.sys, x.text]), [['등록', '새 요청']], '새 이슈에 옛 기록이 안 붙음');
  });
}

test('2-7 삭제 막기는 DB 에서 다시 읽고 셈 — 옛 화면이 남이 방금 단 댓글을 모르고 지우지 않음 (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const o = await A.addIssue(OLD, 'u1', '2026-11-20');
  const B = createPmStore(TODAY, { db });
  await B.refresh();
  await note(B, o.id, 'B 가 방금 단 댓글', 'u2');
  await assert.rejects(A.removeIssue(o.id), /댓글 · 첨부가 있는 이슈는 삭제하지 않습니다/);
  assert.ok((await reread(db, TODAY)).issues.some((x) => x.id === o.id));
});

test('2-9 · S-38 note 종류를 모르는 옛 코드: 댓글 문서를 지우거나 고치지 않음 · 관리 안내 \'읽지 못한 기록 n건 (pmIssues n)\' (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const i = await A.addIssue(COOP, 'u1', TODAY);
  await note(A, i.id, '새 코드 댓글', 'u2');
  const before = noteRows(db).map((r) => JSON.stringify(r)).sort();
  const def = PM_COLLS.find((c) => c.name === 'pmIssues')!;
  const kinds = def.kinds;
  (def as { kinds: PmKindDef[] }).kinds = kinds.filter((k) => k.kind !== 'note');
  try {
    const Old = createPmStore(TODAY, { db });
    await Old.refresh();
    assert.match(Old.notices().join('\n'), /읽지 못한 기록 2건 \(pmIssues 2\)/);
    const x = Old.peek().snap.issues[0];
    await Old.updateIssue(x.id, { ...formOf(x), desc: '옛 화면이 고침' });
    await Old.addIssue({ ...COOP, title: '옛 화면 등록' }, 'u3', TODAY);
  } finally { (def as { kinds: PmKindDef[] }).kinds = kinds; }
  assert.deepEqual(noteRows(db).map((r) => JSON.stringify(r)).sort(), before, '댓글 문서 그대로');
});

for (const [label, mk] of MODES) {
  test(`2-10 · 2-11 · S-33 글자 그대로 저장 · 공백뿐 막음 · 2,000자 넘으면 안내(저장 계층 오류 글 아님) · 로그인 안 했으면 막음 · 부서 없는 직원도 됨 [${label}]`, async () => {
    const s = mk();
    const i = await s.addIssue(COOP, 'u1', TODAY);
    const raw = '<b>굵게</b>\n<script>alert(1)</script>\n  둘째 줄';
    await note(s, i.id, raw, 'u5');
    const ns = (await s.snapshot()).issueNotes.filter((n) => !n.sys);
    assert.deepEqual(ns.map((n) => [n.text, n.by]), [[raw, 'u5']], '태그 · 줄바꿈 그대로 (보일 때 글자로 — React 가 태그를 실행하지 않음)');
    await assert.rejects(note(s, i.id, '   \n ', 'u2'), /댓글을 입력해 주세요/);
    await assert.rejects(note(s, i.id, '가'.repeat(2001), 'u2'), (e: Error) => e.message === '댓글은 2,000자까지 쓸 수 있습니다 (지금 2,001자)');
    await assert.rejects(note(s, i.id, '로그인 안 함', ''), /로그인한 사람만 댓글을 달 수 있습니다/);
    // 저장 함수를 바로 불러도 막음 (버튼만 숨기지 않음)
    const cur = (await s.snapshot()).issues[0];
    await assert.rejects(s.updateIssue(i.id, cur, 'take', 'u2', ' '), /댓글을 입력해 주세요/);
    await assert.rejects(s.updateIssue(i.id, cur, 'take', 'u2', 'x'.repeat(2001)), /2,000자까지/);
    await note(s, i.id, '가'.repeat(2000), 'u2');
    assert.equal((await s.snapshot()).issueNotes.filter((n) => !n.sys).length, 2);
    await assert.rejects(note(s, 'I-999', '없는 이슈', 'u2'), /이슈 I-999 을\(를\) 찾을 수 없습니다/);
  });
}

test('pmSync.all 과 같은 길: 테스트용 정해진 id(opts.nid)면 댓글 · 기록 줄 id 도 정해진 순서 — 메모리판 = DB판', async () => {
  const idGen = () => { let n = 0; return (p: string) => `${p}x${(++n).toString(36).padStart(4, '0')}`; };
  const mem = createPmStore(TODAY, { nid: idGen() });
  const db = seededDb(TODAY, { nid: idGen() });
  const dbs = createPmStore(TODAY, { db, nid: idGen() });
  for (const s of [mem, dbs]) { const i = await s.addIssue(COOP, 'u1', TODAY); await note(s, i.id, '댓글', 'u2'); }
  const a = (await mem.snapshot()).issueNotes.map((n) => n.id);
  assert.deepEqual(a, (await reread(db, TODAY)).issueNotes.map((n) => n.id));
  assert.ok(a.every((x) => ID_RE.test(x)));
});

test('S-39 댓글 1,000건 쌓인 뒤 화면 열기: 죽지 않음 · 읽는 시간을 한 번 재서 남김 (DB 가짜)', async (t) => {
  const mem = createPmStore(TODAY);
  const i = await mem.addIssue(COOP, 'u1', TODAY);
  const snap0 = mem.peek().snap;
  // 댓글 1,000건 (최근이 앞) — 저장 함수로 1,000번 부르면 시험이 느려 기록을 바로 만듦
  for (let k = 0; k < 1000; k++) {
    const at = `${TODAY}T${String(10 + Math.floor(k / 60)).padStart(2, '0')}:${String(k % 60).padStart(2, '0')}:00`;
    snap0.issueNotes.unshift(pmIssueNoteSchema.parse({ id: `${i.id}#${k.toString(36).padStart(8, '0')}`, issueId: i.id, by: k % 2 ? 'u2' : 'u1', at, text: `댓글 ${k} ${'가'.repeat(100)}` }));
  }
  const db = createFakePmDb();
  db.fill(snapshotRows(snap0));
  const t0 = performance.now();
  const s = createPmStore(TODAY, { db });
  const snap = (await s.refresh()).snap;
  const ms = performance.now() - t0;
  const t1 = performance.now();
  const talk = issueTalk(snap.issueNotes, i.id);
  const counts = issueCommentCounts(snap.issueNotes);
  const ms2 = performance.now() - t1;
  assert.equal(talk.length, 1001);
  assert.equal(counts.get(i.id), 1000);
  assert.deepEqual(s.notices(), []);
  t.diagnostic(`S-39 댓글 1,000건: 전체 읽기 ${ms.toFixed(0)}ms (읽기 요청 ${db.stats.reads}번) · 대화 줄 · 댓글 수 계산 ${ms2.toFixed(1)}ms`);
});

// ── RI-2 반영 (reviewer-3 시험 E · C13 · B1 을 옮김) ─────────────────

for (const [label, mk] of MODES) {
  test(`RI-2 꼭-1 [결정 12/02 사용자 (가)] 사업을 지우면 협조 요청 · 댓글 붙은 이슈는 '공통'으로 옮김 (연관 업무 · 설비 비움, 회신 · 확인 · 댓글 그대로) · 그 밖의 옛 이슈는 같이 지움 [${label}]`, async () => {
    const s = mk();
    const t = (await s.snapshot()).tasks[0];
    const P = t.projectId;
    const c = await s.addIssue({ ...COOP, projectId: P, title: '사업에 딸린 협조 요청', taskId: t.id, equip: '1라인' }, 'u1', TODAY);
    await s.latest('updateIssue', issueReplyMake(c.id, { ok: '가능', why: '', plan: '' }, 'u2', ORG, AT, TODAY));
    await s.latest('updateIssue', issueConfirmMake(c.id, { how: '대면', withId: 'u2', memo: '' }, 'u1', ORG, AT));
    await note(s, c.id, '협조 요청 댓글', 'u2');
    const o = await s.addIssue({ ...OLD, projectId: P, title: '댓글 붙은 옛 이슈', taskId: t.id }, 'u1', '2026-11-20');
    await note(s, o.id, '옛 이슈 댓글', 'u3');
    const z = await s.addIssue({ ...OLD, projectId: P, title: '댓글 없는 옛 이슈' }, 'u1', '2026-11-21');
    await s.removeProject(P, 'u1', TODAY);
    const snap = await s.snapshot();
    assert.deepEqual(snap.issues.map((x) => [x.id, x.projectId, x.taskId, x.equip, x.replies.length, x.confirms.length, x.status]).sort(), [
      [c.id, '', '', '', 1, 1, '대응중'],
      [o.id, '', '', '', 0, 0, '열림'],
    ]);
    assert.ok(!snap.issues.some((x) => x.id === z.id), '댓글 · 첨부 없는 옛 이슈는 같이 지움');
    assert.equal(snap.issueNotes.filter((n) => !n.sys && !snap.issues.some((x) => x.id === n.issueId)).length, 0, '주인 없는 댓글 0');
    assert.deepEqual(issueTalk(snap.issueNotes, z.id).map((n) => n.sys), ['등록'], '지운 옛 이슈의 기록 줄은 남음 (번호 지킴)');
    assert.equal(nextIssueId(snap.issues, snap.issueNotes), 'I-004');
  });
}

test('RI-2 꼭-2 저장이 중간에 끊겨도 틀린 기록 줄이 안 남음 — 기록 줄(note 새 문서)은 이슈 문서 고치기 뒤에 씀 (DB 가짜)', async () => {
  for (const n of [1, 2, 3]) {
    const db = seededDb(TODAY);
    const A = createPmStore(TODAY, { db });
    const i = await A.addIssue(COOP, 'u1', TODAY);
    db.failAt(n);
    await assert.rejects(A.latest('updateIssue', issueReplyMake(i.id, { ok: '가능', why: '', plan: '' }, 'u2', ORG, AT, TODAY)));
    const s = await reread(db, TODAY);
    const x = s.issues[0];
    const sys = s.issueNotes.filter((v) => v.sys && v.sys !== '등록').map((v) => v.sys).sort();
    // 쓰는 순서 = 이슈 문서(회신 · 상태) → 기록 줄 2건(같은 묶음). 끊긴 곳까지만 남음 — 기록 줄이 있으면 이슈에 그 회신 · 상태가 꼭 있음
    if (n === 1) assert.deepEqual([x.replies.length, x.status, sys], [0, '열림', []], '이슈 문서에서 끊김 → 기록 줄 0');
    else {
      assert.deepEqual([x.replies.length, x.status], [1, '대응중'], `${n}번째 쓰기에서 끊김 → 이슈는 이미 저장됨`);
      assert.equal(sys.length, 1, '기록 줄은 1건만 (빠질 수는 있어도 틀린 줄은 없음)');
    }
  }
});

test('RI-2 B1 두 사람이 쓰기까지 겹쳐 동시에 등록: 번호가 다르고 기록 줄은 이슈마다 자기 번호로 1건 · 다시 받기 전 번호로 쓴 문서가 안 남음 (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const B = createPmStore(TODAY, { db });
  await A.refresh(); await B.refresh();
  db.setWriteDelay(5);
  const [a, b] = await Promise.all([A.addIssue({ ...COOP, title: 'A 요청' }, 'u1', TODAY), B.addIssue({ ...COOP, title: 'B 요청' }, 'u2', TODAY)]);
  db.setWriteDelay(0);
  const s = await reread(db, TODAY);
  assert.deepEqual([a.id, b.id].sort(), ['I-001', 'I-002']);
  assert.deepEqual(s.issueNotes.map((n) => [n.issueId, n.id.split('#')[0], n.sys, n.text, n.by]).sort(), [[a.id, a.id, '등록', 'A 요청', 'u1'], [b.id, b.id, '등록', 'B 요청', 'u2']].sort());
  assert.equal(noteRows(db).length, 2);
});
