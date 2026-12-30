import { isTeamHeadTitle } from '@/domain/org/deptHead';
import type { ApprovalDoc, ApprovalStep } from './schema';

/*
  수신참조함(완료함 아래) — 결재가 끝났고 마지막으로 승인한 사람이 팀장인 문서(팀장 전결) 모두를
  결재선과 상관없이 본다. 권한 설정 없이 정해진 사람만 — 2026-12-07 사용자 지시(손승원 상무이사).
  전결 구분은 2026-10-23 시스템에서 없앴으므로, '마지막으로 승인한 결재자가 팀장'인 문서를 팀장 전결로 본다.
  (예전 전결 문서는 전결한 팀장이 마지막 승인자라 같이 잡힌다)
*/

/** 수신참조함을 보는 사람 — users.id (운영·개발 DB 모두 U003 = 손승원 상무이사) */
export const CC_BOX_VIEWER_IDS: readonly string[] = ['U003'];

export const canSeeCcBox = (userId: string | null | undefined): boolean => Boolean(userId && CC_BOX_VIEWER_IDS.includes(userId));

/** 결재를 정하는 칸 — 결재·대결·예전 전결(합의·참조는 아님) */
const DECIDES = new Set<ApprovalStep['kind']>(['결재', '대결', '전결']);

/** 마지막으로 승인한 결재 칸 — 순서(seq)가 가장 뒤인 것. 없으면 null */
export function lastApprovedStep(doc: Pick<ApprovalDoc, 'steps'>): ApprovalStep | null {
  let last: ApprovalStep | null = null;
  for (const s of doc.steps ?? []) {
    if (!DECIDES.has(s.kind) || s.decision !== '승인') continue;
    if (!last || s.seq >= last.seq) last = s;
  }
  return last;
}

/**
 * 팀장 전결 문서 — 결재 완료이고 마지막 승인자의 직책이 팀장(연구소의 소장처럼 팀장 자리에 있는 직책 포함, 본부장은 아님).
 * 직책은 승인 때 남긴 값(approverTitle), 예전 문서처럼 없으면 그 사람의 지금 직책(jobTitleOf).
 */
export function isTeamLeadFinalDoc(
  doc: Pick<ApprovalDoc, 'status' | 'steps'>,
  jobTitleOf: (userId: string) => string | null | undefined,
): boolean {
  if (doc.status !== '완료') return false;
  const step = lastApprovedStep(doc);
  if (!step) return false;
  const title = step.approverTitle ?? jobTitleOf(step.approverId) ?? '';
  return isTeamHeadTitle(title);
}
