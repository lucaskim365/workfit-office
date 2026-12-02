import assert from 'node:assert/strict';
import test from 'node:test';
import type { Live } from './rules';
import { pmIssueSchema, pmProjectSchema, type PmIssue } from './schema';
import { myAlerts, type AlertInputs } from './alerts';
import { myInbox } from './my';
import { activityAll, type ActInputs } from './actlog';
import { gsFind } from './search';
import type { IssueOrg } from './issue';

/**
 * 이슈 개선 I-1 — PM 🔔 · 내 업무 · 검색 · 활동 기록 (설계 11장 · RI-0 1-42 · 1-49 ~ 1-52). 테스트용 작은 데이터 (§0.1-1).
 * D10 개발팀 · D20 영업팀 · D31 재무팀 / u1 개발 · u2 u3 영업 · u4 재무 + 영업 겸직 · u8 재무.
 */
const D1 = '2026-12-01';
const MEM: Record<string, string[]> = { u1: ['D10'], u2: ['D20'], u3: ['D20'], u4: ['D31', 'D20'], u8: ['D31'] };
const ORG: IssueOrg = { deptsOf: (u) => MEM[u] ?? [], parentOf: () => '', deptName: (d) => ({ D10: '개발팀', D20: '영업팀', D31: '재무팀' }[d] ?? '') };
const R = (o: Partial<PmIssue> = {}): PmIssue => pmIssueSchema.parse({ id: 'I-012', title: '견적 검토 요청', by: 'u1', at: D1, date: D1, fromDept: 'D10', toDept: 'D20', prio: '당일', ...o });
const OLD = () => pmIssueSchema.parse({ id: 'I-003', projectId: 'P9', title: '통신 끊김', sev: '높음', status: '열림', ownerId: 'u2', by: 'u1', date: '2026-11-20', at: '2026-11-20' });
const X = (issues: PmIssue[], today = D1, org: IssueOrg | undefined = ORG): AlertInputs => ({
  tasks: [], liveMap: new Map<string, Live>(), projects: [pmProjectSchema.parse({ id: 'P9', company: '테스트' })], today,
  logs: [], checks: [], tickets: [], baseDate: '2026-11-17', sitePm: () => '', subtasks: [], actions: [], issues, msOk: new Map(), updReq: [],
  sites: [], pmOf: () => [], shortOf: () => '테스트', nameOf: (x) => x, org,
});
const lines = (me: string, issues: PmIssue[], today = D1) => myAlerts(me, X(issues, today)).map((a) => `${a.lv}|${a.txt}`);
const rep = (o: Partial<PmIssue['replies'][number]>) => ({ ok: '가능' as const, why: '', plan: '', dept: 'D20', by: 'u2', at: `${D1}T10:00:00`, ...o });

test('1-49 옛 이슈만 있으면 지금 2줄 글자 그대로', () => {
  assert.deepEqual(lines('u2', [OLD()]), ['warn|이슈 · I-003 통신 끊김 (내 담당 · 열림)']);
  assert.deepEqual(lines('u1', [OLD()]), []);
  assert.deepEqual(lines('u1', [{ ...OLD(), status: '해결', ownerId: 'u2' }]), ['warn|내가 올린 이슈 해결됨 · I-003 통신 끊김']);
});

test('1-50 · 1-9 새 줄: 받은 요청 · 회신 전 (수신 팀 · 겸직, 등록자 빼고) · 송수신 미확인 (요청자) · 우선순위 글자는 원문', () => {
  const r = [R()];
  for (const u of ['u2', 'u3', 'u4']) assert.deepEqual(lines(u, r), ['warn|받은 협조 요청 · I-012 견적 검토 요청 (개발팀 → 당일 처리)'], u);
  assert.deepEqual(lines('u8', r), []);
  assert.deepEqual(lines('u1', r), ['warn|송수신 미확인 · I-012 견적 검토 요청 (영업팀 — 대면 · 통화로 받았는지 확인해 주세요)']);
  assert.deepEqual(lines('u2', [R({ prio: '즉시' })]), ['bad|받은 협조 요청 · I-012 견적 검토 요청 (개발팀 → 즉시 처리)'], '즉시 = bad');
  assert.deepEqual(lines('u2', [R({ prio: '긴급', sev: '긴급' })]), ['warn|받은 협조 요청 · I-012 견적 검토 요청 (개발팀 → 긴급 (1~2일 내 처리))'], "'긴급' 두 글자만 두 번 나오지 않음");
  // 회신 옴 (요청자, 30일)
  assert.deepEqual(lines('u1', [R({ replies: [rep({})] })]), ['warn|협조 회신 · I-012 견적 검토 요청 (영업팀 · 가능)']);
  assert.deepEqual(lines('u1', [R({ replies: [rep({ ok: '불가', why: '인력 없음' })] })]), ['warn|협조 회신 · I-012 견적 검토 요청 (영업팀 · 불가 — 인력 없음)']);
  assert.deepEqual(lines('u1', [R({ prio: '지정', dueDate: '2027-02-01', replies: [rep({})] })], '2027-01-05'), [], '30일 지나면 없음 (기한 전)');
  // 회신하면 수신 쪽 '받은 요청' 줄 없어짐
  assert.deepEqual(lines('u3', [R({ replies: [rep({})] })]), []);
});

test('1-51 한 이슈 한 사람 한 줄 — 기한 지남 > 받은 요청 > 내 담당 > 미확인 > 회신 옴', () => {
  const T2 = '2026-12-02';
  // u2 가 담당 · 받은 · 회신 전 · 기한 지남 → 기한 지남 한 줄
  assert.deepEqual(lines('u2', [R({ ownerId: 'u2' })], T2), ['bad|협조 요청 기한 지남 · I-012 견적 검토 요청 (당일 처리 · 12/1)']);
  // 담당이 있으면 기한 지남은 담당 · 요청자만 — u3 는 받은 요청 줄
  assert.deepEqual(lines('u3', [R({ ownerId: 'u2' })], T2), ['warn|받은 협조 요청 · I-012 견적 검토 요청 (개발팀 → 당일 처리)']);
  // 요청자: 미확인 + 기한 지남 → 기한 지남 한 줄
  assert.deepEqual(lines('u1', [R()], T2), ['bad|협조 요청 기한 지남 · I-012 견적 검토 요청 (당일 처리 · 12/1)']);
  // 담당 + 회신함 → 지금 '내 담당' 줄
  assert.deepEqual(lines('u2', [R({ ownerId: 'u2', replies: [rep({})], status: '대응중' })]), ['warn|이슈 · I-012 견적 검토 요청 (내 담당 · 대응중)']);
  // 불가 회신 = 기한 지남 줄 없음
  assert.deepEqual(lines('u1', [R({ replies: [rep({ ok: '불가', why: 'x' })] })], '2026-12-05'), ['warn|협조 회신 · I-012 견적 검토 요청 (영업팀 · 불가 — x)']);
  // 조직이 없어도 죽지 않음 (담당 · 요청자 줄만)
  assert.deepEqual(myAlerts('u2', { ...X([R()]), org: undefined }).length, 0);
});

test('1-52 내 업무 처리할 일: 지금 조건 + 우리 팀 받은 요청 · 회신 전, 같은 이슈 한 번', () => {
  const ib = (me: string, issues: PmIssue[]) => myInbox(me, { tasks: [], liveMap: new Map<string, Live>(), projects: [], today: D1, tickets: [], msOk: new Map(), issues, actions: [], pmOf: () => [], org: ORG }).issues.map((i) => i.id);
  assert.deepEqual(ib('u2', [OLD(), R()]), ['I-003', 'I-012']);
  assert.deepEqual(ib('u2', [R({ ownerId: 'u2' })]), ['I-012'], '담당 + 받은 = 한 번');
  assert.deepEqual(ib('u3', [R({ replies: [rep({})] })]), [], '회신하면 빠짐');
  assert.deepEqual(ib('u1', [R()]), [], '요청자는 아님');
  assert.deepEqual(ib('u8', [R()]), []);
  const ib0 = myInbox('u2', { tasks: [], liveMap: new Map(), projects: [], today: D1, tickets: [], msOk: new Map(), issues: [R()], actions: [], pmOf: () => [] });
  assert.equal(ib0.total, 0, '조직 없이 부르면 지금 규칙만');
});

test('1-42 공통 이슈: 검색 부제 · 활동 기록에 "공통"', () => {
  const s = gsFind('견적', { today: D1, screens: [], projects: [], tasks: [], liveMap: new Map(), tickets: [], issues: [R()], actions: [], people: [], shortOf: () => '', nameOf: (x) => x });
  assert.match(s.find((h) => h.grp === '이슈')!.sub, /^공통 · /);
  assert.equal(gsFind('통신', { today: D1, screens: [], projects: [], tasks: [], liveMap: new Map(), tickets: [], issues: [OLD()], actions: [], people: [], shortOf: () => '', nameOf: (x) => x }).find((h) => h.grp === '이슈')!.sub, '높음 · 열림', '사업 있는 이슈 부제는 그대로');
  const A: ActInputs = { tasks: [], liveMap: new Map(), plans: {}, govLinks: [], baselines: [], projects: [], logs: [], tickets: [], gov: [], planChecks: [], agreements: [], issues: [R(), OLD()], subtasks: [], weekChecks: [], docs: [], crs: [], meetings: [], actions: [], today: D1, nameOf: (x) => x };
  const a = activityAll(A).filter((x) => x.cat === '이슈');
  assert.ok(a.some((x) => x.txt.includes('I-012') && x.txt.includes('공통')));
  assert.ok(a.some((x) => x.txt.includes('I-003') && !x.txt.includes('공통')), '사업 있는 이슈 글은 그대로');
});
