import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Home } from 'lucide-react';

/**
 * 사업관리 화면 틀 — 상자(카드) 없이 흰 바탕 위에 머리말 → 도구 줄 → 표가 이어진다.
 * 바탕·바깥 여백은 AppShell 이 /biz/ 화면에 준다.
 */

/** 머리말 — 경로(사업관리 › 그룹 › 화면) + 제목 + 오른쪽 단추. desc 는 화면에 쓰지 않고 제목에 올리면 보이는 도움말로만. */
export function BizHead({ group, title, desc, actions }: { group: string; title: string; desc?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 pb-3">
      <nav className="flex items-center gap-1.5 text-[0.6875rem] text-ink3">
        <Home size={12} />
        <span className="font-medium text-teal">사업관리</span>
        <span>›</span>
        <span>{group}</span>
        <span>›</span>
        <span className="font-medium text-ink2">{title}</span>
      </nav>
      <div className="flex items-center justify-between gap-3">
        <h1 title={desc} className="text-[1.0625rem] font-bold tracking-tight text-ink">{title}</h1>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/**
 * 목록 — 도구 줄(건수 · 거르기 · 오른쪽 단추) + 표 + 바닥(페이지). 테두리 상자 없이 위아래 선으로만 나눈다.
 * title 은 화면 제목과 겹쳐 보이지 않는다(읽기 도구용 이름으로만).
 */
export function BizListCard({ title, count, toolbar, actions, footer, children }: {
  title?: string;
  count: ReactNode;
  toolbar?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-h-0 min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border py-2.5">
        <span className="text-[0.75rem] text-ink2">{count}</span>
        {toolbar && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{toolbar}</div>}
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
      <div className="overflow-x-auto bg-panel">{children}</div>
      {footer && <div className="flex items-center justify-between border-t border-border py-2">{footer}</div>}
    </section>
  );
}

/** 도구 줄의 거르기 칸 — 이름표를 칸 왼쪽에 붙인다. width 는 칸 너비(Tailwind w-*). */
export function BizFilter({ label, width = 'w-32', children }: { label: string; width?: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-1.5 text-[0.6875rem] text-ink3">
      <span className="whitespace-nowrap">{label}</span>
      <span className={`${width} [&_input]:h-8 [&_input]:text-[0.75rem] [&_select]:h-8 [&_select]:text-[0.75rem]`}>{children}</span>
    </label>
  );
}

/** 요약 숫자 줄 — 상자 없이 세로선으로 나눈 한 줄. */
export function BizStats({ children }: { children: ReactNode }) {
  return <div className="mb-3 grid grid-cols-2 border-y border-border lg:grid-cols-4 [&>*]:border-r [&>*]:border-border [&>*:last-child]:border-r-0">{children}</div>;
}

/** 칸 사이 세로 구분선(border-r) — 줄의 마지막 칸은 목록 상자 테두리와 겹치지 않게 뺀다. */
export const bizTh = 'border-y border-r border-border bg-panel-alt px-3 py-2.5 text-[0.6875rem] font-medium whitespace-nowrap text-ink2 last:border-r-0';
export const bizTd = 'border-b border-r border-border px-3 py-2.5 text-[0.75rem] whitespace-nowrap last:border-r-0';

export const PAGE_SIZES = [10, 20, 50];

/** 페이지 나누기 — n개씩 보기 + 범위 + 쪽 번호. */
export function BizPager({
  total,
  page,
  pageSize,
  onPage,
  onPageSize,
}: {
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const btn = 'grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-[0.6875rem] font-medium transition-colors disabled:opacity-40';
  return (
    <>
      <div className="flex items-center gap-2 text-[0.6875rem] text-ink3">
        <select
          value={pageSize}
          onChange={(e) => onPageSize(Number(e.target.value))}
          className="h-7 rounded-md border border-border-hi bg-panel px-2 text-[0.6875rem] text-ink2 outline-none"
        >
          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}개씩 보기</option>)}
        </select>
        <span>{from}–{to} / {total}</span>
      </div>
      <div className="flex items-center gap-1">
        <button className={`${btn} text-ink3 hover:bg-panel-alt`} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="이전 쪽">
          <ChevronLeft size={13} />
        </button>
        {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
          <button key={p} className={`${btn} ${p === page ? 'bg-teal text-white' : 'text-ink2 hover:bg-panel-alt'}`} onClick={() => onPage(p)}>
            {p}
          </button>
        ))}
        <button className={`${btn} text-ink3 hover:bg-panel-alt`} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="다음 쪽">
          <ChevronRight size={13} />
        </button>
      </div>
    </>
  );
}

/** 표의 빈 줄/불러오는 중. */
export function BizEmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-12 text-center text-[0.75rem] text-ink3">{children}</td>
    </tr>
  );
}
