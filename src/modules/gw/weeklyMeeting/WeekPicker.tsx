import { useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { weekRangeText, weekStartOf } from '@/domain/weeklyMeeting/engine';
import { DatePopup } from '@/shared/ui/form/DateInput';

/**
 * 주 고르기 — 지금 보는 주(연도와 기간)를 적은 단추. 누르면 달력이 떠서 달·해를 넘겨 날짜를 고르고, 그 날짜가 든 주로 옮긴다.
 * 달·해를 넘기는 동안에는 주가 바뀌지 않는다 — 날짜를 눌렀을 때 한 번만 옮긴다(넘길 때마다 표를 새로 읽지 않게).
 * 달력 창(DatePopup)은 날짜 입력칸에 값을 넣는 방식이라, 보이지 않는 입력칸을 단추 뒤에 깔아 둔다.
 */
export function WeekPicker({ week, onPick, disabled, className = '' }: { week: string; onPick: (weekStart: string) => void; disabled?: boolean; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 text-sm font-bold text-ink hover:bg-panel-alt disabled:opacity-40"
        title="달력에서 날짜를 골라 그 주로 옮깁니다"
        aria-label={`${week.slice(0, 4)}년 ${weekRangeText(week)} — 달력에서 주 고르기`}
      >
        <CalendarDays size={14} className="text-ink3" />
        <span className="text-xs font-semibold text-ink3">{week.slice(0, 4)}</span>
        {weekRangeText(week)}
      </button>
      <input
        ref={input}
        type="date"
        value={week}
        onChange={(e) => {
          if (e.target.value) onPick(weekStartOf(e.target.value));
        }}
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
      {open && !disabled && <DatePopup input={input} onClose={() => setOpen(false)} />}
    </span>
  );
}
