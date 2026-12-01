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

/** 착수 관문 · 중간점검을 끝낸 사업 — 오늘(11/30) 기준 지난 관문이 없음 */
const CLEAN = () => [rec('g_start', '', '2026-04-10'), rec('g_bond', '', '2026-04-10'), rec('g_mid', '계속', '2026-07-01')];

test('정부일반형 2026 사업: 묶음 4개 · 줄 수 18/30/5/6 · 구축 단계면 처음 펼침 = B-06~B-19 + R', () => {
  const m = flowCardModel(ctx({}, CLEAN()), 2);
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
  assert.equal(m.nowLabel, '지금 단계 (구축) + 기간 내내 19줄');
  assert.deepEqual(now.map((s) => s.head), ['지금 단계 14줄 / 전체 30줄', '5줄']);
  assert.deepEqual(flowView(m, 'B').map((s) => s.head), ['30줄'], '묶음 전체를 보면 줄 수만');
  // 사후관리 단계 = B-28 ~ B-30 + C + R (총괄 결정)
  // nowNos 는 화면에 그려지는 순서(틀 순서 A · B · R · C)
  assert.deepEqual(flowCardModel(ctx({}, CLEAN()), 4).nowNos, [...range('B', 28, 30), ...range('R', 1, 5), ...range('C', 1, 6)]);
  assert.deepEqual(flowCardModel(ctx({}, CLEAN()), 0).nowNos, [...range('A', 1, 18), ...range('R', 1, 5)]);
});

test('처음 펼침에 더함 (R2 지적 1): 묶음 밖이지만 지난 관문 · 마무리 단계의 C-01', () => {
  // 신광 P2 같은 경우 — 구축 단계인데 착수계 · 보증보험 체크 안 됨 → B-01 ~ B-03 지남
  const m = flowCardModel(ctx(), 2);
  assert.deepEqual(m.nowNos, [...range('B', 1, 3), ...range('B', 6, 19), ...range('R', 1, 5)]);
  assert.deepEqual([m.nowWhy['B-01'], m.nowWhy['B-03'], m.nowWhy['B-06'], m.nowWhy['R-01']], ['late', 'late', 'stage', 'stage']);
  const now = flowView(m, 'now');
  assert.deepEqual(nos(now), m.nowNos, '더해진 줄은 자기 묶음 자리에');
  assert.deepEqual(now.map((s) => s.head), ['지금 단계 14줄 / 묶음 밖이지만 지난 관문 3줄 / 전체 30줄', '5줄']);
  assert.equal(m.nowLabel, '지금 단계 (구축) + 기간 내내 + 지난 관문 22줄', '버튼 줄 수 = 보이는 줄 수');
  assert.equal(nos(now).length, 22);
  // 마무리 단계 + 최종평가 보완 → C-01 (집중AS · 최종재평가). 정산(B-29)은 지났지만 묶음 안이라 'stage'
  const base = [...CLEAN(), rec('g_done', '', '2027-01-10'), rec('g_audit', '적정', '2027-02-19')];
  const fix = flowCardModel(ctx({}, [...base, rec('g_eval', '보완', '2027-04-01')], '2027-04-10'), 3);
  assert.deepEqual(fix.nowNos, [...range('B', 20, 30), ...range('R', 1, 5), 'C-01']);
  assert.deepEqual([fix.nowWhy['C-01'], fix.nowWhy['B-29']], ['after', 'stage']);
  assert.deepEqual(flowView(fix, 'now').map((s) => [s.sec, s.head]), [['B', '지금 단계 11줄 / 전체 30줄'], ['R', '5줄'], ['C', '최종평가 보완 뒤 할 일 1줄 / 전체 6줄']]);
  assert.equal(fix.nowLabel, '지금 단계 (마무리) + 기간 내내 + 최종평가 보완 뒤 할 일 17줄');
  // 최종평가 성공 → C-01 은 해당 없음 → 안 더함
  const ok = flowCardModel(ctx({}, [...base, rec('g_eval', '성공', '2027-04-01')], '2027-04-10'), 3);
  assert.ok(!ok.nowNos.includes('C-01'));
  // 마무리 단계가 아니면 (지나지 않은) C-01 은 안 더함
  assert.ok(!flowCardModel(ctx({}, [...base, rec('g_eval', '보완', '2027-04-01')], '2027-04-10'), 2).nowNos.includes('C-01'));
  // 사후관리 단계면 C-01 은 원래 묶음 안
  const re = flowCardModel(ctx({}, [...base, rec('g_eval', '보완', '2027-04-01')], '2027-08-01'), 4);
  assert.equal(re.nowWhy['C-01'], 'stage');
  // 지난 것이 최종재평가(extra)뿐이어도 C-01 을 더함 (단계 2 로 넣어 확인)
  const ex = flowCardModel(ctx({}, [...base, rec('g_eval', '보완', '2027-04-01'), rec('g_as', '', '2027-06-01')], '2027-08-01'), 2);
  assert.equal(ex.nowWhy['C-01'], 'late');
});

test('범위 밖 사업: 안내 글 · 줄 0 이지만 카드 모델은 있음 (제조AI 는 날짜가 계산돼도 안내만)', () => {
  const ai = flowCardModel(ctx({ biz: '제조AI특화' }), 2);
  assert.equal(ai.apply, 'other-biz');
  assert.equal(ai.notice, "사업 구분 '제조AI특화' — 아직 흐름 틀이 없습니다 (첫 범위는 정부일반형 · 부처협업형, MES 계열)");
  assert.equal(flowCardModel(ctx({ biz: '' }), 2).notice, '사업 구분 미입력 — 아직 흐름 틀이 없습니다 (첫 범위는 정부일반형 · 부처협업형, MES 계열)');
  assert.deepEqual([ai.sections.length, ai.events.length, ai.codeOnly.length, ai.nowNos.length], [0, 0, 0, 0]);
  assert.deepEqual(flowView(ai, 'now'), []);
  const old = flowCardModel(ctx({ start: '2026-01-10' }), 2);
  assert.equal(old.apply, 'before-2026');
  assert.equal(old.notice, '협약일(2026-01-10)이 2026-03-03 전이라 협약 당시 규정(2025년판)이 적용됩니다 — 2026 틀 대상 아님');
  assert.equal(old.sections.length, 0);
});

test('탈락 사업 (R2 사소 5): 줄을 그리지 않고 안내 한 줄 · 카드 모델은 있음', () => {
  const d = flowCardModel(ctx({ bidRes: '탈락' }), 0);
  assert.equal(d.apply, 'dropped');
  assert.match(d.notice, /^탈락으로 기록된 사업입니다 — 탈락이면 기한을 만들지 않아/);
  assert.match(d.notice, /옆 '기한' 카드와 같음/);
  assert.deepEqual([d.sections.length, d.events.length, d.codeOnly.length, d.nowNos.length, d.nowLabel], [0, 0, 0, 0, '']);
  assert.equal(flowCardModel(ctx({ bidRes: '선정' }), 1).apply, 'ok');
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

test('날짜 글: 같은 해 M/D · 다른 해는 연도 붙임 · D-n (끝난 관문은 D-n 안 보임) · 빨강은 지난 관문만', () => {
  const m = flowCardModel(ctx({}, [rec('g_start', '', '2026-04-10')]), 2);
  assert.deepEqual(lineOf(m, 'B-01').date, { due: '2026-04-15', text: '4/15', dd: '', tone: 'dim' });
  assert.deepEqual(lineOf(m, 'B-03').date, { due: '2026-04-15', text: '4/15', dd: 'D+229', tone: 'late' });
  assert.deepEqual(lineOf(m, 'B-29').date, { due: '2027-01-31', text: '2027년 1/31', dd: 'D-62', tone: 'plain' });
  assert.deepEqual(lineOf(m, 'B-20').date, { due: '2026-12-31', text: '12/31', dd: 'D-31', tone: 'plain' });
  assert.deepEqual(lineOf(m, 'B-03').extras, [{ label: '보험 기간 끝', date: { due: '2027-03-31', text: '2027년 3/31', dd: 'D-121', tone: 'plain' }, codeNote: '' }]);
  // 기한 전에 끝낸 관문 · 재평가 — 앞날이어도 D-n 없이 회색
  assert.deepEqual(lineOf(flowCardModel(ctx({}, [rec('g_start', '', '2026-04-10')], '2026-04-12'), 1), 'B-01').date, { due: '2026-04-15', text: '4/15', dd: '', tone: 'dim' });
  const early = lineOf(flowCardModel(ctx({}, [rec('g_eval', '보완', '2027-04-01'), rec('g_reeval', '실패', '2027-07-10')], '2027-07-12'), 3), 'C-01').extras[0];
  assert.deepEqual(early.date, { due: '2027-07-15', text: '7/15', dd: '', tone: 'dim' });
  // '해당 없음' 줄도 앞날이면 D-n (C-01 = 종료 +6개월, 최종평가 보완이 아닌 사업)
  assert.deepEqual(lineOf(m, 'C-01').date, { due: '2027-07-01', text: '2027년 7/1', dd: 'D-213', tone: 'plain' });
  assert.equal(lineOf(m, 'C-01').state?.text, '해당 없음');
  // 계획 줄은 날짜도 미입력 글도 없음 (틀 기한 글만)
  assert.deepEqual([lineOf(m, 'B-06').date, lineOf(m, 'B-06').missing], [null, '']);
  assert.match(lineOf(m, 'B-06').dueText, /B-11 전에 끝/);
});

test('지난 날짜인데 빨강이 아닌 곳 (R2 지적 2): 끝난 줄 · 관문 아닌 줄 · 해당 없음 줄 · 끝난 아래 칸', () => {
  // 모든 관문을 끝낸 사업, 오늘 2027-08-01
  const all = [rec('g_start', '', '2026-04-10'), rec('g_bond', '', '2026-04-10'), rec('g_mid', '계속', '2026-07-01'), rec('g_ready', '', '2026-11-28'),
    rec('g_done', '', '2027-01-10'), rec('g_audit', '적정', '2027-02-01'), rec('g_eval', '성공', '2027-02-20'), rec('g_handover', '', '2027-02-25'), rec('g_settle', '', '2027-01-20')];
  const m = flowCardModel(ctx({ annDue: '2026-02-20' }, all, '2027-08-01'), 4);
  const late = m.sections.flatMap((s) => s.lines).flatMap((l) => [l.date, ...l.extras.map((x) => x.date)]).filter((d) => d?.tone === 'late');
  assert.deepEqual(late, [], '빨강 없음');
  assert.deepEqual(lineOf(m, 'B-03').extras[0].date, { due: '2027-03-31', text: '3/31', dd: '', tone: 'dim' }, '끝난 줄의 보험 기간 끝');
  assert.deepEqual(lineOf(m, 'B-20').date, { due: '2026-12-31', text: '2026년 12/31', dd: '', tone: 'dim' }, '관문 아닌 줄');
  assert.deepEqual(lineOf(m, 'C-01').date, { due: '2027-07-01', text: '7/1', dd: '', tone: 'dim' }, '해당 없음 줄');
  assert.deepEqual(lineOf(m, 'A-12').date, { due: '2026-02-20', text: '2026년 2/20', dd: '', tone: 'dim' });
  assert.deepEqual(m.codeOnly[0].date, { due: '2026-12-01', text: '2026년 12/1', dd: '', tone: 'dim' }, '기한 목록에서 끝난 아래 칸');
  // 아래 칸이 안 끝났고 지났으면 빨강
  assert.deepEqual(flowCardModel(ctx({}, [], '2026-12-05'), 3).codeOnly[0].date, { due: '2026-12-01', text: '12/1', dd: 'D+4', tone: 'late' });
  // 최종재평가 extra 가 지남 → 그 extra 만 빨강 (C-01 집중AS 는 완료)
  const re = flowCardModel(ctx({}, [rec('g_eval', '보완', '2027-04-01'), rec('g_as', '', '2027-06-01')], '2027-08-01'), 4);
  assert.deepEqual([lineOf(re, 'C-01').date?.tone, lineOf(re, 'C-01').extras[0].date?.tone, lineOf(re, 'C-01').extras[0].date?.dd], ['dim', 'late', 'D+17']);
});

test("미입력 글: 넣을 칸이 없는 사건은 '넣을 칸 없음' 을 붙임 (B-25) · 칸이 있는 사건은 미입력만 (A-18 — 선정 통보일 칸, 9장)", () => {
  const m = flowCardModel(ctx(), 2);
  assert.deepEqual([lineOf(m, 'A-18').date, lineOf(m, 'A-18').missing], [null, '선정 통보일 미입력']);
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
  assert.deepEqual(lineOf(m, 'B-09').basis.map((p) => [p.text, p.tag]), [['공고', 'plain'], ['조사1 · 다른 유형은', undefined], ['확인 필요', 'warn']]);
});

test('틀 칸 그대로 옮김 (R2 지적 3): 단계 · 태스크 · 상대 · 서류 · ◆ · 틀 칸이 — 이면 비움', () => {
  const m = flowCardModel(ctx(), 2);
  const b1 = lineOf(m, 'B-01');
  assert.deepEqual([b1.stage, b1.task, b1.party, b1.docs], ['1 프로젝트관리 ◆ 착수', '착수계 제출', '도입기업, 운영기관', '착수계']);
  assert.deepEqual([lineOf(m, 'B-11').milestone, lineOf(m, 'B-12').milestone], [true, false]);
  // B-20 은 기한 · 담당 · 상대 · 서류 칸이 '—' → 그리지 않음 (R2 사소 10)
  const b20 = lineOf(m, 'B-20');
  assert.deepEqual([b20.dueText, b20.owner, b20.party, b20.docs, b20.stage], ['', [], '', '', '구축 완료 ◆']);
});

test("관문 전에 끝나 있어야 하는 것 (5장) — 관문 줄 아래 한 줄", () => {
  const m = flowCardModel(ctx(), 2);
  const withP = m.sections.flatMap((s) => s.lines).filter((l) => l.prereq).map((l) => l.no);
  assert.deepEqual(withP, ['B-01', 'B-11', 'B-20', 'B-21', 'B-24', 'B-28', 'B-29']);
  assert.match(lineOf(m, 'B-11').prereq!.gate, /^중간점검/);
  assert.match(lineOf(m, 'B-11').prereq!.text, /필수 교육 수료증/);
  assert.equal(lineOf(m, 'A-01').prereq, undefined);
});

test("기준 사건 띠: 10개 · '넣을 칸 없음' 1개(E-점검끝) · 기록 전 사건은 '아직 그 기록 없음'", () => {
  const m = flowCardModel(ctx(), 2);
  assert.equal(m.events.length, 10);
  const t = Object.fromEntries(m.events.map((e) => [e.code, e.text]));
  assert.deepEqual(m.events.filter((e) => e.text === '넣을 칸 없음').map((e) => e.code), ['E-점검끝']);
  assert.deepEqual(m.events.filter((e) => e.text === '아직 그 기록 없음').map((e) => e.code), ['E-완료보고', 'E-점검통보', 'E-성공', 'E-중간보완']);
  assert.deepEqual([t['E-마감'], t['E-협약'], t['E-종료']], ['미입력', '4/1', '12/31']);
  assert.equal(m.events[0].name, '공고 게시일');
  assert.deepEqual([m.events[3].code, m.events[3].date, m.events[0].date], ['E-협약', '2026-04-01', ''], '카드가 굵게 그릴지 정하는 값');
  // 기록이 생기면 날짜
  const r = flowCardModel(ctx({ annDue: '2026-02-20' }, [rec('g_done', '', '2027-01-10'), rec('g_mid', '보완', '2026-07-05'), rec('g_audit', '적정', '2027-02-19'), rec('g_eval', '성공', '2027-03-21')]), 3);
  const u = Object.fromEntries(r.events.map((e) => [e.code, e.text]));
  assert.deepEqual([u['E-마감'], u['E-완료보고'], u['E-중간보완'], u['E-점검통보'], u['E-성공']], ['2/20', '2027년 1/10', '7/5', '2027년 2/19', '2027년 3/21']);
});

test("기준 사건 (R2 사소 6): 그 판정이 다른 값으로 기록됐으면 '해당 없음 (판정: …)'", () => {
  const ev = (gov: PmGovRecord[]) => Object.fromEntries(flowCardModel(ctx({}, gov, '2027-08-01'), 4).events.map((e) => [e.code, e.text]));
  const a = ev([rec('g_mid', '계속', '2026-07-01'), rec('g_eval', '실패', '2027-04-01')]);
  assert.deepEqual([a['E-중간보완'], a['E-성공']], ['해당 없음 (판정: 계속)', '해당 없음 (판정: 실패)']);
  const b = ev([rec('g_eval', '보완', '2027-04-01')]);
  assert.equal(b['E-성공'], '아직 그 기록 없음', '보완 뒤 재평가 전 — 아직 생길 수 있음');
  const c = ev([rec('g_eval', '보완', '2027-04-01'), rec('g_reeval', '실패', '2027-07-20')]);
  assert.equal(c['E-성공'], '해당 없음 (판정: 최종재평가 실패)');
  const d = ev([rec('g_mid', '', '2026-07-01')]);
  assert.equal(d['E-중간보완'], '아직 그 기록 없음', '판정 없이 완료 체크만');
});

test('지금 기한 목록에만 있는 것 (틀에 없음) + 내부 마감 7일 규칙', () => {
  const m = flowCardModel(ctx(), 3);
  assert.deepEqual(m.codeOnly.map((x) => [x.id, x.date?.text, x.date?.dd, x.date?.tone]), [['g_ready', '12/1', 'D-1', 'plain']]);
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
  assert.equal(x.codeNote, '내부 마감 7/8 (기한 7일 전)', '다른 관문 줄처럼 내부 마감 (R2 사소 9)');
});
