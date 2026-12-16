/** 쪽 나누기 계산 — 목록 화면 공통(쪽 번호는 1부터). */

/** 고를 수 있는 'n개씩 보기' */
export const PAGE_SIZES = [10, 20, 50] as const;

/** 쪽 수 — 비어 있어도 1쪽 */
export const pageCount = (total: number, size: number): number => Math.max(1, Math.ceil(total / Math.max(1, size)));

/** 범위를 벗어난 쪽 번호를 1 ~ 마지막 쪽 안으로 */
export const clampPage = (page: number, total: number, size: number): number =>
  Math.min(Math.max(1, Math.floor(page) || 1), pageCount(total, size));

/** 그 쪽에 보일 항목 */
export const pageSlice = <T,>(list: readonly T[], page: number, size: number): T[] => {
  const p = clampPage(page, list.length, size);
  return list.slice((p - 1) * size, p * size);
};

/** 목록의 몇 번째(0부터) 항목이 들어 있는 쪽 */
export const pageOfIndex = (index: number, size: number): number => Math.floor(Math.max(0, index) / Math.max(1, size)) + 1;

/**
 * 아래에 늘어놓을 쪽 번호 — 10개씩 묶음(1~10, 11~20 …). 지금 쪽이 든 묶음을 보여 준다.
 * 이전/다음 묶음이 있으면 그 묶음의 첫 쪽·끝 쪽을 함께 돌려 « » 이동에 쓴다.
 */
export function pageWindow(page: number, total: number, size: number, block = 10): { pages: number[]; prevBlock: number | null; nextBlock: number | null } {
  const last = pageCount(total, size);
  const p = clampPage(page, total, size);
  const start = Math.floor((p - 1) / block) * block + 1;
  const end = Math.min(last, start + block - 1);
  return {
    pages: Array.from({ length: end - start + 1 }, (_, i) => start + i),
    prevBlock: start > 1 ? start - 1 : null,
    nextBlock: end < last ? end + 1 : null,
  };
}
