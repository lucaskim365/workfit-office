import { useCallback, useMemo, useState } from 'react';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { isProjectRoom } from '@/domain/chatRoom/roomKinds';
import { ROOM_ROLES, ROOM_ROLE_LABEL } from '@/domain/chatRoom/projectRoles';
import {
  NO_BIZ_PART,
  PROJECT_DETAIL_ALL,
  bizPartChoices,
  isDetailActive,
  matchedMemberIds,
  matchesRoomSearch,
  bizSubChoices,
  bizTopOf,
  personRoleCounts,
  projectPeopleLine,
  searchTokens,
  type ProjectDetail,
} from '@/domain/chatRoom/projectSearch';
import { useUsers } from '@/features/user/useUsers';
import { useBizCats } from '@/features/chat/useBizCats';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useProjectRoles } from '@/features/chat/useProjectRoles';

/**
 * 메신저 목록에서 과제방 찾기 — 검색창(방 이름·참여자 이름·과제번호)과 [과제] 상세 검색(사업구분·PL 미지정·사람 : 역할).
 * 방을 찾는 중(검색어가 있거나 상세 검색을 켰을 때)에는 과제방 이름 아래에 최근 메시지 대신 담당자 줄을 보인다.
 * PC(MessengerPanel)·휴대폰(MobileChatList) 공용. 규칙은 domain/chatRoom/projectSearch.
 */
export function useProjectSearch(q: string, shownRooms: ChatRoom[]) {
  const { data: users = [] } = useUsers();
  const org = useOrgTree();
  const { headIds } = useProjectRoles();
  const nameById = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);
  // 부서는 인사정보 기준(조직도가 employeeProfiles 로 맞춘 값)
  const deptById = useMemo(() => new Map(org.users.map((u) => [u.id, u.dept])), [org.users]);
  const nameOf = useCallback((id: string) => nameById.get(id) ?? '', [nameById]);
  const deptOf = useCallback((id: string) => deptById.get(id) ?? '', [deptById]);
  const tokens = useMemo(() => searchTokens(q), [q]);

  /** 거르는 조건(사람·그 사람의 역할·사업구분·PL 미지정) — 필터 창(RoomListFilter)이나 사람 카드의 역할 숫자로 고른다. 이 화면에서만 기억한다 */
  const [detail, setDetail] = useState<ProjectDetail>(PROJECT_DETAIL_ALL);
  // 고른 사람 — 필터 창이나 사람 카드에서 고른다. 목록 위 조건 줄에 늘 보인다
  const personOn = !!detail.person;
  const listDetail: ProjectDetail = { ...detail, person: '', personRole: '' };
  const cats = useBizCats();
  const bizParts = useMemo(() => bizPartChoices(shownRooms, cats), [shownRooms, cats]);
  /** 고른 사업구분 아래 하위 사업구분 — 필터 창에서 하위가 있는 사업구분(부처협업)을 고르면 보인다 */
  const bizTop = detail.bizPart && detail.bizPart !== NO_BIZ_PART ? bizTopOf(cats, detail.bizPart) : '';
  const bizSubs = useMemo(() => (bizTop ? bizSubChoices(shownRooms, cats, bizTop) : []), [shownRooms, cats, bizTop]);
  const detailOn = isDetailActive(listDetail) || personOn;

  const matchesSearch = (room: ChatRoom, displayName: string) => matchesRoomSearch(room, tokens, displayName, nameOf);
  /** 이 방은 최근 메시지 대신 담당자 줄 — 방을 찾는 중인 과제방 */
  const peopleLineOf = (room: ChatRoom) => {
    if (!isProjectRoom(room) || (!tokens.length && !detailOn)) return null;
    const highlight = matchedMemberIds(room, tokens, nameOf);
    // 필터에서 고른 사람도 강조
    if (personOn && room.members.includes(detail.person)) highlight.add(detail.person);
    return { line: projectPeopleLine(room, headIds, highlight), highlight };
  };

  /** 사람 검색 맨 위 카드 — 검색 낱말과 이름이 똑같은 사람마다, 목록에 보이는 과제방에서의 역할 수 */
  const personSummaries = (visibleRooms: ChatRoom[]) => {
    if (!tokens.length) return [];
    return org.users
      .filter((u) => tokens.includes(u.name.toLowerCase()))
      .map((u) => ({ user: u, ...personRoleCounts(visibleRooms, u.id, headIds) }))
      .filter((p) => p.total > 0);
  };
  /** 역할 숫자 누르기 — 그 사람이 그 역할인 방만. 같은 것을 다시 누르면 풀린다 */
  const pickPersonRole = (person: string, role: ProjectDetail['personRole']) =>
    setDetail((d) => (personOn && d.person === person && d.personRole === role ? { ...d, person: '', personRole: '' } : { ...d, person, personRole: role }));

  return { tokens, nameOf, deptOf, detail, setDetail, personOn, detailOn, cats, bizParts, bizSubs, matchesSearch, peopleLineOf, personSummaries, pickPersonRole };
}

export type ProjectSearch = ReturnType<typeof useProjectSearch>;

/** 과제방 이름 아래 담당자 줄 — 총괄PL·PL·개발PL(빈 역할은 빨간 '미지정'), 검색에 걸린 사람은 노란 강조 */
export function ProjectPeopleLine({ people, nameOf }: { people: NonNullable<ReturnType<ProjectSearch['peopleLineOf']>>; nameOf: (id: string) => string }) {
  const { line, highlight } = people;
  return (
    <>
      {line.map((e, i) => (
        <span key={`${e.role}-${e.id || i}`}>
          {i > 0 && ' · '}
          {ROOM_ROLE_LABEL[e.role]}{' '}
          {e.id ? (
            <b className={`font-bold text-ink ${highlight.has(e.id) ? 'rounded bg-[#fff1b8] px-0.5' : ''}`}>{nameOf(e.id) || '알 수 없음'}</b>
          ) : (
            <b className="font-bold text-[#e0483b]">미지정</b>
          )}
        </span>
      ))}
    </>
  );
}

/**
 * 사람 검색 맨 위 카드 — 홍길동 이사 · 사업1팀 / [총괄PL 12] [PL 1] [팀원 3] 과제방 16개.
 * 역할 숫자를 누르면 그 사람이 그 역할인 방만 보인다(다시 누르면 풀린다).
 * rooms: 사람·역할로 거르기 전의 목록(숫자가 고른 역할 하나로 줄지 않게)
 */
export function PersonSummaries({ search, rooms, mobile = false, onPick }: { search: ProjectSearch; rooms: ChatRoom[]; mobile?: boolean; /** 역할을 눌렀을 때 — [과제] 탭으로 옮긴다(조건은 그 탭에서만 걸린다) */ onPick?: () => void }) {
  const list = search.personSummaries(rooms.filter(isProjectRoom));
  if (!list.length) return null;
  const { detail, personOn, pickPersonRole } = search;
  const text = mobile ? 'chat-text-[0.71875rem]' : 'text-[0.6875rem]';
  return (
    <div className="border-b border-border bg-white px-4 py-2">
      {list.map(({ user, total, byRole }) => (
        <div key={user.id} className="mb-1 rounded-lg border border-border bg-[#f8fafc] px-3 py-2 last:mb-0">
          <div className={`font-bold text-ink ${mobile ? 'chat-text-[0.8125rem]' : 'text-[0.75rem]'}`}>
            {user.name} <span className="font-normal text-ink3">{[user.position, user.dept].filter(Boolean).join(' · ')}</span>
          </div>
          <div className={`mt-1 flex flex-wrap items-center gap-1 ${text}`}>
            {ROOM_ROLES.filter((r) => byRole[r]).map((r) => {
              const on = personOn && detail.person === user.id && detail.personRole === r;
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  title={`${user.name}님이 ${ROOM_ROLE_LABEL[r]}인 과제방만 보기`}
                  onClick={() => { pickPersonRole(user.id, r); onPick?.(); }}
                  className={`rounded-full border px-2 py-0.5 font-semibold ${on ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-border bg-white text-ink2 hover:border-[#4ea8de] hover:text-[#2279ac]'}`}
                >
                  {ROOM_ROLE_LABEL[r]} <b>{byRole[r]}</b>
                </button>
              );
            })}
            <span className="ml-1 text-ink3">과제방 {total}개</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** 필터를 켰을 때 목록 맨 위 한 줄 */
export function DetailResultCount({ count, mobile = false }: { count: number; mobile?: boolean }) {
  return <div className={`px-4 pt-2 pb-1 font-bold text-ink3 ${mobile ? 'chat-text-[0.71875rem]' : 'text-[0.65625rem]'}`}>조건에 맞는 방 {count}개</div>;
}
