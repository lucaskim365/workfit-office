import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { PAGE_SIZES, clampPage, pageCount, pageWindow } from '@/shared/lib/paging';

/**
 * 쪽 나누기 — 왼쪽 'n개씩 보기 · 범위', 오른쪽(또는 가운데) 쪽 번호. 목록 화면 공통.
 * 쪽 번호는 10개씩 묶어 보이고, « » 로 앞뒤 묶음, ‹ › 로 한 쪽씩 옮긴다.
 */
export function Pager({
  total,
  page,
  pageSize,
  onPage,
  onPageSize,
  compact = false,
  className = '',
}: {
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize?: (n: number) => void;
  /** 좁은 칸 — 'n개씩 보기·범위' 없이 쪽 번호만 5개씩 가운데에 */
  compact?: boolean;
  className?: string;
}) {
  const p = clampPage(page, total, pageSize);
  const last = pageCount(total, pageSize);
  const from = total === 0 ? 0 : (p - 1) * pageSize + 1;
  const to = Math.min(total, p * pageSize);
  const { pages, prevBlock, nextBlock } = pageWindow(p, total, pageSize, compact ? 5 : 10);
  const btn = 'grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-[0.6875rem] font-medium transition-colors disabled:opacity-30 disabled:cursor-default';
  const arrow = `${btn} text-ink3 hover:bg-panel-alt`;
  return (
    <div className={`flex items-center gap-3 ${compact ? 'justify-center' : 'justify-between'} ${className}`}>
      {!compact && <div className="flex items-center gap-2 text-[0.6875rem] text-ink3">
        {onPageSize && (
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
            className="h-7 rounded-md border border-border-hi bg-panel px-2 text-[0.6875rem] text-ink2 outline-none"
          >
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}개씩 보기</option>)}
          </select>
        )}
        <span className="tabular-nums">{from}–{to} / {total}</span>
      </div>}
      <div className="flex items-center gap-1">
        <button className={arrow} disabled={prevBlock === null} onClick={() => prevBlock && onPage(prevBlock)} aria-label="앞 쪽 묶음">
          <ChevronsLeft size={13} />
        </button>
        <button className={arrow} disabled={p <= 1} onClick={() => onPage(p - 1)} aria-label="이전 쪽">
          <ChevronLeft size={13} />
        </button>
        {pages.map((n) => (
          <button
            key={n}
            className={`${btn} tabular-nums ${n === p ? 'bg-teal text-white' : 'text-ink2 hover:bg-panel-alt'}`}
            onClick={() => onPage(n)}
            aria-current={n === p ? 'page' : undefined}
          >
            {n}
          </button>
        ))}
        <button className={arrow} disabled={p >= last} onClick={() => onPage(p + 1)} aria-label="다음 쪽">
          <ChevronRight size={13} />
        </button>
        <button className={arrow} disabled={nextBlock === null} onClick={() => nextBlock && onPage(nextBlock)} aria-label="뒤 쪽 묶음">
          <ChevronsRight size={13} />
        </button>
      </div>
    </div>
  );
}
