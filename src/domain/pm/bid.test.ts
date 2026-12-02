import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { liveOf, type Live } from './rules';
import { pmProjectSchema, pmTaskSchema, type PmProject, type PmTask } from './schema';
import {
  BID_GATE, BID_GROUPS, agrWarn, bidState, dlStat, fnLinks, GOV_WBS, govLinkTasks, isBidTask, isDrop, isPre, msAlerts, preSteps, siteCtxOf, siteStage, siteStats, sumDeadlines,
  type SiteCtx,
} from './site';
import { alignPre, prePast } from './master';
import { DOC_FILTER_DEFAULT, docFilter, docPct, docSummary, docTasks, type DocSt } from './doc';
import { inspInfo } from './insp';
import { myWork } from './my';
import { loadWeeks } from './team';
import { FLOW_MES_2026, flowEvents, flowRows } from './flow';
import { BID_MS, BID_PLACE, BID_ST, bidAlign, bidMd, bidMilestones, bidNext, bidSites, bidTplTasks } from './bid';

/**
 * 수주 단계 관리 (설계 9장) — 기준 사업 K(통과 조건 R1-0) 를 쓰는 **테스트용 작은 데이터** (§0.1-1).
 * K: 공고 게시 2026-02-02 · 마감 02-20 · 선정평가 03-05 · 선정 통보 03-10 · 협약 04-01 ~ 12-31.
 */
const K: Partial<PmProject> = { id: 'P9', company: '테스트', biz: '정부일반형', annDate: '2026-02-02', annDue: '2026-02-20', evalDate: '2026-03-05', selDate: '2026-03-10', start: '2026-04-01', end: '2026-12-31' };
const proj = (o: Partial<PmProject> = {}) => pmProjectSchema.parse({ ...K, ...o });
const made = (o: Partial<PmProject> = {}) => bidTplTasks(proj(o), []).tasks;
const A = FLOW_MES_2026.filter((r) => r.sec === 'A');
const row = (no: string) => FLOW_MES_2026.find((r) => r.no === no)!;
const fin = (t: PmTask): PmTask => ({ ...t, status: '완료', actualPct: 100 });
/** codes 업무를 완료로 */
const doneBy = (ts: readonly PmTask[], codes: readonly string[]) => ts.map((t) => (codes.includes(t.code) ? fin(t) : t));
function ctx(o: Partial<PmProject> = {}, tasks: readonly PmTask[] = [], today = '2026-02-10'): SiteCtx {
  const liveMap = new Map<string, Live>(tasks.map((t) => [t.id, liveOf(t)]));
  return siteCtxOf(proj(o), { tasks, liveMap, plans: {}, gov: [], planChecks: [], govLinks: [], agreements: [], baselines: [], issues: [] }, today);
}
const T = (o: Partial<PmTask> & { code: string }, pid = 'P9'): PmTask => pmTaskSchema.parse({ id: `${pid}|${o.code}`, projectId: pid, name: `업무 ${o.code}`, stage: '구축', ...o });
const by = (ts: readonly PmTask[], code: string) => ts.find((t) => t.code === code)!;

// ── 1) 공고 과정 틀 ──────────────────────────────────

test('1-1 · 1-5 마일스톤 5개 · 순서 · 날짜 칸 · 기준 사건 코드 (flowEvents 와 같은 날)', () => {
  assert.deepEqual(BID_MS.map((m) => m.name), ['공고 게시', '신청 마감', '선정평가', '선정 통보', '협약']);
  assert.deepEqual(BID_MS.map((m) => m.event), ['E-공고', 'E-마감', null, 'E-선정', 'E-협약']);
  const c = ctx();
  const ms = bidMilestones(c).ms;
  assert.deepEqual(ms.map((m) => m.date), ['2026-02-02', '2026-02-20', '2026-03-05', '2026-03-10', '2026-04-01']);
  const E = flowEvents(c);
  for (const m of ms) if (m.event) assert.equal(E[m.event].date, m.date, `${m.name} = ${m.event}`);
  assert.deepEqual(ms.map((m) => m.group), [...BID_GROUPS]);
});

test('1-2 · 1-3 A 줄 18개가 한 묶음에 하나씩 · 자리 = 틀 기한 칸', () => {
  assert.deepEqual(Object.keys(BID_PLACE), A.map((r) => r.no), 'A-01 ~ A-18 각 1번, 틀 순서');
  assert.deepEqual(A.map((r) => BID_PLACE[r.no].ms), [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4, 4, 4, 4]);
  const n = [0, 1, 2, 3, 4].map((i) => A.filter((r) => BID_PLACE[r.no].ms === i).length);
  assert.deepEqual(n, [3, 9, 1, 1, 4]);
  assert.equal(n.reduce((a, b) => a + b, 0), 18);
});

test('묶음 이름: 모두 협약 이전 · ② 에만 신청 · ③ 에만 선정평가 (bidState · 업무 수정 창 조건)', () => {
  assert.equal(BID_GROUPS.length, 5);
  assert.ok(BID_GROUPS.every((g) => /협약 이전/.test(g)));
  assert.deepEqual(BID_GROUPS.map((g) => /신청|사업계획서/.test(g)), [false, true, false, false, false]);
  assert.deepEqual(BID_GROUPS.map((g) => /선정평가/.test(g)), [false, false, true, false, false]);
});

test('신청 · 평가 관문 번호: 신청 = 틀 0.7 단계 줄 · 평가 = A-13 하나 (A-14 는 0.8 단계지만 ④ 묶음 · 끝 = 선정 통보 — R1 꼭-2)', () => {
  assert.deepEqual(A.filter((r) => /신청/.test(r.stage)).map((r) => r.no), [...BID_GATE.apply]);
  assert.deepEqual(A.filter((r) => /선정평가/.test(r.stage)).map((r) => r.no), ['A-13', 'A-14']);
  assert.deepEqual([...BID_GATE.eval], ['A-13']);
  assert.ok(BID_GATE.eval.every((no) => BID_PLACE[no].ms === 2), '평가 관문은 ③ 묶음 업무만');
  assert.ok(BID_GATE.apply.every((no) => BID_PLACE[no].ms === 1), '신청 관문은 ② 묶음 업무만');
});

test('1-4 A 줄 글자를 다시 적지 않음 — bid.ts 에 틀 글자 없음 · 업무 = FLOW_MES_2026 값', () => {
  const src = fs.readFileSync(new URL('./bid.ts', import.meta.url), 'utf8');
  for (const w of ['잠재고객 리스트업', '온라인 신청 · 접수', '다자 협약 체결', '착수 인수인계']) assert.ok(!src.includes(w), w);
  const ts = made();
  for (const r of A) {
    const t = by(ts, r.no);
    assert.deepEqual([t.name, t.output, t.dept], [r.task, r.docs, r.owner], r.no);
  }
});

test('1-6 틀은 MES 계열 · 2026-03-03 뒤 협약만 — 아니면 빈 결과 + 까닭', () => {
  for (const o of [{ biz: '제조AI특화' }, { biz: 'AX공통솔루션' }, { biz: '자율형공장 (2025년)' }, { biz: '' }, { start: '2026-01-10' }]) {
    const r = bidTplTasks(proj(o), []);
    assert.deepEqual(r.tasks, [], JSON.stringify(o));
    assert.ok(r.why, JSON.stringify(o));
  }
  assert.equal(bidMilestones(ctx({ biz: '제조AI특화' })).apply, 'other-biz');
  assert.deepEqual(bidMilestones(ctx({ biz: '제조AI특화' })).ms, []);
});

// ── 2) 사업에 복사 ───────────────────────────────────

test('2-1 순수 함수: 두 번 같음 · 입력 안 바뀜 · 안에서 오늘을 읽지 않음', () => {
  const p = proj();
  const old = [T({ code: 'x1' })];
  const j = JSON.stringify([p, old]);
  assert.deepEqual(bidTplTasks(p, old), bidTplTasks(p, old));
  assert.equal(JSON.stringify([p, old]), j);
  const src = fs.readFileSync(new URL('./bid.ts', import.meta.url), 'utf8');
  assert.ok(!/todayStr|Date\.now|new Date/.test(src));
});

test('2-2 · 2-3 · 2-4 · 2-10 · 2-11 · 2-13 · 2-14 복사한 업무 18건의 칸', () => {
  const r = bidTplTasks(proj({ pmName: '박PM' }), [], 40);
  assert.equal(r.why, '');
  const ts = r.tasks;
  assert.equal(ts.length, 18);
  assert.deepEqual(ts.map((t) => t.code), A.map((x) => x.no), '틀 순서');
  assert.equal(new Set(ts.map((t) => t.id)).size, 18);
  assert.ok(ts.every((t) => t.id === `P9|${t.code}` && !t.code.includes('|') && t.projectId === 'P9'));
  for (const t of ts) assert.deepEqual(pmTaskSchema.parse(t), t);
  assert.ok(ts.every(isPre) && ts.every(isBidTask));
  // 업무 수정 창: 단계 ← 묶음 || 단계, 묶음 ← 같은 값 (TaskFormModal) → 그래도 협약 이전 · 수주 묶음
  const saved = ts.map((t) => ({ ...t, stage: t.group || t.stage, group: t.group || t.stage }));
  assert.ok(saved.every(isPre) && saved.every(isBidTask));
  assert.deepEqual(ts.map((t) => t.group), A.map((x) => BID_GROUPS[BID_PLACE[x.no].ms]));
  assert.ok(ts.every((t) => t.stage === t.group));
  assert.ok(ts.every((t) => t.assigneeIds.length === 0 && t.subAssigneeIds.length === 0));
  assert.ok(ts.every((t) => t.md === null && t.status === '계획' && t.planPct === 0 && t.actualPct === 0 && !t.milestone && t.pmName === '박PM'));
  assert.deepEqual(ts.map((t) => t.order), Array.from({ length: 18 }, (_, i) => 40 + i));
  assert.equal(by(ts, 'A-05').dept, row('A-05').owner);
  assert.match(by(ts, 'A-05').dept, /\(가정\)/);
});

test('2-5 ~ 2-8 날짜: 시작 = 앞 마일스톤 · 끝 = 기한 칸 · 수시 · 계획 줄은 비움', () => {
  const ts = made();
  const got = Object.fromEntries(ts.map((t) => [t.code, [t.start, t.end]]));
  const e = ['', ''];
  assert.deepEqual(got, {
    'A-01': e, 'A-02': e, 'A-03': e,
    'A-04': ['2026-02-02', '2026-02-20'], 'A-05': ['2026-02-02', '2026-02-20'], 'A-06': ['2026-02-02', '2026-02-20'],
    'A-07': e, 'A-08': e, 'A-09': e, 'A-10': e,
    'A-11': ['2026-02-02', '2026-02-20'], 'A-12': ['2026-02-20', '2026-02-20'],
    'A-13': ['2026-02-20', '2026-03-05'], 'A-14': ['2026-03-05', '2026-03-10'],
    'A-15': ['2026-03-10', '2026-04-01'], 'A-16': ['2026-03-10', '2026-04-01'], 'A-17': ['2026-03-10', '2026-04-01'],
    'A-18': ['2026-03-10', '2026-04-09'],
  });
  assert.ok(ts.every((t) => !t.start || !t.end || t.start <= t.end));
  assert.equal(by(made({ annDue: '2026-05-10' }), 'A-12').end, '2026-05-10');
  // A-18 = 선정 통보 + 30일 (주말 · 공휴일 안 밈, 협약일 · 선정 기록일로 대신 안 함)
  for (const [sel, want] of [['2026-03-06', '2026-04-05'], ['2026-01-31', '2026-03-02'], ['2028-01-31', '2028-03-01'], ['2026-12-15', '2027-01-14']]) {
    assert.equal(by(made({ selDate: sel }), 'A-18').end, want, sel);
  }
  assert.equal(by(made({ selDate: '', bidRes: '선정', bidAt: { date: '2026-03-10', by: 'pm' } }), 'A-18').end, '');
});

test('2-9 · S-03 ~ S-05 날짜 미입력 — 빈 날짜에 addDays 를 부르지 않음', () => {
  const none = { annDate: '', annDue: '', evalDate: '', selDate: '', start: '', end: '' };
  const only = (o: Partial<PmProject>) => made({ ...none, ...o });
  const a = only({ annDate: '2026-02-02' });
  assert.deepEqual([by(a, 'A-12').end, by(a, 'A-18').end], ['', '']);
  assert.ok(a.every((t) => [t.start, t.end].every((d) => d === '' || d === '2026-02-02')), '게시일 말고 정해지는 날짜 없음');
  const b = only({ annDue: '2026-02-20' });
  assert.deepEqual([by(b, 'A-12').end, by(b, 'A-18').end], ['2026-02-20', '']);
  const z = only({});
  assert.equal(z.length, 18);
  assert.ok(z.every((t) => t.start === '' && t.end === ''));
});

test('S-07 · S-08 · S-09 · S-11 날짜 순서가 틀린 사업 — 죽지 않음 · 고치지 않음 · 시작 > 끝 업무 없음', () => {
  for (const o of [{ annDate: '2026-02-25' }, { evalDate: '2026-03-12', selDate: '2026-02-15' }, { start: '2026-03-08' }, { annDue: '2026-02-30' }]) {
    const p = proj(o);
    const j = JSON.stringify(p);
    const ts = bidTplTasks(p, []).tasks;
    assert.equal(ts.length, 18, JSON.stringify(o));
    assert.ok(ts.every((t) => !t.start || !t.end || t.start <= t.end), JSON.stringify(o));
    assert.equal(JSON.stringify(p), j);
  }
  assert.equal(by(made({ annDate: '2026-02-25' }), 'A-04').start, '', '시작이 끝보다 늦으면 시작을 비움');
});

test('2-12 (가) ~ (바) 이미 협약 이전 업무가 있으면 만들지 않음 · 덮어쓰기 0 · 같은 id 0', () => {
  const p = proj();
  const ts = made();
  const ga = bidTplTasks(p, ts);
  assert.deepEqual(ga.tasks, []);
  assert.match(ga.why, /이미 협약 이전 업무 18건/);
  const na = ts.map((t) => (t.code === 'A-12' ? { ...t, end: '2026-02-18', assigneeIds: ['u1'], md: 3, actualPct: 50 } : t));
  const jn = JSON.stringify(na);
  assert.deepEqual(bidTplTasks(p, na).tasks, [], '(나)');
  assert.equal(JSON.stringify(na), jn, '(나) 입력 그대로');
  assert.deepEqual(bidTplTasks(p, ts.filter((t) => t.code !== 'A-05')).tasks, [], '(다) 지운 뒤에도 다시 만들지 않음');
  assert.deepEqual(bidTplTasks(p, ts.map((t) => (t.code === 'A-12' ? { ...t, name: '전자 접수' } : t))).tasks, [], '(라)');
  const old = T({ code: '0.7.2', name: '[사업계획서 작성·신청] 온라인 신청·접수', stage: '협약 이전' });
  const ma = bidTplTasks(p, [old]);
  assert.deepEqual(ma.tasks, [], '(마)');
  assert.match(ma.why, /이미 협약 이전 업무 1건/);
  const ba = bidTplTasks(p, [T({ code: 'A-05', stage: '구축' })]);
  assert.deepEqual(ba.tasks, [], '(바)');
  assert.match(ba.why, /A-05/);
  // 다른 사업 업무는 막지 않음
  assert.equal(bidTplTasks(p, [T({ code: 'A-01', stage: '협약 이전' }, 'P8')]).tasks.length, 18);
});

test('S-22 날짜 다시 맞춤 (bidAlign): 사람이 고치지 않은 안 끝난 틀 업무만 · 무엇을 옮겼는지 돌려줌', () => {
  const prev = proj();
  const next = proj({ annDue: '2026-02-27' });
  let ts = made();
  ts = ts.map((t) => (t.code === 'A-05' ? { ...t, end: '2026-02-18' } : t)); // 사람이 고침
  ts = doneBy(ts, ['A-06']); // 끝남
  const r = bidAlign(prev, next, [...ts, T({ code: 'x', stage: '협약 이전', start: '2026-02-01', end: '2026-02-20' })], (t) => t.status === '완료');
  assert.deepEqual(r, [
    { id: 'P9|A-04', start: '2026-02-02', end: '2026-02-27' },
    { id: 'P9|A-11', start: '2026-02-02', end: '2026-02-27' },
    { id: 'P9|A-12', start: '2026-02-27', end: '2026-02-27' },
    { id: 'P9|A-13', start: '2026-02-27', end: '2026-03-05' },
  ]);
  assert.deepEqual(bidAlign(prev, prev, ts, () => false), [], '같은 날짜면 0');
});

test('R1-G bidAlign 여러 번: 새 날짜로 처음 만든 것과 같음 · 되돌리기 · 지웠다 다시 넣기 · 순서 틀린 날짜 · 다른 사업 · 협약 이후 0', () => {
  const p0 = proj();
  const p1 = proj({ annDue: '2026-02-27' });
  const pe = proj({ annDue: '' });
  const pw = proj({ annDate: '2026-02-25' });
  let ts = made();
  const apply = (items: Array<{ id: string; start: string; end: string }>) => { ts = ts.map((t) => { const x = items.find((i) => i.id === t.id); return x ? { ...t, start: x.start, end: x.end } : t; }); };
  const dates = (xs: readonly PmTask[]) => xs.map((t) => [t.code, t.start, t.end]);
  apply(bidAlign(p0, p1, ts, () => false));
  assert.deepEqual(dates(ts), dates(made({ annDue: '2026-02-27' })));
  apply(bidAlign(p1, p0, ts, () => false));
  assert.deepEqual(dates(ts), dates(made()), '되돌리기');
  apply(bidAlign(p0, pe, ts, () => false));
  assert.deepEqual([by(ts, 'A-12').start, by(ts, 'A-12').end], ['', ''], '마감일 지움');
  apply(bidAlign(pe, p0, ts, () => false));
  assert.deepEqual(dates(ts), dates(made()), '다시 넣음');
  apply(bidAlign(p0, pw, ts, () => false));
  assert.equal(ts.filter((t) => t.start && t.end && t.start > t.end).length, 0, '게시 > 마감');
  apply(bidAlign(pw, p0, ts, () => false));
  assert.deepEqual(dates(ts), dates(made()), '바로잡음');
  const other = [T({ code: 'A-12', stage: BID_GROUPS[1], group: BID_GROUPS[1], start: '2026-02-20', end: '2026-02-20' }, 'P8'), T({ code: 'A-04', stage: '구축', start: '2026-02-02', end: '2026-02-20' })];
  assert.deepEqual(bidAlign(p0, p1, other, () => false), []);
});

// ── 7) 기존 함수와의 관계 ────────────────────────────

test('7-4 alignPre: 틀 업무는 건너뜀 · 예전 모양 업무는 지금처럼', () => {
  const p = proj();
  const ts = made();
  assert.deepEqual(alignPre(p, ts, () => false), []);
  const old = [T({ code: '0.1', name: '[제안] 사업계획서 작성', stage: '협약 이전', start: '2026-01-01', end: '2026-01-10' }), T({ code: '0.2', name: '[제안] 온라인 신청·접수', stage: '협약 이전', start: '2026-01-11', end: '2026-01-12' })];
  assert.deepEqual(alignPre(p, [...ts, ...old], () => false), alignPre(p, old, () => false));
  assert.ok(alignPre(p, old, () => false).length > 0);
});

test('7-5 prePast: 날짜 없는 틀 업무 0건 · 지난 미완료 틀 업무는 들어감', () => {
  const p = proj();
  assert.deepEqual(prePast(p, made(), () => false, '2026-03-01').map((t) => t.code), ['A-04', 'A-05', 'A-06', 'A-11', 'A-12']);
  assert.deepEqual(prePast(p, made({ annDate: '', annDue: '', evalDate: '', selDate: '' }), () => false, '2026-03-01'), []);
});

test('7-1 preSteps: 틀 업무는 마일스톤 묶음 5개 · 합 18 · 묶음끼리 섞이지 않음', () => {
  const P = preSteps(ctx({}, made()));
  assert.deepEqual(P.map((g) => [g.nm, g.ts.length]), BID_GROUPS.map((g, i) => [g, [3, 9, 1, 1, 4][i]]));
  for (const g of P) assert.ok(g.ts.every((t) => BID_GROUPS[BID_PLACE[t.code].ms] === g.nm));
  // 예전 모양은 지금처럼 (번호 앞 두 마디 · [괄호] 이름)
  const old = preSteps(ctx({}, [T({ code: '0.7.1', name: '[사업계획서 작성·신청] 작성', stage: '협약 이전' }), T({ code: '0.7.2', name: '[사업계획서 작성·신청] 접수', stage: '협약 이전' })]));
  assert.deepEqual(old.map((g) => [g.id, g.nm, g.ts.length]), [['0.7', '사업계획서 작성·신청', 2]]);
});

test('7-2 bidState 신청 판정 (①~④)', () => {
  const ts = made();
  const s1 = bidState(ctx({}, doneBy(ts, ['A-11', 'A-12']), '2026-02-25'));
  assert.notEqual(s1.sub, '신청 기한 지남');
  assert.equal(!!s1.bad, false);
  const s2 = bidState(ctx({}, ts, '2026-02-25'));
  assert.deepEqual([s2.sub, s2.bad], ['신청 기한 지남', true]);
  assert.equal(bidState(ctx({}, doneBy(ts, ['A-16']), '2026-02-25')).sub, '신청 기한 지남');
  const c4 = ctx({}, doneBy(ts.filter((t) => t.code !== 'A-12'), ['A-16']), '2026-02-25');
  assert.equal(bidState(c4).sub, '신청 기한 지남', '④ A-16 만 완료는 신청 아님');
  assert.equal(sumDeadlines(c4).find((d) => d.src === '수주' && d.due === '2026-02-20')!.done, false);
});

test('7-3 선정평가 판정: A-11 ~ A-14 완료 · 오늘 03-06 → 수주 기한 둘 다 완료 · 지난 기한 0 · A-13 을 가리킴', () => {
  const c = ctx({}, doneBy(made(), ['A-11', 'A-12', 'A-13', 'A-14']), '2026-03-06');
  const bid = sumDeadlines(c).filter((d) => d.src === '수주');
  assert.deepEqual(bid.map((d) => [d.due, d.done, d.taskId]), [['2026-02-20', true, 'P9|A-12'], ['2026-03-05', true, 'P9|A-13']]);
  assert.equal(dlStat(c).past.length, 0);
});

test('S-40 · R1 사소-1 순서대로 끝내지 않음: 평가까지 끝냈는데 사전 영업이 남음 → 선정 결과 대기 (지난 묶음 이름을 말하지 않음)', () => {
  const s = bidState(ctx({}, doneBy(made(), ['A-11', 'A-12', 'A-13', 'A-14']), '2026-03-06'));
  assert.deepEqual([s.sub, s.next?.due], ['선정 결과 대기', '2026-04-01']);
  // 신청만 끝냄 · 평가일 전 → 평가 준비 (지금 규칙 그대로)
  assert.match(bidState(ctx({}, doneBy(made(), ['A-11', 'A-12']), '2026-03-01')).sub, /^선정평가 준비/);
});

test('R1 꼭-1 (S-15 · 3-6) 선정을 기록한 사업 = 신청 · 평가 끝 — 다음 기한 · 마일스톤 · 수주 기한 줄이 같은 판정', () => {
  const sel = { bidRes: '선정' as const, bidAt: { date: '2026-03-10', by: 'pm' } };
  // 틀 업무를 완료로 누르지 않음 (담당 없이 생기는 틀이라 흔한 경우)
  const c = ctx(sel, made(), '2026-03-11');
  const r = bidMilestones(c);
  assert.deepEqual([r.next?.name, r.next?.date], ['협약', '2026-04-01']);
  assert.deepEqual(r.ms.map((m) => m.state), ['끝남', '끝남', '끝남', '끝남', '남음']);
  assert.deepEqual(sumDeadlines(c).filter((d) => d.src === '수주').map((d) => [d.due, d.done]), [['2026-02-20', true], ['2026-03-05', true]]);
  assert.equal(dlStat(c).past.length, 0);
  assert.equal(bidState(c).next?.due, '2026-04-01', '사업별 화면 머리 다음 = 협약 (같은 날)');
  // 업무 0건 · 관문 업무 완료한 선정 사업도 다음 = 협약
  assert.equal(bidNext(ctx({ bidRes: '선정' }, [], '2026-03-11'))?.name, '협약');
  const apply = A.filter((r0) => BID_PLACE[r0.no].ms <= 1).map((r0) => r0.no);
  assert.equal(bidNext(ctx({ bidRes: '선정' }, doneBy(made(), [...apply, 'A-13', 'A-14']), '2026-03-11'))?.name, '협약');
  // 예전 모양 협약 이전 업무만 있는 선정 사업도 수주 기한 완료 (기준선에서 바뀌는 동작 — 9.3-2)
  const old = [T({ code: '0.7.2', name: '[사업계획서 작성·신청] 온라인 신청·접수', stage: '협약 이전', start: '2026-02-10', end: '2026-02-20' })];
  assert.deepEqual(sumDeadlines(ctx(sel, old, '2026-03-11')).filter((d) => d.src === '수주').map((d) => d.done), [true, true]);
  // 선정 결과를 지우면 다시 업무로 판정
  assert.deepEqual(sumDeadlines(ctx({}, made(), '2026-03-11')).filter((d) => d.src === '수주').map((d) => d.done), [false, false]);
});

test('R1 꼭-2 A-13 완료 · A-14 는 기한(03-10) 전 · 오늘 03-06 → 선정평가는 끝남 · 지난 기한 0 · 다음 = 선정 통보', () => {
  const apply = A.filter((r0) => BID_PLACE[r0.no].ms <= 1).map((r0) => r0.no);
  const ts = doneBy(made(), [...apply, 'A-13']);
  const c = ctx({}, ts, '2026-03-06');
  assert.deepEqual([by(ts, 'A-14').group, by(ts, 'A-14').end], [BID_GROUPS[3], '2026-03-10'], 'A-14 는 ④ 묶음 그대로');
  const r = bidMilestones(c);
  const dl = sumDeadlines(c).filter((d) => d.src === '수주');
  assert.deepEqual([r.ms[2].state, dl[1].done, dlStat(c).past.length, r.next?.name], ['끝남', true, 0, '선정 통보']);
  assert.equal(bidState(c).sub, '선정 결과 대기', '사업별 화면 머리도 같은 판정');
  // A-13 을 안 끝냈으면 지남 (지금 규칙)
  assert.deepEqual(bidMilestones(ctx({}, doneBy(made(), apply), '2026-03-06')).ms[2].state, '지남');
});

test('7-6 알림의 업무 찾기: 선정결과 → A-15 · 인수인계 → A-17 한 건씩', () => {
  const ts = made();
  assert.deepEqual(ts.filter((t) => /선정결과/.test(t.name)).map((t) => t.code), ['A-15']);
  assert.deepEqual(ts.filter((t) => /인수인계/.test(t.name)).map((t) => t.code), ['A-17']);
});

test('7-7 협약 이후 계산에 0건 섞임 (복사 18건 + 협약 이후 4건 = 협약 이후 4건만)', () => {
  const post = [
    T({ code: '1.1', name: '착수계 제출', start: '2026-04-01', end: '2026-04-10', assigneeIds: ['u1'], milestone: true }),
    T({ code: '2.1', name: '현행 업무 조사', output: '현행업무분석서', start: '2026-04-11', end: '2026-05-20', assigneeIds: ['u1'] }),
    T({ code: '5.1.1', name: '공정 관리 화면', start: '2026-05-01', end: '2027-02-01', assigneeIds: ['u2'], md: 5 }),
    T({ code: '7.1', name: '중간점검 산출물 작성', start: '2026-06-01', end: '2026-06-20', milestone: true, actualPct: 30 }),
  ];
  const today = '2026-06-10';
  const p = proj();
  const both = [...made(), ...post];
  const fns: Array<[string, string, string]> = [['A', '공정 관리', '공정']];
  const calc = (tasks: PmTask[]) => {
    const c = ctx({}, tasks, today);
    const liveMap = new Map<string, Live>(tasks.map((t) => [t.id, liveOf(t)]));
    const lw = loadWeeks({ tasks, liveMap, projects: [p], today });
    const st = siteStats(c);
    // 점검: 사업 묶음(c)과 업무 전체 수(ps.n — 협약 이전 포함 전체 업무 수, 원래 뜻)는 빼고 비교
    const { c: _c, ps, ...insp } = inspInfo(c, fns, () => '미작성')!;
    return JSON.stringify({
      insp, ps: { ...ps, n: 0 },
      late: st.late.map((t) => t.id), ms: st.ms.map((t) => t.id), act: st.act, plan: st.plan,
      link: GOV_WBS.map((r) => govLinkTasks(c, r).map((t) => t.id)), agr: agrWarn(c),
      msa: msAlerts([c], new Map()).map((a) => [a.lv, a.t.id, a.pend]),
      dl: sumDeadlines(c).filter((d) => d.src !== '수주'),
      fn: fnLinks(c, fns),
      load: [lw.ws, [...lw.m]], my: myWork('u1', { tasks, liveMap, projects: [p], today }, []),
    });
  };
  assert.equal(calc(both), calc(post));
});

// ── 3) 마일스톤 상태 · 다음 기한 ─────────────────────

test('3-1 · 3-8 마일스톤마다 날짜 · 상태 · 묶음 진행 (전체 합 18) · 상태 이름 한 곳', () => {
  assert.deepEqual(Object.values(BID_ST), ['끝남', '지남', '남음', '미입력', '탈락', '해당 없음']);
  const r = bidMilestones(ctx({}, doneBy(made(), ['A-01', 'A-04']), '2026-02-10'));
  assert.deepEqual(r.ms.map((m) => [m.state, m.done, m.n]), [['끝남', 1, 3], ['남음', 1, 9], ['남음', 0, 1], ['남음', 0, 1], ['남음', 0, 4]]);
  assert.equal(r.ms.reduce((a, m) => a + m.n, 0), 18);
  assert.equal(r.next?.date, '2026-02-20');
});

test('3-2 · 3-3 미입력 · 경계 (기한 = 오늘이면 아직 안 지남)', () => {
  const m = bidMilestones(ctx({ selDate: '' }, made(), '2026-02-10')).ms[3];
  assert.deepEqual([m.state, m.date], ['미입력', '']);
  assert.equal(bidMilestones(ctx({}, made(), '2026-02-20')).ms[1].state, '남음');
  assert.equal(bidMilestones(ctx({}, made(), '2026-02-21')).ms[1].state, '지남');
});

test('3-4 끝남 규칙 — 공고 게시 · 협약 = 날짜 지남, 신청 · 평가 = 관문 업무 완료, 선정 통보 = 선정 기록. 묶음이 비어도 "모두 완료"로 끝남이 되지 않음', () => {
  // 관문 업무(A-11 · A-12)를 지운 사업: ② 묶음엔 7건이 남아 다 끝내도 신청 끝이 아님
  const ts = doneBy(made().filter((t) => !['A-11', 'A-12'].includes(t.code)), ['A-04', 'A-05', 'A-06', 'A-07', 'A-08', 'A-09', 'A-10']);
  assert.equal(bidMilestones(ctx({}, ts, '2026-02-21')).ms[1].state, '지남');
  // ④ 묶음(A-14)을 지워 0건이어도 선정 기록 전이면 끝남 아님
  const r = bidMilestones(ctx({}, made().filter((t) => t.code !== 'A-14'), '2026-03-11'));
  assert.deepEqual([r.ms[3].n, r.ms[3].state], [0, '지남']);
  assert.equal(bidMilestones(ctx({ bidRes: '선정' }, made(), '2026-03-11')).ms[3].state, '끝남');
});

test('3-5 다음 기한', () => {
  const ts = made();
  assert.equal(bidMilestones(ctx({}, ts, '2026-02-10')).next?.date, '2026-02-20');
  const apply = A.filter((r) => BID_PLACE[r.no].ms <= 1).map((r) => r.no);
  assert.equal(bidMilestones(ctx({}, doneBy(ts, apply), '2026-02-21')).next?.date, '2026-03-05');
  assert.equal(bidMilestones(ctx({}, doneBy(ts, [...apply, 'A-13', 'A-14']), '2026-03-06')).next?.date, '2026-03-10');
  // 선정 통보 뒤 = 협약일 (A-18 기한은 signDue 로 따로)
  const s = bidMilestones(ctx({ bidRes: '선정' }, doneBy(ts, [...apply, 'A-13', 'A-14']), '2026-03-11'));
  assert.deepEqual([s.next?.name, s.next?.date, s.signDue, s.signLate], ['협약', '2026-04-01', '2026-04-09', false]);
  const none = bidMilestones(ctx({ annDate: '', annDue: '', evalDate: '', selDate: '', start: '', end: '' }, ts));
  assert.equal(none.next, null);
  assert.ok(none.ms.every((m) => m.state === '미입력'));
  // bidNext = bidMilestones 의 next (W2 사업별 화면 머리 '다음' 이 부를 이름, 9.2.6)
  for (const [o, today] of [[{}, '2026-02-10'], [{ bidRes: '탈락' as const }, '2026-03-20'], [{ biz: '제조AI특화' }, '2026-02-10']] as const) {
    const c = ctx(o, ts, today);
    assert.deepEqual(bidNext(c), bidMilestones(c).next, JSON.stringify(o));
  }
  assert.equal(bidNext(ctx({}, ts, '2026-02-10'))?.name, '신청 마감');
});

test('3-6 신청 마감 · 선정평가의 끝남 = sumDeadlines 수주 기한의 완료 (업무 있음 · 없음)', () => {
  const ts = made();
  const cases: Array<[PmTask[], string]> = [[[], '2026-02-21'], [[], '2026-03-06'], [ts, '2026-02-21'], [doneBy(ts, ['A-11', 'A-12']), '2026-02-21'], [doneBy(ts, ['A-11', 'A-12', 'A-13', 'A-14']), '2026-03-06'], [doneBy(ts, ['A-12']), '2026-02-10']];
  for (const [tasks, today] of cases) {
    const c = ctx({}, tasks, today);
    const ms = bidMilestones(c).ms;
    const dl = sumDeadlines(c).filter((d) => d.src === '수주');
    assert.deepEqual([ms[1].date, ms[1].state === '끝남', ms[2].date, ms[2].state === '끝남'], [dl[0].due, dl[0].done, dl[1].due, dl[1].done], `${tasks.length} ${today}`);
  }
});

test('3-7 · S-13 · S-14 탈락 → 다음 기한 없음 · 탈락 드러남 · 기한 0건 / 결과 지우면 되살아남', () => {
  const c = ctx({ bidRes: '탈락' }, made(), '2026-03-20');
  const r = bidMilestones(c);
  assert.equal(r.next, null);
  assert.deepEqual([r.ms[3].state, r.ms[4].state], ['탈락', '해당 없음']);
  assert.deepEqual(sumDeadlines(c), []);
  assert.equal(c.ts.length, 18, '업무는 그대로');
  const back = bidMilestones(ctx({ bidRes: '' }, made(), '2026-03-20'));
  assert.deepEqual([back.ms[3].state, back.next?.name], ['지남', '신청 마감']);
});

test('S-02 · S-06 · S-10 업무 0건 · 협약일 없음 · 협약일이 협약 기한보다 늦음', () => {
  const z = bidMilestones(ctx({}, [], '2026-02-10'));
  assert.deepEqual(z.ms.map((m) => [m.n, m.done, m.md]), Array.from({ length: 5 }, () => [0, 0, 0]));
  assert.equal(bidMilestones(ctx({ start: '', end: '' }, made(), '2026-02-10')).ms[4].state, '미입력');
  const late = bidMilestones(ctx({ start: '2026-05-01' }, made({ start: '2026-05-01' }), '2026-03-11'));
  assert.deepEqual([late.signDue, late.signLate, late.ms[4].date], ['2026-04-09', true, '2026-05-01']);
  assert.equal(by(made({ start: '2026-05-01' }), 'A-18').end, '2026-04-09');
});

// ── 4) 예상 MD ───────────────────────────────────────

const mdSample = () => [
  T({ code: 'a', stage: '협약 이전', md: 3, assigneeIds: ['u1'] }),
  T({ code: 'b', stage: '협약 이전', md: 2.5, assigneeIds: ['u1', 'u2'], subAssigneeIds: ['u2'] }),
  T({ code: 'c', stage: '협약 이전', md: null, assigneeIds: ['u1'] }),
  T({ code: 'd', stage: '협약 이전', md: 4 }),
  T({ code: 'e', stage: '협약 이전', md: 0, assigneeIds: ['u2'] }),
  T({ code: 'f', stage: '협약 이전', md: 1.1, assigneeIds: ['u2', 'u1'], subAssigneeIds: ['u1'] }),
  T({ code: 'g', stage: '구축', md: 7.5, assigneeIds: ['u1'] }),
];

test('4-1 ~ 4-4 · 4-8 사업 합 · 미입력 · 담당 없음 · 사람별 (정 담당만, 합이 맞음)', () => {
  const r = bidMd([ctx({}, mdSample())]);
  assert.deepEqual(r.sites, [{ id: 'P9', md: 10.6, nNoMd: 1, noOwnerMd: 4, nNoOwner: 1, nNoDate: 6, n: 6, drop: false }]);
  // 기간 = 업무 날짜. 시작이나 끝이 빈 협약 이전 업무 = 기간 미입력 (협약 이후 업무는 안 셈)
  const dated = bidMd([ctx({}, [
    T({ code: 'a', stage: '협약 이전', start: '2026-02-02', end: '2026-02-20' }),
    T({ code: 'b', stage: '협약 이전', start: '2026-02-02' }),
    T({ code: 'c', stage: '협약 이전', end: '2026-02-20' }),
    T({ code: 'd', stage: '협약 이전' }),
    T({ code: 'g', start: '' }),
  ])]);
  assert.equal(dated.sites[0].nNoDate, 3);
  assert.equal(bidMd([ctx({}, made())]).sites[0].nNoDate, 7, '틀 18건 중 수시 · 계획 7줄');
  assert.deepEqual(r.people.map((x) => [x.id, x.md, x.nMain, x.nSub]), [['u1', 5.5, 3, 1], ['u2', 1.1, 2, 1]]);
  assert.equal(Math.round((r.people.reduce((a, x) => a + x.md, 0) + r.noOwnerMd) * 1e6) / 1e6, r.md);
  assert.deepEqual([r.md, r.noOwnerMd, r.nNoMd], [10.6, 4, 1]);
});

test('4-4 정 담당이 여럿이면 똑같이 나눔 · 4-5 소수 오차 · 4-7 같은 사람 한 번 · S-28 음수 · S-31 부에만 있는 사람 · S-32 모르는 id', () => {
  const r = bidMd([ctx({}, [
    T({ code: 'a', stage: '협약 이전', md: 3, assigneeIds: ['u1', 'u2'] }),
    T({ code: 'b', stage: '협약 이전', md: 0.1, assigneeIds: ['u1', 'u1'] }),
    T({ code: 'c', stage: '협약 이전', md: 0.2, assigneeIds: ['u1'], subAssigneeIds: ['u3'] }),
    T({ code: 'd', stage: '협약 이전', md: -1, assigneeIds: ['퇴사자'] }),
    T({ code: 'e', stage: '협약 이전', md: 1.1, assigneeIds: ['u4'], subAssigneeIds: ['u4'] }),
    T({ code: 'f', stage: '협약 이전', md: 2.2 }),
  ])]);
  const P = Object.fromEntries(r.people.map((x) => [x.id, [x.md, x.nMain, x.nSub]]));
  assert.deepEqual(P, { u1: [1.8, 3, 0], u2: [1.5, 1, 0], u3: [0, 0, 1], 퇴사자: [-1, 1, 0], u4: [0, 0, 1] });
  assert.deepEqual([r.md, r.noOwnerMd, r.nNoOwner], [5.6, 3.3, 2]);
  assert.equal(bidMd([ctx({}, [T({ code: 'a', stage: '협약 이전', md: 0.1 }), T({ code: 'b', stage: '협약 이전', md: 0.2 })])]).md, 0.3);
});

test('4-6 · S-13 · S-33 탈락 사업은 사업별만 · 협약 이후 MD 만 있는 사업 = 0 · 빈 목록', () => {
  const r = bidMd([ctx({}, mdSample()), ctx({ id: 'P8', bidRes: '탈락' }, [T({ code: 'x', stage: '협약 이전', md: 9, assigneeIds: ['u1'] }, 'P8')])]);
  assert.deepEqual(r.sites.map((s) => [s.id, s.md, s.drop]), [['P9', 10.6, false], ['P8', 9, true]]);
  assert.equal(r.people.find((x) => x.id === 'u1')!.md, 5.5);
  assert.equal(r.md, 10.6);
  const post = bidMd([ctx({}, [T({ code: 'g', md: 7.5, assigneeIds: ['u1'] })])]);
  assert.deepEqual([post.sites[0].md, post.sites[0].nNoMd, post.people.length], [0, 0, 0]);
  assert.deepEqual(bidMd([]), { sites: [], people: [], md: 0, noOwnerMd: 0, nNoOwner: 0, nNoMd: 0 });
});

// ── 5) 수주 중 목록 ──────────────────────────────────

test('5-1 · 5-2 · 5-3 · 5-5 · 5-6 · S-01 수주 중 / 수행 중 / 탈락 — 정확히 한 곳 · 단계 0 과 같음', () => {
  const rows = [
    ctx({ id: 'P2' }, [], '2026-03-31'),
    ctx({ id: 'P3', start: '2026-03-31' }, [], '2026-03-31'),
    ctx({ id: 'P4', start: '', end: '' }, [], '2026-03-31'),
    ctx({ id: 'P5', bidRes: '탈락' }, [], '2026-03-31'),
    ctx({ id: 'P6', biz: '제조AI특화' }, [], '2026-03-31'),
    ctx({ id: 'P7', bidRes: '선정' }, [], '2026-03-31'),
  ];
  const s = bidSites(rows, '2026-03-31');
  assert.deepEqual([s.bid.map((c) => c.p.id), s.run.map((c) => c.p.id), s.drop.map((c) => c.p.id)], [['P2', 'P4', 'P6', 'P7'], ['P3'], ['P5']]);
  for (const c of rows) assert.equal(s.bid.includes(c), siteStage(c).i === 0 && !isDrop(c.p), c.p.id);
  assert.deepEqual(bidSites([ctx({}, [], '2026-04-01')], '2026-04-01').run.length, 1, '오늘 = 협약일 → 수행 중');
  assert.deepEqual(bidSites([], '2026-03-31'), { bid: [], run: [], drop: [] });
});

// ── 6) 새 칸 · 기준 사건 ─────────────────────────────

test('6-1 · 6-2 · 6-3 · 6-4 새 칸 2개 · flowEvents · A-18 · 선정 기록일로 대신 안 함', () => {
  const p = pmProjectSchema.parse({ id: 'P9' });
  assert.deepEqual([p.annDate, p.selDate], ['', '']);
  assert.throws(() => pmProjectSchema.parse({ id: 'P9', annDate: '2026-3-1' }));
  assert.throws(() => pmProjectSchema.parse({ id: 'P9', selDate: '2026-3-1' }));
  const E = flowEvents(ctx());
  assert.deepEqual([E['E-공고'], E['E-선정']], [{ date: '2026-02-02', src: '사업 정보 · 공고 게시일' }, { date: '2026-03-10', src: '사업 정보 · 선정 통보일' }]);
  const N = flowEvents(ctx({ annDate: '', selDate: '' }));
  assert.deepEqual([N['E-공고'], N['E-선정'], N['E-점검끝']], [{ date: '', src: '미입력' }, { date: '', src: '미입력' }, { date: '', src: '넣을 칸 없음' }]);
  const a18 = flowRows(ctx()).find((r) => r.row.no === 'A-18')!;
  assert.deepEqual([a18.due, a18.dueFrom, a18.missing], ['2026-04-09', 'calc', undefined]);
  const a0 = flowRows(ctx({ selDate: '' })).find((r) => r.row.no === 'A-18')!;
  assert.deepEqual([a0.due, a0.missing], ['', '선정 통보일 미입력']);
  const b = ctx({ selDate: '', bidRes: '선정', bidAt: { date: '2026-03-10', by: 'pm' } });
  assert.equal(flowEvents(b)['E-선정'].date, '');
  assert.equal(flowRows(b).find((r) => r.row.no === 'A-18')!.due, '');
});

// ── 결정 11/30: 산출물 합계에서 협약 이전 뺌 ─────────

test('S-42 · R1 꼭-3 · 꼭-4 틀 서류 글자는 산출물 칸에 · 합계 · % 에는 안 들어감 · 단계 칩으로는 모든 줄을 볼 수 있음', () => {
  const ts = made();
  assert.equal(docTasks(ts).length, 18);
  const all = docTasks([...ts, T({ code: '2.1', output: '현행업무분석서', stage: '분석' }), T({ code: '2.2', output: '요구사항정의서', stage: '분석' })]);
  const st = (t: PmTask) => (t.code === '2.1' ? '제출완료' : '미작성') as DocSt;
  const s = docSummary(all, st);
  assert.deepEqual([s.done, s.n, s.wip, s.none], [1, 2, 0, 1], '합계 = 협약 이후만');
  assert.equal(Math.round(docPct(s.done, s)), 50, '% 제출 = 합계와 같은 분모 (화면 DocView)');
  assert.equal(docPct(0, docSummary([], st)), 0);
  // 칩 = 협약 이후 단계 + 협약 이전 단계(묶음 이름) — 칩(전체 + 단계)으로 모든 산출물 줄에 닿음
  assert.deepEqual(s.stages.map((x) => [x.name, x.n]), [...BID_GROUPS.map((g, i) => [g, [3, 9, 1, 1, 4][i]]), ['분석', 2]]);
  const reach = new Set<string>();
  for (const stage of ['main', ...s.stages.map((x) => x.name)]) for (const t of docFilter(all, { ...DOC_FILTER_DEFAULT, st: 'all', stage }, st)) reach.add(t.id);
  assert.equal(reach.size, all.length);
});
