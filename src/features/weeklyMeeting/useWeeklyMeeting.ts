import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/app/auth/AuthProvider';
import { useAuthz } from '@/features/authz/useAuthz';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { weeklyMeetingRepo, type Actor } from '@/data/weeklyMeeting/weeklyMeeting.repo';
import { leaderIds } from '@/domain/weeklyMeeting/engine';
import { WEEKLY_MEETING_KEY } from '@/domain/authz/permissions';
import type { Sheet } from '@/lib/sheet/core';

const SHEETS_KEY = 'weeklyMeetingSheets';
const REPORT_KEY = 'weeklyMeetingReport';
const TEAMS_KEY = 'weeklyMeetingTeams';
/** 다른 사람이 저장한 표를 다시 읽는 간격 — 회의 중에 화면을 띄워 두어도 따라오게 */
const REFRESH_MS = 20_000;

/**
 * 주간 회의에 들어올 수 있는가 — 팀장급 이상(조직도의 부서장, 아래에 부서를 둔 조직에 속한 사람)과
 * '주간 회의' 권한을 받은 사람(팀장은 아니지만 회의에 들어오는 사람), 팀의 발표자로 정해진 사람.
 */
export function useWeeklyMeetingAccess() {
  const { user } = useAuth();
  const authz = useAuthz();
  const org = useOrgTree();
  const leaders = useMemo(() => leaderIds(org.depts, org.users), [org.depts, org.users]);
  const teamsQ = useWeeklyTeams(Boolean(user));
  const reporter = Boolean(user) && (teamsQ.data ?? []).some((t) => t.reporterId === user!.id);
  const allowed = Boolean(user) && (authz.isSuperAdmin || authz.can(WEEKLY_MEETING_KEY) || leaders.has(user!.id) || reporter);
  return { allowed, isLoading: authz.isLoading || org.isLoading || teamsQ.isLoading };
}

/** 팀 설정 — 들어올 수 있는지(발표자) 가리는 데도 쓰므로 로그인한 사람이면 읽는다 */
export function useWeeklyTeams(enabled = true) {
  return useQuery({ queryKey: [TEAMS_KEY], queryFn: () => weeklyMeetingRepo.listTeams(), enabled });
}

export function useSaveWeeklyTeams() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { rows: Parameters<typeof weeklyMeetingRepo.saveTeams>[0]; actor: Actor }) => weeklyMeetingRepo.saveTeams(v.rows, v.actor),
    onSettled: () => qc.invalidateQueries({ queryKey: [TEAMS_KEY] }),
  });
}

/** 그 주의 팀 표들 — enabled 가 꺼져 있으면(권한 없음) 읽지 않는다 */
export function useWeeklySheets(weekStart: string, enabled = true, live = true) {
  return useQuery({
    queryKey: [SHEETS_KEY, weekStart],
    queryFn: () => weeklyMeetingRepo.listSheets(weekStart),
    enabled,
    refetchInterval: live ? REFRESH_MS : false,
  });
}

export function useWeeklyReport(weekStart: string, enabled = true) {
  return useQuery({ queryKey: [REPORT_KEY, weekStart], queryFn: () => weeklyMeetingRepo.getReport(weekStart), enabled });
}

export function useSaveWeeklySheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { input: { weekStart: string; deptId: string; deptName: string; sheet: Sheet; baseUpdatedAt: string; force?: boolean }; actor: Actor }) =>
      weeklyMeetingRepo.saveSheet(v.input, v.actor),
    onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: [SHEETS_KEY, v.input.weekStart] }),
  });
}

export function useSubmitWeeklyReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { input: { weekStart: string; sheet: Sheet; referenceId: string | null; drafterDept: string }; actor: Actor }) =>
      weeklyMeetingRepo.submitReport(v.input, v.actor),
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: [REPORT_KEY, v.input.weekStart] });
      // 결재함 목록도 새 문서를 보이게
      void qc.invalidateQueries({ queryKey: ['approvalDocs'] });
    },
  });
}
