import { useMemo } from 'react';
import { useAuth } from '@/app/auth/AuthProvider';
import { usePermission } from '@/features/auth/usePermission';
import { isGwAppReady } from '@/app/shell/gw-screens';
import { useApprovalBoxes } from '@/features/gw/useApprovals';
import { useApprovalUnread } from '@/features/gw/useApprovalUnread';
import { useUnseenCount } from '@/features/mail/useMailbox';
import { isMailBackendReady, isMailSampleData } from '@/data/mail/mail.client';
import { useDepartments } from '@/features/department/useDepartments';
import { useMyParticipations, useRespondentSurveys, resolveUserDeptId } from '@/features/survey/useSurveyResponse';
import { getWiddyToken } from '@/data/widdyChat/widdyAuth';
import { UNREAD_TRACKED_BOXES } from '@/domain/approvalDoc/unread';
import { countDistinct, countOpenSurveysToAnswer, gwNewTotal, type GwNewCounts } from '@/domain/gwNew/gwNew';

/**
 * 그룹웨어 새 항목 수 — 상단 '그룹웨어' 메뉴의 N 표시와 그룹웨어 패널 타일 숫자가 같이 쓴다.
 * - 전자결재: 결재함 빨간 점과 같은 기준(대기·참조·수신·반려·후열의 안 읽은 문서 + 반려된 뒤 아직 안 연 내 기안)
 * - 메일: 받은메일함 안 읽은 수(메일이 열린 앱일 때만 — 미공개인데 세면 어디서든 재로그인 창이 뜬다)
 * - 전자설문: 진행 중인데 아직 참여하지 않은 설문. 설문 서버는 로그인 토큰으로 부르므로 토큰이 없으면 세지 않는다
 *   (상단 메뉴는 모든 화면에 떠 있어, 토큰 없는 사람에게 어느 화면에서든 재로그인 창이 뜨면 안 된다). 5분간 받아 둔 값을 쓴다.
 *   (2026-12-02~12-15 운영에 survey 함수가 없어 꺼 두었다가, 12-15 함수를 올리고 다시 켰다)
 * 볼 수 없는 모듈은 0 으로 센다.
 */
export function useGwNewCounts(): GwNewCounts & { total: number } {
  const { user } = useAuth();
  const { canAccess } = usePermission();
  const me = user?.id ?? '';

  // 전자결재 — 결재 문서는 앱 전체가 구독 하나를 같이 쓴다(여기서 다시 받지 않음)
  const canApproval = canAccess('/gw/approval');
  const { byBox, isLoading: boxesLoading } = useApprovalBoxes(canApproval ? me : undefined);
  const unreadState = useApprovalUnread(canApproval ? me : '', byBox, boxesLoading);
  const approval = useMemo(() => {
    if (!canApproval || !me) return 0;
    const rejected = (byBox['상신'] ?? []).filter((d) => unreadState.isRejectionUnreadDoc(d)).map((d) => d.id);
    return countDistinct([...UNREAD_TRACKED_BOXES.map((b) => unreadState.unread[b].ids), rejected]);
  }, [canApproval, me, byBox, unreadState]);

  // 메일
  const mailOn = isGwAppReady('mail') && canAccess('/gw/mail') && (isMailBackendReady || isMailSampleData);
  const mailQuery = useUnseenCount(mailOn ? user ?? null : null);
  const mail = useMemo(
    () => (mailOn ? Object.values(mailQuery.data ?? {}).reduce((sum, n) => sum + n, 0) : 0),
    [mailOn, mailQuery.data],
  );

  // 전자설문
  const surveyOn = isGwAppReady('survey') && canAccess('/gw/survey') && Boolean(getWiddyToken());
  const { data: departments = [] } = useDepartments();
  const actor = surveyOn ? user ?? null : null;
  const actorDeptId = useMemo(() => resolveUserDeptId(departments, actor), [departments, actor]);
  const { data: inbox = [] } = useRespondentSurveys(actor, actorDeptId, { background: true });
  const { data: participated = [] } = useMyParticipations(actor, { background: true });
  const survey = surveyOn ? countOpenSurveysToAnswer(inbox, participated) : 0;

  const counts = { approval, mail, survey };
  return { ...counts, total: gwNewTotal(counts) };
}
