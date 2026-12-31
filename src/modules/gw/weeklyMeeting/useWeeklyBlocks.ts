import { useCallback, useMemo } from 'react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useWeeklySheets, useWeeklyTeams } from '@/features/weeklyMeeting/useWeeklyMeeting';
import { carryTexts, orderTeams, reportDepts, shiftWeek, teamIcon, teamLabel, teamSheet, teamTexts, type TeamTexts, type WeeklySheet } from '@/domain/weeklyMeeting/engine';
import type { CellText } from '@/domain/weeklyMeeting/cellEdit';
import { parseSheet, type Sheet } from '@/lib/sheet';

/** 화면에 쌓는 팀 상자 하나 */
export interface Block {
  deptId: string;
  deptName: string;
  /** 화면·문서에 적을 팀 이름 — 팀 설정의 이름, 없으면 조직도 이름에서 끝의 '팀'을 뗀 것 */
  label: string;
  /** 팀 이름 앞의 그림 글자 — 팀 설정에서 정한 것, 없으면 이름으로 고른 것 */
  icon: string;
  /** 부서 이름 옆에 적을 사람 — 발표자를 정했으면 그 사람, 아니면 부서장('홍길동 팀장') */
  headText: string;
  /** 발표자로 정해 둔 사람(없으면 '' — 부서장) */
  reporterId: string;
  saved: WeeklySheet | null;
  /** 쓴 글 — 저장된 것, 없으면 지난주 예정 업무를 왼쪽에 채운 새 글 */
  texts: TeamTexts;
  /** 팀 표 — 결재 문서에 이 표가 담긴다(화면에는 열 너비만 넓혀 그린다) */
  sheet: Sheet;
  /** 지난주에 쓴 '차주 업무 계획' — [지난주 계획 불러오기]가 금주 업무 내역에 넣는 글. 지난주에 쓴 것이 없으면 null */
  lastPlan: CellText | null;
  /** 내 부서인가 */
  mine: boolean;
}

/** 부서장 표기 — 이름 + 직책(팀장·소장 등). 직책이 없는 사람은 직급 */
export const personLabel = (u: { name: string; position: string; jobTitle?: string | null }) => `${u.name} ${(u.jobTitle ?? '').trim() || u.position}`;

/** 부서장이 아닌 사람 표기 — 이름 + 직급(직책이 모두 '팀원'이라 가려지지 않으므로) */
export const memberLabel = (u: { name: string; position: string }) => `${u.name} ${u.position}`;

/** 결재 문서의 부서 이름 줄 — '💻 플랫폼엔지니어링 (홍길동 팀장)' */
export const blockTitle = (b: Pick<Block, 'icon' | 'label' | 'headText'>) => `${b.icon} ${b.label}${b.headText ? ` (${b.headText})` : ''}`;

const textsOf = (raw: string | undefined) => {
  const sheet = parseSheet(raw);
  return sheet ? teamTexts(sheet) : null;
};

/**
 * 그 주의 팀 상자 목록 — 조직도의 팀마다 하나, 팀 설정의 순서·이름·발표자·그림 글자를 입힌다.
 * makeBlocks 는 저장된 표들로 목록을 만든다(결재에 올리기 직전에 새로 읽은 표로 다시 만들 때도 쓴다).
 */
export function useWeeklyBlocks(week: string, enabled: boolean) {
  const { user } = useAuth();
  const org = useOrgTree();
  const sheetsQ = useWeeklySheets(week, enabled);
  const prevQ = useWeeklySheets(shiftWeek(week, -1), enabled, false);
  const teamsQ = useWeeklyTeams(enabled);

  const makeBlocks = useCallback(
    (saved: readonly WeeklySheet[]): Block[] => {
      const prev = new Map((prevQ.data ?? []).map((s) => [s.deptId, s]));
      const teams = teamsQ.data ?? [];
      const teamOf = new Map(teams.map((t) => [t.deptId, t]));
      // 부서장은 직책으로, 부서장 대신 정한 발표자는 직급으로 적는다
      const personText = (reporterId: string, headUserId?: string | null) => {
        const reporter = org.userById(reporterId);
        if (reporter) return memberLabel(reporter);
        const head = org.userById(headUserId);
        return head ? personLabel(head) : '';
      };
      const myDept = (org.userById(user?.id)?.dept ?? '').trim();
      const block = (deptId: string, deptName: string, headUserId: string | null | undefined, s: WeeklySheet | null): Block => {
        const team = teamOf.get(deptId);
        // 발표자로 정한 사람이 지금 없는 사람(퇴사 등)이면 부서장으로
        const reporterId = org.userById(team?.reporterId)?.id ?? '';
        const label = team?.label.trim() || teamLabel(deptName);
        // 저장한 적 없는 팀은 지난주 '차주 업무 계획'을 이번 주 왼쪽 칸에 미리 채운다(저장 전까지는 화면에만)
        const last = textsOf(prev.get(deptId)?.sheet);
        const texts = textsOf(s?.sheet) ?? (last ? carryTexts(last) : { left: '', right: '' });
        return {
          deptId,
          deptName,
          label,
          icon: team?.icon.trim() || teamIcon(label, deptName),
          headText: personText(reporterId, headUserId),
          reporterId,
          saved: s,
          texts,
          sheet: teamSheet(week, texts),
          lastPlan: last?.right.trim() ? { text: last.right, marks: last.rightMarks ?? [] } : null,
          mine: Boolean(myDept) && deptName.trim() === myDept,
        };
      };
      const out = reportDepts(org.depts).map((d) => block(d.id, d.name, d.headUserId, saved.find((x) => x.deptId === d.id) ?? null));
      // 그 주에 글을 쓴 뒤 없어진 부서 — 지난 주를 볼 때 내용이 사라지지 않게 뒤에 붙인다
      for (const s of saved) {
        if (!out.some((b) => b.deptId === s.deptId)) out.push(block(s.deptId, s.deptName || s.deptId, null, s));
      }
      return orderTeams(out, teams);
    },
    [prevQ.data, teamsQ.data, org, week, user?.id],
  );
  const blocks = useMemo(() => makeBlocks(sheetsQ.data ?? []), [makeBlocks, sheetsQ.data]);

  return { blocks, makeBlocks, sheetsQ, teamsQ, isLoading: sheetsQ.isLoading || prevQ.isLoading || teamsQ.isLoading };
}
