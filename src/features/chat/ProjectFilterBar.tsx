import { useState } from 'react';
import { MY_ROLES, NO_YEAR, PROJECT_FILTER_ALL, projectYearsOf, type MyRole, type ProjectFilter } from '@/domain/chatRoom/projectFilter';
import { ROOM_ROLE_LABEL } from '@/domain/chatRoom/projectRoles';
import type { ChatRoom } from '@/domain/chatRoom/schema';

const keyOf = (me: string) => `workfit.chat.projectFilter.${me}`;

function readSaved(me: string): ProjectFilter {
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(me)) ?? 'null') as { roles?: unknown; year?: unknown } | null;
    const saved = Array.isArray(v?.roles) ? v.roles : [];
    return { roles: MY_ROLES.filter((r) => saved.includes(r)), year: typeof v?.year === 'string' ? v.year : '' };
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

/** [과제]를 눌렀을 때 칩 아래 한 줄 — 사업 연도(정한 방이 있을 때만) | 내 역할 칩(여러 개 켤 수 있다). PC·휴대폰 공용 */
export function ProjectFilterBar({
  filter,
  years,
  onChange,
  mobile = false,
}: {
  filter: ProjectFilter;
  years: string[];
  onChange: (next: ProjectFilter) => void;
  mobile?: boolean;
}) {
  const text = mobile ? 'chat-text-[0.75rem] py-1.5' : 'text-[0.6875rem] py-1';
  const toggle = (role: MyRole) =>
    onChange({ ...filter, roles: MY_ROLES.filter((r) => (r === role ? !filter.roles.includes(r) : filter.roles.includes(r))) });
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-[#f2f8fc] px-4 py-1.5 select-none">
      {years.length > 0 && (
        <>
          <select
            aria-label="사업 연도"
            value={filter.year}
            onChange={(e) => onChange({ ...filter, year: e.target.value })}
            className={`rounded-lg border border-border bg-white px-1.5 font-semibold text-ink outline-none focus:border-[#4ea8de] ${text}`}
          >
            <option value="">전체 연도</option>
            {years.map((y) => <option key={y} value={y}>{y === NO_YEAR ? '연도 미지정' : `${y}년`}</option>)}
          </select>
          <span className="h-4 w-px shrink-0 bg-border-hi" />
        </>
      )}
      {MY_ROLES.map((role) => {
        const on = filter.roles.includes(role);
        return (
          <button
            key={role}
            type="button"
            aria-pressed={on}
            title={`내가 ${ROOM_ROLE_LABEL[role]}인 과제방`}
            onClick={() => toggle(role)}
            className={`whitespace-nowrap rounded-full border px-2 font-semibold ${text} ${
              on ? 'border-[#4ea8de] bg-[#e3f2fb] text-[#2279ac]' : 'border-border bg-white text-ink2 hover:bg-panel-alt'
            }`}
          >
            {on ? '✓ ' : ''}{ROOM_ROLE_LABEL[role]}
          </button>
        );
      })}
    </div>
  );
}
