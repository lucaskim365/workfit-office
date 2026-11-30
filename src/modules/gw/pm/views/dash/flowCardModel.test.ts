import assert from 'node:assert/strict';
import test from 'node:test';
import type { Live } from '@/domain/pm/rules';
import { pmProjectSchema, type PmGovRecord, type PmProject } from '@/domain/pm/schema';
import { siteCtxOf } from '@/domain/pm/site';
import { flowCardModel, flowView, type FlowCardM, type FlowLine } from './flowCardModel';

/**
 * 사업별 화면 '사업 흐름' 카드의 화면 모델 (설계 8장) — **테스트용 작은 데이터** (§0.1-1). 오늘 = 2026-11-30.
 */
const TODAY = '2026-11-30';
const rec = (itemId: string, v: string, date: string, fix = ''): PmGovRecord =>
  ({ id: `P9|${itemId}`, projectId: 'P9', itemId, v, date, by: 'pm', memo: '', fix, items: [], bulk: '' });
const proj = (o: Partial<PmProject> = {}) => pmProjectSchema.parse({ id: 'P9', company: '테스트', biz: '정부일반형', start: '2026-04-01', end: '2026-12-31', ...o });
function ctx(o: Partial<PmProject> = {}, gov: PmGovRecord[] = [], today = TODAY) {
  const liveMap = new Map<string, Live>();
  return siteCtxOf(proj(o), { tasks: [], liveMap, plans: {}, gov, planChecks: [], govLinks: [], agreements: [], baselines: [], issues: [] }, today);
}
const lineOf = (m: FlowCardM, no: string): FlowLine => {
  const l = m.sections.flatMap((s) => s.lines).find((x) => x.no === no);
  assert.ok(l, `${no} 줄 없음`);
  return l;
};
const nos = (g: ReturnType<typeof flowView>) => g.flatMap((s) => s.lines.map((l) => l.no));
const range = (sec: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${sec}-${String(a + i).padStart(2, '0')}`);

test('정부일반형 2026 사업: 묶음 4개 · 줄 수 18/30/5/6 · 구축 단계면 처음 펼침 = B-06~B-19 + R', () => {
  const m = flowCardModel(ctx(), 2);
  assert.equal(m.apply, 'ok');
  assert.equal(m.notice, '');
  assert.deepEqual(m.sections.map((s) => [s.sec, s.title, s.lines.length]), [
    ['A', '협약 이전 (수주)', 18], ['B', '협약 이후 (수행)', 30], ['R', '협약 기간 내내 (주기)', 5], ['C', '종료 이후 (사후관리)', 6],
  ]);
  assert.equal(m.stageName, '구축');
  assert.deepEqual(m.nowNos, [...range('B', 6, 19), ...range('R', 1, 5)]);
  const now = flowView(m, 'now');
  assert.deepEqual(nos(now), m.nowNos, '처음 펼침 = 지금 묶음 + R');
  assert.deepEqual(now.map((s) => s.sec), ['B', 'R'], '빈 묶음은 안 그림');
  // 묶음 버튼 → 그 묶음 전체
  assert.deepEqual(nos(flowView(m, 'B')), range('B', 1, 30));
  assert.deepEqual(nos(flowView(m, 'C')), range('C', 1, 6));
  // 사후관리 단계 = B-28 ~ B-30 + C + R (총괄 결정)
  assert.deepEqual(flowCardModel(ctx(), 4).nowNos, [...range('B', 28, 30), ...range('C', 1, 6), ...range('R', 1, 5)]);
  assert.deepEqual(flowCardModel(ctx(), 0).nowNos, [...range('A', 1, 18), ...range('R', 1, 5)]);
});

test('범위 밖 사업: 안내 글 · 줄 0 이지만 카드 모델은 있음 (제조AI 는 날짜가 계산돼도 안내만)', () => {
  const ai = flowCardModel(ctx({ biz: '제조AI특화' }), 2);
  assert.equal(ai.apply, 'other-biz');
  assert.equal(ai.notice, '제조AI특화은 아직 흐름 틀이 없습니다 — 첫 범위는 정부일반형 · 부처협업형(MES 계열)');
  assert.deepEqual([ai.sections.length, ai.events.length, ai.codeOnly.length, ai.nowNos.length], [0, 0, 0, 0]);
  assert.deepEqual(flowView(ai, 'now'), []);
  const old = flowCardModel(ctx({ start: '2026-01-10' }), 2);
  assert.equal(old.apply, 'before-2026');
  assert.equal(old.notice, '협약일(2026-01-10)이 2026-03-03 전이라 협약 당시 규정(2025년판)이 적용됩니다 — 2026 틀 대상 아님');
  assert.equal(old.sections.length, 0);
});

test('관문 줄 상태 Tag 톤 — 완료 ok · 판정 govResTone · 지남 bad · 남음 warn · 해당 없음 plain', () => {
  const m = flowCardModel(ctx({}, [rec('g_start', '', '2026-04-10'), rec('g_mid', '보완', '2026-07-05')]), 2);
  assert.deepEqual(lineOf(m, 'B-01').state, { text: '완료', tone: 'ok', note: '2026-04-10 완료 체크' });
  assert.equal(lineOf(m, 'B-01').govId, 'g_start');
  assert.deepEqual([lineOf(m, 'B-11').state?.text, lineOf(m, 'B-11').state?.tone], ['보완', 'warn']);
  assert.deepEqual(lineOf(m, 'B-03').state, { text: '지남', tone: 'bad', note: '' });
  assert.equal(lineOf(m, 'B-29').state?.tone, 'warn');
  assert.equal(lineOf(m, 'B-29').state?.text, '남음');
  assert.deepEqual([lineOf(m, 'B-28').state?.text, lineOf(m, 'B-28').state?.tone], ['해당 없음', 'plain']);
  assert.match(lineOf(m, 'B-28').state?.note ?? '', /성공 판정일 때만/);
  assert.equal(lineOf(flowCardModel(ctx({}, [rec('g_mid', '중단', '2026-07-05')]), 2), 'B-11').state?.tone, 'bad');
  assert.equal(lineOf(flowCardModel(ctx({}, [rec('g_mid', '계속', '2026-07-05')]), 2), 'B-11').state?.tone, 'ok');
  // 관문 아닌 줄은 상태 없음
  assert.equal(lineOf(m, 'B-06').state, undefined);
  assert.equal(lineOf(m, 'C-03').state, undefined);
});

test('날짜 글: 같은 해 M/D · 다른 해는 연도 붙임 · D-n (끝난 관문은 D-n 안 보임)', () => {
  const m = flowCardModel(ctx({}, [rec('g_start', '', '2026-04-10')]), 2);
  assert.deepEqual(lineOf(m, 'B-01').date, { due: '2026-04-15', text: '4/15', dd: '' });
  assert.deepEqual(lineOf(m, 'B-03').date, { due: '2026-04-15', text: '4/15', dd: 'D+229' });
  assert.deepEqual(lineOf(m, 'B-29').date, { due: '2027-01-31', text: '2027년 1/31', dd: 'D-62' });
  assert.deepEqual(lineOf(m, 'B-20').date, { due: '2026-12-31', text: '12/31', dd: 'D-31' });
  assert.deepEqual(lineOf(m, 'B-03').extras, [{ label: '보험 기간 끝', date: { due: '2027-03-31', text: '2027년 3/31', dd: 'D-121' } }]);
  // 계획 줄은 날짜도 미입력 글도 없음 (틀 기한 글만)
  assert.deepEqual([lineOf(m, 'B-06').date, lineOf(m, 'B-06').missing], [null, '']);
  assert.match(lineOf(m, 'B-06').dueText, /B-11 전에 끝/);
});

test("미입력 글: 넣을 칸이 없는 사건은 '넣을 칸 없음' 을 붙임 (A-18 · B-25)", () => {
  const m = flowCardModel(ctx(), 2);
  assert.deepEqual([lineOf(m, 'A-18').date, lineOf(m, 'A-18').missing], [null, '선정 통보일 미입력 · 넣을 칸 없음']);
  assert.equal(lineOf(m, 'B-25').missing, '감리 최종점검이 끝난 날 미입력 · 넣을 칸 없음');
  assert.equal(lineOf(m, 'A-12').missing, '신청 접수 마감일 미입력', '칸이 있는 사건은 미입력만');
  assert.equal(lineOf(m, 'C-02').missing, '하자보증 개월 미입력');
  assert.equal(lineOf(flowCardModel(ctx({ start: '', end: '' }), 2), 'B-01').missing, '협약 시작 · 종료일 미입력');
});

test("codeNote · 가정 · 근거 Tag", () => {
  const m = flowCardModel(ctx(), 2);
  assert.match(lineOf(m, 'B-01').codeNote, /내부 마감 4\/8 \(기한 7일 전\)/);
  assert.match(lineOf(m, 'B-24').codeNote, /예상/);
  assert.equal(lineOf(m, 'C-03').codeNote, '');
  // 담당: '(가정)' 자리에 Tag
  assert.deepEqual(lineOf(m, 'B-03').owner, [{ text: '재무회계' }, { text: '가정', tag: 'warn', title: '근거 없이 추정한 담당 — 부서 확인 전' }]);
  assert.deepEqual(lineOf(m, 'A-01').owner, [{ text: '영업' }]);
  // 근거 수준: [기준 …] navy · [우리] run · [공고] plain · [블로그] warn — 사이 글은 그대로
  assert.deepEqual(lineOf(m, 'B-01').basis.map((p) => [p.text, p.tag]), [['기준 26조', 'navy']]);
  assert.deepEqual(lineOf(m, 'A-12').basis.map((p) => [p.text, p.tag]), [['우리', 'run'], ['· 17시는', undefined], ['공고', 'plain'], ['조사1 · 조사2', undefined]]);
  assert.deepEqual(lineOf(m, 'B-29').prereq?.basis.map((p) => [p.text, p.tag]), [['블로그', 'warn']]);
  assert.ok(lineOf(m, 'B-01').basis[0].title, '근거 수준 설명');
});

test("관문 전에 끝나 있어야 하는 것 (5장) — 관문 줄 아래 한 줄", () => {
  const m = flowCardModel(ctx(), 2);
  const withP = m.sections.flatMap((s) => s.lines).filter((l) => l.prereq).map((l) => l.no);
  assert.deepEqual(withP, ['B-01', 'B-11', 'B-20', 'B-21', 'B-24', 'B-28', 'B-29']);
  assert.match(lineOf(m, 'B-11').prereq!.gate, /^중간점검/);
  assert.match(lineOf(m, 'B-11').prereq!.text, /필수 교육 수료증/);
  assert.equal(lineOf(m, 'A-01').prereq, undefined);
});

test("기준 사건 띠: 10개 · '넣을 칸 없음' 3개 · 기록 전 사건은 '아직 그 기록 없음'", () => {
  const m = flowCardModel(ctx(), 2);
  assert.equal(m.events.length, 10);
  const t = Object.fromEntries(m.events.map((e) => [e.code, e.text]));
  assert.deepEqual(m.events.filter((e) => e.text === '넣을 칸 없음').map((e) => e.code), ['E-공고', 'E-선정', 'E-점검끝']);
  assert.deepEqual(m.events.filter((e) => e.text === '아직 그 기록 없음').map((e) => e.code), ['E-완료보고', 'E-점검통보', 'E-성공', 'E-중간보완']);
  assert.deepEqual([t['E-마감'], t['E-협약'], t['E-종료']], ['미입력', '4/1', '12/31']);
  assert.equal(m.events[0].name, '공고 게시일');
  // 기록이 생기면 날짜
  const r = flowCardModel(ctx({ annDue: '2026-02-20' }, [rec('g_done', '', '2027-01-10'), rec('g_mid', '보완', '2026-07-05'), rec('g_audit', '적정', '2027-02-19'), rec('g_eval', '성공', '2027-03-21')]), 3);
  const u = Object.fromEntries(r.events.map((e) => [e.code, e.text]));
  assert.deepEqual([u['E-마감'], u['E-완료보고'], u['E-중간보완'], u['E-점검통보'], u['E-성공']], ['2/20', '2027년 1/10', '7/5', '2027년 2/19', '2027년 3/21']);
});

test('지금 기한 목록에만 있는 것 (틀에 없음) + 내부 마감 7일 규칙', () => {
  const m = flowCardModel(ctx(), 3);
  assert.deepEqual(m.codeOnly.map((x) => [x.id, x.date?.text, x.date?.dd]), [['g_ready', '12/1', 'D-1']]);
  assert.match(m.codeOnly[0].t, /최종점검 준비/);
  assert.match(m.innerRule, /7일 전을 내부 마감일/);
  assert.deepEqual(flowCardModel(ctx({ start: '', end: '' }), 0).codeOnly, []);
});

test('C-01 최종재평가 extra: 관문 줄처럼 govId · 상태 Tag', () => {
  const m = flowCardModel(ctx({}, [rec('g_eval', '보완', '2027-04-01')], '2027-08-01'), 4);
  const x = lineOf(m, 'C-01').extras[0];
  assert.deepEqual([x.label, x.govId, x.state?.text, x.state?.tone, x.date?.text], ['최종재평가 서류 제출', 'g_reeval', '지남', 'bad', '7/15']);
  const f = lineOf(flowCardModel(ctx({}, [rec('g_eval', '보완', '2027-04-01'), rec('g_reeval', '실패', '2027-07-20')], '2027-08-01'), 4), 'C-01').extras[0];
  assert.deepEqual([f.state?.text, f.state?.tone, f.date?.dd], ['실패', 'bad', '']);
});
