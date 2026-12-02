import assert from 'node:assert/strict';
import test from 'node:test';
import { pmIssueSchema, type PmIssue, type PmIssueReply } from './schema';
import { issueEditNotice, issueLink, issueNotices, issueNoticeTargets, type IssueNoticeCtx, type IssueOrg } from './issue';

/**
 * 이슈 개선 I-3 (설계 11장 '알림' · 통과 조건 RI-0 I-3) — 순수 함수: 알림 받는 사람 · 알림 한 줄의 모양 · 수정 창 저장이 새 요청인가.
 * 기준 데이터 = RI-0 0장: D10 개발팀 · D20 영업팀 · D30 경영지원본부 · D31 재무팀(D30 아래) /
 * u1 개발 · u2 u3 영업 · u4 재무 본직 + 영업 겸직 · u5 부서 없음 · u6 퇴사(사람 목록에 없음) · u7 테스트 계정 · u8 재무.
 */
const D1 = '2026-12-01';
const DEPT: Record<string, { name: string; parent: string }> = { D10: { name: '개발팀', parent: '' }, D20: { name: '영업팀', parent: '' }, D30: { name: '경영지원본부', parent: '' }, D31: { name: '재무팀', parent: 'D30' } };
const MEM: Record<string, string[]> = { u1: ['D10'], u2: ['D20'], u3: ['D20'], u4: ['D31', 'D20'], u5: [], u7: ['D20'], u8: ['D31'] };
const ORG: IssueOrg = { deptsOf: (u) => MEM[u] ?? [], parentOf: (d) => DEPT[d]?.parent ?? '', deptName: (d) => DEPT[d]?.name ?? '' };
/** 사람 목록 = usePmPeople (퇴사 '미사용' u6 은 이미 빠짐) · u7 은 테스트 계정 */
const CTX: IssueNoticeCtx = { org: ORG, people: ['u1', 'u2', 'u3', 'u4', 'u5', 'u7', 'u8'].map((id) => ({ id, test: id === 'u7' })) };
/** 기준 요청 R: 등록 u1 · 개발 → 영업 · 수신 담당자 없음 · 공통 · I-012 */
const R = (o: Partial<PmIssue> = {}): PmIssue => pmIssueSchema.parse({ id: 'I-012', title: '견적 검토 요청', by: 'u1', at: D1, date: D1, fromDept: 'D10', toDept: 'D20', prio: '긴급', ownerId: '', ...o });
/** 옛 이슈 O */
const O = pmIssueSchema.parse({ id: 'I-003', projectId: 'P9', title: '통신 끊김', sev: '높음', status: '열림', ownerId: 'u2', by: 'u1', date: '2026-11-20', at: '2026-11-20' });
const sorted = (a: string[]) => [...a].sort();

test('3-1 받는 사람: 새 요청 → 수신 팀 전원(겸직 포함) / 담당자 있으면 담당자만 / 회신 → 요청자 / 댓글 → 요청자 · 팀(또는 담당자) · 관련자, 쓴 사람 빼고', () => {
  assert.deepEqual(sorted(issueNoticeTargets('요청', R(), 'u1', CTX)), ['u2', 'u3', 'u4'], 'u7 테스트 계정 · u8 다른 팀 · u1 나 자신 빠짐');
  assert.deepEqual(issueNoticeTargets('요청', R({ ownerId: 'u2' }), 'u1', CTX), ['u2']);
  assert.deepEqual(issueNoticeTargets('회신', R(), 'u2', CTX), ['u1']);
  assert.deepEqual(sorted(issueNoticeTargets('댓글', R({ watchIds: ['u8'] }), 'u3', CTX)), ['u1', 'u2', 'u4', 'u8']);
  assert.deepEqual(sorted(issueNoticeTargets('댓글', R({ ownerId: 'u2', watchIds: ['u8'] }), 'u3', CTX)), ['u1', 'u2', 'u8'], '담당자가 있으면 팀 대신 담당자');
  assert.deepEqual(sorted(issueNoticeTargets('댓글', R({ ownerId: 'u2' }), 'u2', CTX)), ['u1'], '담당자가 쓴 댓글 → 요청자');
  // 옛 이슈 댓글: 등록자 · 담당자 · 관련자 (수신 팀 없음)
  assert.deepEqual(sorted(issueNoticeTargets('댓글', O, 'u3', CTX)), ['u1', 'u2']);
  // 본부(D30)로 온 요청 = 산하 재무팀 사람도 (11.2 '받은 요청')
  assert.deepEqual(sorted(issueNoticeTargets('요청', R({ toDept: 'D30' }), 'u1', CTX)), ['u4', 'u8']);
});

test('3-2 즉시 처리 = 수신 담당자가 있어도 수신 팀 전원 (+ 담당자) [총괄 결정 12/01]', () => {
  assert.deepEqual(sorted(issueNoticeTargets('요청', R({ prio: '즉시', ownerId: 'u2' }), 'u1', CTX)), ['u2', 'u3', 'u4']);
  assert.deepEqual(sorted(issueNoticeTargets('요청', R({ prio: '즉시', ownerId: 'u8' }), 'u1', CTX)), ['u2', 'u3', 'u4', 'u8'], '다른 팀 담당자도 더함');
  assert.deepEqual(issueNoticeTargets('요청', R({ prio: '당일', ownerId: 'u2' }), 'u1', CTX), ['u2'], '즉시가 아니면 담당자만');
});

test('3-3 빼는 사람: 나 자신 · 퇴사(u6) · 테스트 계정(u7) · 모르는 id · 같은 사람은 한 번 · 0명이면 빈 목록', () => {
  // 수신 팀 = 요청 팀 (S-11): 나에게는 안 감, 같은 팀 다른 사람에겐 감
  assert.deepEqual(sorted(issueNoticeTargets('요청', R({ fromDept: 'D20', by: 'u2' }), 'u2', CTX)), ['u3', 'u4']);
  // 관련자에 나 · 퇴사 · 테스트 · 모르는 id · 겹침
  assert.deepEqual(sorted(issueNoticeTargets('댓글', R({ ownerId: 'u2', watchIds: ['u3', 'u6', 'u7', 'zz', 'u2', 'u8', 'u8'] }), 'u3', CTX)), ['u1', 'u2', 'u8']);
  // 퇴사 · 모르는 담당자 = 담당자 없음으로 보고 수신 팀에 (알림이 아무에게도 안 가지 않게, S-14)
  assert.deepEqual(sorted(issueNoticeTargets('요청', R({ ownerId: 'u6' }), 'u1', CTX)), ['u2', 'u3', 'u4']);
  assert.deepEqual(sorted(issueNoticeTargets('요청', R({ ownerId: 'zz' }), 'u1', CTX)), ['u2', 'u3', 'u4']);
  // 테스트 계정이 담당자 = 그 사람만 빠짐 (실제 직원에게 퍼지지 않음)
  assert.deepEqual(issueNoticeTargets('요청', R({ ownerId: 'u7' }), 'u1', CTX), []);
  // 사람이 0명인 부서 (S-18) · 퇴사한 요청자에게 회신
  assert.deepEqual(issueNoticeTargets('요청', R({ toDept: 'D99' }), 'u1', CTX), []);
  assert.deepEqual(issueNoticeTargets('회신', R({ by: 'u6' }), 'u2', CTX), []);
  assert.deepEqual(issueNotices({ kind: '요청' }, R({ toDept: 'D99' }), 'u1', CTX), []);
  // 입력을 바꾸지 않음
  const r = R({ watchIds: ['u8', 'u8'] });
  const copy = JSON.parse(JSON.stringify(r));
  issueNotices({ kind: '댓글', text: '확인 부탁' }, r, 'u3', CTX);
  assert.deepEqual(r, copy);
});

test('3-4 알림 한 줄: 제목 · 글(우선순위는 원문 글자) · 링크 = /gw/task?v=risk/issue&issue=<번호>', () => {
  assert.equal(issueLink('I-012'), '/gw/task?v=risk/issue&issue=I-012');
  const ns = issueNotices({ kind: '요청' }, R(), 'u1', CTX);
  assert.deepEqual(ns.map((n) => n.userId).sort(), ['u2', 'u3', 'u4']);
  assert.deepEqual(ns[0], { userId: ns[0].userId, title: '업무협조 요청', text: '[긴급 (1~2일 내 처리)] 견적 검토 요청 · 개발팀', link: '/gw/task?v=risk/issue&issue=I-012' });
  assert.equal(issueNotices({ kind: '요청' }, R({ prio: '즉시', fromDept: '' }), 'u1', CTX)[0].text, '[즉시 처리] 견적 검토 요청', '요청 팀 없으면 팀 글자 없음');
  assert.equal(issueNotices({ kind: '요청' }, R({ fromDept: 'D77' }), 'u1', CTX)[0].text, '[긴급 (1~2일 내 처리)] 견적 검토 요청 · (없는 부서)');
  const ok: PmIssueReply = { ok: '가능', why: '', plan: '2026-12-15', dept: 'D20', by: 'u2', at: `${D1}T10:00:00` };
  assert.deepEqual(issueNotices({ kind: '회신', reply: ok }, R(), 'u2', CTX), [{ userId: 'u1', title: '협조 회신', text: '가능 · 견적 검토 요청', link: '/gw/task?v=risk/issue&issue=I-012' }]);
  assert.equal(issueNotices({ kind: '회신', reply: { ...ok, ok: '불가', why: '인력 없음', plan: '' } }, R(), 'u2', CTX)[0].text, '불가 · 견적 검토 요청 · 사유: 인력 없음');
  const long = `${'가'.repeat(45)}\n둘째 줄`;
  const c = issueNotices({ kind: '댓글', text: `  ${long}  ` }, R(), 'u3', CTX)[0];
  assert.deepEqual([c.title, c.text], ['이슈 댓글', `견적 검토 요청 — ${'가'.repeat(40)}…`]);
  assert.equal(issueNotices({ kind: '댓글', text: '한 줄\n둘째' }, R(), 'u3', CTX)[0].text, '견적 검토 요청 — 한 줄 둘째', '줄바꿈은 빈칸으로');
  // 제목이 길면 60자에서 자름
  assert.equal(issueNotices({ kind: '요청' }, R({ title: '나'.repeat(70) }), 'u1', CTX)[0].text, `[긴급 (1~2일 내 처리)] ${'나'.repeat(60)}… · 개발팀`);
});

test('RI-3 사소-3 담당자가 테스트 계정이면 보내는 사람과 상관없이 그 사람만 빠짐 — 사람 목록에 안 보여도(일반 직원 화면) 수신 팀으로 퍼지지 않음', () => {
  const isTest = (id: string) => id === 'u7';
  const noTest: IssueNoticeCtx = { org: ORG, people: ['u1', 'u2', 'u3', 'u4', 'u8'].map((id) => ({ id })), isTest };
  for (const ctx of [CTX, noTest]) {
    assert.deepEqual(issueNoticeTargets('요청', R({ ownerId: 'u7' }), 'u1', ctx), []);
    assert.deepEqual(issueNoticeTargets('댓글', R({ ownerId: 'u7', watchIds: ['u8'] }), 'u3', ctx), ['u1', 'u8'], '요청자 · 관련자만, 팀 아님');
    assert.deepEqual(sorted(issueNoticeTargets('요청', R({ prio: '즉시', ownerId: 'u7' }), 'u1', ctx)), ['u2', 'u3', 'u4'], '즉시 = 팀 전원 (테스트 계정 빠짐)');
  }
  // 테스트 계정이 아닌 모르는 담당자는 지금처럼 팀에
  assert.deepEqual(sorted(issueNoticeTargets('요청', R({ ownerId: 'zz' }), 'u1', noTest)), ['u2', 'u3', 'u4']);
});

test('3-9 수정 창 저장 → 새 요청 알림은 옛 이슈가 협조 요청이 될 때 · 수신 팀을 바꿔 다시 요청할 때만 (내용 · 담당자 · 상태 · 우선순위만 고침 = 없음)', () => {
  const r = R();
  assert.equal(issueEditNotice(r, { ...r, desc: '내용 고침', title: '제목 고침' }), false);
  assert.equal(issueEditNotice(r, { ...r, ownerId: 'u3' }), false);
  assert.equal(issueEditNotice(r, { ...r, status: '해결', action: '끝' }), false);
  assert.equal(issueEditNotice(r, { ...r, prio: '즉시' }), false);
  assert.equal(issueEditNotice(r, { ...r, toDept: 'D31' }), true, 'S-22 불가 회신 뒤 수신 팀을 바꿔 다시 요청');
  assert.equal(issueEditNotice(O, { ...O, title: '제목만' }), false, '옛 이슈 그대로');
  assert.equal(issueEditNotice(O, { ...O, toDept: 'D20', prio: '당일' }), true, '옛 이슈가 협조 요청이 됨');
});
