import type { Holiday } from './schema';

/**
 * 공휴일 — 한국천문연구원 특일 정보 API에서 받아 온 공휴일(새 표 `publicHolidays`)과
 * 전환 전 예전 표(`holidays`)를 다루는 순수 규칙.
 * 설계: docs/superpowers/specs/2026-11-30-holiday-kasi-sync-design.md
 */

/** 천문연 공휴일 한 날짜(같은 날 둘 이상이면 이름을 `·`로 이은 한 건) */
export interface PublicHoliday {
  date: string; // YYYY-MM-DD
  name: string;
}

/** 연도별 동기화 상태 — count 0이면 아직 공개되지 않은 연도 */
export interface PublicHolidayYear {
  year: string; // YYYY
  count: number;
  syncedAt: string;
}

/** 천문연 공휴일 → 화면·계산에서 쓰는 공휴일 */
export function toHoliday(p: PublicHoliday): Holiday {
  return {
    id: p.date.replace(/-/g, ''),
    date: p.date,
    name: p.name,
    type: p.name.includes('대체') ? 'substitute' : 'legal',
    isPaid: true,
    isRecurring: false,
  };
}

/**
 * 예전 표(전환 전) 읽기 — 반복 공휴일을 각 연도로 옮기고, 비반복은 그 연도들에 든 것만 남긴 뒤
 * **날짜당 한 건**(먼저 온 것)만 남긴다. 반복 공휴일이 두 벌 들어 있어도(CAPS `md_…` + 불러오기 `hol-…`) 한 번만 보인다.
 */
export function mergeLegacyHolidays(items: Holiday[], years: string[]): Holiday[] {
  const byDate = new Map<string, Holiday>();
  for (const item of items) {
    const dates = item.isRecurring
      ? years.map((y) => `${y}-${item.date.slice(-5)}`)
      : years.includes(item.date.slice(0, 4)) ? [item.date] : [];
    for (const date of dates) {
      if (!byDate.has(date)) byDate.set(date, { ...item, id: item.isRecurring ? `${item.id}-${date.slice(0, 4)}` : item.id, date });
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 동기화된 연도가 하나라도 있으면 새 표로 전환한다 */
export function isCutOver(years: readonly PublicHolidayYear[]): boolean {
  return years.length > 0;
}

/** 그 연도가 공개(동기화되어 1건 이상)됐는지 */
export function isYearPublished(years: readonly PublicHolidayYear[], year: string): boolean {
  return years.some((y) => y.year === year && y.count > 0);
}

export function unpublishedNotice(year: string): string {
  return `${year}년 공휴일은 아직 공개되지 않았어요. 공개되면 자동으로 반영돼요.`;
}
