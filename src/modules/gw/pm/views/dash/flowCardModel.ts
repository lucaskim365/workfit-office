import { monthDay } from '@/domain/pm/rules';
import { dday, GOV_INNER, govResTone, SITE_STAGES, type SiteCtx } from '@/domain/pm/site';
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
/** text = 'M/D' (다른 해면 'YYYY년 M/D') · dd = D-n (끝난 관문은 '') */
export interface FlowDate { due: string; text: string; dd: string }
export interface FlowLineExtra { label: string; date: FlowDate | null; govId?: string; state?: FlowStateTag }
export interface FlowLine {
  no: string;
  sec: FlowSec;
  milestone: boolean;
  stage: string;
  task: string;
  /** 틀 기한 칸 글 그대로 */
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
export interface FlowEventM { code: FlowEventCode; name: string; date: string; text: string; src: string }
export interface FlowCardM {
  apply: FlowApply;
  /** 범위 밖일 때 안내 글 ('' = 적용) */
  notice: string;
  stageName: string;
  /** 틀 순서 A · B · R · C (범위 밖이면 []) */
  sections: FlowSectionM[];
  /** 처음 펼침 = 지금 단계 묶음 + R */
  nowNos: string[];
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

const dateText = (d: string, today: string) => (d.slice(0, 4) === today.slice(0, 4) ? monthDay(d) : `${d.slice(0, 4)}년 ${monthDay(d)}`);
const fdate = (due: string, today: string, done: boolean): FlowDate | null => (due ? { due, text: dateText(due, today), dd: done ? '' : dday(due, today) } : null);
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
    label: x.label, date: fdate(x.due, today, isDone(x.state)),
    ...(x.govId ? { govId: x.govId } : {}), ...(x.state ? { state: stateTag(x.state, x.stateText) } : {}),
  });
  return {
    no: d.no, sec: d.sec, milestone: d.milestone, stage: d.stage, task: d.task, dueText: d.dueText,
    owner: ownerParts(d.owner), party: d.party, docs: d.docs, basis: basisParts(d.basis),
    date: fdate(r.due, today, isDone(r.state)), missing,
    extras: (r.extra ?? []).map(extra),
    codeNote: r.codeNote ?? '',
    ...(r.govId ? { govId: r.govId } : {}),
    ...(r.state ? { state: stateTag(r.state, r.stateText) } : {}),
    ...(pre ? { prereq: { gate: pre.gate, text: pre.text, basis: basisParts(pre.basis) } } : {}),
  };
}

/** 카드 모델 — stageIndex = `siteStage(c).i` */
export function flowCardModel(c: SiteCtx, stageIndex: number): FlowCardM {
  const apply = flowApplies(c.p);
  const stageName = SITE_STAGES[stageIndex]?.n ?? '';
  const innerRule = `서류를 내는 관리기준 기한은 ${GOV_INNER}일 전을 내부 마감일로 잡습니다 — 틀에는 없는 지금 기한 목록의 규칙 (해당 줄에 '지금 계산과 틀이 다름'으로 표시)`;
  if (apply !== 'ok') {
    const notice = apply === 'other-biz'
      ? `${c.p.biz || '이 사업'}은 아직 흐름 틀이 없습니다 — 첫 범위는 정부일반형 · 부처협업형(MES 계열)`
      : `협약일(${c.p.start})이 ${FLOW_FROM} 전이라 협약 당시 규정(2025년판)이 적용됩니다 — 2026 틀 대상 아님`;
    return { apply, notice, stageName, sections: [], nowNos: [], events: [], codeOnly: [], innerRule };
  }
  const today = c.today;
  const E = flowEvents(c);
  const events: FlowEventM[] = FLOW_EVENTS.map((e) => {
    const x = E[e.code];
    const text = x.date ? dateText(x.date, today) : x.src === '넣을 칸 없음' ? '넣을 칸 없음' : AFTER_RECORD.has(e.code) ? '아직 그 기록 없음' : '미입력';
    return { code: e.code, name: e.name, date: x.date, text, src: x.src };
  });
  const noSlot = new Set(FLOW_EVENTS.filter((e) => E[e.code].src === '넣을 칸 없음').map((e) => `${e.name} 미입력`));
  const lines = flowRows(c).map((r) => lineOf(r, today, noSlot));
  const sections = SECS.map((sec) => ({ sec, title: FLOW_SEC_TITLE[sec], lines: lines.filter((l) => l.sec === sec) }));
  const nowNos = [...flowSectionOf(stageIndex), ...lines.filter((l) => l.sec === 'R').map((l) => l.no)];
  const codeOnly = flowCodeOnly(c).map((g) => ({ id: g.id, t: g.t, dueTxt: g.dueTxt, date: fdate(g.due, today, false) }));
  return { apply, notice: '', stageName, sections, nowNos, events, codeOnly, innerRule };
}

export type FlowPick = 'now' | FlowSec;
/** 보일 줄 — 'now' = 지금 묶음 + R, 묶음 = 그 묶음 전체. 줄이 없는 묶음은 뺌 */
export function flowView(m: FlowCardM, pick: FlowPick): FlowSectionM[] {
  const on = new Set(m.nowNos);
  return m.sections
    .map((s) => ({ ...s, lines: pick === 'now' ? s.lines.filter((l) => on.has(l.no)) : s.sec === pick ? s.lines : [] }))
    .filter((s) => s.lines.length > 0);
}
