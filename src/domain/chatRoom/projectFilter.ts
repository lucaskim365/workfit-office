import type { ChatRoom } from './schema';
import { isProjectRoom } from './roomKinds';
import { PL_ROLES, roomPlRoleList } from './projectRoles';

/** 내 역할로 고르는 칩 — 본부장은 어느 방에서나 본부장이라 고를 것이 없다 */
export const MY_ROLES = [...PL_ROLES, 'member'] as const;
export type MyRole = (typeof MY_ROLES)[number];

/** [과제] 안에서 한 번 더 고르는 조건 — 내가 맡은 역할, 사업 연도 */
export interface ProjectFilter {
  /** 켠 역할 중 하나라도 맞는 방. 비었으면 모두 */
  roles: MyRole[];
  /** '' = 전체 연도, NO_YEAR = 연도를 안 정한 방, 그 밖은 '2027' 같은 연도 */
  year: string;
}
export const NO_YEAR = 'none';
export const PROJECT_FILTER_ALL: ProjectFilter = { roles: [], year: '' };

type FilterRoom = Pick<ChatRoom, 'type' | 'members' | 'plId' | 'midPlId' | 'devPlId' | 'bizYear'>;

/** 고를 수 있는 연도 — 최근 연도부터. 연도를 안 정한 방이 섞여 있으면 NO_YEAR 를 끝에. 정한 방이 없으면 빈 목록(고를 게 없다) */
export function projectYearsOf(rooms: FilterRoom[]): string[] {
  const projects = rooms.filter(isProjectRoom);
  const years = [...new Set(projects.map((r) => r.bizYear).filter(Boolean))].sort().reverse();
  if (years.length && projects.some((r) => !r.bizYear)) years.push(NO_YEAR);
  return years;
}

export function matchesProjectFilter(room: FilterRoom, f: ProjectFilter, me: string): boolean {
  // 여러 역할을 맡았으면 그중 하나만 맞아도 된다
  const mine: readonly MyRole[] = roomPlRoleList(room)[me] ?? ['member'];
  if (f.roles.length && !f.roles.some((r) => mine.includes(r))) return false;
  if (!f.year) return true;
  return f.year === NO_YEAR ? !room.bizYear : room.bizYear === f.year;
}

/** 방 정보에서 고를 사업 연도 — 3년 전부터 2년 뒤까지, 이미 정한 연도(keep)는 범위 밖이어도 넣는다 */
export function bizYearChoices(thisYear: number, keep = ''): string[] {
  const years = Array.from({ length: 6 }, (_, i) => String(thisYear + 2 - i));
  return keep && !years.includes(keep) ? [...years, keep].sort().reverse() : years;
}
