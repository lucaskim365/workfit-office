import assert from 'node:assert/strict';
import test from 'node:test';
import { liveOf, type Live } from './rules';
import { pmProjectSchema, pmTaskSchema, type PmGovRecord, type PmProject, type PmTask } from './schema';
import { govItems, siteCtxOf } from './site';
import { FLOW_MES_2026, FLOW_PREREQ, flowApplies, flowCodeOnly, flowEvents, flowRows, flowSectionOf } from './flow';

/**
 * 사업 흐름 틀 (설계 8장) — 틀 문서 3장 계산 예시를 쓰는 **테스트용 작은 데이터** (§0.1-1). 오늘 = 2026-11-30.
 */
const TODAY = '2026-11-30';
const T = (o: Partial<PmTask> & { code: string }): PmTask => pmTaskSchema.parse({ id: `P9|${o.code}`, projectId: 'P9', name: `업무 ${o.code}`, stage: '구축', ...o });
const rec = (itemId: string, v: string, date: string, fix = ''): PmGovRecord =>
  ({ id: `P9|${itemId}`, projectId: 'P9', itemId, v, date, by: 'pm', memo: '', fix, items: [], bulk: '' });
const proj = (o: Partial<PmProject> = {}) => pmProjectSchema.parse({ id: 'P9', company: '테스트', biz: '정부일반형', start: '2026-04-01', end: '2026-12-31', ...o });
function ctx(o: Partial<PmProject> = {}, gov: PmGovRecord[] = [], tasks: PmTask[] = [], today = TODAY) {
  const liveMap = new Map<string, Live>(tasks.map((t) => [t.id, liveOf(t)]));
  return siteCtxOf(proj(o), { tasks, liveMap, plans: {}, gov, planChecks: [], govLinks: [], agreements: [], baselines: [], issues: [] }, today);
}
const rowOf = (c: ReturnType<typeof ctx>, no: string) => {
  const r = flowRows(c).find((x) => x.row.no === no);
  assert.ok(r, `${no} 줄 없음`);
  return r;
};

test('틀 데이터: 줄 수 · 번호 순서 · 글자 그대로 옮긴 칸', () => {
  for (const [sec, n] of [['A', 18], ['B', 30], ['R', 5], ['C', 6]] as const) {
    const L = FLOW_MES_2026.filter((r) => r.sec === sec);
    assert.equal(L.length, n, `${sec} 줄 수`);
    assert.deepEqual(L.map((r) => r.no), Array.from({ length: n }, (_, i) => `${sec}-${String(i + 1).padStart(2, '0')}`), `${sec} 번호`);
  }
  assert.deepEqual([...new Set(FLOW_MES_2026.map((r) => r.sec))], ['A', 'B', 'R', 'C'], '묶음 순서');
  const by = (no: string) => FLOW_MES_2026.find((r) => r.no === no)!;
  assert.match(by('A-12').dueText, /17:00/);
  assert.match(by('B-21').dueText, /\+14일/);
  assert.equal(by('B-03').assumed, true);
  assert.equal(by('A-01').assumed, false);
  assert.equal(by('A-01').milestone, false);
  assert.equal(by('A-07').milestone, true);
  assert.equal(by('B-20').milestone, true);
  assert.equal(by('R-01').stage, '');
  assert.equal(by('R-01').party, '');
  assert.equal(by('C-01').docs, '');
  assert.ok(FLOW_MES_2026.every((r) => !r.dueText.includes('**')), '강조 기호는 뺌');
  assert.equal(by('C-01').dueText, 'E-종료 +6개월 까지');
});

test('5장 관문 전에 끝나 있어야 하는 것 — 7개 관문', () => {
  assert.deepEqual(Object.keys(FLOW_PREREQ), ['B-01', 'B-11', 'B-20', 'B-21', 'B-24', 'B-28', 'B-29']);
  assert.match(FLOW_PREREQ['B-01'].text, /킥오프/);
  assert.equal(FLOW_PREREQ['B-29'].basis, '[블로그]');
});

test('적용 판정: MES 계열 · 2026-03-03 뒤 협약만 ok', () => {
  assert.equal(flowApplies(proj({ biz: '정부일반형', start: '2026-04-20' })), 'ok');
  assert.equal(flowApplies(proj({ biz: '부처협업형(산업보안)', start: '2026-07-01' })), 'ok');
  assert.equal(flowApplies(proj({ biz: '제조AI특화', start: '2026-05-01' })), 'other-biz');
  assert.equal(flowApplies(proj({ biz: '자율형공장 (2025년)', start: '2025-06-01' })), 'other-biz');
  assert.equal(flowApplies(proj({ biz: 'AX공통솔루션', start: '2026-05-01' })), 'other-biz');
  assert.equal(flowApplies(proj({ biz: '정부일반형', start: '2026-01-10' })), 'before-2026');
  assert.equal(flowApplies(proj({ biz: '정부일반형', start: '2026-03-03' })), 'ok', '시행일 당일은 2026 기준');
  assert.equal(flowApplies(proj({ biz: '정부일반형', start: '', end: '' })), 'ok', '시작일 없음 → 날짜만 미입력');
});

test('기준 사건: 칸이 없는 사건은 미입력 · bidAt 으로 대신하지 않음', () => {
  const c = ctx({ annDue: '2026-02-20', bidRes: '선정', bidAt: { date: '2026-03-10', by: 'pm' } });
  const e = flowEvents(c);
  assert.deepEqual(Object.keys(e), ['E-공고', 'E-마감', 'E-선정', 'E-협약', 'E-종료', 'E-완료보고', 'E-점검끝', 'E-점검통보', 'E-성공', 'E-중간보완']);
  assert.deepEqual([e['E-공고'].date, e['E-선정'].date, e['E-점검끝'].date], ['', '', '']);
  assert.equal(e['E-선정'].src, '넣을 칸 없음');
  assert.deepEqual([e['E-마감'].date, e['E-협약'].date, e['E-종료'].date], ['2026-02-20', '2026-04-01', '2026-12-31']);
  assert.deepEqual([e['E-완료보고'].date, e['E-완료보고'].src], ['', '미입력']);
  // 기록이 있으면 — 점검통보는 보완 재확인 판정이 먼저
  const d = flowEvents(ctx({}, [rec('g_done', '', '2027-01-10'), rec('g_audit', '보완', '2027-02-19'), rec('g_audit_fix', '적정', '2027-03-10'), rec('g_eval', '성공', '2027-04-01'), rec('g_mid', '보완', '2026-07-05')]));
  assert.deepEqual([d['E-완료보고'].date, d['E-점검통보'].date, d['E-성공'].date, d['E-중간보완'].date], ['2027-01-10', '2027-03-10', '2027-04-01', '2026-07-05']);
  // 최종평가 보완 → 최종재평가 성공일
  const r = flowEvents(ctx({}, [rec('g_eval', '보완', '2027-04-01'), rec('g_reeval', '성공', '2027-07-15')]));
  assert.equal(r['E-성공'].date, '2027-07-15');
  // 판정이 성공 · 보완이 아니면 그 사건은 없음
  const n = flowEvents(ctx({}, [rec('g_mid', '계속', '2026-07-05'), rec('g_eval', '실패', '2027-04-01')]));
  assert.deepEqual([n['E-중간보완'].date, n['E-성공'].date], ['', '']);
});

test('틀 문서 3장 계산 예시 (정부일반형, 협약 2026-04-01 ~ 2026-12-31, 업무 없음)', () => {
  const c = ctx();
  const due = (no: string) => rowOf(c, no).due;
  assert.equal(due('B-01'), '2026-04-15');
  assert.equal(due('B-02'), '2026-04-15');
  assert.equal(due('B-03'), '2026-04-15');
  assert.equal(due('B-11'), '2026-07-01');
  assert.equal(due('B-20'), '2026-12-31');
  assert.equal(due('B-21'), '2027-01-14');
  assert.equal(due('B-29'), '2027-01-31');
  assert.deepEqual(rowOf(c, 'B-03').extra, [{ label: '보험 기간 끝', due: '2027-03-31' }]);
  assert.equal(due('C-03'), '2029-12-31');
  assert.equal(due('C-04'), '2028-12-31');
  assert.equal(due('C-05'), '2031-12-31');
  assert.deepEqual([rowOf(c, 'B-01').dueFrom, rowOf(c, 'B-01').govId], ['gov', 'g_start']);
  assert.equal(rowOf(c, 'C-03').dueFrom, 'calc');
  assert.equal(rowOf(c, 'B-20').dueFrom, 'project');
  // 계획 · 주기 줄은 보여 주기만
  for (const no of ['A-01', 'B-05', 'B-15', 'R-01', 'C-06']) {
    const r = rowOf(c, no);
    assert.deepEqual([r.due, r.dueFrom, r.state, r.missing], ['', 'none', undefined, undefined], no);
  }
  assert.equal(flowRows(c).length, 59);
});

test('기록이 있을 때: 완료보고 · 감리 판정 · 최종평가 성공 · 중간점검 보완', () => {
  const c = ctx({}, [rec('g_mid', '보완', '2026-07-05'), rec('g_done', '', '2027-01-10'), rec('g_audit', '적정', '2027-02-19'), rec('g_eval', '성공', '2027-03-21')], [], '2027-03-25');
  assert.equal(rowOf(c, 'B-24').due, '2027-02-09');
  assert.equal(rowOf(c, 'B-27').due, '2027-03-21');
  assert.equal(rowOf(c, 'B-28').due, '2027-03-28');
  const b12 = rowOf(c, 'B-12');
  assert.deepEqual([b12.govId, b12.due, b12.state], ['g_mid_fix', '2026-08-04', '지남']);
});

test('관문 날짜 = govItems 날짜 (govId 있는 모든 줄)', () => {
  const cases = [
    ctx(),
    ctx({}, [rec('g_mid', '보완', '2026-07-05'), rec('g_done', '', '2027-01-10'), rec('g_audit', '보완', '2027-02-19'), rec('g_audit_fix', '적정', '2027-03-05'), rec('g_eval', '보완', '2027-04-01')]),
    ctx({ start: '2026-07-01', end: '2027-03-31' }, [rec('g_eval', '성공', '2027-06-01')], [T({ code: 'm', name: '중간점검 대응', start: '2026-10-01', end: '2026-10-10' })]),
  ];
  let n = 0;
  for (const c of cases) {
    const G = govItems(c)!;
    for (const r of flowRows(c)) {
      if (!r.govId) continue;
      const g = G.find((x) => x.id === r.govId);
      if (!g) { assert.equal(r.state, '해당 없음', `${r.row.no} 없는 항목`); continue; }
      assert.equal(r.due, g.due, `${r.row.no} ${r.govId}`);
      n++;
    }
  }
  assert.ok(n >= 30, `비교한 줄 ${n}`);
});

test('말일 넘침은 지금 코드와 같음 (협약 2026-07-01 ~ 2027-03-31)', () => {
  const c = ctx({ start: '2026-07-01', end: '2027-03-31' });
  assert.equal(rowOf(c, 'B-29').due, '2027-05-01');
  assert.deepEqual(rowOf(c, 'B-03').extra, [{ label: '보험 기간 끝', due: '2027-07-01' }]);
  const c01 = rowOf(c, 'C-01');
  assert.deepEqual([c01.due, c01.state, c01.govId], ['2027-10-01', '해당 없음', 'g_as']);
  assert.match(c01.stateText ?? '', /보완/);
});

test('미입력: 기준 사건 칸 없음 · 협약일 없음 · 하자보증 개월 없음', () => {
  const c = ctx();
  for (const [no, m] of [['A-18', '선정 통보일 미입력'], ['B-25', '감리 최종점검이 끝난 날 미입력']]) {
    const r = rowOf(c, no);
    assert.deepEqual([r.due, r.missing, r.dueFrom], ['', m, 'calc'], no);
  }
  assert.deepEqual([rowOf(c, 'A-12').due, rowOf(c, 'A-12').missing], ['', '신청 접수 마감일 미입력']);
  assert.deepEqual([rowOf(c, 'C-02').due, rowOf(c, 'C-02').missing], ['', '하자보증 개월 미입력']);
  assert.equal(rowOf(ctx({ warrantyM: 12 }), 'C-02').due, '2027-12-31');
  assert.equal(rowOf(ctx({ annDue: '2026-02-20', evalDate: '2026-03-05' }), 'A-12').due, '2026-02-20');
  assert.equal(rowOf(ctx({ annDue: '2026-02-20', evalDate: '2026-03-05' }), 'A-13').due, '2026-03-05');
  // 협약일 없는 사업 → 관문 줄 모두 미입력, 상태 없음
  const z = ctx({ start: '', end: '' });
  const gate = flowRows(z).filter((r) => r.govId);
  assert.deepEqual(gate.map((r) => r.row.no), ['B-01', 'B-02', 'B-03', 'B-11', 'B-12', 'B-21', 'B-22', 'B-24', 'B-26', 'B-27', 'B-28', 'B-29', 'C-01']);
  for (const r of gate) assert.deepEqual([r.due, r.missing, r.state], ['', '협약 시작 · 종료일 미입력', undefined], r.row.no);
  assert.deepEqual([rowOf(z, 'C-03').due, rowOf(z, 'C-03').missing], ['', '구축완료일 = 협약 종료일 미입력']);
});

test('상태: 완료 체크 · 자동 완료 · 판정 · 지남 · 남음 · 해당 없음', () => {
  const c = ctx({}, [rec('g_start', '', '2026-04-10'), rec('g_mid', '계속', '2026-07-01')]);
  assert.equal(rowOf(c, 'B-01').state, '완료');
  assert.equal(rowOf(c, 'B-02').state, '완료');
  assert.equal(rowOf(c, 'B-11').state, '계속');
  assert.equal(rowOf(c, 'B-03').state, '지남');
  assert.equal(rowOf(c, 'B-29').state, '남음');
  const b12 = rowOf(c, 'B-12');
  assert.deepEqual([b12.due, b12.state], ['', '해당 없음']);
  assert.match(b12.stateText ?? '', /중간점검 보완 판정일 때만/);
  assert.equal(rowOf(c, 'B-28').state, '해당 없음');
  // 연결 업무가 다 끝나면 자동 완료 — 업무 코드가 보임
  const a = ctx({}, [], [T({ code: '1.2', name: '착수계 제출', start: '2026-04-02', end: '2026-04-10', actualPct: 100 })]);
  assert.equal(rowOf(a, 'B-01').state, '완료');
  assert.match(rowOf(a, 'B-01').stateText ?? '', /1\.2/);
  // 상태는 govId 있는 줄만
  assert.equal(rowOf(c, 'C-03').state, undefined);
});

test('codeNote: 지금 코드가 틀과 다르게 세는 곳', () => {
  const c = ctx({}, [], [T({ code: 'm', name: '중간점검 대응', start: '2026-07-10', end: '2026-07-20' })]);
  assert.match(rowOf(c, 'B-11').codeNote ?? '', /업무 목록 일정/);
  assert.equal(rowOf(c, 'B-11').due, '2026-07-20', '업무 일정 먼저 (govItems 그대로)');
  assert.match(rowOf(c, 'B-24').codeNote ?? '', /예상/);
  assert.match(rowOf(c, 'B-01').codeNote ?? '', /내부 마감 4\/8 \(기한 7일 전\)/);
  assert.equal(rowOf(c, 'C-03').codeNote, undefined);
  // 완료보고를 하면 감리는 '예상'이 아님
  assert.doesNotMatch(rowOf(ctx({}, [rec('g_done', '', '2027-01-10')]), 'B-24').codeNote ?? '', /예상/);
});

test('지금 코드에만 있는 항목 · 지금 묶음', () => {
  const only = flowCodeOnly(ctx());
  assert.deepEqual(only.map((x) => x.id), ['g_ready']);
  assert.equal(only[0].due, '2026-12-01');
  assert.deepEqual(flowCodeOnly(ctx({ start: '' })), []);
  const s2 = flowSectionOf(2);
  assert.deepEqual([s2[0], s2.at(-1)], ['B-06', 'B-19']);
  assert.equal(flowSectionOf(0).length, 18);
  assert.deepEqual(flowSectionOf(1), ['B-01', 'B-02', 'B-03', 'B-04', 'B-05']);
  assert.deepEqual([flowSectionOf(3)[0], flowSectionOf(3).at(-1)], ['B-20', 'B-30']);
  // 사후관리로 넘어가도 인수인계 · 정산이 남아 있을 수 있음 (R1 지적 3, 총괄 결정)
  assert.deepEqual(flowSectionOf(4), ['B-28', 'B-29', 'B-30', 'C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06']);
  assert.deepEqual(flowSectionOf(9), []);
});

test('최종평가 보완: C-01 날짜 · 최종재평가 extra 의 상태 (판정 → 완료 → 지남 → 남음)', () => {
  const ev = rec('g_eval', '보완', '2027-04-01');
  const at = (today: string, more: PmGovRecord[] = []) => rowOf(ctx({}, [ev, ...more], [], today), 'C-01');
  const a = at('2027-05-01');
  assert.deepEqual([a.due, a.govId, a.state], ['2027-07-01', 'g_as', '남음']);
  // 재평가도 서류 제출 항목 — 기한 목록처럼 7일 전 내부 마감을 '틀과 다름'으로 (R2 사소 9)
  assert.deepEqual(a.extra, [{ label: '최종재평가 서류 제출', due: '2027-07-15', govId: 'g_reeval', state: '남음', codeNote: '내부 마감 7/8 (기한 7일 전)' }]);
  assert.equal(govItems(ctx({}, [ev], [], '2027-05-01'))!.find((g) => g.id === 'g_reeval')?.inner, '2027-07-08', '내부 마감은 govItems 값 그대로');
  // 재평가 기한이 지남
  assert.equal(at('2027-08-01').extra?.[0].state, '지남');
  // 재평가 '실패' 기록 → 그 판정
  const f = at('2027-08-01', [rec('g_reeval', '실패', '2027-07-20')]).extra?.[0];
  assert.deepEqual([f?.state, f?.stateText], ['실패', '2027-07-20 판정']);
  // 판정 없이 완료 체크만
  assert.equal(at('2027-08-01', [rec('g_reeval', '', '2027-07-10')]).extra?.[0].state, '완료');
  // 지금 코드에만 있는 항목은 여전히 최종점검 준비 하나 (재평가는 C-01 에 붙음)
  assert.deepEqual(flowCodeOnly(ctx({}, [ev])).map((x) => x.id), ['g_ready']);
});

test("codeNote: '직접 지정한 기한' 도 틀과 다른 날로 표시 (B-12 · B-26 · C-01)", () => {
  const c = ctx({}, [rec('g_mid', '보완', '2026-07-05', '2026-07-25'), rec('g_audit', '보완', '2027-02-19', '2027-03-05'), rec('g_eval', '보완', '2027-04-01', '2027-05-31')]);
  for (const [no, due] of [['B-12', '2026-07-25'], ['B-26', '2027-03-05'], ['C-01', '2027-05-31']]) {
    const r = rowOf(c, no);
    assert.equal(r.due, due, no);
    assert.match(r.codeNote ?? '', /직접 지정한 기한/, no);
  }
  // 직접 지정하지 않으면 그 글은 없음
  assert.doesNotMatch(rowOf(ctx({}, [rec('g_mid', '보완', '2026-07-05')]), 'B-12').codeNote ?? '', /직접 지정/);
});

test('경계: 기한 = 오늘이면 남음 · 최종평가 성공 + 재평가 기록이 같이 남은 경우의 E-성공', () => {
  assert.equal(rowOf(ctx({}, [], [], '2026-04-15'), 'B-01').state, '남음');
  assert.equal(rowOf(ctx({}, [], [], '2026-04-16'), 'B-01').state, '지남');
  // 최종평가 성공이면 그 날 (남은 재평가 기록은 안 봄 — govItems 인수인계와 같게)
  const s = ctx({}, [rec('g_eval', '성공', '2027-03-21'), rec('g_reeval', '성공', '2027-07-15')]);
  assert.equal(flowEvents(s)['E-성공'].date, '2027-03-21');
  assert.equal(rowOf(s, 'B-28').due, '2027-03-28');
  // 최종평가가 보완이 아니면 재평가 성공은 인정 안 함
  assert.equal(flowEvents(ctx({}, [rec('g_eval', '실패', '2027-03-21'), rec('g_reeval', '성공', '2027-07-15')]))['E-성공'].date, '');
});
