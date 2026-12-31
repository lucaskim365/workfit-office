/*
  주간 회의 — 팀별 주간업무 표(왼쪽 이번 주 업무 요약, 오른쪽 다음 주 예정 업무)를 한 주 단위로 모은다.
  표는 팀마다 따로 저장한다(서로 덮어쓰지 않게). 결재에 올릴 때는 그 순간의 표들을 세로로 이어 붙여 문서 한 건에 담는다.
  팀 표의 폭은 결재 문서 종이 폭이다. 작성 화면은 같은 표를 열 너비만 넓혀 그린다(긴 줄은 문서에서 더 자주 꺾인다).
*/
import { z } from 'zod';
import { RICH_NS, cellKey, cellMarks, createSheet, withCellMarks, type CellStyle, type Sheet, type TextMark } from '@/lib/sheet/core';

/** 팀 표의 열 수와 열 너비(px) — 두 열을 합치면 결재 문서의 시트 폭(736)과 같다 */
export const TEAM_COLS = 2;
export const TEAM_COL_WIDTH = 368;
/** 내용 칸의 가장 낮은 높이(px) */
const BODY_MIN_HEIGHT = 120;
const LEFT_HEAD = '금주 업무 내역';
const RIGHT_HEAD = '차주 업무 계획';
/** 예전에 쓰던 머리 글 — 그때 저장한 표도 머리 줄을 알아보게 */
const LEFT_HEADS = [LEFT_HEAD, '이번 주 업무 요약'];
const RIGHT_HEADS = [RIGHT_HEAD, '다음 주 예정 업무'];
const HEAD_BG = '#eef2f6';
const TITLE_BG = '#33475b';
const TITLE_COLOR = '#ffffff';
/** 결재 문서에서 팀과 팀 사이를 띄우는 빈 줄 높이(px) */
const GAP_HEIGHT = 18;

export const weeklySheetSchema = z.object({
  id: z.string().min(1),
  /** 그 주 월요일 'YYYY-MM-DD' */
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deptId: z.string().min(1),
  /** 저장 당시 부서 이름 — 나중에 부서가 없어져도 지난 주 표를 알아볼 수 있게 */
  deptName: z.string().default(''),
  /** 시트(JSON 글자) */
  sheet: z.string(),
  updatedBy: z.string().default(''),
  updatedByName: z.string().default(''),
  updatedAt: z.string().default(''),
});
export type WeeklySheet = z.infer<typeof weeklySheetSchema>;

/** 그 주를 결재에 올린 기록 — 주마다 하나(다시 올리면 마지막 문서로 바뀐다) */
export const weeklyReportSchema = z.object({
  id: z.string().min(1),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  docId: z.string().min(1),
  submittedBy: z.string().default(''),
  submittedByName: z.string().default(''),
  submittedAt: z.string().default(''),
});
export type WeeklyReport = z.infer<typeof weeklyReportSchema>;

/**
 * 팀 설정 — 주간 회의에서만 쓰는 팀별 설정(조직도는 그대로). 부서마다 하나(팀 설정을 한 번 저장하면 모든 팀의 줄이 생긴다).
 * - label: 회의에서 부르는 이름(조직도 이름과 다를 때)
 * - order: 화면·문서에 쌓는 순서(작은 것이 위). 없으면 조직도 순서
 * - reporterId: 부서장 대신 쓰고 발표하는 사람(부서장 겸임 등) — 이름 옆에 부서장 대신 적히고, 팀장이 아니어도 주간 회의에 들어온다
 */
export const weeklyTeamSchema = z.object({
  id: z.string().min(1),
  deptId: z.string().min(1),
  label: z.string().default(''),
  order: z.number().int().nullish(),
  reporterId: z.string().default(''),
  /** 팀 이름 앞의 그림 글자 — 비면 이름에 든 낱말로 고른다(teamIcon) */
  icon: z.string().nullish().transform((v) => v ?? ''),
  updatedBy: z.string().default(''),
  updatedAt: z.string().default(''),
});
export type WeeklyTeam = z.infer<typeof weeklyTeamSchema>;

/** 팀 설정 창에서 고치는 값 */
export interface TeamSettingValue {
  deptId: string;
  label: string;
  reporterId: string;
  icon: string;
}
/** 창을 열 때 저장되어 있던 값 — order·updatedAt 은 저장한 적 없는 팀이면 null·'' */
export interface TeamSettingBase extends TeamSettingValue {
  order: number | null;
  updatedAt: string;
}
export type TeamSettingChange = TeamSettingValue & { order: number | null; baseUpdatedAt: string };

/**
 * 팀 설정 창에서 바뀐 줄만 고른다(base·next 모두 화면 순서대로).
 * 순서를 옮겼으면 모든 팀에 새 순서를 매기고(정하지 않은 팀은 뒤로 밀리므로), 안 옮겼으면 순서는 저장된 그대로 둔다.
 */
export function teamSettingChanges(base: readonly TeamSettingBase[], next: readonly TeamSettingValue[]): TeamSettingChange[] {
  const before = new Map(base.map((b) => [b.deptId, b]));
  const moved = base.map((b) => b.deptId).join('|') !== next.map((n) => n.deptId).join('|');
  const out: TeamSettingChange[] = [];
  next.forEach((n, i) => {
    const b = before.get(n.deptId);
    const row = { deptId: n.deptId, label: n.label.trim(), reporterId: n.reporterId, icon: n.icon.trim(), order: moved ? i : (b?.order ?? null), baseUpdatedAt: b?.updatedAt ?? '' };
    if (!b || row.order !== b.order || row.label !== b.label.trim() || row.reporterId !== b.reporterId || row.icon !== b.icon.trim()) out.push(row);
  });
  return out;
}

/** 팀 설정의 순서대로 다시 줄 세운다 — 순서를 정하지 않은 팀은 원래 순서(조직도)대로 뒤에 */
export function orderTeams<T extends { deptId: string }>(blocks: readonly T[], teams: readonly Pick<WeeklyTeam, 'deptId' | 'order'>[]): T[] {
  const orderOf = new Map(teams.map((t) => [t.deptId, t.order]));
  return blocks
    .map((b, i) => ({ b, key: orderOf.get(b.deptId) ?? 100000 + i }))
    .sort((x, y) => x.key - y.key)
    .map((x) => x.b);
}

/**
 * 저장 기록 — 팀 표를 저장할 때마다 한 줄(그때 저장된 내용 그대로). 화면에는 보이지 않는다.
 * 누가 내용을 지우거나 바꿨을 때 관리자·개발자가 DB 에서 되짚어 보는 용도
 */
export const weeklyLogSchema = z.object({
  id: z.string().min(1),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deptId: z.string().min(1),
  deptName: z.string().default(''),
  /** 그때 저장된 시트(JSON 글자) */
  sheet: z.string(),
  savedBy: z.string().default(''),
  savedByName: z.string().default(''),
  savedAt: z.string().default(''),
});
export type WeeklyLog = z.infer<typeof weeklyLogSchema>;

const pad = (n: number) => String(n).padStart(2, '0');
const toDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const toStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function addDays(date: string, n: number): string {
  const d = toDate(date);
  d.setDate(d.getDate() + n);
  return toStr(d);
}

/** 그 날이 든 주의 월요일 */
export function weekStartOf(date: string): string {
  const day = toDate(date).getDay(); // 0 = 일
  return addDays(date, day === 0 ? -6 : 1 - day);
}

export const shiftWeek = (weekStart: string, n: number) => addDays(weekStart, n * 7);

/** 그 달의 주들(월요일 날짜) — 월~금 가운데 하루라도 그 달에 든 주. 달이 화요일에 시작하면 앞 달 월요일의 주부터 */
export function weeksOfMonth(year: number, month: number): string[] {
  const first = `${year}-${pad(month)}-01`;
  const out: string[] = [];
  for (let w = weekStartOf(first); ; w = shiftWeek(w, 1)) {
    const inMonth = [0, 1, 2, 3, 4].some((n) => addDays(w, n).slice(0, 7) === first.slice(0, 7));
    if (inMonth) out.push(w);
    else if (w > first) break;
  }
  return out;
}

/** '12/28' */
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
/** '12/31(목)' */
export const dayText = (date: string) => `${md(date)}(${DAY_NAMES[toDate(date).getDay()]})`;
/** 월~금 '12/28~1/1' */
export const weekRangeText = (weekStart: string) => `${md(weekStart)}~${md(addDays(weekStart, 4))}`;

/**
 * 그 주에 결재를 올리는 날 — 금요일, 금요일이 쉬는 날이면 그 앞의 일하는 날(목 → 수 …).
 * 월~금이 모두 쉬는 날이면 null.
 */
export function reportDayOf(weekStart: string, isHoliday: (date: string) => boolean): string | null {
  for (let i = 4; i >= 0; i--) {
    const d = addDays(weekStart, i);
    if (!isHoliday(d)) return d;
  }
  return null;
}

export const weeklySheetId = (weekStart: string, deptId: string) => `WM-${weekStart.replace(/-/g, '')}-${deptId}`;
export const weeklyReportId = (weekStart: string) => `WR-${weekStart.replace(/-/g, '')}`;

interface DeptLike {
  id: string;
  name: string;
  parentId?: string | null;
  order?: number | null;
  headUserId?: string | null;
}

/** 화면·문서에 적을 팀 이름 — 끝의 '팀'은 뗀다('PMO팀' → 'PMO'). 팀 설정에서 이름을 정하면 그 이름이 먼저다 */
export function teamLabel(name: string): string {
  const full = name.trim();
  const cut = full.replace(/\s*팀$/, '');
  // 떼고 남는 것이 한 글자거나 숫자뿐이면('1팀', '스팀') 떼지 않는다
  return cut.length < 2 || /^\d+$/.test(cut) ? full : cut;
}

/** 팀 이름 앞에 붙일 그림 글자 — 이름에 든 낱말로 고른다(위에서부터 먼저 맞는 것) */
const TEAM_ICONS: ReadonlyArray<[RegExp, string]> = [
  [/연구|R&D|랩/i, '🔬'],
  [/경영|총무|인사|재무|회계/, '📋'],
  [/PMO|프로젝트|사업관리/i, '📊'],
  [/플랫폼|개발|엔지니어|데이터|\bIT\b|시스템/i, '💻'],
  [/솔루션|기획|컨설팅|전략/, '💡'],
  [/공정|생산|제조|품질|설비/, '🏭'],
  [/영업|도입|사업|마케팅|고객/, '💼'],
  [/디자인|콘텐츠|홍보/, '🎨'],
  [/지원/, '📋'],
];
const DEFAULT_TEAM_ICON = '📁';
/** names — 먼저 맞는 이름의 그림 글자(회의에서 부르는 이름, 조직도 이름 순으로 넘긴다) */
export function teamIcon(...names: string[]): string {
  for (const name of names) {
    const hit = TEAM_ICONS.find(([word]) => word.test(name));
    if (hit) return hit[1];
  }
  return DEFAULT_TEAM_ICON;
}

/** 조직도가 부서 목록에 없는 이름으로 임시로 만든 부서 — 표를 두지 않고 팀장 판단에도 쓰지 않는다 */
const isReal = (d: DeptLike) => !d.id.startsWith('dept:');

/**
 * 주간업무 표를 쓰는 조직 — 아래에 다른 부서가 없는 부서(팀·실·연구소 등), 조직도 순서대로.
 * 본부·위원회처럼 아래에 부서를 둔 조직은 그 아래 부서들이 쓴다.
 */
export function reportDepts<T extends DeptLike>(depts: readonly T[]): T[] {
  const real = depts.filter(isReal);
  const ids = new Set(real.map((d) => d.id));
  const kids = new Map<string, T[]>();
  const roots: T[] = [];
  for (const d of real) {
    if (d.parentId && ids.has(d.parentId)) kids.set(d.parentId, [...(kids.get(d.parentId) ?? []), d]);
    else roots.push(d);
  }
  const byOrder = (a: T, b: T) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ko');
  const out: T[] = [];
  const seen = new Set<string>();
  const walk = (d: T) => {
    if (seen.has(d.id)) return; // 돌고 도는 잘못된 자료에 멈추게
    seen.add(d.id);
    const children = (kids.get(d.id) ?? []).sort(byOrder);
    if (children.length === 0) out.push(d);
    else children.forEach(walk);
  };
  roots.sort(byOrder).forEach(walk);
  // 부서가 하나뿐인 회사 — 그 부서가 쓴다(위 규칙 그대로 잎이다). 맨 위 부서 혼자 아래 부서 없이 있는 경우도 같다
  return out;
}

/**
 * 팀장급 이상 — 부서장으로 지정된 사람, 그리고 아래에 다른 부서를 둔 조직(대표이사·본부·위원회 등)에 직접 속한 사람.
 * 사람의 소속은 인사정보의 부서 이름으로 찾는다.
 */
export function leaderIds(depts: readonly DeptLike[], users: readonly { id: string; dept?: string | null }[]): Set<string> {
  const real = depts.filter(isReal);
  const out = new Set<string>();
  for (const d of real) if (d.headUserId) out.add(d.headUserId);
  const upperNames = new Set(real.filter((d) => real.some((c) => c.parentId === d.id)).map((d) => d.name.trim()));
  for (const u of users) if (upperNames.has((u.dept ?? '').trim())) out.add(u.id);
  return out;
}

/**
 * 결재에 올리는 부서장이 맡은 조직 — 주간업무를 쓰는 팀들 위 조직(본부 등). 그 조직의 부서장이 올린다.
 * - 팀마다 위로 올라가며 부서장이 있는 첫 조직을 찾는다. 하나뿐인 맨 위 조직(대표이사 등)은 참조로 받는 쪽이라 올리는 쪽으로 치지 않는다.
 * - 그런 조직이 하나도 없으면(본부장 자리가 비었거나, 팀들이 맨 위 조직 바로 아래에 있거나, 팀만 있는 회사) 팀의 부서장 누구나 올린다.
 * 위 조직이 여럿이면(본부 여럿) 각 부서장이 회사 전체 표를 올릴 수 있다.
 */
export function submitterDepts<T extends DeptLike>(depts: readonly T[]): T[] {
  const real = depts.filter(isReal);
  const byId = new Map(real.map((d) => [d.id, d]));
  const teams = reportDepts(real);
  const tops = real.filter((d) => !d.parentId || !byId.has(d.parentId));
  // 참조로 받는 맨 위 조직 — topHeadId 와 같은 기준(맨 위가 하나일 때만). 그 조직이 직접 표를 쓰는 회사(부서가 하나)는 해당 없음
  const receiver = tops.length === 1 && !teams.includes(tops[0]) ? tops[0] : null;
  /** 위로 올라가며 부서장이 있는 첫 조직(참조로 받는 조직은 건너뛴다) */
  const headedAbove = (t: T): T | undefined => {
    const seen = new Set<string>([t.id]);
    for (let d = t.parentId ? byId.get(t.parentId) : undefined; d && !seen.has(d.id); d = d.parentId ? byId.get(d.parentId) : undefined) {
      if (d.headUserId && d !== receiver) return d;
      seen.add(d.id);
    }
    return undefined;
  };
  const uppers = [...new Set(teams.map(headedAbove).filter((d): d is T => Boolean(d)))];
  return uppers.length ? uppers : teams.filter((d) => d.headUserId && d !== receiver);
}

/**
 * 결재 문서의 참조자로 넣을 사람 — 맨 위 부서(대표이사 등)의 부서장. 올리는 사람 본인이면 없음.
 * 맨 위 부서가 여럿이면(본부 없이 팀만 나란히 있는 회사) 누구인지 정할 수 없으므로 넣지 않는다.
 */
export function topHeadId(depts: readonly DeptLike[], me: string): string | null {
  const tops = depts.filter((d) => isReal(d) && !d.parentId);
  if (tops.length !== 1) return null;
  const id = tops[0].headUserId ?? null;
  return id && id !== me ? id : null;
}

const BORDER = { t: 'thin', r: 'thin', b: 'thin', l: 'thin' } as const;
const HEAD_STYLE: CellStyle = { bold: true, bg: HEAD_BG, align: 'center', valign: 'middle', border: BORDER };
const BODY_STYLE: CellStyle = { align: 'left', valign: 'top', border: BORDER };

/** 열 너비를 정해진 값으로 — 팀마다 폭이 달라지면 결재 문서에서 한 표로 이어 붙일 수 없다 */
function withTeamWidths(s: Sheet): Sheet {
  return { ...s, colWidths: Object.fromEntries(s.cols.map((c) => [c, TEAM_COL_WIDTH])) };
}

/** 팀이 쓴 글 — 왼쪽(이번 주 업무 요약)과 오른쪽(다음 주 예정 업무). 칸 안에서 줄을 바꿔 쓴다 */
export interface TeamTexts {
  left: string;
  right: string;
  /** 글의 일부 꾸밈(굵게·기울임·취소선) — 없으면 꾸밈 없는 글 */
  leftMarks?: TextMark[];
  rightMarks?: TextMark[];
}

/**
 * 팀 표 — 머리 줄(이번 주 업무 요약 / 다음 주 예정 업무) 아래에 큰 칸 하나씩.
 * 화면은 글 두 덩이만 고치고(메모장처럼), 보여 줄 때와 결재 문서에 담을 때 이 표로 만든다.
 */
export function teamSheet(weekStart: string, texts: TeamTexts = { left: '', right: '' }): Sheet {
  const s = createSheet(2, TEAM_COLS);
  const [left, right] = s.cols;
  s.rows[0][left] = `${LEFT_HEAD} (${weekRangeText(weekStart)})`;
  s.rows[0][right] = `${RIGHT_HEAD} (${weekRangeText(shiftWeek(weekStart, 1))})`;
  s.rows[1][left] = texts.left;
  s.rows[1][right] = texts.right;
  for (const col of s.cols) {
    s.styles[`0:${col}`] = HEAD_STYLE;
    s.styles[`1:${col}`] = BODY_STYLE;
  }
  // 빈 칸도 쓸 자리가 보이게 — 글이 길면 칸이 글만큼 늘어난다
  s.rowHeights['1'] = BODY_MIN_HEIGHT;
  return withCellMarks(withCellMarks(withTeamWidths(s), 1, left, texts.leftMarks ?? []), 1, right, texts.rightMarks ?? []);
}

/** 머리 줄인가 — 왼쪽 칸이 '금주 업무 내역…' 이거나 오른쪽 칸이 '차주 업무 계획…'(예전 머리 글 포함) */
function isHeadRow(s: Sheet, r: number): boolean {
  const row = s.rows[r];
  const starts = (col: string, heads: readonly string[]) => heads.some((h) => String(row[col] ?? '').trim().startsWith(h));
  return starts(s.cols[0], LEFT_HEADS) || starts(s.cols[TEAM_COLS - 1], RIGHT_HEADS);
}

/**
 * 저장된 표에서 글 두 덩이를 꺼낸다 — 머리 줄은 빼고, 내용 줄이 여럿이면 줄바꿈으로 잇는다.
 * (저장 모양이 조금 달라도 글을 놓치지 않게: 열이 둘보다 많으면 넘는 열의 글은 오른쪽에 붙인다 — 그런 표의 꾸밈은 버린다)
 */
export function teamTexts(s: Sheet): TeamTexts {
  const body = s.rows.filter((_row, r) => !isHeadRow(s, r));
  const join = (lines: string[]) => lines.join('\n').replace(/\s+$/, '');
  // 보통 모양(머리 줄 + 내용 한 줄, 두 열)이면 꾸밈 구간도 함께 — 끝의 빈 글자를 떼므로 구간도 글 길이에 맞춘다
  if (s.cols.length === TEAM_COLS && s.rows.length === 2 && isHeadRow(s, 0)) {
    const side = (col: string) => {
      const text = String(s.rows[1][col] ?? '').replace(/\s+$/, '');
      return { text, marks: cellMarks(s, 1, col).map((m) => ({ ...m, e: Math.min(m.e, text.length) })).filter((m) => m.e > m.s) };
    };
    const [l, r] = [side(s.cols[0]), side(s.cols[1])];
    return { left: l.text, right: r.text, ...(l.marks.length ? { leftMarks: l.marks } : {}), ...(r.marks.length ? { rightMarks: r.marks } : {}) };
  }
  return {
    left: join(body.map((row) => String(row[s.cols[0]] ?? ''))),
    right: join(body.map((row) => s.cols.slice(1).map((c) => String(row[c] ?? '')).filter((v) => v.trim()).join('\n'))),
  };
}

/** 지난주 글에서 이번 주로 넘길 글 — 지난주 '다음 주 예정 업무'가 이번 주 왼쪽 칸으로(꾸밈도 함께) */
export function carryTexts(prev: TeamTexts): TeamTexts {
  return { left: prev.right, right: '', ...(prev.rightMarks?.length ? { leftMarks: prev.rightMarks } : {}) };
}

/** 쓴 글이 없는가 */
export const isBlankTeam = (t: TeamTexts) => !t.left.trim() && !t.right.trim();

export interface ReportBlock {
  /** 부서 이름 줄에 적을 글 — '💻 플랫폼엔지니어링 (홍길동 팀장)' */
  title: string;
  sheet: Sheet;
}

/** 결재 문서의 내용 글씨(pt) — 화면 기본(9pt)보다 1pt 작게, 좁은 종이 칸에 한 줄이 더 들어가게 */
const DOC_BODY_FONT_PT = 8;

/**
 * 결재 문서에 넣을 표 — 팀 표들을 세로로 이어 붙인다(팀마다 부서 이름 줄 하나 + 그 팀의 표).
 * 값·서식·병합·줄 높이·글 꾸밈을 줄 번호만 옮겨 담는다(수식은 계산된 값만). 열은 앞의 두 열.
 * 팀과 팀 사이에는 테두리 없는 빈 줄을 두고, 부서 이름 줄은 짙은 바탕으로 — 어느 칸이 어느 팀인지 한눈에 갈리게.
 */
/** 이어 붙인 표에서 팀 하나가 차지하는 줄 — 부서 이름 줄·머리 줄·내용 줄, 그리고 팀 사이의 빈 줄 */
const STACK_BODY_OFFSET = 2;
const STACK_STEP = 4;

/** 이어 붙인 표(stackReport)의 줄이 몇 번째 팀의 내용 줄인가 — 내용 줄이 아니면 -1. 팀 표가 머리 줄 + 내용 한 줄(teamSheet)일 때 */
export const reportTeamOfRow = (row: number): number => (row >= STACK_BODY_OFFSET && (row - STACK_BODY_OFFSET) % STACK_STEP === 0 ? (row - STACK_BODY_OFFSET) / STACK_STEP : -1);

export function stackReport(blocks: readonly ReportBlock[]): Sheet {
  const out = createSheet(0, TEAM_COLS);
  const cols = out.cols;
  const rich: Record<string, unknown> = {};
  for (const b of blocks) {
    if (out.rows.length) {
      out.rowHeights[String(out.rows.length)] = GAP_HEIGHT;
      out.rows.push(Object.fromEntries(cols.map((c) => [c, ''])));
    }
    const at = out.rows.length;
    out.rows.push(Object.fromEntries(cols.map((c, i) => [c, i === 0 ? b.title : ''])));
    out.merges.push({ startRow: at, startCol: 0, rowSpan: 1, colSpan: TEAM_COLS });
    for (const c of cols) out.styles[`${at}:${c}`] = { bold: true, bg: TITLE_BG, color: TITLE_COLOR, fontSize: 11, align: 'left', valign: 'middle', border: BORDER };
    const src = b.sheet;
    const base = at + 1;
    src.rows.forEach((row, r) => {
      out.rows.push(Object.fromEntries(cols.map((c, i) => [c, String(row[src.cols[i]] ?? '')])));
      cols.forEach((c, i) => {
        const st = src.styles[`${r}:${src.cols[i]}`];
        // 내용 줄(맨 위 머리 줄 아래)은 문서에서만 글씨를 조금 줄인다
        if (st) out.styles[`${base + r}:${c}`] = r === 0 ? st : { ...st, fontSize: DOC_BODY_FONT_PT };
        const marks = src.cellMeta[RICH_NS]?.[cellKey(r, src.cols[i])];
        if (marks) rich[cellKey(base + r, c)] = marks;
      });
      const h = src.rowHeights[String(r)];
      if (h) out.rowHeights[String(base + r)] = h;
    });
    for (const m of src.merges) {
      if (m.startCol >= TEAM_COLS) continue;
      out.merges.push({ startRow: base + m.startRow, startCol: m.startCol, rowSpan: m.rowSpan, colSpan: Math.min(m.colSpan, TEAM_COLS - m.startCol) });
    }
  }
  if (Object.keys(rich).length) out.cellMeta[RICH_NS] = rich;
  return withTeamWidths(out);
}
