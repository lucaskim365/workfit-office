import { Info } from 'lucide-react';
import { isCutOver, isYearPublished, unpublishedNotice } from '@/domain/holiday/publicHoliday';
import { useHolidayYearStatuses } from './useHolidays';

/**
 * 아직 공휴일이 공개되지 않은 연도 안내 — 새 표로 전환된 뒤에만, 미공개 연도마다 한 줄.
 * 작은 회색 안내(경고 아님).
 */
export function UnpublishedYearNotice({ years, className = '' }: { years: string[]; className?: string }) {
  const { data: statuses = [] } = useHolidayYearStatuses();
  if (!isCutOver(statuses)) return null;
  const missing = [...new Set(years)].filter((y) => /^\d{4}$/.test(y) && !isYearPublished(statuses, y));
  if (missing.length === 0) return null;
  return (
    <div className={`flex flex-col gap-0.5 ${className}`}>
      {missing.map((y) => (
        <p key={y} className="flex items-center gap-1.5 text-[0.71875rem] text-ink3">
          <Info size={12} className="shrink-0" />
          {unpublishedNotice(y)}
        </p>
      ))}
    </div>
  );
}
