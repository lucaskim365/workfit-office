/**
 * 쉬는 날(공휴일·대체공휴일) 날짜 모음 — 공휴일 목록(천문연 동기화, 연도마다 전체가 들어온다) 중 대상 연도 것만.
 * 코드에 적어 둔 공휴일로 채우지 않는다(2026-11-30 천문연 동기화로 전환 — 설계 2026-11-30-holiday-kasi-sync-design.md).
 */
export function holidayDateSet(dbHolidays: ReadonlyArray<{ date: string }>, years: ReadonlyArray<string>): Set<string> {
  return new Set(dbHolidays.map((h) => h.date).filter((d) => years.includes(d.slice(0, 4))));
}

/** from ~ to 가 걸친 해 */
export function yearsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y += 1) out.push(String(y));
  return out;
}
