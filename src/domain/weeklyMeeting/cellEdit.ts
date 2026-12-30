/*
  주간 회의 칸 편집 — 팀 표의 왼쪽·오른쪽 칸 글을 다루는 계산(화면 없이 테스트할 수 있게 여기 둔다).
*/
import type { TextMark } from '@/lib/sheet/core';
import type { TeamTexts } from './engine';

export type TeamSide = 'left' | 'right';
/** 열 번호 → 칸 */
export const SIDES: readonly TeamSide[] = ['left', 'right'];

/** 한 칸의 글과 꾸밈 구간 */
export interface CellText {
  text: string;
  marks: TextMark[];
}

export const sideText = (t: TeamTexts, side: TeamSide): CellText =>
  side === 'left' ? { text: t.left, marks: t.leftMarks ?? [] } : { text: t.right, marks: t.rightMarks ?? [] };

/** 한 칸만 바꾼 팀 글 */
export function withSide(t: TeamTexts, side: TeamSide, next: CellText): TeamTexts {
  const l = side === 'left' ? next : sideText(t, 'left');
  const r = side === 'right' ? next : sideText(t, 'right');
  return { left: l.text, right: r.text, ...(l.marks.length ? { leftMarks: l.marks } : {}), ...(r.marks.length ? { rightMarks: r.marks } : {}) };
}

export const sameText = (a: CellText, b: CellText) => a.text === b.text && JSON.stringify(a.marks) === JSON.stringify(b.marks);

/**
 * 다른 사람이 그사이 같은 팀 표를 저장했을 때 — 그 사람 글(theirs) 위에 내 칸(next)만 얹는다.
 * clean: 내 칸이 내가 볼 때(seen)와 그대로면 true — 서로 다른 칸을 쓴 것이라 묻지 않고 저장해도 된다.
 * false 면 같은 칸을 둘이 고친 것 — 덮어쓸지 물어야 한다(덮어써도 반대쪽 칸은 그 사람 글 그대로).
 */
export function mergeCell(theirs: TeamTexts, side: TeamSide, next: CellText, seen: CellText): { texts: TeamTexts; clean: boolean } {
  return { texts: withSide(theirs, side, next), clean: sameText(sideText(theirs, side), seen) };
}
