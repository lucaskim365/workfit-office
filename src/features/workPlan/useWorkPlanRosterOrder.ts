import { useCallback, useMemo } from 'react';
import { useOrgTree, type OrgNode } from '@/features/gw/useOrgTree';
import { useRosterOrder } from '@/features/user/useRosterOrder';
import { topPost, type DeptPost, type DeptRank } from '@/domain/user/rosterPlacement';
import { compareRoster, type RosterOrderContext } from '@/domain/user/rosterOrder';
import { committeeTier } from '@/modules/gw/task/components/teamWeekGroups';

interface Placeable {
  id: string;
  name?: string | null;
  position?: string | null;
  dept: string;
  jobTitle?: string | null;
}

/**
 * 업무계획 인원 순서 — 공통 순서([[useRosterOrder]])에 겸직을 더한다.
 * 겸직자는 본직·겸직 중 가장 상위 부서(조직도 깊이 → 부서 관리 순서)와 그 부서 직책으로 줄 세우고,
 * 부서 표기는 본직 그대로 둔다([[rosterPlacement]]).
 * 위원장(대표이사 계정) → 부위원장 계정은 맨 앞. 임원(권한 그룹)을 먼저 올리는 공통 규칙은 업무계획에서 쓰지 않는다.
 */
export function useWorkPlanRosterOrder() {
  const org = useOrgTree();
  const { deptOrder } = useRosterOrder();
  /** 공통 순서에서 임원(권한 그룹) 먼저 올리기만 뺀다 — 부서 → 직책 → 직급 → 이름 */
  const ctx = useMemo<RosterOrderContext>(
    () => ({ isExecutive: () => false, deptOrder, positionRank: (position) => org.rankOf(position) }),
    [deptOrder, org],
  );

  /** 겸직 부서로 줄 세우는 사람만 — userId → 그 소속 */
  const placement = useMemo(() => {
    const rank = new Map<string, DeptRank>();
    const posts = new Map<string, DeptPost[]>();
    const walk = (nodes: OrgNode[], depth: number) => {
      for (const node of nodes) {
        const name = node.dept.name;
        if (!rank.has(name)) rank.set(name, { depth, order: rank.size });
        for (const m of node.members) {
          const list = posts.get(m.id) ?? [];
          list.push({ dept: name, jobTitle: m.jobTitle ?? '', primary: !m.isConcurrent });
          posts.set(m.id, list);
        }
        walk(node.children ?? [], depth + 1);
      }
    };
    walk(org.roots, 0);
    const out = new Map<string, DeptPost>();
    for (const [id, list] of posts) {
      if (!list.some((p) => !p.primary)) continue;
      const top = topPost(list, (d) => rank.get(d));
      if (top && !top.primary) out.set(id, top);
    }
    return out;
  }, [org.roots]);

  /** 줄 세우기 자리의 부서 — 겸직 부서로 가는 사람은 그 부서, 아니면 본직 */
  const deptOf = useCallback((u: Placeable) => placement.get(u.id)?.dept ?? u.dept, [placement]);
  /** 겸직 부서 자리에 놓이는가 — 이때 화면은 이름 아래에 본직 부서를 보인다 */
  const placedElsewhere = useCallback((u: Placeable) => placement.has(u.id), [placement]);

  const compare = useCallback(
    <T extends Placeable>(a: T, b: T) => {
      const place = (u: T) => {
        const p = placement.get(u.id);
        return p ? { ...u, dept: p.dept, jobTitle: p.jobTitle } : u;
      };
      return committeeTier(a) - committeeTier(b) || compareRoster(place(a), place(b), ctx);
    },
    [ctx, placement],
  );

  return { compare, deptOrder, deptOf, placedElsewhere };
}
