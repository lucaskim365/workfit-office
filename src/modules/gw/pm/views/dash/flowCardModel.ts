import { monthDay } from '@/domain/pm/rules';
import { dday, GOV_INNER, govItems, govRec, govResTone, isDrop, SITE_STAGES, type SiteCtx } from '@/domain/pm/site';
import {
  FLOW_EVENTS, FLOW_FROM, FLOW_PREREQ, flowApplies, flowCodeOnly, flowEvents, flowRows, flowSectionOf,
  type FlowApply, type FlowEventCode, type FlowExtra, type FlowRow, type FlowSec,
} from '@/domain/pm/flow';

/**
 * 사업별 화면 '사업 흐름' 카드의 화면 모델 (설계 8장) — `domain/pm/flow` 계산 결과를 카드가 그대로 그릴 모양으로.
 * 순수 함수 · 계산을 새로 하지 않는다 (날짜 · 상태는 flowRows 그대로, 글 모양만).
 */

export type FlowTone = 'plain' | 'bad' | 'run' | 'ok' | 'warn' | 'navy';
/** 글 조각 — tag 가 있으면 Tag 로 그림 */
export interface FlowPart { text: string; tag?: FlowTone; title?: string }
export interface FlowStateTag { text: string; tone: FlowTone; note: string }
/**
 * text = 'M/D' (다른 해면 'YYYY년 M/D') · dd = D-n.
 * tone: late = 상태가 '지남'인 관문 — 빨간 D+n / dim = 끝났거나, 관문이 아닌데 지난 날 — 회색 날짜만(dd 없음) / plain = 앞날
 */
export interface FlowDate { due: string; text: string; dd: string; tone: 'late' | 'dim' | 'plain' }
export interface FlowLineExtra { label: string; date: FlowDate | null; govId?: string; state?: FlowStateTag; codeNote: string }
export interface FlowLine {
  no: string;
  sec: FlowSec;
  milestone: boolean;
  stage: string;
  task: string;
  /** 틀 기한 칸 글 그대로 ('—' 칸은 '') */
  dueText: string;
  owner: FlowPart[];
  party: string;
  docs: string;
  basis: FlowPart[];
  date: FlowDate | null;
  /** 날짜가 있어야 하는데 없을 때 왜 없는지 ('' = 없음) */
  missing: string;
  extras: FlowLineExtra[];
  /** 지금 계산이 틀과 다른 곳 ('' = 같음) */
  codeNote: string;
  govId?: string;
  state?: FlowStateTag;
  /** 5장 — 이 관문까지 끝나 있어야 하는 것 */
  prereq?: { gate: string; text: string; basis: FlowPart[] };
}
export interface FlowSectionM { sec: FlowSec; title: string; lines: FlowLine[] }
/** flowView 결과 — head = 묶음 머리의 줄 수 글 (왜 보이는지) */
export interface FlowViewSection extends FlowSectionM { head: string }
export interface FlowEventM { code: FlowEventCode; name: string; date: string; text: string; src: string }
/** 처음 펼침에 들어온 까닭 — stage = 지금 단계 묶음 (+ 기간 내내) · late = 묶음 밖이지만 지난 관문 · after = 마무리 단계의 집중AS · 최종재평가 */
export type FlowNowWhy = 'stage' | 'late' | 'after';
export interface FlowCardM {
  /** dropped = 탈락으로 기록된 사업 */
  apply: FlowApply | 'dropped';
  /** 범위 밖 · 탈락일 때 안내 글 ('' = 적용) */
  notice: string;
  stageName: string;
  /** 틀 순서 A · B · R · C (범위 밖 · 탈락이면 []) */
  sections: FlowSectionM[];
  /** 처음 펼침 줄 번호 (틀 순서) */
  nowNos: string[];
  nowWhy: Record<string, FlowNowWhy>;
  /** 첫 버튼 글 — 줄 수 = 처음 펼침에 보이는 줄 수 */
  nowLabel: string;
  events: FlowEventM[];
  codeOnly: Array<{ id: string; t: string; dueTxt: string; date: FlowDate | null }>;
  innerRule: string;
}

export const FLOW_SEC_TITLE: Record<FlowSec, string> = { A: '협약 이전 (수주)', B: '협약 이후 (수행)', R: '협약 기간 내내 (주기)', C: '종료 이후 (사후관리)' };
const SECS: readonly FlowSec[] = ['A', 'B', 'R', 'C'];
/** 기록이 생겨야 생기는 사건 — 없을 때 '미입력' 대신 (R1 지적 7: 넣을 칸을 찾게 만들지 않기) */
const AFTER_RECORD: ReadonlySet<FlowEventCode> = new Set(['E-완료보고', 'E-점검통보', 'E-성공', 'E-중간보완']);
/** 끝나지 않은 상태 — 그 외(완료 · 판정)는 끝난 관문 */
const OPEN_STATES = new Set(['지남', '남음', '해당 없음']);
const WHY_TEXT: Record<FlowNowWhy, string> = { stage: '지금 단계', late: '묶음 밖이지만 지난 관문', after: '최종평가 보완 뒤 할 일' };
const WHY_BTN: Record<Exclude<FlowNowWhy, 'stage'>, string> = { late: '지난 관문', after: '최종평가 보완 뒤 할 일' };

const BASIS_TAG: ReadonlyArray<[RegExp, FlowTone, string]> = [
  [/^기준/, 'navy', '2026.3 세부관리기준 조항 (10/23 정리, 원문 재대조 전)'],
  [/^우리/, 'run', '회사가 쓰던 방식 (예전 WBS · 초안) — 공식 근거 없음'],
  [/^공고/, 'plain', '제미나이가 공고문에서 확인했다고 적은 것 — 원문 미확인'],
  [/^블로그/, 'warn', '민간 해설 글 — 가장 약한 근거'],
  [/^확인 필요/, 'warn', '확인 필요'],
];
/** 근거 칸 → [기준 …] · [우리] · [공고] · [블로그] 는 Tag, 사이 글은 그대로 */
export function basisParts(s: string): FlowPart[] {
  const out: FlowPart[] = [];
  const push = (t: string) => { const v = t.trim(); if (v) out.push({ text: v }); };
  let i = 0;
  for (const m of s.matchAll(/\[([^\]]+)\]/g)) {
    push(s.slice(i, m.index));
    const hit = BASIS_TAG.find(([re]) => re.test(m[1]));
    out.push(hit ? { text: m[1], tag: hit[1], title: hit[2] } : { text: m[0] });
    i = m.index + m[0].length;
  }
  push(s.slice(i));
  return out;
}
/** 담당 칸 → '(가정)' 자리에 Tag */
export function ownerParts(s: string): FlowPart[] {
  return s.split(/(\(가정\))/).map((t) => t.trim()).filter(Boolean)
    .map((t) => (t === '(가정)' ? { text: '가정', tag: 'warn' as const, title: '근거 없이 추정한 담당 — 부서 확인 전' } : { text: t }));
}
/** 틀 칸이 '—' 이면 그 조각을 그리지 않음 (R2 사소 10) */
const cell = (s: string) => (s.trim() === '—' ? '' : s);

const dateText = (d: string, today: string) => (d.slice(0, 4) === today.slice(0, 4) ? monthDay(d) : `${d.slice(0, 4)}년 ${monthDay(d)}`);
/** done = 끝난 일 · late = 상태가 '지남' (빨강은 이때만, R2 지적 2) */
function fdate(due: string, today: string, done: boolean, late: boolean): FlowDate | null {
  if (!due) return null;
  const text = dateText(due, today);
  if (late) return { due, text, dd: dday(due, today), tone: 'late' };
  if (done || due < today) return { due, text, dd: '', tone: 'dim' };
  return { due, text, dd: dday(due, today), tone: 'plain' };
}
function stateTag(state?: string, note?: string): FlowStateTag | undefined {
  if (!state) return undefined;
  const tone: FlowTone = state === '완료' ? 'ok' : state === '지남' ? 'bad' : state === '남음' ? 'warn' : state === '해당 없음' ? 'plain' : govResTone(state);
  return { text: state, tone, note: note ?? '' };
}
const isDone = (state?: string) => !!state && !OPEN_STATES.has(state);

function lineOf(r: FlowRow, today: string, noSlot: ReadonlySet<string>): FlowLine {
  const d = r.row;
  const pre = FLOW_PREREQ[d.no];
  // 넣을 칸이 없는 사건에서 세는 줄 — '미입력' 만 보이면 칸을 찾게 되므로 같이 적음
  const missing = r.missing ? (noSlot.has(r.missing) ? `${r.missing} · 넣을 칸 없음` : r.missing) : '';
  const extra = (x: FlowExtra): FlowLineExtra => ({
    label: x.label, date: fdate(x.due, today, isDone(x.state), x.state === '지남'),
    ...(x.govId ? { govId: x.govId } : {}), ...(x.state ? { state: stateTag(x.state, x.stateText) } : {}),
    codeNote: x.codeNote ?? '',
  });
  return {
    no: d.no, sec: d.sec, milestone: d.milestone, stage: cell(d.stage), task: d.task, dueText: cell(d.dueText),
    owner: ownerParts(cell(d.owner)), party: cell(d.party), docs: cell(d.docs), basis: basisParts(d.basis),
    date: fdate(r.due, today, isDone(r.state), r.state === '지남'), missing,
    extras: (r.extra ?? []).map(extra),
    codeNote: r.codeNote ?? '',
    ...(r.govId ? { govId: r.govId } : {}),
    ...(r.state ? { state: stateTag(r.state, r.stateText) } : {}),
    ...(pre ? { prereq: { gate: pre.gate, text: pre.text, basis: basisParts(pre.basis) } } : {}),
  };
}

/** 기준 사건 글 — 날짜 · 넣을 칸 없음 · 미입력 · 아직 그 기록 없음 · 해당 없음 (판정: …) */
function eventText(c: SiteCtx, code: FlowEventCode, date: string, src: string): string {
  if (date) return dateText(date, c.today);
  if (src === '넣을 칸 없음') return '넣을 칸 없음';
  if (!AFTER_RECORD.has(code)) return '미입력';
  // 그 판정이 다른 값으로 이미 기록됐으면 앞으로도 안 생김 (R2 사소 6)
  const v = (id: string) => c.gov.get(id)?.v ?? '';
  if (code === 'E-중간보완' && v('g_mid') && v('g_mid') !== '보완') return `해당 없음 (판정: ${v('g_mid')})`;
  if (code === 'E-성공') {
    const ev = v('g_eval');
    if (ev && ev !== '성공' && ev !== '보완') return `해당 없음 (판정: ${ev})`;
    if (ev === '보완' && v('g_reeval') && v('g_reeval') !== '성공') return `해당 없음 (판정: 최종재평가 ${v('g_reeval')})`;
  }
  return '아직 그 기록 없음';
}

const isLate = (l: FlowLine) => l.state?.text === '지남' || l.extras.some((x) => x.state?.text === '지남');

/** 카드 모델 — stageIndex = `siteStage(c).i` */
export function flowCardModel(c: SiteCtx, stageIndex: number): FlowCardM {
  const apply = flowApplies(c.p);
  const stageName = SITE_STAGES[stageIndex]?.n ?? '';
  const innerRule = `서류를 내는 관리기준 기한은 ${GOV_INNER}일 전을 내부 마감일로 잡습니다 — 틀에는 없는 지금 기한 목록의 규칙 (해당 줄에 '지금 계산과 틀이 다름'으로 표시)`;
  const empty = { stageName, sections: [], nowNos: [], nowWhy: {}, nowLabel: '', events: [], codeOnly: [], innerRule };
  if (apply !== 'ok') {
    const notice = apply === 'other-biz'
      ? `${c.p.biz ? `사업 구분 '${c.p.biz}'` : '사업 구분 미입력'} — 아직 흐름 틀이 없습니다 (첫 범위는 정부일반형 · 부처협업형, MES 계열)`
      : `협약일(${c.p.start})이 ${FLOW_FROM} 전이라 협약 당시 규정(2025년판)이 적용됩니다 — 2026 틀 대상 아님`;
    return { apply, notice, ...empty };
  }
  // 탈락이면 기한 목록(sumDeadlines)이 비어 처리 버튼도 없음 → 줄을 그리지 않고 안내만 (R2 사소 5)
  if (isDrop(c.p)) {
    return { apply: 'dropped', notice: "탈락으로 기록된 사업입니다 — 탈락이면 기한을 만들지 않아(옆 '기한' 카드와 같음) 흐름도 그리지 않습니다. 수주 결과를 지우면 다시 나옵니다", ...empty };
  }
  const today = c.today;
  const E = flowEvents(c);
  const events: FlowEventM[] = FLOW_EVENTS.map((e) => {
    const x = E[e.code];
    return { code: e.code, name: e.name, date: x.date, text: eventText(c, e.code, x.date, x.src), src: x.src };
  });
  const noSlot = new Set(FLOW_EVENTS.filter((e) => E[e.code].src === '넣을 칸 없음').map((e) => `${e.name} 미입력`));
  const lines = flowRows(c).map((r) => lineOf(r, today, noSlot));
  const sections = SECS.map((sec) => ({ sec, title: FLOW_SEC_TITLE[sec], lines: lines.filter((l) => l.sec === sec) }));

  // 처음 펼침 = 지금 묶음 + R, 그리고 묶음 밖이지만 지난 관문 · 마무리 단계의 C-01 (R2 지적 1, 총괄 결정). 새 계산 없이 상태만 봄
  const inStage = new Set(flowSectionOf(stageIndex));
  const nowWhy: Record<string, FlowNowWhy> = {};
  for (const l of lines) {
    if (l.sec === 'R' || inStage.has(l.no)) nowWhy[l.no] = 'stage';
    else if (isLate(l)) nowWhy[l.no] = 'late';
    else if (stageIndex === 3 && l.no === 'C-01' && (l.state && l.state.text !== '해당 없음' || l.extras.some((x) => x.state && x.state.text !== '해당 없음'))) nowWhy[l.no] = 'after';
  }
  const nowNos = lines.filter((l) => nowWhy[l.no]).map((l) => l.no);
  const added = (['late', 'after'] as const).filter((w) => nowNos.some((no) => nowWhy[no] === w)).map((w) => ` + ${WHY_BTN[w]}`).join('');
  const nowLabel = `지금 단계${stageName ? ` (${stageName})` : ''} + 기간 내내${added} ${nowNos.length}줄`;

  const G = govItems(c) ?? [];
  const codeOnly = flowCodeOnly(c).map((g) => {
    const gi = G.find((x) => x.id === g.id);
    const done = !!gi && !!govRec(c, gi);
    return { id: g.id, t: g.t, dueTxt: g.dueTxt, date: fdate(g.due, today, done, !done && !!g.due && g.due < today) };
  });
  return { apply, notice: '', stageName, sections, nowNos, nowWhy, nowLabel, events, codeOnly, innerRule };
}

export type FlowPick = 'now' | FlowSec;
/** 보일 줄 — 'now' = 처음 펼침 줄, 묶음 = 그 묶음 전체. 줄이 없는 묶음은 뺌. head = 왜 보이는지 ('지금 단계 14줄 / 묶음 밖이지만 지난 관문 3줄 / 전체 30줄') */
export function flowView(m: FlowCardM, pick: FlowPick): FlowViewSection[] {
  return m.sections
    .map((s) => {
      const lines = pick === 'now' ? s.lines.filter((l) => m.nowWhy[l.no]) : s.sec === pick ? s.lines : [];
      const all = s.lines.length;
      const parts = (['stage', 'late', 'after'] as const)
        .map((w) => [w, lines.filter((l) => m.nowWhy[l.no] === w).length] as const)
        .filter(([, n]) => n > 0).map(([w, n]) => `${WHY_TEXT[w]} ${n}줄`);
      const head = lines.length < all ? [...parts, `전체 ${all}줄`].join(' / ') : `${all}줄`;
      return { ...s, lines, head };
    })
    .filter((s) => s.lines.length > 0);
}
