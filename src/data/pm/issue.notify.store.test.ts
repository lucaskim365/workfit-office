import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { IssueNoticeCtx, IssueOrg } from '@/domain/pm/issue';
import type { PmIssue, PmIssueInput } from '@/domain/pm/schema';
import { addIssueNotify, noteIssueNotify, replyIssueNotify, updateIssueNotify, issueConfirmMake, type IssueNoticeOpts } from '@/features/pm/usePm';
import { memoryNoticeRepo, noticeSay, pickNoticeRepo, pmNoticeRepo, sendIssueNotices, type PmNoticeInput, type PmNoticeRepo } from '@/features/pm/issueNotify';
import { mobileNotificationLink } from '@/mobile/notificationLink';
import { createPmStore, pmBase } from './pm.store';
import { seededDb } from './pmTestStores';

/**
 * 이슈 개선 I-3 (설계 11장 '알림' · 통과 조건 RI-0 3-1 ~ 3-14 · S-36 · S-41 · S-43 · S-44) — 저장이 끝난 뒤 보내기 · 보내기 함수 · 메모리 / DB 모드 나눔 · 휴대폰 링크.
 * 알림 저장소는 가짜(주입)만 — 실제 notifications 쓰기 0. PM 저장은 메모리판 · 가짜 DB.
 */
const TODAY = '2026-12-01';
const AT = `${TODAY}T10:00:00`;
const MEM: Record<string, string[]> = { u1: ['D10'], u2: ['D20'], u3: ['D20'], u4: ['D31', 'D20'], u8: ['D31'], u9: ['D20'], u10: ['D20'] };
const ORG: IssueOrg = { deptsOf: (u) => MEM[u] ?? [], parentOf: (d) => (d === 'D31' ? 'D30' : ''), deptName: (d) => ({ D10: '개발팀', D20: '영업팀', D30: '경영지원본부', D31: '재무팀' }[d] ?? '') };
const PEOPLE = ['u1', 'u2', 'u3', 'u4', 'u8'].map((id) => ({ id }));
const OLD: PmIssueInput = { projectId: 'P2', title: '통신 끊김', cat: '기타', sev: '높음', status: '열림', ownerId: 'u2', watchIds: [], date: '2026-11-20', equip: '', taskId: '', desc: '', action: '' };
const COOP: PmIssueInput = { ...OLD, projectId: '', title: '견적 검토 요청', ownerId: '', date: TODAY, fromDept: 'D10', toDept: 'D20', prio: '긴급' };
const formOf = (i: PmIssue): PmIssueInput => { const { id: _i, by: _b, at: _a, esc: _e, replies: _r, confirms: _c, files: _f, ...v } = i; return v; };

/** 가짜 알림 저장소 — 부른 것을 모두 적음. failAt = 몇 번째 부름(1부터)을 실패시킬지 */
function fakeRepo(failAt: number[] = []) {
  const rows: PmNoticeInput[] = [];
  let n = 0;
  const repo: PmNoticeRepo = { async create(x) { n++; if (failAt.includes(n)) throw new Error('끊김'); rows.push(x); return x; } };
  return { rows, repo, calls: () => n };
}
const opts = (repo: PmNoticeRepo, ctx: Partial<IssueNoticeCtx> = {}): IssueNoticeOpts => ({ org: ORG, people: PEOPLE, senderName: '김개발', repo: async () => repo, ...ctx });

test('3-4 · 3-5 · 3-6 · S-36 두 사람이 동시에 등록해 번호를 다시 받음(I-001 → I-002): 저장이 끝난 뒤 최종 번호로 받는 사람마다 1줄 (DB 가짜)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const B = createPmStore(TODAY, { db });
  await A.refresh(); await B.refresh();
  const fa = fakeRepo();
  const fb = fakeRepo();
  const a = await addIssueNotify(A, { ...COOP, title: 'A 요청' }, 'u1', opts(fa.repo));
  const b = await addIssueNotify(B, { ...COOP, title: 'B 요청', fromDept: 'D31', toDept: 'D20' }, 'u8', opts(fb.repo));
  assert.deepEqual([a.issue.id, b.issue.id], ['I-001', 'I-002']);
  assert.deepEqual(b.notice, { sent: 3, failed: 0, fake: false });
  assert.equal(fb.calls(), 3, '번호를 다시 받아 저장을 다시 해도 한 번만');
  assert.deepEqual(fb.rows.map((r) => r.userId).sort(), ['u2', 'u3', 'u4']);
  assert.ok(fb.rows.every((r) => r.linkUrl === '/gw/task?v=risk/issue&issue=I-002'), '링크 = 최종 번호');
  assert.deepEqual(fb.rows[0], { userId: fb.rows[0].userId, type: '시스템', title: '업무협조 요청', text: '[긴급 (1~2일 내 처리)] B 요청 · 재무팀', senderName: '김개발', linkUrl: '/gw/task?v=risk/issue&issue=I-002' });
});

test('3-5 저장이 막히면 알림 0줄 (등록 · 수정 창 · 회신 · 댓글)', async () => {
  const f = fakeRepo();
  const off = createPmStore(TODAY, { blocked: '저장소 준비 안 됨' });
  await assert.rejects(addIssueNotify(off, COOP, 'u1', opts(f.repo)));
  // 남이 먼저 고침 → 수정 창 저장 막힘
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const i = (await addIssueNotify(A, OLD, 'u1', opts(f.repo))).issue;
  const base = [pmBase('issues', i.id, A.peek().snap.issues[0])];
  const B = createPmStore(TODAY, { db });
  await B.refresh();
  await B.updateIssue(i.id, { ...formOf(B.peek().snap.issues[0]), title: 'B 가 고침' }, 'keep', 'u2');
  await assert.rejects(updateIssueNotify(A, base, i.id, { ...formOf(i), toDept: 'D20', prio: '당일' }, 'u1', opts(f.repo)));
  // 해결된 요청에 회신 · 공백 댓글 → 저장 함수가 막음
  const m = createPmStore(TODAY);
  const r = (await addIssueNotify(m, COOP, 'u1', opts(fakeRepo().repo))).issue;
  await m.updateIssue(r.id, { ...formOf(r), status: '해결', action: '끝' }, 'keep', 'u1');
  await assert.rejects(replyIssueNotify(m, r.id, { ok: '가능', why: '', plan: '' }, 'u2', AT, TODAY, opts(f.repo)));
  await assert.rejects(noteIssueNotify(m, r.id, '   ', 'u2', opts(f.repo)));
  assert.equal(f.calls(), 0);
});

test('3-1 · 3-9 · 3-13 보내는 때: 새 요청 · 회신 · 댓글(댓글마다 1줄) / 옛 이슈 등록 · 내용만 고침 · 상태 바꿈 · 송수신 확인 = 0줄', async () => {
  const s = createPmStore(TODAY);
  const f = fakeRepo();
  const o = await addIssueNotify(s, OLD, 'u1', opts(f.repo));
  assert.deepEqual(o.notice, { sent: 0, failed: 0, fake: false }, '옛 이슈(협조 칸 없음) 등록 = 0');
  const i = (await addIssueNotify(s, COOP, 'u1', opts(f.repo))).issue;
  assert.equal(f.calls(), 3);
  const cur = () => s.peek().snap.issues.find((x) => x.id === i.id)!;
  // 내용만 · 담당자 · 상태 · 우선순위 고침 = 0
  for (const p of [{ desc: '내용' }, { ownerId: 'u3' }, { status: '대응중' as const }, { prio: '즉시' as const }]) {
    const r = await updateIssueNotify(s, [], i.id, { ...formOf(cur()), ...p }, 'u1', opts(f.repo));
    assert.equal(r.notice.sent + r.notice.failed, 0, JSON.stringify(p));
  }
  // 송수신 확인 = 그룹웨어 알림 없음 (보내는 길이 없음 — 확인은 latest 저장만)
  await s.latest('updateIssue', issueConfirmMake(i.id, { how: '통화', withId: 'u2', memo: '' }, 'u1', ORG, AT));
  assert.equal(f.calls(), 3);
  // 회신 → 요청자 1줄
  const rp = await replyIssueNotify(s, i.id, { ok: '불가', why: '인력 없음', plan: '' }, 'u3', AT, TODAY, opts(f.repo, { people: PEOPLE }));
  assert.deepEqual(rp.notice, { sent: 1, failed: 0, fake: false });
  assert.deepEqual([f.rows[3].userId, f.rows[3].title, f.rows[3].text], ['u1', '협조 회신', '불가 · 견적 검토 요청 · 사유: 인력 없음']);
  // 수신 팀을 바꿔 다시 요청 (S-22 — 화면은 수신 팀을 바꾸면 담당자를 비움) → 새 팀(재무팀 u4 · u8)에 1번씩
  await updateIssueNotify(s, [], i.id, { ...formOf(cur()), toDept: 'D31', ownerId: '' }, 'u1', opts(f.repo));
  assert.deepEqual(f.rows.slice(4).map((r) => [r.userId, r.title]).sort(), [['u4', '업무협조 요청'], ['u8', '업무협조 요청']]);
  // 댓글 3개 (u4 가 씀, 담당자 없음) → 받는 사람(요청자 u1 · 수신 팀 u8)마다 3줄 [총괄 결정 12/01 '댓글마다 1줄']
  const k0 = f.calls();
  for (const t of ['첫째', '둘째', '셋째']) await noteIssueNotify(s, i.id, t, 'u4', opts(f.repo));
  const cs = f.rows.slice(k0);
  assert.equal(cs.length, 6);
  assert.deepEqual([...new Set(cs.map((r) => r.userId))].sort(), ['u1', 'u8']);
  assert.ok(cs.every((r) => r.title === '이슈 댓글' && r.type === '시스템' && r.linkUrl === `/gw/task?v=risk/issue&issue=${i.id}`));
});

test('3-7 · S-43 · S-44 알림 쓰기가 실패해도 이슈는 저장된 채 · 실패한 사람 수를 돌려줌 · 스스로 다시 보내지 않음 · 10명이면 10줄 한 번', async () => {
  const people = ['u1', 'u2', 'u3', 'u4', 'u9', 'u10'].map((id) => ({ id }));
  const s = createPmStore(TODAY);
  const f = fakeRepo([3]);
  const r = await addIssueNotify(s, COOP, 'u1', opts(f.repo, { people }));
  assert.deepEqual(r.notice, { sent: 4, failed: 1, fake: false });
  assert.equal(f.calls(), 5, '다시 보내지 않음');
  assert.equal(s.peek().snap.issues[0].id, r.issue.id, '이슈는 저장됨');
  assert.equal(noticeSay(r.notice), '알림을 보내지 못했습니다 (1명)');
  // 알림 저장소를 아예 못 불러옴 → 받는 사람 모두 실패로 셈, 저장은 그대로
  const broken = await addIssueNotify(s, COOP, 'u1', { ...opts(f.repo, { people }), repo: async () => { throw new Error('불러오기 실패'); } });
  assert.deepEqual(broken.notice, { sent: 0, failed: 5, fake: false });
  assert.equal(s.peek().snap.issues.length, 2);
  // 10명
  const ten = Array.from({ length: 10 }, (_, k) => `t${k}`);
  const org10: IssueOrg = { ...ORG, deptsOf: (u) => (u.startsWith('t') ? ['D20'] : ORG.deptsOf(u)) };
  const g = fakeRepo();
  await addIssueNotify(s, { ...COOP, prio: '즉시' }, 'u1', opts(g.repo, { org: org10, people: ten.map((id) => ({ id })) }));
  assert.equal(g.calls(), 10);
  assert.deepEqual(g.rows.map((x) => x.userId).sort(), [...ten].sort());
});

test('3-8 보내기 함수는 create 하나만 부름 · 종류는 시스템만 · 받는 사람 0명이면 쓰기 0', async () => {
  const touched = new Set<string>();
  const f = fakeRepo();
  const spy = new Proxy(f.repo, { get(t, k) { touched.add(String(k)); return (t as unknown as Record<string | symbol, unknown>)[k]; } });
  const r = await sendIssueNotices([{ userId: 'u2', title: '업무협조 요청', text: 'x', link: '/gw/task?v=risk/issue&issue=I-001' }], '김개발', async () => spy);
  assert.deepEqual(r, { sent: 1, failed: 0, fake: false });
  assert.deepEqual([...touched].filter((k) => k !== 'then' && k !== 'fake'), ['create']);
  assert.ok(f.rows.every((x) => x.type === '시스템'));
  let loaded = 0;
  assert.deepEqual(await sendIssueNotices([], '김개발', async () => { loaded++; return f.repo; }), { sent: 0, failed: 0, fake: false });
  assert.equal(loaded, 0, '0명이면 알림 저장소를 부르지도 않음');
});

test('메모리 모드 = 실제 notificationRepo 로 보내지 않음 (가짜 보내기) · DB 모드만 실제 저장소 · 화면 안내 글', async () => {
  let real = 0;
  const loadReal = async () => { real++; return fakeRepo().repo; };
  const mem = pickNoticeRepo('memory', loadReal);
  const r = await sendIssueNotices([{ userId: 'u2', title: '업무협조 요청', text: 'x', link: '/gw/task?v=risk/issue&issue=I-001' }], '김개발', mem);
  assert.equal(real, 0, '메모리 모드는 실제 알림 저장소를 불러오지도 않음');
  assert.deepEqual(r, { sent: 1, failed: 0, fake: true });
  assert.equal(memoryNoticeRepo.rows.at(-1)?.userId, 'u2', '가짜 보내기는 메모리에만 적음');
  await pickNoticeRepo('appwrite', loadReal)();
  assert.equal(real, 1, 'DB 모드만 실제 저장소');
  // 테스트 · 개발 서버 기본(VITE_PM_DRIVER 없음) = 메모리
  assert.equal((await pmNoticeRepo()).fake, true);
  // 메모리 모드 화면 확인용 실패 넣기 (다음 n번 실패)
  memoryNoticeRepo.failNext = 1;
  const r2 = await sendIssueNotices([{ userId: 'u2', title: 't', text: 'x', link: 'l' }, { userId: 'u3', title: 't', text: 'x', link: 'l' }], '김개발', mem);
  assert.deepEqual(r2, { sent: 1, failed: 1, fake: true });
  assert.equal(memoryNoticeRepo.failNext, 0);
  assert.equal(noticeSay({ sent: 0, failed: 0, fake: false }), '');
  assert.equal(noticeSay({ sent: 3, failed: 0, fake: false }), '알림 3명');
  assert.equal(noticeSay({ sent: 3, failed: 0, fake: true }), '알림 3명 (메모리 모드 — 실제로 보내지 않음)');
  assert.equal(noticeSay({ sent: 0, failed: 2, fake: false }), '알림을 보내지 못했습니다 (2명)');
});

test('3-12 · S-41 휴대폰: PM 이슈 링크는 휴대폰 주소로 바꾸지 않고 그대로(업무계획이 열리지 않음) · 다른 링크 변환은 그대로', () => {
  assert.equal(mobileNotificationLink('/gw/task?v=risk/issue&issue=I-012'), '/gw/task?v=risk/issue&issue=I-012');
  assert.equal(mobileNotificationLink('/gw/task?date=2026-12-01'), '/m/task?date=2026-12-01', 'PM 이슈가 아닌 /gw/task 는 지금처럼');
  assert.equal(mobileNotificationLink('/gw/task?v=dash/my'), '/m/task?v=dash/my');
  assert.equal(mobileNotificationLink('/gw/calendar?date=2026-11-03'), '/m/calendar?date=2026-11-03');
  assert.equal(mobileNotificationLink('/gw/approval?doc=DOC-1'), '/m/approval/DOC-1');
});

test('3-8 · 3-10 · 3-14 · N-5 PM 코드: 알림 함수는 create 만 · 알림 설정 · 종류 정의를 읽어 거르지 않음 · 결재 문서 · 서식을 부르지 않음 (글자 찾기)', () => {
  const root = join(process.cwd(), 'src');
  const files: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p); } };
  for (const d of ['domain/pm', 'data/pm', 'features/pm', 'modules/gw/pm']) walk(join(root, d));
  const src = files.map((p) => [p, readFileSync(p, 'utf8')] as const);
  const hits = (re: RegExp) => src.filter(([, t]) => re.test(t)).map(([p]) => p.slice(root.length + 1).replace(/\\/g, '/'));
  assert.deepEqual(hits(/notification\.repo/), ['features/pm/issueNotify.ts'], '알림 저장소를 부르는 곳 = issueNotify.ts 하나');
  assert.deepEqual(hits(/markAsRead|markAllAsRead|removePendingRequests|markDocumentNotificationsRead|\.subscribe\(/), []);
  assert.deepEqual(hits(/notificationPrefs|liveNotification|pushToken|NotificationPrefs/), [], '알림 설정 · 종류 정의를 읽지 않음 — 거르기는 지금 규칙(푸시 함수)이');
  assert.deepEqual(hits(/approvalDocs|approvalForms/), []);
  const notify = src.find(([p]) => p.endsWith('issueNotify.ts'))![1];
  const types = [...notify.matchAll(/type: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(types.length > 0 && types.every((t) => t === '시스템'), `종류 = 시스템만 (${types})`);
});
