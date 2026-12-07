import { z } from 'zod';

/**
 * 구축 일정 — 사업관리 › 구축 일정관리의 한 줄(구축 작업 한 건).
 * 인프라팀이 적고 임원이 본다. 회사·사업구분은 ID로 저장하고 이름은 화면에서 찾는다.
 * 설계: docs/superpowers/specs/2026-12-04-biz-build-schedule-design.md
 */
export const BUILD_STATUSES = ['plan', 'doing', 'done', 'delay'] as const;
export type BuildStatus = (typeof BUILD_STATUSES)[number];
export const BUILD_STATUS_LABEL: Record<BuildStatus, string> = {
  plan: '계획',
  doing: '진행 중',
  done: '완료',
  delay: '지연',
};

const text = () => z.preprocess((v) => v ?? '', z.string());

export const buildScheduleSchema = z.object({
  id: z.string().min(1),
  bizCategoryId: text(),
  clientCompanyId: text(),
  vendorCompanyId: text(),
  content: text(),
  startDate: text(),
  endDate: text(),
  status: z.preprocess((v) => v ?? 'plan', z.enum(BUILD_STATUSES)),
  note: text(),
  createdBy: text(),
  createdAt: text(),
  updatedBy: text(),
  updatedAt: text(),
});
export type BuildSchedule = z.infer<typeof buildScheduleSchema>;

export const newBuildScheduleId = () => `BLD-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** 저장 전 검사 — 오류 글 목록(비면 통과). */
export function validateBuildSchedule(s: BuildSchedule): string[] {
  const errs: string[] = [];
  if (!s.bizCategoryId) errs.push('사업구분을 고르세요.');
  if (!s.clientCompanyId) errs.push('도입기업을 고르세요.');
  if (!s.vendorCompanyId) errs.push('발주처를 고르세요.');
  if (!s.content.trim()) errs.push('구축 내용을 입력하세요.');
  if (!s.startDate) errs.push('시작일을 입력하세요.');
  if (!s.endDate) errs.push('종료일을 입력하세요.');
  if (s.startDate && s.endDate && s.endDate < s.startDate) errs.push('종료일이 시작일보다 앞섭니다.');
  return errs;
}

/** 종료일이 지났는데 완료가 아니다(종료일 당일은 아직 아님). */
export const isOverdue = (s: Pick<BuildSchedule, 'endDate' | 'status'>, today: string) =>
  !!s.endDate && s.status !== 'done' && s.endDate < today;

/** 표시 시작일 — 종료일이 그 날 이후인 줄만. 비면 전체. 종료일을 아직 안 적은 줄은 늘 보인다. */
export const visibleSchedules = (rows: BuildSchedule[], from: string) => (from ? rows.filter((r) => !r.endDate || r.endDate >= from) : rows);

/** 종료일이 시작일보다 앞선다(둘 다 적었을 때만). */
export const datesReversed = (s: Pick<BuildSchedule, 'startDate' | 'endDate'>) => !!s.startDate && !!s.endDate && s.endDate < s.startDate;

/** 사업구분 순서(모르면 뒤) → 도입기업 이름 → 시작일 → id */
export function sortSchedules(rows: BuildSchedule[], catOrder: Map<string, number>, clientName: (id: string) => string): BuildSchedule[] {
  const ord = (id: string) => catOrder.get(id) ?? Number.MAX_SAFE_INTEGER;
  return [...rows].sort(
    (a, b) =>
      ord(a.bizCategoryId) - ord(b.bizCategoryId) ||
      clientName(a.clientCompanyId).localeCompare(clientName(b.clientCompanyId), 'ko') ||
      a.startDate.localeCompare(b.startDate) ||
      a.id.localeCompare(b.id),
  );
}

/** 기본 표시 시작일 — 한 달 전 같은 날(그 달에 없는 날이면 말일). */
export function defaultDisplayFrom(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(py, pm, 0).getDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${py}-${pad(pm)}-${pad(Math.min(d, last))}`;
}

export const nameOf = (map: Map<string, string>, id: string) => map.get(id) ?? '-';
