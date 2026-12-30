/**
 * 부서장 미지정 부서의 부서장 고르기(조직도 '직속 상급자' 계산용).
 * 1) 직책이 팀장·본부장·소장·대표인 사람(겸직이면 그 부서에서의 직책) 2) 없으면 본직 소속원 중 직급 최상위.
 * 겸직자는 직급만으로는 고르지 않는다 — 다른 부서 임원이 겸직으로 들어와 있다고 그 부서장이 되면 안 된다.
 */
export interface DeptMemberLike {
  id: string;
  position: string;
  jobTitle?: string;
  isConcurrent?: boolean;
}

/**
 * 부서장 직책 — 조직 동기화(orgSync)·결재(팀장 전결)·일정이 이 목록을 본다(조직도 화면의 정렬은 자기 목록을 따로 쓴다).
 * 팀 단위 부서장: 팀장, 그리고 연구소의 소장처럼 팀장 자리에 있는 직책.
 */
export const TEAM_HEAD_TITLES: readonly string[] = ['팀장', '소장'];
/** 부서장으로 보는 직책 모두 — 팀 단위 + 본부장·위원장 */
export const DEPT_HEAD_TITLES: readonly string[] = [...TEAM_HEAD_TITLES, '본부장', '위원장'];
export const isTeamHeadTitle = (title?: string | null) => TEAM_HEAD_TITLES.includes((title ?? '').trim());
export const isDeptHeadTitle = (title?: string | null) => DEPT_HEAD_TITLES.includes((title ?? '').trim());

const LEADER_TITLES = [...TEAM_HEAD_TITLES, '본부장', '대표'];

export function pickDeptHeadId(members: DeptMemberLike[], rankOf: (position: string) => number): string | null {
  const leader = members.find((m) => LEADER_TITLES.some((t) => m.jobTitle?.includes(t)));
  if (leader) return leader.id;
  const primary = members.filter((m) => !m.isConcurrent);
  if (primary.length === 0) return null;
  return primary.slice().sort((a, b) => rankOf(a.position) - rankOf(b.position))[0].id;
}

/**
 * 조직도 '직속 상급자' 표시 글.
 * 부서장이 따로 없는 위원회 소속이면 그 위 상급자가 위원장 역할이다 — 계정 이름은 드러내지 않고 '위원장'만 보인다.
 */
export function managerLabel(
  user: { deptName: string; ownDeptHasOtherHead: boolean },
  mgr: { name: string; position?: string; jobTitle?: string } | null,
): string {
  if (!mgr) return '—';
  if (user.deptName.includes('위원회') && !user.ownDeptHasOtherHead) return '위원장';
  return `${mgr.name} (${mgr.position || mgr.jobTitle || '부서장'})`;
}
