import { useState } from 'react';
import { MY_ROLES, PROJECT_FILTER_ALL, projectYearsOf, type ProjectFilter } from '@/domain/chatRoom/projectFilter';
import type { ChatRoom } from '@/domain/chatRoom/schema';

const keyOf = (me: string) => `workfit.chat.projectFilter.${me}`;

function readSaved(me: string): ProjectFilter {
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(me)) ?? 'null') as { roles?: unknown; year?: unknown } | null;
    const saved = Array.isArray(v?.roles) ? v.roles : [];
    // 내 역할은 하나만 고른다(예전에 여럿 골라 둔 것은 첫째만)
    return { roles: MY_ROLES.filter((r) => saved.includes(r)).slice(0, 1), year: typeof v?.year === 'string' ? v.year : '' };
  } catch {
    return PROJECT_FILTER_ALL;
  }
}

/** [과제] 보기 조건 — rooms 는 목록에 보이는 방(숨긴 방 제외). 마지막에 고른 값을 이 기기에 기억한다. 없어진 연도를 기억하고 있으면 전체 연도로 본다 */
export function useProjectFilter(me: string, rooms: ChatRoom[]) {
  const [saved, setSaved] = useState(() => readSaved(me));
  const years = projectYearsOf(rooms);
  const filter: ProjectFilter = { roles: saved.roles, year: years.includes(saved.year) ? saved.year : '' };
  const setFilter = (next: ProjectFilter) => {
    setSaved(next);
    try {
      localStorage.setItem(keyOf(me), JSON.stringify(next));
    } catch {
      // 저장이 막힌 브라우저 — 이번 화면에서만 쓴다
    }
  };
  return { filter, setFilter, years };
}

/** 조건에 맞는 과제방이 없을 때 */
export const projectEmptyText = (f: ProjectFilter): string => (f.roles.length || f.year ? '조건에 맞는 과제방이 없습니다.' : '과제방이 없습니다.');
