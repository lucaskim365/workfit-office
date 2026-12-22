import { useCallback, useMemo } from 'react';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { toAuthzOrg, useAuthAssignmentsQuery, useAuthRolesQuery } from '@/features/authz/useAuthzDraft';
import { grantedByRole, resolveGrants, type AuthzUser } from '@/domain/authz/engine';
import { LEAD_PL_KEY } from '@/domain/authz/permissions';
import { divisionHeadIds, roomRoles, type RoomRole } from '@/domain/chatRoom/projectRoles';
import type { ChatRoom } from '@/domain/chatRoom/schema';

const NO_IDS: ReadonlySet<string> = new Set();

/** 본부장(조직도)과 '과제방 총괄PL' 권한을 받았는지 보는 함수. 다 읽기 전에는 아무도 해당하지 않는다(ready=false) */
function useRoleSource() {
  const { depts, users, positions, isLoading } = useOrgTree();
  const { data: roles } = useAuthRolesQuery();
  const { data: assignments } = useAuthAssignmentsQuery();
  const headIds = useMemo(() => (isLoading ? new Set<string>() : divisionHeadIds(depts, users)), [depts, users, isLoading]);
  const isLead = useMemo(() => {
    if (isLoading || !roles || !assignments) return null;
    const org = toAuthzOrg({ depts, positions });
    return (u: AuthzUser) => grantedByRole(resolveGrants(u, roles, assignments, org), LEAD_PL_KEY);
  }, [depts, positions, roles, assignments, isLoading]);
  return { users, headIds, isLead, orgReady: !isLoading };
}

/**
 * 과제방 역할의 기준 — 누가 본부장인지, 내가 방장이 아니어도 PL·사업 연도를 지정할 수 있는지(본부장과 총괄PL 대상자).
 * 최고 관리자라도 '과제방 총괄PL' 권한을 따로 받지 않았으면 지정하지 못한다.
 */
export function useProjectRoles(me: string) {
  const { users, headIds, isLead, orgReady } = useRoleSource();
  const canAssignPl = useMemo(() => {
    const u = users.find((x) => x.id === me);
    return headIds.has(me) || (!!u && !!isLead?.(u));
  }, [users, headIds, isLead, me]);
  /** 그 방 참여자마다 이름 옆에 보일 역할 — 조직도를 읽기 전에는 비워 둔다(본부장이 잠깐 팀원으로 보이지 않게) */
  const rolesIn = useCallback(
    (room: ChatRoom | undefined): Record<string, RoomRole> => (room && orgReady ? roomRoles(room, headIds) : {}),
    [headIds, orgReady],
  );
  /** 본부장(users.id) — 조직도를 읽기 전에는 비어 있다 */
  const shownHeadIds = orgReady ? headIds : NO_IDS;
  return { canAssignPl, rolesIn, headIds: shownHeadIds, orgReady };
}

/** PL 을 고르는 창에서만 — 본부장(PL 로 고르지 않는다)과 총괄PL 이 될 수 있는 사람(읽기 전에는 null) */
export function usePlCandidateRules() {
  const { users, headIds, isLead } = useRoleSource();
  const leadIds = useMemo(() => (isLead ? new Set(users.filter(isLead).map((u) => u.id)) : null), [users, isLead]);
  return { headIds, leadIds };
}
