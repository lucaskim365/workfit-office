import { isValidCalendarDate } from '@/domain/calendarEvent/calendarDate';

/**
 * 주차를 정하는 기준 요일(월=0 … 일=6) — 한 주(월~일)는 이 요일이 든 달의 주차가 된다.
 * 목요일(3) = 국제 표준(ISO 8601) 방식: 그 주 7일 중 4일 이상이 든 달. 한 달은 늘 1주차부터 4~5주.
 * 회사 기준이 다르면(예: 수요일=2) 이 값만 바꾼다.
 */
export const WEEK_ANCHOR_WEEKDAY = 3;

const toUtc = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

/**
 * 'YYYY-MM-DD' → 그 날이 든 주(월~일)의 몇 월 몇 주차 — 업무계획 주간·월간·내 주간·일정 창이 같이 쓴다.
 * 주의 기준 요일(WEEK_ANCHOR_WEEKDAY)이 든 달로 센다: 11/30(월)~12/6(일) 주는 목요일 12/3 이 12월이라 '12월 1주차'.
 * 그래서 달 첫머리·끝의 날짜는 앞뒤 달 주차가 될 수 있다(예: 2027-01-01 은 '2026년 12월 5주차').
 */
export function weekOfMonth(date: string): { year: number; month: number; week: number } | null {
  if (!isValidCalendarDate(date)) return null;
  const day = toUtc(date);
  const fromMonday = (day.getUTCDay() + 6) % 7; // 월=0 … 일=6
  const anchor = new Date(day.getTime() + (WEEK_ANCHOR_WEEKDAY - fromMonday) * 86_400_000);
  return {
    year: anchor.getUTCFullYear(),
    month: anchor.getUTCMonth() + 1,
    // 그 달의 기준 요일을 1일부터 세면 몇 번째인가
    week: Math.floor((anchor.getUTCDate() - 1) / 7) + 1,
  };
}

/** 'N월 N주차' — 표시용 */
export function weekOfMonthLabel(date: string): string {
  const w = weekOfMonth(date);
  return w ? `${w.month}월 ${w.week}주차` : '';
}
