import { useState } from 'react';
import { PROJECT_FILTER_ALL, projectYearsOf, type ProjectFilter } from '@/domain/chatRoom/projectFilter';
import type { ChatRoom } from '@/domain/chatRoom/schema';

/**
 * 과제 구역 조건(사업 연도·내 역할) — rooms 는 목록에 보이는 방(숨긴 방 제외). 없어진 연도는 전체 연도로 본다.
 * 기억하지 않는다(화면을 연 동안만) — 다른 필터도 기억하지 않고, 어제 고른 조건이 걸린 채 열리면 대화방이 사라진 것처럼 보인다.
 */
export function useProjectFilter(rooms: ChatRoom[]) {
  const [picked, setFilter] = useState<ProjectFilter>(PROJECT_FILTER_ALL);
  const years = projectYearsOf(rooms);
  const filter: ProjectFilter = { roles: picked.roles, year: years.includes(picked.year) ? picked.year : '' };
  return { filter, setFilter, years };
}

/** 조건에 맞는 과제방이 없을 때 */
export const projectEmptyText = (f: ProjectFilter): string => (f.roles.length || f.year ? '조건에 맞는 과제방이 없습니다.' : '과제방이 없습니다.');
