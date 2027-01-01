import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth/AuthProvider';
import { useAuthz } from '@/features/authz/useAuthz';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useReportDocLive, useSubmitWeeklyReport, useWeeklyReport } from '@/features/weeklyMeeting/useWeeklyMeeting';
import { stackReport, submitterDepts, topHeadId, type WeeklySheet } from '@/domain/weeklyMeeting/engine';
import { weeklyMeetingRepo, type ReportInput } from '@/data/weeklyMeeting/weeklyMeeting.repo';
import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import { alertDialog, confirmDialog } from '@/shared/ui/dialog';
import { reportConfirmText, reportFailureText } from './reportText';
import { blockTitle, personLabel, type Block } from './useWeeklyBlocks';

/**
 * 결재 올리기 — PC·휴대폰 화면이 함께 쓴다.
 * 올릴 수 있는 사람은 팀들 위 조직의 부서장(submitterDepts). 개발 서버에서는 확인용으로 최고 관리자도 올릴 수 있다(운영 빌드에서는 부서장만).
 * 순서: open() 이 올릴 문서 본문을 만들어 확인 창(미리 보기)을 띄우고, submit() 이 그 순간에 저장되어 있는 표로 문서를 올린다(맨 위 부서장 결재, REPORT_REFERENCE_ID 참조).
 */

/** 결재할 사람 표기 — 이름 + 직책. 이름에 직책이 이미 들어 있으면('대표이사') 이름만 */
const lineLabel = (u: Parameters<typeof personLabel>[0]) => {
  const title = (u.jobTitle ?? '').trim() || u.position;
  return title && u.name.includes(title) ? u.name : personLabel(u);
};

/** 참조로 넣는 사람(부위원장)의 사용자 id — 사용자 지시로 고정해 둔 값(조직도에 그 사람이 없으면 참조 없이 올린다) */
const REPORT_REFERENCE_ID = 'U019';

export function useReportSubmit({
  week,
  enabled,
  blocks,
  makeBlocks,
  refetchSheets,
  docPath,
}: {
  week: string;
  enabled: boolean;
  blocks: readonly Block[];
  makeBlocks: (saved: readonly WeeklySheet[]) => Block[];
  /** 그 주의 표를 새로 읽는다 */
  refetchSheets: () => Promise<{ data?: WeeklySheet[] }>;
  /** 결재 문서 화면의 주소 */
  docPath: (docId: string) => string;
}) {
  const { user } = useAuth();
  const authz = useAuthz();
  const org = useOrgTree();
  const navigate = useNavigate();
  const reportQ = useWeeklyReport(week, enabled);
  // 올린 문서가 취소 결재로 취소됐으면(또는 지워졌으면) 올리지 않은 주로 본다.
  // 문서를 확인한 뒤에만 올린 주로 친다 — 확인 전에 안내가 잠깐 떴다 사라지지 않게
  const live = useReportDocLive(reportQ.data?.docId);
  const report = reportQ.data && live.data === true ? reportQ.data : null;
  const mutation = useSubmitWeeklyReport();
  /** 확인 창에 보여 줄 문서(올리면 만들어질 모양, 저장하지 않은 것) — 닫혀 있으면 null */
  const [preview, setPreview] = useState<ApprovalDoc | null>(null);

  const submitters = useMemo(() => submitterDepts(org.depts), [org.depts]);
  const isHead = Boolean(user) && submitters.some((d) => d.headUserId === user!.id);
  const canSubmit = isHead || (import.meta.env.DEV && Boolean(user) && authz.isSuperAdmin);
  /** 인사정보의 나(부서·직급·직책) */
  const me = org.userById(user?.id);
  // 결재는 맨 위 조직의 부서장(대표이사) — 없거나 지금 없는 사람(퇴사 등)이거나 올리는 본인이면 자가결재
  const top = user ? org.userById(topHeadId(org.depts, user.id)) : undefined;
  const approver = top && top.id !== user?.id ? top : undefined;
  const reference = REPORT_REFERENCE_ID !== user?.id && REPORT_REFERENCE_ID !== approver?.id ? org.userById(REPORT_REFERENCE_ID) : undefined;

  /** 올릴 내용 — 다른 사람이 방금 저장한 것까지 담기게 표를 한 번 더 읽어 만든다(못 읽으면 화면의 내용으로) */
  const buildInput = async (): Promise<ReportInput> => {
    const fresh = (await refetchSheets()).data;
    const sheet = stackReport((fresh ? makeBlocks(fresh) : blocks).map((b) => ({ title: blockTitle(b), sheet: b.sheet })));
    return { weekStart: week, sheet, approverId: approver?.id ?? null, referenceId: reference?.id ?? null, drafterDept: me?.dept ?? user?.dept ?? '' };
  };

  const open = async () => {
    if (!user || !canSubmit) return;
    setPreview(weeklyMeetingRepo.previewReportDoc(await buildInput(), { id: user.id, name: user.name, position: me?.position ?? '', jobTitle: me?.jobTitle ?? '' }));
  };

  /** 확인 창이 떠 있는 동안 다른 사람이 저장했을 수 있으므로 한 번 더 읽어 그 내용으로 올린다 */
  const submit = async () => {
    if (!user || !canSubmit) return;
    const input = await buildInput();
    try {
      const report = await mutation.mutateAsync({ input, actor: { id: user.id, name: user.name } });
      setPreview(null);
      if (await confirmDialog(`결재 문서 ${report.docId} 로 올렸습니다. 문서를 열어 볼까요?`, { okLabel: '문서 보기', cancelLabel: '닫기' })) navigate(docPath(report.docId));
    } catch (e) {
      setPreview(null);
      await alertDialog(reportFailureText(e));
    }
  };

  return {
    canSubmit,
    /** 이 주에 이미 올린 기록(없으면 null) */
    report,
    pending: mutation.isPending,
    preview,
    /** 확인 창의 안내 글 */
    note: user ? reportConfirmText({ week, drafterName: user.name, approverText: approver ? lineLabel(approver) : '', referenceText: reference?.name ?? '', blocks, earlierDocId: report?.docId ?? null }) : '',
    open,
    /** 확인 창의 문서를 지금 저장된 표로 다시 만든다(창에서 칸을 고친 뒤) */
    refresh: open,
    close: () => setPreview(null),
    submit,
  };
}
