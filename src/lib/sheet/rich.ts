/**
 * 칸 글의 부분 꾸밈 — 한 칸 안에서 글의 일부만 굵게·기울임·취소선.
 * 칸 값(rows)은 꾸밈 없는 글 그대로 두고(검색·엑셀·이월이 그대로 된다), 꾸밈 구간만 cellMeta 의 RICH_NS 이름공간에 둔다.
 * 보기(SheetView)가 이 구간대로 그린다. 수식 칸·숫자 서식 칸에는 쓰지 않는다
 */
import { cellKey, type Sheet } from './model';

/** cellMeta 이름공간 — 저장 데이터의 키이므로 바꾸지 말 것 */
export const RICH_NS = 'sheet.rich';

/** 꾸밈 구간 — 글의 s 번째 글자부터 e 번째 글자 앞까지 */
export interface TextMark {
  s: number;
  e: number;
  b?: true;
  i?: true;
  x?: true;
}

/** 꾸밈이 같은 글 조각 */
export interface TextRun {
  text: string;
  b: boolean;
  i: boolean;
  x: boolean;
}

const FLAGS = ['b', 'i', 'x'] as const;

/** 저장된 값을 쓸 수 있는 구간으로 — 글 길이 밖은 잘라 내고, 빈 구간·꾸밈 없는 구간은 버린다 */
export function normalizeMarks(raw: unknown, length: number): TextMark[] {
  if (!Array.isArray(raw)) return [];
  const out: TextMark[] = [];
  for (const m of raw as Partial<TextMark>[]) {
    if (!m || typeof m.s !== 'number' || typeof m.e !== 'number') continue;
    const s = Math.max(0, Math.floor(m.s));
    const e = Math.min(length, Math.floor(m.e));
    if (e <= s || !FLAGS.some((f) => m[f])) continue;
    out.push({ s, e, ...(m.b ? { b: true } : {}), ...(m.i ? { i: true } : {}), ...(m.x ? { x: true } : {}) });
  }
  return out;
}

/** 칸의 꾸밈 구간 — 없으면 빈 배열 */
export function cellMarks(s: Sheet, r: number, col: string): TextMark[] {
  const raw = s.cellMeta[RICH_NS]?.[cellKey(r, col)];
  return raw ? normalizeMarks(raw, String(s.rows[r]?.[col] ?? '').length) : [];
}

/** 칸의 꾸밈 구간을 정한다 — 비면 지운다 */
export function withCellMarks(s: Sheet, r: number, col: string, marks: readonly TextMark[]): Sheet {
  const rec = { ...(s.cellMeta[RICH_NS] ?? {}) };
  if (marks.length) rec[cellKey(r, col)] = marks;
  else delete rec[cellKey(r, col)];
  const cellMeta = { ...s.cellMeta };
  if (Object.keys(rec).length) cellMeta[RICH_NS] = rec;
  else delete cellMeta[RICH_NS];
  return { ...s, cellMeta };
}

/** 글을 꾸밈이 같은 조각들로 나눈다(겹친 구간은 합쳐진다) */
export function textRuns(text: string, marks: readonly TextMark[]): TextRun[] {
  const cuts = new Set([0, text.length]);
  for (const m of marks) {
    cuts.add(Math.min(text.length, Math.max(0, m.s)));
    cuts.add(Math.min(text.length, Math.max(0, m.e)));
  }
  const at = [...cuts].sort((a, b) => a - b);
  const runs: TextRun[] = [];
  for (let k = 0; k + 1 < at.length; k++) {
    const [s, e] = [at[k], at[k + 1]];
    const on = (f: (typeof FLAGS)[number]) => marks.some((m) => m[f] && m.s <= s && m.e >= e);
    runs.push({ text: text.slice(s, e), b: on('b'), i: on('i'), x: on('x') });
  }
  return runs;
}

/** 조각들을 글과 꾸밈 구간으로 — textRuns 의 반대. 꾸밈이 같은 이웃 조각은 한 구간으로 */
export function marksOfRuns(runs: readonly TextRun[]): { text: string; marks: TextMark[] } {
  let text = '';
  const marks: TextMark[] = [];
  for (const run of runs) {
    const s = text.length;
    text += run.text;
    if (!run.text || !(run.b || run.i || run.x)) continue;
    const last = marks[marks.length - 1];
    if (last && last.e === s && Boolean(last.b) === run.b && Boolean(last.i) === run.i && Boolean(last.x) === run.x) last.e = text.length;
    else marks.push({ s, e: text.length, ...(run.b ? { b: true } : {}), ...(run.i ? { i: true } : {}), ...(run.x ? { x: true } : {}) });
  }
  return { text, marks };
}
