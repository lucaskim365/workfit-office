/**
 * 그룹웨어 새 항목(확인해야 할 신규 사항) 규칙 — 상단 그룹웨어 메뉴의 'N' 표시와 그룹웨어 패널 모듈별 숫자.
 * 각 모듈이 이미 가진 기록(결재 읽음·메일 안읽음·설문 참여)에서 도출하고 따로 저장하지 않는다.
 */
export type GwNewCounts = { approval: number; mail: number; survey: number };

/** 여러 목록에 겹친 id 를 한 번만 센다(같은 결재 문서가 여러 결재함에 있을 수 있다). */
export function countDistinct(lists: Iterable<string>[]): number {
  const all = new Set<string>();
  for (const list of lists) for (const id of list) all.add(id);
  return all.size;
}

/** 진행 중이면서 아직 참여하지 않은 설문 수. */
export function countOpenSurveysToAnswer(surveys: { id: string; status: string }[], participatedIds: string[]): number {
  const done = new Set(participatedIds);
  return surveys.filter((s) => s.status === 'ACTIVE' && !done.has(s.id)).length;
}

export function gwNewTotal(c: GwNewCounts): number {
  return c.approval + c.mail + c.survey;
}

/** 타일 숫자 — 0이면 표시하지 않는다. */
export function formatBadgeCount(n: number): string | undefined {
  if (n <= 0) return undefined;
  return n > 99 ? '99+' : String(n);
}
