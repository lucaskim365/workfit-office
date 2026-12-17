import type { ChatRoom } from './schema';
import { isProjectRoom, roomPlRoles } from './roomKinds';

/** [과제] 안에서 한 번 더 고르는 조건 — 내가 PL(총괄PL·PL·개발PL)인 방, 사업 연도 */
export interface ProjectFilter {
  mine: boolean;
  /** '' = 전체 연도, NO_YEAR = 연도를 안 정한 방, 그 밖은 '2027' 같은 연도 */
  year: string;
}
export const NO_YEAR = 'none';
export const PROJECT_FILTER_ALL: ProjectFilter = { mine: false, year: '' };

type FilterRoom = Pick<ChatRoom, 'type' | 'members' | 'plId' | 'midPlIds' | 'devPlIds' | 'bizYear'>;

/** 고를 수 있는 연도 — 최근 연도부터. 연도를 안 정한 방이 섞여 있으면 NO_YEAR 를 끝에. 정한 방이 없으면 빈 목록(고를 게 없다) */
export function projectYearsOf(rooms: FilterRoom[]): string[] {
  const projects = rooms.filter(isProjectRoom);
  const years = [...new Set(projects.map((r) => r.bizYear).filter(Boolean))].sort().reverse();
  if (years.length && projects.some((r) => !r.bizYear)) years.push(NO_YEAR);
  return years;
}

export function matchesProjectFilter(room: FilterRoom, f: ProjectFilter, me: string): boolean {
  if (f.mine && !roomPlRoles(room)[me]) return false;
  if (!f.year) return true;
  return f.year === NO_YEAR ? !room.bizYear : room.bizYear === f.year;
}

/** 방 정보에서 고를 사업 연도 — 3년 전부터 2년 뒤까지, 이미 정한 연도(keep)는 범위 밖이어도 넣는다 */
export function bizYearChoices(thisYear: number, keep = ''): string[] {
  const years = Array.from({ length: 6 }, (_, i) => String(thisYear + 2 - i));
  return keep && !years.includes(keep) ? [...years, keep].sort().reverse() : years;
}
