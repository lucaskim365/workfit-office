import assert from 'node:assert/strict';
import test from 'node:test';
import { pmIssueNoteSchema, pmIssueSchema, type PmIssue, type PmIssueNote } from './schema';
import {
  ISSUE_NOTE_MAX, issueCommentCounts, issueDeleteBlock, issueNoteLabel, issueRecordNotes, issueTalk, issueWithConfirm, issueWithReply, nextIssueId, noteCheck, type IssueOrg,
} from './issue';
import { activityAll, type ActInputs } from './actlog';

/**
 * 이슈 개선 I-2 (설계 11장 '댓글 · 기록 줄' · 통과 조건 RI-0 I-2) — 순수 함수: 댓글 확인 · 기록 줄 만들기 · 대화 줄 순서 · 댓글 수 · 번호 · 삭제 막기 · 활동 기록.
 * 기준 데이터 = RI-0 0장 (D10 개발팀 · D20 영업팀 / u1 개발 · u2 u3 영업). 오늘 = 2026-12-01.
 */
const TODAY = '2026-12-01';
const MEM: Record<string, string[]> = { u1: ['D10'], u2: ['D20'], u3: ['D20'] };
const ORG: IssueOrg = { deptsOf: (u) => MEM[u] ?? [], parentOf: () => '', deptName: (d) => ({ D10: '개발팀', D20: '영업팀' }[d] ?? '') };
const I = (o: Partial<PmIssue> & { id: string }): PmIssue => pmIssueSchema.parse({ projectId: '', title: '견적 검토 요청', by: 'u1', at: TODAY, date: TODAY, ...o });
const N = (o: Partial<PmIssueNote> & { id: string; issueId: string }): PmIssueNote => pmIssueNoteSchema.parse(o);
/** 기준 요청 R (공통 · 개발 → 영업 · 당일) */
const R = I({ id: 'I-012', fromDept: 'D10', toDept: 'D20', prio: '당일' });
/** 옛 이슈 O */
const O = I({ id: 'I-003', projectId: 'P9', title: '통신 끊김', sev: '높음', ownerId: 'u2', date: '2026-11-20', at: '2026-11-20' });

test('2-10 · 2-11 댓글 확인: 공백뿐이면 막음 · 2,000자까지 · 넘으면 글자 수 안내 (저장 계층 오류 글이 나오지 않게)', () => {
  assert.equal(ISSUE_NOTE_MAX, 2000);
  assert.equal(noteCheck(''), '댓글을 입력해 주세요');
  assert.equal(noteCheck('  \n\t '), '댓글을 입력해 주세요');
  assert.equal(noteCheck('<b>굵게</b>\n<script>alert(1)</script>'), null, '태그 · 줄바꿈 글자는 막지 않음');
  assert.equal(noteCheck('가'.repeat(2000)), null);
  assert.equal(noteCheck(`  ${'가'.repeat(2000)}  `), null, '앞뒤 공백은 안 셈');
  assert.equal(noteCheck('가'.repeat(2001)), '댓글은 2,000자까지 쓸 수 있습니다 (지금 2,001자)');
});

test('2-5 · 2-6 기록 줄 만들기: 등록 1 · 회신 1 + (열림 → 대응중) 상태 1 · 확인 1 · 내용만 고침 0 · 상태 바꿈 1', () => {
  const AT = `${TODAY}T10:00:00`;
  assert.deepEqual(issueRecordNotes(null, R, 'u1', AT), [{ issueId: 'I-012', projectId: '', by: 'u1', at: AT, text: '견적 검토 요청', sys: '등록' }]);
  const ok = issueWithReply(R, { ok: '가능', why: '', plan: '2026-12-05' }, 'u2', ORG, `${TODAY}T11:00:00`, TODAY);
  assert.deepEqual(issueRecordNotes(R, ok, 'u2', `${TODAY}T11:00:01`).map((n) => [n.sys, n.text, n.by, n.at]), [
    ['회신', '처리 가능 · 처리 예정일 2026-12-05', 'u2', `${TODAY}T11:00:00`],
    ['상태', '열림 → 대응중', 'u2', `${TODAY}T11:00:00`],
  ]);
  const no = issueWithReply(ok, { ok: '불가', why: '인력 없음', plan: '' }, 'u3', ORG, `${TODAY}T12:00:00`, TODAY);
  assert.deepEqual(issueRecordNotes(ok, no, 'u3', '').map((n) => [n.sys, n.text, n.by]), [['회신', '처리 불가 · 사유: 인력 없음', 'u3']], '대응중 그대로 → 상태 줄 없음');
  const memo = issueWithReply(R, { ok: '가능', why: '오후에 봄', plan: '' }, 'u2', ORG, AT, TODAY);
  assert.equal(issueRecordNotes(R, memo, 'u2', AT)[0].text, '처리 가능 · 오후에 봄');
  const cf = issueWithConfirm(R, { how: '통화', withId: 'u2', memo: '받았다고 함' }, 'u1', ORG, `${TODAY}T13:00:00`);
  assert.deepEqual(issueRecordNotes(R, cf, 'u1', '').map((n) => [n.sys, n.text, n.by, n.at]), [['확인', '통화 · 받았다고 함', 'u1', `${TODAY}T13:00:00`]]);
  assert.deepEqual(issueRecordNotes(R, { ...R, desc: '내용만 고침', title: '제목도' }, 'u1', AT), [], '내용만 고친 저장 → 기록 줄 0');
  assert.deepEqual(issueRecordNotes(R, { ...R, status: '해결', action: '처리함' }, 'u2', AT).map((n) => [n.sys, n.text, n.by, n.at]), [['상태', '열림 → 해결', 'u2', AT]]);
  assert.deepEqual(issueRecordNotes(O, { ...O, status: '대응중' }, 'u2', AT).map((n) => [n.issueId, n.projectId, n.sys]), [['I-003', 'P9', '상태']], '옛 이슈도 상태 줄');
});

test('대화 줄 = 그 이슈의 댓글 · 기록 줄을 시각순 (같은 시각이면 먼저 쓴 것 먼저 — 배열은 최근이 앞) · 카드 댓글 수 = 사람이 쓴 댓글만 (2-12)', () => {
  // 저장소 배열은 최근이 앞 (이슈와 같은 stampDesc)
  const notes = [
    N({ id: 'I-012#cccccccc', issueId: 'I-012', at: `${TODAY}T11:00:00`, text: '오후에 갑니다', by: 'u2' }),
    N({ id: 'I-012#bbbbbbbb', issueId: 'I-012', at: `${TODAY}T10:30:00`, sys: '상태', text: '열림 → 대응중', by: 'u2' }),
    N({ id: 'I-012#aaaaaaab', issueId: 'I-012', at: `${TODAY}T10:30:00`, sys: '회신', text: '처리 가능', by: 'u2' }),
    N({ id: 'I-003#zzzzzzzz', issueId: 'I-003', at: `${TODAY}T10:20:00`, text: '다른 이슈 댓글', by: 'u1' }),
    N({ id: 'I-012#aaaaaaaa', issueId: 'I-012', at: `${TODAY}T10:00:00`, sys: '등록', text: '견적 검토 요청', by: 'u1' }),
  ];
  assert.deepEqual(issueTalk(notes, 'I-012').map((n) => n.id), ['I-012#aaaaaaaa', 'I-012#aaaaaaab', 'I-012#bbbbbbbb', 'I-012#cccccccc']);
  assert.deepEqual([...issueCommentCounts(notes)], [['I-012', 1], ['I-003', 1]], '기록 줄(등록 · 회신 · 상태)은 안 셈');
  assert.deepEqual(notes.map(issueNoteLabel), ['댓글', '상태', '회신', '댓글', '등록']);
  assert.equal(issueNoteLabel(N({ id: 'x', issueId: 'I-1', sys: '확인' })), '송수신 확인');
});

test('2-2 · 2-7 다음 번호 = 이슈와 댓글 기록에 나온 번호 중 가장 큰 것 + 1 (지운 이슈의 번호를 다시 쓰지 않음)', () => {
  assert.equal(nextIssueId([]), 'I-001');
  assert.equal(nextIssueId([I({ id: 'I-002' })], []), 'I-003');
  assert.equal(nextIssueId([I({ id: 'I-002' })], [N({ id: 'I-012#abcdefgh', issueId: 'I-012' })]), 'I-013', 'I-012 를 지워도 댓글 기록에 남은 번호');
  assert.equal(nextIssueId([I({ id: 'I-009' })], [N({ id: 'I-003#abcdefgh', issueId: 'I-003' })]), 'I-010');
});

test("2-7 · S-37 삭제 막기 [결정 12/01 사용자 ⓑ]: 협조 요청은 삭제 없음 · 댓글 · 첨부가 붙은 옛 이슈도 막음 · 그 밖의 옛 이슈는 삭제 됨", () => {
  const COOP_MSG = "협조 요청은 삭제하지 않습니다 — 처리가 끝나면 상태를 '해결'로 바꿔 닫아 주세요";
  const NOTE_MSG = "댓글 · 첨부가 있는 이슈는 삭제하지 않습니다 — 상태를 '해결'로 바꿔 닫아 주세요";
  assert.equal(issueDeleteBlock(R, []), COOP_MSG);
  assert.equal(issueDeleteBlock({ ...R, status: '해결' }, []), COOP_MSG, '해결된 협조 요청도');
  assert.equal(issueDeleteBlock(O, []), null, '옛 이슈 = 지금처럼 삭제');
  assert.equal(issueDeleteBlock(O, [N({ id: 'I-003#aaaaaaaa', issueId: 'I-003', sys: '상태', text: '열림 → 대응중' })]), null, '기록 줄만 있으면 삭제 됨 (기록 줄은 남김)');
  assert.equal(issueDeleteBlock(O, [N({ id: 'I-003#aaaaaaaa', issueId: 'I-003', text: '봤습니다' })]), NOTE_MSG);
  assert.equal(issueDeleteBlock(O, [N({ id: 'I-012#aaaaaaaa', issueId: 'I-012', text: '다른 이슈' })]), null, '다른 이슈 댓글은 상관없음');
  assert.equal(issueDeleteBlock({ ...O, files: [{ name: 'a.png', size: 1, mime: 'image/png', path: 'pm/issues/I-003/abc.png', url: 'https://x', by: 'u1', at: '' }] }, []), NOTE_MSG);
  assert.equal(issueDeleteBlock(O, [N({ id: 'I-003#aaaaaaaa', issueId: 'I-003', sys: '첨부', files: [{ name: 'a.png', size: 1, mime: '', path: 'pm/issues/I-003/abc.png', url: 'https://x', by: 'u1', at: '' }] })]), NOTE_MSG);
});

test('활동 기록 (11.2 actlog · RI-1 사소-6): 이슈의 회신 · 송수신 확인 · 상태 · 댓글 줄 — 등록 줄은 이슈에서 한 번만 · 없는 이슈의 기록은 안 나옴', () => {
  const X: ActInputs = {
    tasks: [], liveMap: new Map(), plans: {}, gov: [], planChecks: [], govLinks: [], agreements: [], baselines: [], projects: [],
    logs: [], tickets: [], subtasks: [], weekChecks: [], docs: [], crs: [], meetings: [], actions: [], reports: [], today: TODAY, nameOf: (x) => x,
    issues: [R],
    issueNotes: [
      N({ id: 'I-099#aaaaaaaa', issueId: 'I-099', at: `${TODAY}T15:00:00`, text: '지운 이슈의 댓글', by: 'u1' }),
      N({ id: 'I-012#eeeeeeee', issueId: 'I-012', at: `${TODAY}T14:00:00`, text: `확인했습니다 ${'가'.repeat(50)}`, by: 'u3' }),
      N({ id: 'I-012#dddddddd', issueId: 'I-012', at: `${TODAY}T13:00:00`, sys: '확인', text: '통화', by: 'u1' }),
      N({ id: 'I-012#cccccccc', issueId: 'I-012', at: `${TODAY}T11:00:00`, sys: '상태', text: '열림 → 대응중', by: 'u2' }),
      N({ id: 'I-012#bbbbbbbb', issueId: 'I-012', at: `${TODAY}T11:00:00`, sys: '회신', text: '처리 가능', by: 'u2' }),
      N({ id: 'I-012#aaaaaaaa', issueId: 'I-012', at: `${TODAY}T10:00:00`, sys: '등록', text: '견적 검토 요청', by: 'u1' }),
    ],
  };
  const L = activityAll(X).filter((r) => r.cat === '이슈');
  assert.deepEqual(L.map((r) => [r.d, r.who, r.k, r.txt]), [
    [TODAY, 'u1', '', 'I-012 견적 검토 요청 등록 (보통 · 공통)'],
    [TODAY, 'u3', '', `I-012 견적 검토 요청 — 댓글 확인했습니다 ${'가'.repeat(33)}…`],
    [TODAY, 'u1', '', 'I-012 견적 검토 요청 — 송수신 확인 통화'],
    [TODAY, 'u2', '', 'I-012 견적 검토 요청 — 상태 열림 → 대응중'],
    [TODAY, 'u2', '', 'I-012 견적 검토 요청 — 회신 처리 가능'],
  ]);
  assert.ok(L.every((r) => r.go?.kind === 'view' && r.go.v === 'risk/issue' && r.go.params?.issue === 'I-012'));
  assert.equal(activityAll({ ...X, issueNotes: undefined }).filter((r) => r.cat === '이슈').length, 1, '댓글 기록을 안 넘기면 지금 그대로 (등록 줄만)');
});
