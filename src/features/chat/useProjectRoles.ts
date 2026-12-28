import { useCallback, useMemo } from 'react';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { aboveDivisionIds, divisionHeadIds, roomRoleTags, roomRoles, type RoomRole } from '@/domain/chatRoom/projectRoles';
import type { ChatRoom } from '@/domain/chatRoom/schema';

const NO_IDS: ReadonlySet<string> = new Set();

/** 본부장(조직도). 다 읽기 전에는 아무도 해당하지 않는다(orgReady=false) */
function useRoleSource() {
  const { depts, users, isLoading } = useOrgTree();
  const headIds = useMemo(() => (isLoading ? new Set<string>() : divisionHeadIds(depts, users)), [depts, users, isLoading]);
  /** 본부보다 위 조직 사람(대표이사 등) — 과제방에서 '팀원'으로 보이지 않게 */
  const aboveIds = useMemo(() => (isLoading ? new Set<string>() : aboveDivisionIds(depts, users, headIds)), [depts, users, headIds, isLoading]);
  return { headIds, aboveIds, orgReady: !isLoading };
}

/** 과제방 역할의 기준 — 누가 본부장인지(조직도), 참여자마다 이름 옆에 보일 역할 */
export function useProjectRoles() {
  const { headIds, aboveIds, orgReady } = useRoleSource();
  /** 그 방 참여자마다 이름 옆에 보일 역할 — 조직도를 읽기 전에는 비워 둔다(본부장이 잠깐 팀원으로 보이지 않게) */
  const rolesIn = useCallback(
    (room: ChatRoom | undefined): Record<string, RoomRole> => (room && orgReady ? roomRoles(room, headIds, aboveIds) : {}),
    [headIds, aboveIds, orgReady],
  );
  /** 그 방 참여자마다 이름 옆에 그릴 표식 전부(여러 역할을 맡았으면 맡은 만큼) — RoleTag 에 넘긴다 */
  const tagsIn = useCallback(
    (room: ChatRoom | undefined): Record<string, RoomRole[]> => (room && orgReady ? roomRoleTags(room, headIds, aboveIds) : {}),
    [headIds, aboveIds, orgReady],
  );
  /** 본부장(users.id) — 조직도를 읽기 전에는 비어 있다 */
  const shownHeadIds = orgReady ? headIds : NO_IDS;
  /**
   * PL 로 고르지 않는 사람 — 본부장(언제나 본부장으로 보인다)과 본부보다 위 조직 사람(대표이사·위원회).
   * 조직도를 읽기 전에는 null — 그동안은 새 PL 을 저장하지 않는다(고르는 화면도 '불러오는 중'이다).
   */
  const plBlockedIds = useMemo<ReadonlySet<string> | null>(() => (orgReady ? new Set([...headIds, ...aboveIds]) : null), [headIds, aboveIds, orgReady]);
  return { rolesIn, tagsIn, headIds: shownHeadIds, plBlockedIds };
}
