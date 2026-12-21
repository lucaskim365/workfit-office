import type { SheetPayload } from './sheetModel';

/**
 * 발주서 확인란 — 맨 아래 표의 '날짜 | (발주자 날짜) | 수주 확인일 | (수주자가 적을 칸)' 줄.
 * 발주자 날짜는 기안자가 적은 글자가 아니라 언제나 결재가 끝난 날(최종 승인일)을 보이고(끝나기 전에는 비워 둔다),
 * 수주자가 손으로 적을 칸은 비어 있어도 줄표(—)를 그리지 않는다. 보기·인쇄에서만 바꾸고 문서 값은 그대로 둔다.
 */
// 띄어쓰기는 빼고 견준다 — 예전 문서는 '날  짜'처럼 글자 사이를 띄워 적었다
const DATE_LABEL = '날짜';
const ACCEPT_LABEL = '수주확인일';

/** 결재가 끝난 날 'YYYY년 M월 D일' — 끝나지 않았으면 빈 글자 */
export function approvedDateText(doc: { status: string; completedAt?: string | null }): string {
  if (doc.status !== '완료' || !doc.completedAt) return '';
  const d = new Date(doc.completedAt);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** 확인란 줄이 있는 표면 발주자 날짜를 approvedDate 로 바꾸고 그 줄의 빈 칸 줄표를 끈다. 없으면 그대로 */
export function withOrderConfirmDate(sheet: SheetPayload, approvedDate: string): SheetPayload {
  const text = (row: Record<string, string>, col: string) => String(row[col] ?? '').replace(/\s+/g, '');
  const r = sheet.rows.findIndex((row) => sheet.cols.some((c) => text(row, c) === DATE_LABEL) && sheet.cols.some((c) => text(row, c) === ACCEPT_LABEL));
  if (r < 0) return sheet;
  const row = sheet.rows[r];
  const dateCol = sheet.cols[sheet.cols.findIndex((c) => text(row, c) === DATE_LABEL) + 1];
  const rows = dateCol && text(row, dateCol) !== ACCEPT_LABEL ? sheet.rows.map((x, i) => (i === r ? { ...x, [dateCol]: approvedDate } : x)) : sheet.rows;
  return { ...sheet, rows, blankRows: [...(sheet.blankRows ?? []), r] };
}
