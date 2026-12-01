import { useCallback, useMemo } from 'react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useUsers } from '@/features/user/useUsers';
import { useDepartments } from '@/features/department/useDepartments';
import { useDepartmentMembers } from '@/features/departmentMember/useDepartmentMembers';
import type { IssueOrg } from '@/domain/pm/issue';

/**
 * PM 화면의 사람 — 그룹웨어 사용자(읽기만). 로그인한 사람 = '나' (데모의 사용자 선택 창 대신, §0).
 * 2차(설계 11장 팀간 업무협조): 부서(`departments`) · 겸직(`departmentMembers`)도 읽기만 — 받은 요청 · 회신할 사람 계산.
 */
export interface PmPerson {
  id: string;
  name: string;
  /** "이름 직급" */
  label: string;
  dept: string;
  /** 직급 · 직책 (팀 보고 모아 받기 버튼 — 팀장) */
  position: string;
  jobTitle: string;
  /** 본직 부서 id ('' = 부서 없음) */
  deptId: string;
  /** 본직 + 겸직 부서 id */
  deptIds: string[];
}
/** 부서 고르기 줄 — 조직도 순서, depth = 들여쓰기 */
export interface PmDeptOpt { id: string; name: string; depth: number }

export function usePmPeople() {
  const { user } = useAuth();
  const q = useUsers();
  const dq = useDepartments();
  const mq = useDepartmentMembers();
  const depts = useMemo(() => dq.data ?? [], [dq.data]);
  const people = useMemo<PmPerson[]>(() => {
    const byName = new Map(depts.map((d) => [d.name, d.id]));
    const known = new Set(depts.map((d) => d.id));
    const mem = mq.data ?? [];
    return (q.data ?? [])
      .filter((u) => u.status !== '미사용')
      .map((u) => {
        // 본직 = 사용자 부서 이름(인명관리 기준) → 부서 id, 없으면 소속 목록의 본직. 겸직 = 소속 목록의 본직 아닌 줄 (퇴사 · 테스트 계정은 이 목록에 없어 저절로 빠짐 — 11.2)
        const primary = byName.get(u.dept ?? '') ?? mem.find((m) => m.userId === u.id && m.isPrimary && known.has(m.deptId))?.deptId ?? '';
        const extra = mem.filter((m) => m.userId === u.id && !m.isPrimary && known.has(m.deptId)).map((m) => m.deptId);
        return {
          id: u.id, name: u.name, label: u.position ? `${u.name} ${u.position}` : u.name, dept: u.dept ?? '', position: u.position ?? '', jobTitle: u.jobTitle ?? '',
          deptId: primary, deptIds: [...new Set([primary, ...extra].filter(Boolean))],
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [q.data, depts, mq.data]);
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const nameOf = useCallback((id: string) => byId.get(id)?.name ?? (id ? '(알 수 없음)' : ''), [byId]);
  const labelOf = useCallback((id: string) => byId.get(id)?.label ?? nameOf(id), [byId, nameOf]);
  /** "박명규 부장" 같은 글자 → 사용자 ID. 같은 이름이 2명 이상이면 고르지 않음('') — 티켓 기본 승인자(업무 PM)용 */
  const idByName = useCallback((text: string) => {
    const n = text.trim().split(/\s+/)[0] ?? '';
    const hit = n ? people.filter((p) => p.name === n) : [];
    return hit.length === 1 ? hit[0].id : '';
  }, [people]);
  /** 조직 (이슈 받은 요청 · 회신 — issue.ts) */
  const org = useMemo<IssueOrg>(() => {
    const D = new Map(depts.map((d) => [d.id, d]));
    return { deptsOf: (id) => byId.get(id)?.deptIds ?? [], parentOf: (d) => D.get(d)?.parentId ?? '', deptName: (d) => D.get(d)?.name ?? '' };
  }, [depts, byId]);
  /** 부서 고르기 목록 — 조직도 나무 순서 (본부 · 위원회 · 연구소 포함, 결정 11.5-5) */
  const deptOpts = useMemo<PmDeptOpt[]>(() => {
    const kids = (pid: string | null) => depts.filter((d) => (d.parentId ?? null) === pid || (pid === null && d.parentId && !depts.some((x) => x.id === d.parentId))).sort((a, b) => a.order - b.order);
    const out: PmDeptOpt[] = [];
    const walk = (pid: string | null, depth: number) => { for (const d of kids(pid)) { if (out.some((x) => x.id === d.id)) continue; out.push({ id: d.id, name: d.name, depth }); walk(d.id, depth + 1); } };
    walk(null, 0);
    return out;
  }, [depts]);
  /** 그 부서(산하 포함) 사람 — 수신 담당자 고르기 */
  const peopleOfDept = useCallback((deptId: string) => {
    if (!deptId) return [];
    const D = new Map(depts.map((d) => [d.id, d.parentId ?? '']));
    const under = (d: string) => { for (let x = d, n = 0; x && n < 20; x = D.get(x) ?? '', n++) if (x === deptId) return true; return false; };
    return people.filter((p) => p.deptIds.some(under));
  }, [people, depts]);
  return { me: user?.id ?? '', people, nameOf, labelOf, idByName, org, deptOpts, peopleOfDept, myDeptId: byId.get(user?.id ?? '')?.deptId ?? '' };
}
