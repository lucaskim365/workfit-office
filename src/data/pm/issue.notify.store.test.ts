import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { IssueNoticeCtx, IssueOrg } from '@/domain/pm/issue';
import type { PmIssue, PmIssueInput } from '@/domain/pm/schema';
import { QueryClient } from '@tanstack/react-query';
import { addIssueNotify, noteIssueNotify, replyIssueNotify, updateIssueNotify, issueConfirmMake, issueOpenCheck, refetchPmSnapshot, PM_SNAP_KEY, type IssueNoticeOpts } from '@/features/pm/usePm';
import { issueOpener, pmMsgBad, type IssueWin } from '@/features/pm/issueOpener';
import { memoryNoticeRepo, noticeSay, pickNoticeRepo, pmNoticeRepo, sendIssueNotices, type PmNoticeInput, type PmNoticeRepo } from '@/features/pm/issueNotify';
import { mobileNotificationLink, mobileOpenLinkTarget } from '@/mobile/notificationLink';
import { clearPmSaveError, pmSaveBusState, reportPmSaveError } from '@/features/pm/pmSaveBus';
import { createPmStore, isPmDbSaveError, latestSnapshot, pmBase } from './pm.store';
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

test('RI-3 꼭-1 · 3-11 방금 온 알림을 누름: 화면 목록에 없으면 한 번 다시 읽고 → 있으면 창 · 그래도 없을 때만 안내 (DB 가짜 · 메모리 둘 다)', async () => {
  // DB 가짜: 받는 사람 화면이 먼저 읽어 둔 목록 → 보낸 사람이 등록
  const db = seededDb(TODAY);
  const sender = createPmStore(TODAY, { db });
  const recv = createPmStore(TODAY, { db });
  await sender.refresh();
  const cached = (await recv.refresh()).snap;
  const id = (await addIssueNotify(sender, COOP, 'u1', opts(fakeRepo().repo))).issue.id;
  let reads = 0;
  const reread = () => { reads++; return latestSnapshot(recv); };
  assert.equal(cached.issues.some((x) => x.id === id), false, '화면 목록에는 아직 없음');
  assert.equal(await issueOpenCheck(id, cached, reread, false), 'open');
  assert.equal(reads, 1);
  assert.equal(await issueOpenCheck('I-999', cached, reread, false), 'gone', '다시 읽어도 없음 → 안내');
  assert.equal(reads, 2);
  // 메모리: 저장소에만 들어간 이슈 (화면 캐시는 모름)
  const m = createPmStore(TODAY);
  const shown = m.peek().snap;
  const mid = (await m.addIssue(COOP, 'u2', TODAY)).id;
  assert.equal(await issueOpenCheck(mid, shown, () => latestSnapshot(m), false), 'open');
  // 목록에 있으면: 그냥 열 땐 다시 안 읽음 · 알림 · 주소로 들어오면(fresh) 다시 읽어 최신 댓글 · 회신
  const now = m.peek().snap;
  let r2 = 0;
  assert.equal(await issueOpenCheck(mid, now, async () => { r2++; return now; }, false), 'open');
  assert.equal(r2, 0);
  assert.equal(await issueOpenCheck(mid, now, async () => { r2++; return now; }, true), 'open');
  assert.equal(r2, 1);
  // 다시 읽기가 실패: 목록에 있으면 열고, 없으면 'fail' (없다고 단정하지 않음)
  const boom = async (): Promise<never> => { throw new Error('끊김'); };
  assert.equal(await issueOpenCheck(mid, now, boom, true), 'open');
  assert.equal(await issueOpenCheck('I-998', now, boom, false), 'fail');
  // 화면: openIssue 가 이 판정을 쓰고, 주소(🔔)로 들어오면 fresh
  const modals = readFileSync(join(process.cwd(), 'src/modules/gw/pm/views/ticket/usePmModals.tsx'), 'utf8');
  assert.match(modals.slice(modals.indexOf('const openIssue'), modals.indexOf('const openTask')), /issueOpenCheck\(/);
  assert.match(readFileSync(join(process.cwd(), 'src/modules/gw/pm/views/issue/IssueView.tsx'), 'utf8'), /modals\.openIssue\(issP === 'new' \? null : issP, '', \{ fresh: true \}\)/);
});

test('RI-3 꼭-2 · 3-12 · S-41 휴대폰 푸시 배너 길 [총괄 결정 12/02 ㉮]: 서비스워커 · 휴대폰 앱도 PM 이슈 링크만 PC 주소 그대로, 다른 변환은 그대로', () => {
  const PM = '/gw/task?v=risk/issue&issue=I-012';
  const sw = readFileSync(join(process.cwd(), 'public/firebase-messaging-sw.js'), 'utf8');
  const src = sw.slice(sw.indexOf('function swMobileLink('), sw.indexOf('// swMobileLink 끝'));
  const swMobileLink = new Function('self', `${src}; return swMobileLink;`)({ location: { origin: 'https://intra.test' } }) as (u: string) => string;
  assert.equal(swMobileLink(PM), PM);
  assert.equal(swMobileLink(`${PM}#x`), `${PM}#x`);
  // 다른 링크 = 지금 규칙(/gw → /m) 한 글자도 그대로
  for (const u of ['/gw/task?date=2026-12-01', '/gw/task?v=dash/my', '/gw/calendar?date=2026-11-03', '/gw/approval?doc=D-1', '/gw/work-plan', '/gwx/a', '/other']) assert.equal(swMobileLink(u), u.replace(/^\/gw/, '/m'), u);
  assert.equal(sw.split("data.linkUrl.replace(/^\\/gw/, '/m')").length - 1, 0, '두 곳 모두 swMobileLink 로');
  assert.equal(sw.split('swMobileLink(data.linkUrl)').length - 1, 2);
  // 휴대폰 앱이 서비스워커에게 받은 주소: /m 주소 그대로 · PM 이슈 링크도 받음 · 그 밖은 버림 (지금 규칙)
  const o = 'https://intra.test';
  assert.equal(mobileOpenLinkTarget(PM, o), PM);
  assert.equal(mobileOpenLinkTarget('/m/task?v=risk/issue&issue=I-012', o), '/m/task?v=risk/issue&issue=I-012');
  assert.equal(mobileOpenLinkTarget('/m/room/R1#a', o), '/m/room/R1#a');
  assert.equal(mobileOpenLinkTarget('/m', o), '/m');
  for (const u of ['/gw/calendar?date=1', '/gw/task?v=dash/my', 'https://evil.test/m/room/1', '/mx', '/']) assert.equal(mobileOpenLinkTarget(u, o), null, u);
  assert.match(readFileSync(join(process.cwd(), 'src/mobile/MobileApp.tsx'), 'utf8'), /mobileOpenLinkTarget\(data\.linkUrl, window\.location\.origin\)/);
});

test('RI-3 사소-1 · 사소-2 저장 뒤 알림 단계는 무엇이 나도 실패 수로 끝남(저장 실패처럼 안 끝남) · 협조 요청인데 받는 사람 0명이면 안내', async () => {
  const s = createPmStore(TODAY);
  const badOrg: IssueOrg = { ...ORG, deptsOf: () => { throw new Error('조직 계산 오류'); } };
  const r = await addIssueNotify(s, COOP, 'u1', opts(fakeRepo().repo, { org: badOrg }));
  assert.equal(s.peek().snap.issues.length, 1, '이슈 1건 (다시 눌러 2건 생기지 않게 오류 없이 끝남)');
  assert.ok(r.notice.failed >= 1 && r.notice.sent === 0);
  assert.equal(noticeSay(r.notice), `알림을 보내지 못했습니다 (${r.notice.failed}명)`);
  // 협조 요청 · 받는 사람 0명 (사람 없는 부서, S-18)
  const z = await addIssueNotify(s, { ...COOP, toDept: 'D99' }, 'u1', opts(fakeRepo().repo));
  assert.equal(noticeSay(z.notice), '알림 받는 사람 없음');
  const zc = await noteIssueNotify(s, z.issue.id, '혼잣말', 'u1', opts(fakeRepo().repo));
  assert.equal(noticeSay(zc.notice), '알림 받는 사람 없음');
  // 옛 이슈(협조 칸 없음) 등록 · 받는 사람 없는 옛 이슈 댓글 → 안내 없음 (지금처럼)
  const o = await addIssueNotify(s, { ...OLD, ownerId: '' }, 'u1', opts(fakeRepo().repo));
  assert.equal(noticeSay(o.notice), '');
  assert.equal(noticeSay((await noteIssueNotify(s, o.issue.id, '메모', 'u1', opts(fakeRepo().repo))).notice), '');
});

test('RI-3 사소-5 메모리 모드 가짜 보내기 기록은 최근 200줄만', async () => {
  const mem = pickNoticeRepo('memory', async () => fakeRepo().repo);
  memoryNoticeRepo.failNext = 0;
  const list = Array.from({ length: 230 }, (_, k) => ({ userId: `x${k}`, title: 't', text: 'x', link: 'l' }));
  await sendIssueNotices(list, '김개발', mem);
  assert.equal(memoryNoticeRepo.rows.length, 200);
  assert.equal(memoryNoticeRepo.rows.at(-1)?.userId, 'x229');
});

/** 이슈 창 여는 일 (가짜 화면) — 지금 열린 창 · 안내 · '여는 중' 을 적음. check 는 손으로 끝내는 약속 */
function fakeWin(list: string[]) {
  const st = { win: null as IssueWin, says: [] as string[], busy: null as string | null, shows: [] as IssueWin[] };
  const waits: Array<(r: 'open' | 'gone' | 'fail') => void> = [];
  const op = issueOpener({
    current: () => st.win,
    inList: (id) => list.includes(id),
    check: () => new Promise((res) => waits.push(res)),
    show: (w) => { st.win = w; st.shows.push(w); },
    say: (m) => st.says.push(m),
    busy: (id) => { st.busy = id; },
  });
  return { st, op, waits };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('RI-3 꼭-3 [총괄 결정 12/02 ㉮] 이슈 창이 열린 채 알림 · 주소로 다른 이슈가 오면 지금 창 그대로(쓰던 내용 지킴) · 안내만 — 창이 다른 이슈로 바뀌는 길 0', async () => {
  const { st, op, waits } = fakeWin(['I-001', 'I-002']);
  op.open('I-001', '', false);
  assert.deepEqual(st.win, { id: 'I-001', site: '' });
  op.open('I-002', '', true); // 🔔 · 푸시 배너 → ?issue=I-002
  assert.deepEqual(st.win, { id: 'I-001', site: '' }, '지금 창 그대로');
  assert.equal(waits.length, 0, '다시 읽지도 않음');
  assert.equal(st.says.at(-1), 'I-002 이슈 알림이 왔습니다 — 지금 창을 닫은 뒤 다시 눌러 주세요');
  op.open(null, '', true); // ?issue=new
  op.open('I-002', '', false); // 다른 길(카드 등)로 와도
  assert.deepEqual(st.shows, [{ id: 'I-001', site: '' }], '창은 한 번만 — 번호가 바뀌는 길 0');
  // 새 등록 창을 쓰던 중이어도 같음
  const n = fakeWin(['I-001']);
  n.op.open(null, 'P2', false);
  n.op.open('I-001', '', true);
  assert.deepEqual(n.st.win, { id: null, site: 'P2' });
  assert.match(n.st.says.at(-1)!, /^I-001 이슈 알림이 왔습니다/);
});

test('RI-3 꼭-3 다시 읽기를 기다리는 사이 다른 창을 열었으면 늦게 끝난 읽기는 창을 바꾸지 않음(마지막 요청만) · 여는 중 표시 · 열지 못함은 빨강', async () => {
  const { st, op, waits } = fakeWin(['I-001', 'I-003']);
  op.open('I-009', '', true); // 알림 → 다시 읽는 중
  assert.equal(st.busy, 'I-009', '여는 중 표시');
  assert.equal(st.win, null);
  op.open('I-003', '', false); // 기다리는 사이 카드 C 를 누름
  assert.deepEqual(st.win, { id: 'I-003', site: '' });
  assert.equal(st.busy, null);
  waits[0]('open'); await tick();
  assert.deepEqual(st.win, { id: 'I-003', site: '' }, '늦게 끝난 읽기는 C 창을 B 로 안 바꿈');
  assert.deepEqual(st.shows, [{ id: 'I-003', site: '' }]);
  // 다른 창(업무 · 티켓 · 사업 · 발행)을 열면 stop → 늦게 끝나도 이슈 창 안 뜸 · 안내도 없음
  const b = fakeWin([]);
  b.op.open('I-004', '', true);
  b.op.stop();
  assert.equal(b.st.busy, null);
  b.waits[0]('gone'); await tick();
  assert.equal(b.st.win, null);
  assert.deepEqual(b.st.says, []);
  // 알림 두 번 연달아 → 마지막 것만
  const c = fakeWin([]);
  c.op.open('I-005', '', true);
  c.op.open('I-006', '', true);
  c.waits[1]('open'); await tick();
  c.waits[0]('open'); await tick();
  assert.deepEqual(c.st.shows, [{ id: 'I-006', site: '' }]);
  // 결과 안내 · 빨강
  const d = fakeWin([]);
  d.op.open('I-007', '', true); d.waits[0]('fail'); await tick();
  d.op.open('I-008', '', true); d.waits[1]('gone'); await tick();
  assert.deepEqual(d.st.says, ['I-007 이슈를 열지 못했습니다 — 연결을 확인하고 다시 눌러 주세요', 'I-008 이슈를 찾을 수 없습니다 — 지워졌거나 없는 번호입니다']);
  assert.equal(pmMsgBad(d.st.says[0]), true, "'열지 못했습니다' = 빨강 · 10초");
  assert.equal(pmMsgBad('알림을 보내지 못했습니다 (2명)'), true);
  assert.equal(pmMsgBad(d.st.says[1]), false);
  assert.equal(pmMsgBad('I-001 수정 완료 · 알림 2명'), false);
});

test('RI-3 꼭-3 · 검토 시험 H 저장 계층: 앞 이슈(A) 기준표로 다른 번호(B)를 저장하면 막힘 — B 그대로 · 틀린 업무협조 요청 0줄 · 창에 key(이슈 번호)', async () => {
  const s = createPmStore(TODAY);
  const a = (await addIssueNotify(s, { ...COOP, title: 'A — 내가 고치던 요청', toDept: 'D31' }, 'u1', opts(fakeRepo().repo))).issue;
  const b = (await addIssueNotify(s, { ...COOP, title: 'B — 방금 온 남의 요청', toDept: 'D20', fromDept: 'D31', desc: 'B 내용' }, 'u8', opts(fakeRepo().repo))).issue;
  const f = fakeRepo();
  const err = await updateIssueNotify(s, [pmBase('issues', a.id, a)], b.id, { ...formOf(a), title: 'A — 내가 고치던 요청 (고침)' }, 'u1', opts(f.repo)).then(() => null, (e: unknown) => e);
  assert.match(String((err as Error)?.message), /창을 닫고 다시 열어/);
  // RI-3 2차사소-2: PM 저장 실패 종류 → 화면 공통 안내(PmSaveLayer)가 띄움 (말없이 [저장]이 안 되는 일 없음)
  assert.equal(isPmDbSaveError(err), true);
  reportPmSaveError(err);
  assert.match(pmSaveBusState().last?.msg ?? '', /이슈가 아닌 창의 값입니다 — 창을 닫고 다시 열어 주세요/);
  clearPmSaveError();
  const nb = s.peek().snap.issues.find((x) => x.id === b.id)!;
  assert.deepEqual([nb.title, nb.toDept, nb.fromDept, nb.desc, nb.by], ['B — 방금 온 남의 요청', 'D20', 'D31', 'B 내용', 'u8']);
  assert.equal(f.calls(), 0);
  // 제 기준표면 지금처럼 저장
  await updateIssueNotify(s, [pmBase('issues', b.id, b)], b.id, { ...formOf(b), desc: 'B 내용 더함' }, 'u8', opts(f.repo));
  assert.equal(s.peek().snap.issues.find((x) => x.id === b.id)!.desc, 'B 내용 더함');
  // 화면: 창에 key = 이슈 번호 (닫혔다 다른 이슈로 열리면 입력값 · 기준표를 새로 만듦) · openIssue 는 issueOpener
  const modals = readFileSync(join(process.cwd(), 'src/modules/gw/pm/views/ticket/usePmModals.tsx'), 'utf8');
  const k = modals.indexOf('<IssueFormModal issue=');
  assert.match(modals.slice(k, modals.indexOf('/>', k)), /key=\{issShown\.id \?\? 'new'\}/);
  assert.match(modals, /issueOpener\(/);
});

test('RI-3 새사소-1 다시 읽기: 방금(3초 안) 읽은 목록이면 다시 안 읽음(PM 을 처음 열며 알림 주소로 들어와도 한 번) · 오래됐으면 한 번 읽음', async () => {
  const qc = new QueryClient();
  let reads = 0;
  const load = async () => { reads++; return createPmStore(TODAY).peek().snap; };
  await refetchPmSnapshot(qc, load); // 처음 = 읽음
  assert.equal(reads, 1);
  await refetchPmSnapshot(qc, load); // 바로 또 = 안 읽음
  assert.equal(reads, 1);
  qc.setQueryData(PM_SNAP_KEY, createPmStore(TODAY).peek().snap, { updatedAt: Date.now() - 10_000 });
  await refetchPmSnapshot(qc, load);
  assert.equal(reads, 2);
  // 목록에 없는 번호(방금 등록된 이슈)는 방금 읽었어도 새로 읽음 (꼭-1 — 화면이 freshMs 0 으로 부름)
  await refetchPmSnapshot(qc, load, 0);
  assert.equal(reads, 3);
  qc.clear();
  const modals = readFileSync(join(process.cwd(), 'src/modules/gw/pm/views/ticket/usePmModals.tsx'), 'utf8');
  assert.match(modals, /refetch\(known \? PM_REREAD_FRESH_MS : 0\)/);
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
