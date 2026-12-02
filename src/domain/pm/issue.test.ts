import assert from 'node:assert/strict';
import test from 'node:test';
import { PM_ISSUE_PRIOS, pmIssueSchema, type PmIssue } from './schema';
import {
  ISSUE_COMMON, ISSUE_FILTER_ALL, ISSUE_PRIO_LABEL, canConfirm, canReply, deptLabel, isCoop, issueAck, issueAge, issueBoard, issueCheck, issueDue, issueGot, issueLate, issueReply,
  issueSameTeam, issueSent, issueSevLabel, issueUnack, issueWaitText, issueWithConfirm, issueWithReply, nextIssueId, replyCheck, type IssueFilter, type IssueOrg,
  deptOptions, issueFormResync, issueResyncBase,
} from './issue';
import { ISSUE_FILES_MAX, issueDeleteBlock, issueFileKind, issueFilePathOk, issueFilesChangeCheck, issueFilesCheck, issueFileUrlOk, issueRecordNotes, issueWithFiles, issueWithoutFile } from './issue';
import type { PmIssueFile } from './schema';

/** 이슈 규칙 (데모 pRisk · issueForm) — 테스트용 작은 데이터 (§0.1-1). 오늘 = 2026-11-25 */
const TODAY = '2026-11-25';
const I = (o: Partial<PmIssue> & { id: string }): PmIssue => pmIssueSchema.parse({ projectId: 'P9', title: o.id, ...o });

test('이슈 보드: 열림 · 대응중 = 심각도 → 오래된 순, 해결 = 발생일 최근 순 / 숫자 = 사업으로 거른 미해결', () => {
  const L = [
    I({ id: 'I-001', sev: '보통', date: '2026-11-01', cat: '코드 버그' }), // 24일째
    I({ id: 'I-002', sev: '긴급', date: '2026-11-24', cat: '설비 통신 장애' }),
    I({ id: 'I-003', sev: '보통', date: '2026-11-20', cat: '네트워크 단절' }), // 기타
    I({ id: 'I-004', sev: '높음', date: '2026-11-10', status: '대응중', cat: '코드 버그' }),
    I({ id: 'I-005', date: '2026-11-05', status: '해결', cat: '코드 버그' }),
    I({ id: 'I-006', date: '2026-11-15', status: '해결', cat: '데이터 품질' }),
    I({ id: 'I-007', projectId: 'P3', date: '2026-11-25', cat: '코드 버그' }),
  ];
  const b = issueBoard(L.filter((i) => i.projectId === 'P9').concat(L[6]), 'P9', 'all', TODAY);
  assert.deepEqual([b.lanes.열림, b.lanes.대응중, b.lanes.해결].map((x) => x.map((i) => i.id)), [['I-002', 'I-001', 'I-003'], ['I-004'], ['I-006', 'I-005']]);
  assert.deepEqual([b.nOpen, b.nHot, b.nOld], [4, 2, 2], '긴급 · 높음 = I-002 · I-004, 7일 넘음 = I-001(24일) · I-004(15일)');
  assert.deepEqual(b.tile, { all: 4, '설비 통신 장애': 1, '현장 협조 지연': 0, '코드 버그': 2, '데이터 품질': 0 });
  assert.deepEqual(issueBoard(L, 'all', '기타', TODAY).lanes.열림.map((i) => i.id), ['I-003'], '칸 4개 밖 = 기타');
  assert.deepEqual(issueBoard(L, 'all', '코드 버그', TODAY).lanes.열림.map((i) => i.id), ['I-001', 'I-007']);
  assert.equal(issueAge(L[0], TODAY), 24);
});

test('이슈 번호 · 입력 확인 (해결이면 조치 내용 필수)', () => {
  assert.equal(nextIssueId([]), 'I-001');
  assert.equal(nextIssueId([I({ id: 'I-009' }), I({ id: 'I-002' })]), 'I-010');
  const v = { projectId: 'P9', title: '통신 끊김', ownerId: 'u', date: TODAY, status: '열림', action: '' };
  assert.equal(issueCheck(v), null);
  assert.deepEqual(issueCheck({ ...v, title: ' ' })?.[1], 'title');
  assert.equal(issueCheck({ ...v, ownerId: '' }), null, '대응 담당자는 선택 칸 (결정 11장 — 수신 담당자)');
  assert.deepEqual(issueCheck({ ...v, status: '해결' }), ['해결 처리 시 조치 내용을 입력해야 합니다', 'action']);
  assert.equal(issueCheck({ ...v, status: '해결', action: 'PLC 재설정' }), null);
});

// ── I-1 협조 요청 (설계 11장 · 통과 조건 RI-0 I-1) ─────────────
// 기준 데이터: D10 개발팀 · D20 영업팀 · D30 경영지원본부 · D31 재무팀(D30 아래) / u1 개발 · u2 u3 영업 · u4 재무 본직 + 영업 겸직 · u5 부서 없음 · u8 재무
const D1 = '2026-12-01';
const DEPT: Record<string, { name: string; parent: string }> = { D10: { name: '개발팀', parent: '' }, D20: { name: '영업팀', parent: '' }, D30: { name: '경영지원본부', parent: '' }, D31: { name: '재무팀', parent: 'D30' } };
const MEM: Record<string, string[]> = { u1: ['D10'], u2: ['D20'], u3: ['D20'], u4: ['D31', 'D20'], u8: ['D31'] };
const ORG: IssueOrg = { deptsOf: (u) => MEM[u] ?? [], parentOf: (d) => DEPT[d]?.parent ?? '', deptName: (d) => DEPT[d]?.name ?? '' };
/** 기준 요청 R: u1 · 12/01 · 개발 → 영업 · 담당 없음 · 공통 */
const R = (o: Partial<PmIssue> = {}): PmIssue => pmIssueSchema.parse({ id: 'I-012', title: '견적 검토 요청', by: 'u1', at: D1, date: D1, fromDept: 'D10', toDept: 'D20', prio: '당일', ownerId: '', ...o });
const OLD = () => pmIssueSchema.parse({ id: 'I-003', projectId: 'P9', title: '통신 끊김', sev: '높음', status: '열림', ownerId: 'u2', by: 'u1', date: '2026-11-20', at: '2026-11-20' });
const rep = (o: Partial<PmIssue['replies'][number]>) => ({ ok: '가능' as const, why: '', plan: '', dept: 'D20', by: 'u2', at: `${D1}T10:00:00`, ...o });

test('1-1 · 1-2 · 1-6 옛 이슈 = 새 칸 빈 값 · 사업 빈 값 허용 · 우선순위 6가지 값만 · 지정 일자 형식', () => {
  const o = OLD();
  assert.deepEqual([o.fromDept, o.toDept, o.prio, o.dueDate, o.replies, o.confirms, o.files], ['', '', '', '', [], [], []]);
  assert.deepEqual([o.sev, o.status, o.ownerId, o.date, o.at, o.by, o.esc], ['높음', '열림', 'u2', '2026-11-20', '2026-11-20', 'u1', false]);
  assert.equal(pmIssueSchema.parse({ id: 'I-1', title: 'x' }).projectId, '');
  assert.deepEqual(['', ...PM_ISSUE_PRIOS].map((p) => pmIssueSchema.safeParse({ id: 'I-1', title: 'x', prio: p }).success), [true, true, true, true, true, true]);
  assert.equal(pmIssueSchema.safeParse({ id: 'I-1', title: 'x', prio: '보통' }).success, false);
  assert.equal(pmIssueSchema.safeParse({ id: 'I-1', title: 'x', dueDate: '2026-12-1' }).success, false);
  assert.equal(isCoop(o), false);
  assert.equal(isCoop(R()), true);
});

test('1-7 · 1-9 우선순위 글자 5개 · 순서 = 원문 · 긴급은 1~2일 글자까지 (심각도 긴급과 구분)', () => {
  assert.deepEqual(PM_ISSUE_PRIOS.map((p) => ISSUE_PRIO_LABEL[p]), ['즉시 처리', '당일 처리', '긴급 (1~2일 내 처리)', '지정 일자까지 처리', '처리 일자 통보 요망']);
  assert.notEqual(ISSUE_PRIO_LABEL.긴급, '긴급');
  assert.equal(issueSevLabel('긴급'), '심각도 긴급');
});

test('1-11 ~ 1-16 · S-06 입력 확인: 협조 요청 필수 · 사업 · 담당 · 요청 팀 선택 · 지정 일자 · 옛 이슈는 지금 규칙', () => {
  const v = { projectId: '', title: '견적 검토', ownerId: '', date: D1, status: '열림', action: '', fromDept: '', toDept: 'D20', prio: '당일', dueDate: '' };
  const N = { isNew: true, today: D1 };
  assert.equal(issueCheck(v, N), null, '사업 · 담당 · 요청 팀 없어도 통과 (부서 없는 사람도 등록)');
  assert.deepEqual(issueCheck({ ...v, toDept: '' }, N)?.[1], 'toDept');
  assert.deepEqual(issueCheck({ ...v, prio: '' }, N)?.[1], 'prio');
  assert.deepEqual(issueCheck({ ...v, prio: '지정' }, N)?.[1], 'dueDate');
  assert.deepEqual(issueCheck({ ...v, title: '  ' }, N)?.[1], 'title');
  assert.deepEqual(issueCheck({ ...v, prio: '지정', dueDate: '2026-11-28' }, N)?.[1], 'dueDate', '새로 등록 · 지정 일자 과거 → 막음');
  assert.equal(issueCheck({ ...v, prio: '지정', dueDate: '2026-11-28' }, { isNew: false, today: D1 }), null, '고칠 때는 안 막음');
  assert.equal(issueCheck({ ...v, prio: '지정', dueDate: D1 }, N), null);
  assert.deepEqual(issueCheck({ ...v, status: '해결' }, N), ['해결 처리 시 조치 내용을 입력해야 합니다', 'action']);
  // 옛 이슈(협조 칸 둘 다 빈 값) — 제목만 고쳐도 저장 · 협조 칸을 묻지 않음
  const old = { projectId: 'P9', title: '통신 끊김 (고침)', ownerId: 'u2', date: '2026-11-20', status: '열림', action: '', fromDept: '', toDept: '', prio: '', dueDate: '' };
  assert.equal(issueCheck(old, { isNew: false, today: D1 }), null);
  // 하나만 넣으면 둘 다 필수 (반쪽 이슈 없음)
  assert.deepEqual(issueCheck({ ...old, prio: '긴급' }, { isNew: false, today: D1 })?.[1], 'toDept');
  assert.deepEqual(issueCheck({ ...old, toDept: 'D20' }, { isNew: false, today: D1 })?.[1], 'prio');
});

test('1-17 · 1-18 · 1-19 기한 (기준일 = 등록일, 달력일, 빈 날짜에 addDays 안 부름)', () => {
  const due = (o: Partial<PmIssue>) => issueDue(R(o));
  assert.deepEqual([due({ prio: '즉시' }), due({ prio: '당일' }), due({ prio: '긴급' }), due({ prio: '지정', dueDate: '2026-12-10' })], [D1, D1, '2026-12-03', '2026-12-10']);
  assert.equal(due({ prio: '통보' }), '', '통보 요망 · 회신 전 = 기한 없음');
  assert.equal(due({ prio: '통보', replies: [rep({ plan: '2026-12-15' })] }), '2026-12-15');
  assert.equal(issueDue(OLD()), '', '옛 이슈');
  for (const [at, want] of [['2026-12-04', '2026-12-06'], ['2026-12-30', '2027-01-01'], ['2027-02-27', '2027-03-01'], ['2028-02-28', '2028-03-01']]) assert.equal(due({ prio: '긴급', at }), want, at);
  assert.equal(due({ prio: '긴급', date: '2026-11-25' }), '2026-12-03', '발생일 아님');
  assert.equal(due({ prio: '긴급', at: '' }), '', '등록일 없음');
  assert.equal(due({ prio: '당일', dueDate: '2026-12-20' }), D1, '지정이 아니면 지정 일자 안 씀');
  assert.equal(issueWaitText(R({ prio: '통보' })), '일자 통보 대기');
});

test('1-20 · 1-21 · 1-22 지연 (기한 = 오늘이면 아직 아님 · 해결 · 통보 대기 · 불가 회신은 지연 아님)', () => {
  const late = (o: Partial<PmIssue>, today: string) => issueLate(R(o), today);
  assert.deepEqual([late({ prio: '즉시' }, D1), late({ prio: '즉시' }, '2026-12-02'), late({ prio: '당일' }, '2026-12-02')], [false, true, true]);
  assert.deepEqual([late({ prio: '긴급' }, '2026-12-03'), late({ prio: '긴급' }, '2026-12-04')], [false, true]);
  assert.deepEqual([late({ prio: '지정', dueDate: '2026-12-10' }, '2026-12-10'), late({ prio: '지정', dueDate: '2026-12-10' }, '2026-12-11')], [false, true]);
  assert.equal(late({ prio: '즉시', status: '해결' }, '2026-12-20'), false);
  assert.equal(late({ prio: '통보' }, '2027-01-10'), false, '회신 전 30일 지나도');
  assert.deepEqual([late({ prio: '통보', replies: [rep({ plan: '2026-12-15' })] }, '2026-12-15'), late({ prio: '통보', replies: [rep({ plan: '2026-12-15' })] }, '2026-12-16')], [false, true]);
  assert.equal(late({ prio: '즉시', replies: [rep({ ok: '불가', why: '인력 없음' })] }, '2026-12-20'), false, '불가 회신 = 처리 불가 (지연 아님)');
  assert.equal(issueLate(OLD(), '2027-01-01'), false);
  const r = R({ prio: '긴급' });
  const j = JSON.stringify(r);
  assert.equal(issueLate(r, '2026-12-04'), issueLate(r, '2026-12-04'));
  assert.equal(JSON.stringify(r), j, '입력 안 바뀜');
});

test('1-24 · S-23 · S-24 회신 확인', () => {
  const ck = (o: Partial<PmIssue>, r: { ok: '' | '가능' | '불가'; why?: string; plan?: string }) => replyCheck(R(o), { why: '', plan: '', ...r }, D1)?.[1] ?? null;
  assert.equal(ck({}, { ok: '' }), 'ok');
  assert.equal(ck({}, { ok: '불가' }), 'why');
  assert.equal(ck({}, { ok: '불가', why: '인력 없음' }), null);
  assert.equal(ck({ prio: '통보' }, { ok: '가능' }), 'plan');
  assert.equal(ck({ prio: '통보' }, { ok: '가능', plan: '2026-12-15' }), null);
  assert.equal(ck({ prio: '통보' }, { ok: '불가', why: '안 함' }), null, '통보 + 불가 = 예정일 안 물음');
  assert.equal(ck({ prio: '당일' }, { ok: '가능' }), null, '통보가 아니면 예정일 선택');
  assert.equal(ck({ prio: '통보' }, { ok: '가능', plan: '2026-11-20' }), 'plan', '예정일 과거 막음');
});

test('1-25 · 1-32 · S-28 회신 · 확인 할 수 있는 사람', () => {
  const r = R();
  assert.deepEqual(['u2', 'u3', 'u4', 'u1', 'u8', 'u5'].map((u) => canReply(r, u, ORG)), [true, true, true, false, false, false]);
  assert.equal(canReply(R({ ownerId: 'u8' }), 'u8', ORG), true, '수신 담당자는 다른 팀이어도');
  assert.equal(canReply(R({ ownerId: 'u5' }), 'u5', ORG), true, '부서 없어도 담당자면');
  assert.equal(canReply(R({ status: '해결' }), 'u2', ORG), false, '해결된 요청엔 회신 막음 (S-31)');
  assert.equal(canReply(OLD(), 'u2', ORG), false, '수신 팀 없는 옛 이슈 (S-05)');
  assert.deepEqual(['u1', 'u2', 'u4', 'u8', 'u5'].map((u) => canConfirm(r, u, ORG)), [true, true, true, false, false]);
});

test('1-26 ~ 1-30 · S-22 · S-29 · S-31 회신 · 확인 = 목록에 더함 (앞 것을 덮지 않음)', () => {
  const at = `${D1}T10:00:00`;
  const a = issueWithReply(R(), { ok: '가능', why: '', plan: '' }, 'u2', ORG, at, D1);
  assert.deepEqual([a.status, a.replies.length, issueReply(a)?.by, issueReply(a)?.at, issueReply(a)?.dept], ['대응중', 1, 'u2', at, 'D20']);
  assert.equal(issueWithReply(R({ status: '대응중' }), { ok: '가능', why: '', plan: '' }, 'u2', ORG, at, D1).status, '대응중');
  const b = issueWithReply(a, { ok: '불가', why: '인력 없음', plan: '' }, 'u3', ORG, `${D1}T11:00:00`, D1);
  assert.deepEqual([b.replies.map((x) => x.ok), issueReply(b)?.ok, b.status], [['가능', '불가'], '불가', '대응중'], '다시 회신 = 한 줄 더함, 지금 회신 = 나중 줄');
  assert.equal(issueWithReply(R(), { ok: '불가', why: 'x', plan: '' }, 'u2', ORG, at, D1).status, '열림', '불가 = 상태 그대로');
  assert.throws(() => issueWithReply(R(), { ok: '가능', why: '', plan: '' }, 'u1', ORG, at, D1), /회신/);
  assert.throws(() => issueWithReply(R({ status: '해결' }), { ok: '가능', why: '', plan: '' }, 'u2', ORG, at, D1), /회신/);
  assert.throws(() => issueWithReply(R(), { ok: '불가', why: '', plan: '' }, 'u2', ORG, at, D1), /사유/);
  // 수신 팀을 바꾸면 앞 팀 회신은 목록에만 — 지금 회신 = 없음
  const moved = { ...b, toDept: 'D31' };
  assert.deepEqual([issueReply(moved), moved.replies.length], [null, 2]);
  // 송수신 확인 2번 = 2건
  const c1 = issueWithConfirm(R(), { how: '통화', withId: 'u2', memo: '' }, 'u1', ORG, at);
  const c2 = issueWithConfirm(c1, { how: '대면', withId: 'u1', memo: '회의실' }, 'u3', ORG, `${D1}T12:00:00`);
  assert.deepEqual(c2.confirms.map((x) => [x.how, x.by, x.withId]), [['통화', 'u1', 'u2'], ['대면', 'u3', 'u1']]);
  assert.equal(c2.status, '열림', '확인은 상태 안 바꿈');
  assert.equal(issueWithConfirm(R({ status: '해결' }), { how: '통화', withId: '', memo: '' }, 'u1', ORG, at).confirms.length, 1, '해결 뒤에도 기록');
  assert.throws(() => issueWithConfirm(R(), { how: '통화', withId: '', memo: '' }, 'u8', ORG, at), /확인/);
  assert.throws(() => issueWithConfirm(R(), { how: '' as never, withId: '', memo: '' }, 'u1', ORG, at), /방법/);
});

test('1-31 송수신 확인됨 · 미확인 (옛 이슈는 미확인으로 안 셈)', () => {
  assert.deepEqual([issueAck(R()), issueUnack(R())], [false, true]);
  assert.deepEqual([issueAck(R({ replies: [rep({})] })), issueUnack(R({ replies: [rep({})] }))], [true, false], '회신 = 받음');
  assert.equal(issueAck(R({ confirms: [{ how: '통화', withId: '', by: 'u1', at: D1, memo: '' }] })), true);
  assert.equal(issueUnack(R({ status: '해결' })), false);
  assert.equal(issueUnack(OLD()), false);
});

test('1-33 ~ 1-37 받은 / 보낸 요청 · 겸직 · 본부 산하 · 팀 안 · 없는 부서', () => {
  const r = R();
  const m = (u: string, i = r) => [issueGot(i, u, ORG), issueSent(i, u, ORG)];
  assert.deepEqual(['u2', 'u3', 'u4', 'u1', 'u8', 'u5'].map((u) => m(u)), [[true, false], [true, false], [true, false], [false, true], [false, false], [false, false]]);
  assert.deepEqual(m('u5', R({ by: 'u5', fromDept: '' })), [false, true], '부서 없는 사람이 올린 것 = 보낸');
  assert.deepEqual(m('u2', R({ ownerId: 'u2' })), [true, false]);
  assert.deepEqual(m('u3', R({ ownerId: 'u2' })), [true, false], '담당자가 있어도 팀 사람 모두 받은');
  assert.deepEqual(m('u8', R({ ownerId: 'u8', toDept: 'D10' })), [true, false], '수신 담당자 = 받은');
  // 본부로 온 요청 = 산하 부서 사람도 (총괄 결정)
  assert.deepEqual(['u8', 'u4', 'u2'].map((u) => issueGot(R({ toDept: 'D30' }), u, ORG)), [true, true, false]);
  // 팀 안 (D10 → D10)
  const same = R({ toDept: 'D10' });
  assert.deepEqual([m('u1', same), issueSameTeam(same)], [[true, true], true]);
  assert.deepEqual(m('u1', OLD()), [false, true], '옛 이슈: 수신 팀 없음 · 올린 사람 = 보낸');
  assert.deepEqual([deptLabel('D20', ORG), deptLabel('D99', ORG), deptLabel('', ORG)], ['영업팀', '(없는 부서)', '미입력']);
});

test('1-39 · 1-40 보드: 칸 안 순서 = 지연 → 우선순위 → 심각도 → 오래된 순 · 거르기 · 공통 · 보기', () => {
  const T2 = '2026-12-05';
  const L = [
    OLD(), // 옛 이슈 (우선순위 없음) · 높음
    pmIssueSchema.parse({ id: 'I-004', projectId: 'P9', title: '옛 긴급', sev: '긴급', date: '2026-11-25', at: '2026-11-25', by: 'u1' }),
    R({ id: 'I-010', prio: '통보', at: '2026-12-04', sev: '긴급' }),
    R({ id: 'I-011', prio: '긴급', at: '2026-12-04' }), // 기한 12/06 → 아직
    R({ id: 'I-012', prio: '당일', at: '2026-12-01' }), // 12/01 → 지연
    R({ id: 'I-013', prio: '즉시', at: '2026-12-05' }), // 오늘 → 아직
    R({ id: 'I-014', prio: '지정', dueDate: '2026-12-20', at: '2026-12-02', projectId: 'P9' }),
    R({ id: 'I-015', prio: '즉시', at: '2026-12-03', replies: [rep({ ok: '불가', why: 'x' })] }), // 불가 → 지연 아님
  ];
  const ids = (f: Partial<IssueFilter> = {}, site = 'all') => issueBoard(L, site, 'all', T2, { ...ISSUE_FILTER_ALL, ...f }).lanes.열림.map((i) => i.id);
  assert.deepEqual(ids(), ['I-012', 'I-013', 'I-015', 'I-011', 'I-014', 'I-010', 'I-004', 'I-003']);
  assert.deepEqual(ids({ late: true }), ['I-012']);
  assert.deepEqual(ids({ prio: '즉시' }), ['I-013', 'I-015']);
  assert.deepEqual(ids({ prio: 'old' }), ['I-004', 'I-003']);
  assert.deepEqual(ids({ reply: 'wait' }), ['I-012', 'I-013', 'I-011', 'I-014', 'I-010']);
  assert.deepEqual(ids({ reply: '불가' }), ['I-015']);
  assert.deepEqual(ids({ ack: 'no' }), ['I-012', 'I-013', 'I-011', 'I-014', 'I-010']);
  assert.deepEqual(ids({ ack: 'yes' }), ['I-015']);
  assert.deepEqual(ids({ prio: '즉시', ack: 'yes' }), ['I-015'], '둘 이상 = 모두 맞는 것');
  assert.deepEqual(ids({ prio: '지정', late: true }), [], '0건이어도');
  assert.deepEqual(ids({}, ISSUE_COMMON), ['I-012', 'I-013', 'I-015', 'I-011', 'I-010'], '공통 = 사업 없는 이슈');
  assert.deepEqual(ids({}, 'P9'), ['I-014', 'I-004', 'I-003']);
  // 보기: 받은 (u2 = 영업) · 보낸 (u1)
  assert.deepEqual(ids({ view: 'got', me: 'u2', org: ORG }), ['I-012', 'I-013', 'I-015', 'I-011', 'I-014', 'I-010']);
  assert.deepEqual(ids({ view: 'sent', me: 'u1', org: ORG }), ['I-012', 'I-013', 'I-015', 'I-011', 'I-014', 'I-010', 'I-004', 'I-003']);
  assert.deepEqual(ids({ view: 'got', me: 'u5', org: ORG }), [], '부서 없는 사람의 받은 = 0');
});

// ── RI-1 검토 반영 (reviewer-2 시험 A · B · F · 결정 12/01) ─────────────

test('RI-1 꼭-1 (A-1 · A-3 · A-4) 새 등록 · 원래 협조 요청 = 수신 팀 · 우선순위 둘 다 비워도 막음 · 옛 이슈만 지금 규칙', () => {
  const v = { projectId: '', title: '견적 검토', ownerId: '', date: D1, status: '열림', action: '', fromDept: 'D10', toDept: '', prio: '', dueDate: '' };
  assert.deepEqual(issueCheck(v, { isNew: true, today: D1 })?.[1], 'toDept', 'A-1 새 이슈');
  assert.deepEqual(issueCheck(v, { isNew: false, wasCoop: true, today: D1 })?.[1], 'toDept', 'A-3 협조 요청을 고치며 둘 다 지움');
  assert.equal(issueCheck(v, { isNew: false, wasCoop: false, today: D1 }), null, '원래 옛 이슈는 둘 다 비워도 저장');
  assert.deepEqual(issueCheck({ ...v, toDept: 'D20', prio: '당일', date: '' }, { isNew: true, today: D1 })?.[1], 'date', 'A-4 발생일 필수');
});

test('RI-1 사소-1 (F-3) 불가 회신은 처리 예정일을 묻지도 저장하지도 않음', () => {
  assert.equal(replyCheck(R({ prio: '통보' }), { ok: '불가', why: '안 함', plan: '2026-11-20' }, D1), null);
  const x = issueWithReply(R({ prio: '통보' }), { ok: '불가', why: ' 안 함 ', plan: '2026-11-20' }, 'u2', ORG, `${D1}T10:00:00`, D1);
  assert.deepEqual([issueReply(x)?.why, issueReply(x)?.plan], ['안 함', '']);
});

test('RI-1 꼭-2 수정 창 다시 맞추기: 창이 상태를 안 바꿨으면 최신 상태로, 바꿨으면 창 값 그대로', () => {
  const opened = R();
  const latest = { ...R(), status: '대응중', replies: [rep({})] };
  assert.equal(issueFormResync({ status: '열림', desc: '창에서 적음' }, opened, latest).status, '대응중');
  assert.equal(issueFormResync({ status: '열림', desc: '창에서 적음' }, opened, latest).desc, '창에서 적음', '창에 적은 다른 칸은 그대로');
  assert.equal(issueFormResync({ status: '해결', desc: '' }, opened, latest).status, '해결', '창에서 고른 상태는 그대로');
});

test('결정 12/01 수신 팀 목록에서 조직도 맨 위 부서를 뺌 · 옛 이슈 값은 보이고 남음', () => {
  const depts = [
    { id: 'D100', name: '대표이사', parentId: null, order: 1 },
    { id: 'D200', name: 'AX지능화본부', parentId: 'D100', order: 5 },
    { id: 'D230', name: 'AX PMO팀', parentId: 'D200', order: 8 },
    { id: 'D130', name: '경영기획팀', parentId: 'D100', order: 3 },
    { id: 'D900', name: '외딴 팀', parentId: null, order: 9 }, // 맨 위지만 아래 부서가 없는 부서 = 한 팀
  ];
  assert.deepEqual(deptOptions(depts).map((o) => [o.name, o.depth]), [['대표이사', 0], ['경영기획팀', 1], ['AX지능화본부', 1], ['AX PMO팀', 2], ['외딴 팀', 0]], '요청 팀 등 = 조직도 전부');
  assert.deepEqual(deptOptions(depts, { recv: true }).map((o) => o.name), ['경영기획팀', 'AX지능화본부', 'AX PMO팀', '외딴 팀'], '수신 팀 = 맨 위 부서 빼고');
  assert.deepEqual(deptOptions(depts, { recv: true, keep: 'D100' }).map((o) => o.name), ['대표이사', '경영기획팀', 'AX지능화본부', 'AX PMO팀', '외딴 팀'], '옛 이슈에 이미 들어 있으면 보임');
  assert.deepEqual(deptOptions([]), []);
});

test('RI-1 재확인 R-꼭-1 다시 맞출 때 기준표 = 처음 연 값 + 최신 상태만 (남이 고친 다른 칸은 그대로 두어 막히게)', () => {
  const opened = R({ title: '처음 제목', desc: '처음 내용' });
  const latest = { ...R({ title: '남이 고친 제목', desc: '남이 더 적은 내용' }), status: '대응중', replies: [rep({})] };
  const b = issueResyncBase(opened, latest);
  assert.deepEqual([b.title, b.desc, b.status], ['처음 제목', '처음 내용', '대응중']);
});

test('RI-1 재확인 맨 위 부서 판정: 아래 부서를 가진 맨 위 부서가 하나일 때만 뺌 · 그 아래 들여쓰기 한 단계 당김 · 여럿이면 안 뺌', () => {
  const one = [
    { id: 'D100', name: '대표이사', parentId: null, order: 1 },
    { id: 'D200', name: 'AX지능화본부', parentId: 'D100', order: 5 },
    { id: 'D230', name: 'AX PMO팀', parentId: 'D200', order: 8 },
    { id: 'D900', name: '외딴 팀', parentId: null, order: 9 },
  ];
  assert.deepEqual(deptOptions(one, { recv: true }).map((o) => [o.name, o.depth]), [['AX지능화본부', 0], ['AX PMO팀', 1], ['외딴 팀', 0]], '대표이사 뺌 · 아래 부서 한 단계 당김');
  assert.deepEqual(deptOptions(one, { recv: true, keep: 'D100' }).map((o) => [o.name, o.depth]), [['대표이사', 0], ['AX지능화본부', 1], ['AX PMO팀', 2], ['외딴 팀', 0]], '옛 값이면 그대로 보임 (들여쓰기도 그대로)');
  const many = [
    { id: 'D100', name: '대표이사', parentId: null, order: 1 },
    { id: 'D110', name: '경영기획팀', parentId: 'D100', order: 2 },
    { id: 'D500', name: '영업본부', parentId: null, order: 3 },
    { id: 'D510', name: '영업1팀', parentId: 'D500', order: 4 },
    { id: 'D600', name: '기술본부', parentId: 'D999', order: 5 }, // 위 부서가 지워짐 = 맨 위
    { id: 'D610', name: '개발팀', parentId: 'D600', order: 6 },
  ];
  assert.deepEqual(deptOptions(many, { recv: true }).map((o) => o.name), ['대표이사', '경영기획팀', '영업본부', '영업1팀', '기술본부', '개발팀'], '아래 부서를 가진 맨 위 부서가 여럿 = 아무것도 안 뺌');
});

// ── I-4 사진 · 파일 첨부 (설계 11장 '첨부' · 통과 조건 4-7 · 4-8 · 4-9 · 4-11 · 4-12 · 4-14) ──
const FL = (o: Partial<PmIssueFile> & { path: string }): PmIssueFile => ({ name: 'a.png', size: 10, mime: 'image/png', url: 'blob:x/1', by: 'u1', at: '2026-12-02T10:00:00', ...o });

test('4-7 · 4-8 · S-46 · S-47 지우기 막이 issueFilePathOk: pm/issues/<그 이슈 번호>/<영숫자>[.<영숫자>] 꼴만 통과', () => {
  assert.equal(issueFilePathOk('pm/issues/I-012/a1b2.png', 'I-012'), true);
  assert.equal(issueFilePathOk('pm/issues/I-012/a1b2', 'I-012'), true, '확장자 없는 파일');
  const bad = ['chat/r1/a.png', 'workProjects/1/a.pdf', '', 'pm/issues', 'pm/issuesX/a.png', '/pm/issues/I-012/a.png', 'PM/issues/I-012/a.png', 'pm/issues/../chat/r1/a.png',
    'pm/issues/I-012/../../chat/r1/a.png', 'pm/issues/%2e%2e/chat/a.png', ' pm/issues/a.png', 'pm/issues/I-012/a.png ', 'pm/issues/I-012/', 'pm/issues/I-012/a b.png', 'pm/issues/I-012/견적.xlsx',
    'pm/issues/I-012/a.png/b', 'pm/issues/I-012/a..png', 'pm/issues/I-012/a.toolong', 'pm/issues/I-012/a%2Fb.png', 'pm/issues/I-012//a.png', 'pm/issues/I-012\a.png'];
  for (const p of bad) assert.equal(issueFilePathOk(p, 'I-012'), false, JSON.stringify(p));
  assert.equal(issueFilePathOk('pm/issues/I-005/a1b2.png', 'I-012'), false, '4-8 다른 이슈의 파일');
  assert.equal(issueFilePathOk('pm/issues/I-012/a1b2.png', ''), false, '이슈 번호 없음');
  assert.equal(issueFilePathOk('pm/issues/I-012/a1b2.png', 'I-01'), false, '앞부분만 같은 번호');
  assert.equal(issueFilePathOk('pm/issues/x/a.png', 'x'), false, '번호 모양이 아님 (I-숫자)');
});

test('4-9 · 4-11 첨부 확인 issueFilesCheck: 한 건 10개 · data: 주소 · 빈 주소 · 경로 막이', () => {
  assert.equal(ISSUE_FILES_MAX, 10);
  const ten = Array.from({ length: 10 }, (_, k) => FL({ path: `pm/issues/I-012/f${k}.png` }));
  assert.equal(issueFilesCheck(ten, 'I-012'), null);
  assert.equal(issueFilesCheck([...ten, FL({ path: 'pm/issues/I-012/g.png' })], 'I-012'), '파일은 한 건에 10개까지 붙일 수 있습니다');
  assert.equal(issueFilesCheck([FL({ path: 'pm/issues/I-012/a.png', url: 'data:image/png;base64,AAAA' })], 'I-012'), '파일 저장소가 연결되지 않은 환경입니다 — 파일을 붙일 수 없습니다');
  assert.equal(issueFilesCheck([FL({ path: 'pm/issues/I-012/a.png', url: ' DATA:x' })], 'I-012'), '파일 저장소가 연결되지 않은 환경입니다 — 파일을 붙일 수 없습니다', '앞 공백 · 대문자도');
  assert.equal(issueFilesCheck([FL({ path: 'pm/issues/I-012/a.png', url: '' })], 'I-012'), '파일 주소가 없습니다');
  assert.equal(issueFilesCheck([FL({ path: 'chat/r1/a.png' })], 'I-012'), '첨부 경로가 이 이슈의 것이 아닙니다');
});

test('4-9 첨부 더하기 · 빼기 (latest 가 최신 이슈에 씀): 기록 한 줄 = 이름 · 크기 · 종류 · 경로 · 주소 · 누가 · 언제 / 기록에 없는 경로 · 막이에 걸린 경로는 안 뺌', () => {
  const i = I({ id: 'I-012' });
  const a = FL({ path: 'pm/issues/I-012/abc.xlsx', name: '견적서(최종).xlsx', size: 2048, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', url: 'https://s/abc' });
  const x = issueWithFiles(i, [a]);
  assert.deepEqual(x.files, [a]);
  assert.deepEqual(Object.keys(x.files[0]).sort(), ['at', 'by', 'mime', 'name', 'path', 'size', 'url']);
  assert.deepEqual(i.files, [], '앞 이슈는 그대로 (새 이슈를 돌려줌)');
  assert.throws(() => issueWithFiles(x, Array.from({ length: 10 }, (_, k) => FL({ path: `pm/issues/I-012/z${k}.png` }))), /10개까지/);
  assert.throws(() => issueWithFiles(i, [FL({ path: 'pm/issues/I-012/a.png', url: 'data:,x' })]), /연결되지 않은/);
  assert.throws(() => issueWithoutFile(x, a.path, 'u3'), /올린 사람만 첨부를 지울 수 있습니다/, 'RI-4 사소-2');
  const y = issueWithoutFile(x, a.path, 'u1');
  assert.deepEqual(y.files, []);
  assert.throws(() => issueWithoutFile(x, 'pm/issues/I-012/nope.png', 'u1'), /이 이슈의 첨부가 아닙니다/, '4-8 기록에 없는 경로');
  const bent = { ...x, files: [FL({ path: 'chat/r1/a.png' })] };
  assert.throws(() => issueWithoutFile(bent, 'chat/r1/a.png', 'u1'), /이 이슈의 첨부가 아닙니다/, 'S-47 기록의 경로 값이 바뀌어 있어도 막이에 걸림');
});

test('4-9 첨부 기록 줄: 더하면 \'첨부\' 한 줄(이름들) · 빼면 \'첨부\' 한 줄(지움) · 첨부 그대로면 0', () => {
  const i = I({ id: 'I-012' });
  const a = FL({ path: 'pm/issues/I-012/a.xlsx', name: '견적서(최종).xlsx' });
  const b = FL({ path: 'pm/issues/I-012/b.png', name: '현장.png' });
  const add = issueRecordNotes(i, { ...i, files: [a, b] }, 'u1', '2026-12-02T10:00:00');
  assert.deepEqual(add.map((n) => [n.sys, n.text, n.by]), [['첨부', '견적서(최종).xlsx · 현장.png', 'u1']]);
  const del = issueRecordNotes({ ...i, files: [a, b] }, { ...i, files: [b] }, 'u2', '2026-12-02T11:00:00');
  assert.deepEqual(del.map((n) => [n.sys, n.text, n.by]), [['첨부', '지움 · 견적서(최종).xlsx', 'u2']]);
  assert.deepEqual(issueRecordNotes({ ...i, files: [a] }, { ...i, files: [a], desc: '내용만' }, 'u1', '2026-12-02T10:00:00'), []);
});

test('4-12 · S-37 첨부 붙은 이슈 = 삭제 막음 (I-2 [결정 ⓑ] 그대로 — 파일도 안 지움)', () => {
  const i = I({ id: 'I-012', files: [FL({ path: 'pm/issues/I-012/a.png' })] });
  assert.match(issueDeleteBlock(i, []) ?? '', /댓글 · 첨부가 있는 이슈는 삭제하지 않습니다/);
  assert.match(issueDeleteBlock(I({ id: 'I-012' }), [{ id: 'I-012#x', issueId: 'I-012', projectId: '', by: 'u1', at: '', text: '', sys: '', files: [FL({ path: 'pm/issues/I-012/b.png' })] }]) ?? '', /첨부/);
});

test('4-14 미리보기 종류 issueFileKind: 사진만 image — 0바이트 · 확장자 없음 · 사진 아닌 파일 · 빈 종류에서 죽지 않음', () => {
  assert.equal(issueFileKind({ mime: 'image/png', size: 10, url: 'blob:x' }), 'image');
  assert.equal(issueFileKind({ mime: 'image/jpeg', size: 0, url: 'blob:x' }), 'file', '0바이트 사진은 미리보기 안 함');
  assert.equal(issueFileKind({ mime: '', size: 5, url: 'blob:x' }), 'file');
  assert.equal(issueFileKind({ mime: 'application/pdf', size: 5, url: 'blob:x' }), 'file');
  assert.equal(issueFileKind({ mime: 'image/svg+xml', size: 5, url: 'blob:x' }), 'file', 'svg 는 사진 미리보기 안 함 (글자 파일)');
  assert.equal(issueFileKind({ mime: 'image/png', size: 5, url: '' }), 'file', '주소 없음');
});

test('RI-4 사소-3 · 사소-4 첨부 주소 = http(s) · blob 만 · take 저장의 바뀐 첨부도 확인 · 빠진 첨부는 올린 사람만', () => {
  assert.deepEqual(['https://a/b', 'http://a', 'blob:http://x/1', ' HTTPS://A', 'javascript:alert(1)', 'data:,x', 'ftp://a', 'pm/issues/I-001/a.png', '', '//a/b'].map(issueFileUrlOk), [true, true, true, true, false, false, false, false, false, false]);
  assert.equal(issueFilesCheck([FL({ path: 'pm/issues/I-012/a.png', url: 'javascript:alert(1)' })], 'I-012'), '파일 주소가 올바르지 않습니다');
  const a = FL({ path: 'pm/issues/I-012/a.png', url: 'https://s/a' });
  const b = FL({ path: 'pm/issues/I-012/b.png', url: 'https://s/b', by: 'u2' });
  assert.equal(issueFilesChangeCheck([a, b], [a, b], 'I-012', 'u3'), null, '그대로면 통과');
  assert.equal(issueFilesChangeCheck([a, b], [{ ...a, url: 'data:,x' }, b], 'I-012', 'u1'), '파일 저장소가 연결되지 않은 환경입니다 — 파일을 붙일 수 없습니다', '같은 경로의 주소가 바뀜');
  assert.equal(issueFilesChangeCheck([a, b], [b], 'I-012', 'u1'), null, '내 첨부 빼기');
  assert.equal(issueFilesChangeCheck([a, b], [a], 'I-012', 'u1'), '올린 사람만 첨부를 지울 수 있습니다', '남의 첨부 빼기');
  assert.equal(issueFilesChangeCheck([a], [], 'I-012', ''), '올린 사람만 첨부를 지울 수 있습니다', '누군지 모름');
});
