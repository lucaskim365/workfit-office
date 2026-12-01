import { isDone } from './rules';
import { pmTaskSchema, type PmProject, type PmTask } from './schema';
import { BID_GROUPS, bidPassed, isBidTask, isDrop, isPre, type SiteCtx } from './site';
import { FLOW_MES_2026, flowApplies, flowSignDue, type FlowApply, type FlowEventCode } from './flow';

/**
 * 수주 단계 관리 — 공고 과정 틀 · 사업에 복사 · 마일스톤 상태 · 예상 MD · [수주 중] 목록 (2차, [[2026-11-24-pms-port-design]] 9장).
 * 틀 줄 내용(태스크 · 서류 · 담당 글자)은 `FLOW_MES_2026` 의 A 줄에서 읽는다 — 여기에 다시 적지 않음. 여기엔 줄 번호 → 자리만.
 * 순수 함수 — DB · 화면 · 오늘 날짜를 모른다 (오늘은 SiteCtx 나 인자로).
 */

// ── 마일스톤 5개 (9.2.1) ─────────────────────────────

/** 날짜를 읽는 사업 칸 */
type BidField = 'annDate' | 'annDue' | 'evalDate' | 'selDate' | 'start';
/** 공고 과정 마일스톤 — 이름은 요구사항 5-1, 기준 사건은 틀 1장 코드(FLOW_EVENTS). 선정평가는 틀에 기준 사건이 없어 사업 칸만 */
const MS: ReadonlyArray<{ name: string; event: FlowEventCode | null; field: BidField }> = [
  { name: '공고 게시', event: 'E-공고', field: 'annDate' },
  { name: '신청 마감', event: 'E-마감', field: 'annDue' },
  { name: '선정평가', event: null, field: 'evalDate' },
  { name: '선정 통보', event: 'E-선정', field: 'selDate' },
  { name: '협약', event: 'E-협약', field: 'start' },
];
/** i = 0 ~ 4 (①~⑤), group = 그 마일스톤까지 끝낼 업무의 묶음 이름 */
export const BID_MS = MS.map((m, i) => ({ ...m, i, group: BID_GROUPS[i] as string }));

// ── A 줄 자리 · 날짜 (9.2.2) ─────────────────────────

/** ms = 묶음(마일스톤 번호), s · e = 시작 · 끝 날짜를 읽는 마일스톤 (null = 비움, sign = 선정 통보 +30일) */
export interface BidPlace { ms: number; s: number | null; e: number | 'sign' | null }
const at = (ms: number, s: number | null, e: number | 'sign' | null): BidPlace => ({ ms, s, e });
/**
 * 틀 A 줄 → 자리. 근거 = 틀 2장 기한 칸 글자 (설계 9.2.2 표). 시작 = 묶음 앞 마일스톤, 끝 = 기한 칸이 가리키는 날.
 * 기한 칸이 '수시' · '계획' 뿐인 줄(A-01~03 · A-07~10)은 날짜를 비움 (총괄 결정 — 지어내지 않음).
 */
export const BID_PLACE: Readonly<Record<string, BidPlace>> = {
  'A-01': at(0, null, null), 'A-02': at(0, null, null), 'A-03': at(0, null, null),
  'A-04': at(1, 0, 1), 'A-05': at(1, 0, 1), 'A-06': at(1, 0, 1),
  'A-07': at(1, null, null), 'A-08': at(1, null, null), 'A-09': at(1, null, null), 'A-10': at(1, null, null),
  'A-11': at(1, 0, 1), 'A-12': at(1, 1, 1),
  'A-13': at(2, 1, 2), 'A-14': at(3, 2, 3),
  'A-15': at(4, 3, 4), 'A-16': at(4, 3, 4), 'A-17': at(4, 3, 4), 'A-18': at(4, 3, 'sign'),
};

/** 자리 → 날짜. 칸이 비면 그 날짜만 ''. 시작이 끝보다 늦으면(사업 날짜 순서가 틀림) 시작을 비움 — 사업 날짜를 고치지 않고, 저장 못 할 업무를 만들지 않음 */
function placeDates(p: PmProject, x: BidPlace): { start: string; end: string } {
  const d = (i: number | null) => (i == null ? '' : p[BID_MS[i].field]);
  const end = x.e === 'sign' ? flowSignDue(p.selDate) : d(x.e);
  const start = d(x.s);
  return { start: start && end && start > end ? '' : start, end };
}

// ── 사업에 복사 (9.2.3) ──────────────────────────────

/**
 * 틀 → 그 사업의 협약 이전 업무 18건 (돌려주기만, 저장은 화면이). 담당 사람 · MD 는 비움, 담당 글자(부서)는 dept 칸에 '(가정)' 째로.
 * 만들지 않는 경우 (tasks [] + why): 틀이 없는 유형 · 이미 협약 이전 업무가 1건이라도 있음(총괄 결정 — 같은 일 중복 방지) · 업무 번호가 겹침.
 * 업무 ↔ 틀 줄 연결 = 업무 번호(A-01 …, 고정 번호). 단계 = 묶음 이름 (업무 수정 창이 단계 ← 묶음으로 저장하므로 처음부터 같게).
 */
export function bidTplTasks(p: PmProject, tasks: readonly PmTask[], order0 = 0): { tasks: PmTask[]; why: string } {
  const ap = flowApplies(p);
  if (ap !== 'ok') {
    return { tasks: [], why: ap === 'other-biz' ? `'${p.biz || '사업 구분 없음'}' 에는 공고 과정 틀이 없습니다 (지금은 2026 MES 계열 — 정부일반형 · 부처협업형만)` : '협약 시작일이 2026-03-03 전이라 2026 틀 대상이 아닙니다' };
  }
  const mine = tasks.filter((t) => t.projectId === p.id);
  const pre = mine.filter(isPre).length;
  if (pre) return { tasks: [], why: `이미 협약 이전 업무 ${pre}건이 있어 만들지 않았습니다 — 같은 일이 이름만 다르게 두 번 생기지 않게` };
  const rows = FLOW_MES_2026.filter((r) => r.sec === 'A');
  const ids = new Set(mine.map((t) => t.id));
  const codes = new Set(mine.map((t) => t.code));
  const clash = rows.filter((r) => codes.has(r.no) || ids.has(`${p.id}|${r.no}`)).map((r) => r.no);
  if (clash.length) return { tasks: [], why: `업무 번호 ${clash.join(' · ')} 이(가) 이미 있어 만들지 않았습니다` };
  return {
    why: '',
    tasks: rows.map((r, i) => {
      const x = BID_PLACE[r.no];
      const g = BID_GROUPS[x.ms];
      return pmTaskSchema.parse({
        id: `${p.id}|${r.no}`, projectId: p.id, stage: g, group: g, code: r.no, name: r.task, output: r.docs, dept: r.owner, pmName: p.pmName,
        ...placeDates(p, x), md: null, status: '계획', order: order0 + i,
      });
    }),
  };
}

/**
 * 사업 날짜가 바뀌었을 때 틀 업무 날짜 다시 맞춤 (9.2.4) → 옮길 업무 [id, start, end] (alignPre 와 같은 모양 → 저장은 setTaskDates).
 * 대상 = 안 끝난 수주 묶음 업무 중 번호가 틀 줄이고, 지금 날짜가 옛 사업 날짜로 셈한 값과 같은 것 (사람이 고친 날짜는 그대로).
 */
export function bidAlign(prev: PmProject, next: PmProject, tasks: readonly PmTask[], done: (t: PmTask) => boolean): Array<{ id: string; start: string; end: string }> {
  const out: Array<{ id: string; start: string; end: string }> = [];
  for (const t of tasks) {
    const x = BID_PLACE[t.code];
    if (t.projectId !== next.id || !x || !isBidTask(t) || done(t)) continue;
    const a = placeDates(prev, x);
    if (t.start !== a.start || t.end !== a.end) continue;
    const b = placeDates(next, x);
    if (b.start !== t.start || b.end !== t.end) out.push({ id: t.id, ...b });
  }
  return out;
}

// ── 마일스톤 상태 · 다음 기한 (9.2.6) ────────────────

export const BID_ST = { done: '끝남', past: '지남', left: '남음', none: '미입력', drop: '탈락', na: '해당 없음' } as const;
export type BidSt = (typeof BID_ST)[keyof typeof BID_ST];
export interface BidMs {
  i: number;
  name: string;
  event: FlowEventCode | null;
  group: string;
  /** 'YYYY-MM-DD' 또는 '' */
  date: string;
  state: BidSt;
  /** 그 묶음 업무 (협약 이전 · 묶음 = group — 사람이 더한 업무 포함) */
  tasks: PmTask[];
  n: number;
  done: number;
  /** 묶음 예상 MD 합 (md 없는 건 0) */
  md: number;
  late: number;
}

/** 소수 오차 정리 (0.1 + 0.2 → 0.3) — rules.mdSum 은 그대로 둠 */
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/**
 * 마일스톤 5개의 날짜 · 상태 · 묶음 진행 + 다음 기한. 상태 (위에서부터):
 * 탈락이면 ④ 탈락 · ⑤ 해당 없음 → 날짜 없음 = 미입력 → 끝남 (① · ⑤ 날짜 ≤ 오늘 / ② · ③ 수주 기한 완료 = bidPassed, sumDeadlines 와 같은 값 / ④ 선정 결과 '선정')
 * → 날짜 < 오늘 = 지남 → 남음. 묶음 업무 수는 상태에 쓰지 않음 (빈 묶음이 '모두 완료' 로 끝남이 되지 않게).
 * 다음 기한 = 남음 · 지남인 첫 마일스톤 (탈락이면 없음). 틀 대상이 아닌 사업은 계산하지 않음.
 */
export function bidMilestones(c: SiteCtx): { apply: FlowApply; ms: BidMs[]; next: BidMs | null; signDue: string; signLate: boolean } {
  const p = c.p;
  const T = c.today;
  const apply = flowApplies(p);
  // 협약 기한 = A-18 (선정 통보 +30일). 예상 협약일이 이보다 늦으면 signLate
  const signDue = flowSignDue(p.selDate);
  const signLate = !!(signDue && p.start && p.start > signDue);
  if (apply !== 'ok') return { apply, ms: [], next: null, signDue, signLate };
  const drop = isDrop(p);
  const fin = (t: PmTask) => isDone(c.live(t));
  const stateOf = (i: number, date: string): BidSt => {
    if (drop && i === 3) return BID_ST.drop;
    if (drop && i === 4) return BID_ST.na;
    if (!date) return BID_ST.none;
    const passed = i === 1 ? bidPassed(c, 'apply') : i === 2 ? bidPassed(c, 'eval') : i === 3 ? p.bidRes === '선정' : date <= T;
    if (passed) return BID_ST.done;
    return date < T ? BID_ST.past : BID_ST.left;
  };
  const ms = BID_MS.map((m): BidMs => {
    const date = p[m.field];
    const ts = c.ts.filter((t) => isPre(t) && t.group === m.group);
    return {
      i: m.i, name: m.name, event: m.event, group: m.group, date, state: stateOf(m.i, date), tasks: ts,
      n: ts.length, done: ts.filter(fin).length, md: r6(ts.reduce((a, t) => a + (t.md ?? 0), 0)), late: ts.filter((t) => !!t.end && t.end < T && !fin(t)).length,
    };
  });
  const next = drop ? null : ms.find((m) => m.state === BID_ST.left || m.state === BID_ST.past) ?? null;
  return { apply, ms, next, signDue, signLate };
}
/** 사업의 다음 기한 (9.2.6) — bidMilestones 의 next. 탈락 · 틀 대상 아님 · 날짜 모두 미입력이면 null */
export const bidNext = (c: SiteCtx): BidMs | null => bidMilestones(c).next;

// ── 예상 MD (9.2.7) ──────────────────────────────────

export interface BidMdSite { id: string; md: number; nNoMd: number; noOwnerMd: number; nNoOwner: number; /** 기간 미입력 = 시작이나 끝이 빈 업무 수 */ nNoDate: number; n: number; drop: boolean }
export interface BidMdPerson { id: string; md: number; nMain: number; nSub: number; tasks: string[] }
/**
 * 협약 이전 업무의 예상 MD. 사업별 = 그 사업 합 (탈락 사업도) · md null = 미입력 (0 은 넣은 값, 음수도 그대로 더함) · 기간(업무 날짜) 미입력 수.
 * 사람별 (총괄 결정): 정 담당 = 담당 중 부(subAssigneeIds)가 아닌 사람, 업무 MD 를 정 담당에게 똑같이 나눔 · 부는 업무 수만.
 * 정 담당이 없으면 '담당 없는 MD'. 사람별 합 + 담당 없는 MD = 전체 합 (MD 를 두 번 세지 않음). 탈락 사업은 사람별 · 전체에서 뺌.
 */
export function bidMd(cs: readonly SiteCtx[]): { sites: BidMdSite[]; people: BidMdPerson[]; md: number; noOwnerMd: number; nNoOwner: number; nNoMd: number } {
  const sites: BidMdSite[] = [];
  const P = new Map<string, BidMdPerson>();
  const who = (id: string) => { let x = P.get(id); if (!x) { x = { id, md: 0, nMain: 0, nSub: 0, tasks: [] }; P.set(id, x); } return x; };
  let md = 0;
  let noOwnerMd = 0;
  let nNoOwner = 0;
  let nNoMd = 0;
  for (const c of cs) {
    const drop = isDrop(c.p);
    const ts = c.ts.filter(isPre);
    const s = { md: 0, nNoMd: 0, noOwnerMd: 0, nNoOwner: 0, nNoDate: 0 };
    for (const t of ts) {
      const v = t.md ?? 0;
      if (t.md === null) s.nNoMd++;
      if (!t.start || !t.end) s.nNoDate++;
      s.md += v;
      const subs = new Set(t.subAssigneeIds.filter(Boolean));
      const main = [...new Set(t.assigneeIds.filter(Boolean))].filter((id) => !subs.has(id));
      if (!main.length) { s.noOwnerMd += v; s.nNoOwner++; }
      if (drop) continue;
      for (const id of main) { const x = who(id); x.md += v / main.length; x.nMain++; x.tasks.push(t.id); }
      for (const id of subs) { const x = who(id); x.nSub++; x.tasks.push(t.id); }
    }
    sites.push({ id: c.p.id, md: r6(s.md), nNoMd: s.nNoMd, noOwnerMd: r6(s.noOwnerMd), nNoOwner: s.nNoOwner, nNoDate: s.nNoDate, n: ts.length, drop });
    if (!drop) { md += s.md; noOwnerMd += s.noOwnerMd; nNoOwner += s.nNoOwner; nNoMd += s.nNoMd; }
  }
  return { sites, people: [...P.values()].map((x) => ({ ...x, md: r6(x.md) })), md: r6(md), noOwnerMd: r6(noOwnerMd), nNoOwner, nNoMd };
}

// ── [수주 중] 목록 (9.2.8) ───────────────────────────

/**
 * 통합 사업 현황 나눔 — 수주 중 = 탈락 아님 · (협약 시작일 없음 또는 오늘 < 협약 시작일) = siteStage 0 에서 탈락만 뺌.
 * 수행 중 = 나머지, 탈락 = 따로. 들어온 순서(사업 번호 순) 그대로, 셋 중 정확히 한 곳.
 */
export function bidSites<R extends { p: PmProject }>(rows: readonly R[], today: string): { bid: R[]; run: R[]; drop: R[] } {
  const out: { bid: R[]; run: R[]; drop: R[] } = { bid: [], run: [], drop: [] };
  for (const r of rows) (isDrop(r.p) ? out.drop : !r.p.start || today < r.p.start ? out.bid : out.run).push(r);
  return out;
}
