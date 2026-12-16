import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { holidayRepo } from '@/data/holiday/holiday.repo';
import { syncPublicHolidays } from '@/data/holiday/holidaySync.gateway';

export const HOLIDAYS_QUERY_KEY = ['holidays'];
export const HOLIDAY_YEARS_QUERY_KEY = ['holidayYears'];

/** 공휴일 목록 — 연도를 주면 그 연도만 */
export function useHolidays(year?: string) {
  return useQuery({
    queryKey: [...HOLIDAYS_QUERY_KEY, year ?? 'all'],
    queryFn: () => holidayRepo.list(year),
  });
}

/** 휴일 날짜 모음('YYYY-MM-DD') — 법정·대체·회사 지정·임시 공휴일 모두(업무계획에서 빨간 날로 보이는 날) */
export function useHolidayDates(): ReadonlySet<string> {
  const { data } = useHolidays();
  return useMemo(() => new Set((data ?? []).map((h) => h.date)), [data]);
}

/** 연도별 동기화 상태 — 아직 공개되지 않은 연도 안내에 쓴다 */
export function useHolidayYearStatuses() {
  return useQuery({
    queryKey: HOLIDAY_YEARS_QUERY_KEY,
    queryFn: () => holidayRepo.yearStatuses(),
  });
}

/** 지금 동기화 — 천문연에서 다시 받아 온다 */
export function useSyncPublicHolidays() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (year?: string) => syncPublicHolidays(year),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: HOLIDAYS_QUERY_KEY });
      qc.invalidateQueries({ queryKey: HOLIDAY_YEARS_QUERY_KEY });
    },
  });
}
