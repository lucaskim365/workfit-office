import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { weekRangeText, weekStartOf, weeksOfMonth } from '@/domain/weeklyMeeting/engine';
import { calendarToday } from '@/domain/calendarEvent/calendarDate';

/** 창을 열 때 보여 줄 달 — 보는 주의 월요일이 든 달 */
const monthOf = (week: string) => ({ year: Number(week.slice(0, 4)), month: Number(week.slice(5, 7)) });
const shiftMonth = (v: { year: number; month: number }, n: number) => {
  const d = new Date(v.year, v.month - 1 + n, 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
};

/**
 * 주 고르기 — 지금 보는 주(연도와 기간)를 적은 단추. 누르면 그 달의 주(월~금)가 한 줄씩 나오는 창이 뜬다.
 * 달·해를 넘기는 동안에는 주가 바뀌지 않는다 — 주를 눌렀을 때 한 번만 옮긴다(넘길 때마다 표를 새로 읽지 않게).
 */
export function WeekPicker({ week, onPick, disabled }: { week: string; onPick: (weekStart: string) => void; disabled?: boolean }) {
  const [view, setView] = useState<{ year: number; month: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const thisWeek = weekStartOf(calendarToday());
  const open = Boolean(view) && !disabled;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setView(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setView(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const navBtn = 'grid h-7 w-7 place-items-center rounded-md hover:bg-panel-alt';
  return (
    // data-weekly-keep — 이 안을 눌러도 표의 칸 선택이 풀리지 않는다
    <span ref={box} data-weekly-keep className="relative inline-flex">
      <button
        type="button"
        onClick={() => setView(view ? null : monthOf(week))}
        disabled={disabled}
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 text-sm font-bold text-ink hover:bg-panel-alt disabled:opacity-40"
        title="다른 주 고르기"
        aria-label={`${week.slice(0, 4)}년 ${weekRangeText(week)} — 다른 주 고르기`}
      >
        <CalendarDays size={14} className="text-ink3" />
        <span className="text-xs font-semibold text-ink3">{week.slice(0, 4)}</span>
        {weekRangeText(week)}
      </button>
      {open && view && (
        <div role="dialog" aria-label="주 선택" className="absolute left-1/2 top-full z-30 mt-1 w-56 -translate-x-1/2 rounded-xl border border-border bg-panel p-2.5 shadow-xl">
          <div className="mb-1.5 flex items-center">
            <button type="button" aria-label="이전 해" title="이전 해" onClick={() => setView(shiftMonth(view, -12))} className={`${navBtn} text-ink3`}>
              <ChevronsLeft size={15} />
            </button>
            <button type="button" aria-label="이전 달" title="이전 달" onClick={() => setView(shiftMonth(view, -1))} className={`${navBtn} text-ink2`}>
              <ChevronLeft size={15} />
            </button>
            <span className="flex-1 text-center text-[0.8125rem] font-bold text-ink">
              {view.year}년 {view.month}월
            </span>
            <button type="button" aria-label="다음 달" title="다음 달" onClick={() => setView(shiftMonth(view, 1))} className={`${navBtn} text-ink2`}>
              <ChevronRight size={15} />
            </button>
            <button type="button" aria-label="다음 해" title="다음 해" onClick={() => setView(shiftMonth(view, 12))} className={`${navBtn} text-ink3`}>
              <ChevronsRight size={15} />
            </button>
          </div>
          <div className="flex flex-col gap-0.5">
            {weeksOfMonth(view.year, view.month).map((w) => (
              <button
                key={w}
                type="button"
                aria-current={w === week ? 'true' : undefined}
                onClick={() => {
                  setView(null);
                  if (w !== week) onPick(w);
                }}
                className={`flex h-8 items-center justify-between rounded-lg px-3 text-[0.8125rem] font-semibold ${w === week ? 'bg-teal text-white' : 'text-ink hover:bg-panel-alt'}`}
              >
                {weekRangeText(w)}
                {w === thisWeek && <span className={`text-[0.6875rem] font-bold ${w === week ? 'text-white/90' : 'text-teal'}`}>이번 주</span>}
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex justify-end border-t border-border pt-1.5">
            <button
              type="button"
              onClick={() => {
                setView(null);
                if (thisWeek !== week) onPick(thisWeek);
              }}
              className="rounded-md px-2.5 py-1 text-[0.71875rem] font-bold text-teal hover:bg-teal/10"
            >
              이번 주로
            </button>
          </div>
        </div>
      )}
    </span>
  );
}
