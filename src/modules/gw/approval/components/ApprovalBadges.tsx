import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import { AlertTriangle } from 'lucide-react';
import { STATUS_BADGE } from '../utils/approvalUtils';
import { isActiveApprover } from '@/domain/approvalDoc/engine';

/**
 * 좁은 목록(문서를 연 상태) 앞쪽 세로 띠 — 뱃지 대신 색으로만 상태를 구분한다.
 * 내 결재 순서는 고령 사용자도 알아보게 깜빡임을 남긴다.
 */
export const STATUS_STRIPES = [
  // 파스텔 단색 — 문서 상태마다 정해진 색 하나(회색 '기타' 없음)
  { key: 'myTurn', label: '내 결재 순서', bar: 'bg-[#ffb38a] animate-pulse' },
  { key: 'progress', label: '진행중', bar: 'bg-[#93c5fd]' },
  { key: 'done', label: '완료', bar: 'bg-[#86dfb6]' },
  { key: 'rejected', label: '반려', bar: 'bg-[#fca5a5]' },
  { key: 'draft', label: '임시저장', bar: 'bg-[#c4b5fd]' },
  { key: 'recalled', label: '회수', bar: 'bg-[#fcd97d]' },
  { key: 'canceled', label: '취소완료', bar: 'bg-[#f9a8d4]' },
  { key: 'deleted', label: '삭제됨', bar: 'bg-[#d4b896]' },
] as const;
export type StatusStripeKey = (typeof STATUS_STRIPES)[number]['key'];

/** 문서 상태 → 띠 색. 모든 상태가 정해진 색 하나로 간다 */
const STRIPE_OF_STATUS: Record<ApprovalDoc['status'], Exclude<StatusStripeKey, 'myTurn'>> = {
  진행중: 'progress',
  완료: 'done',
  시행대기: 'done',
  반려: 'rejected',
  시행반송: 'rejected',
  '긴급 조치 사후 검토 반려': 'rejected',
  임시저장: 'draft',
  회수: 'recalled',
  취소완료: 'canceled',
  삭제: 'deleted',
};

export function docStatusStripe(doc: ApprovalDoc, me?: string): (typeof STATUS_STRIPES)[number] {
  const key: StatusStripeKey =
    doc.status === '진행중' && me && isActiveApprover(doc, me) ? 'myTurn' : STRIPE_OF_STATUS[doc.status] ?? 'progress';
  return STATUS_STRIPES.find((s) => s.key === key)!;
}

export function DocStatusBadge({ doc, me }: { doc: ApprovalDoc; me?: string }) {
  const effectiveStatus = doc.status === '시행대기' ? '완료' : doc.status === '시행반송' ? '반려' : doc.status;
  let badge = STATUS_BADGE[effectiveStatus] ?? { label: effectiveStatus, toneClass: 'bg-panel-alt text-ink2 border-border' };

  if (doc.status === '진행중' && me) {
    // 엔진이 정한 지금 차례(활성 그룹)만 — 결재선에 대기로 남은 것만 보면 병렬 합의가 안 끝났는데 다음 결재자에게도 '내 결재 순서'가 떴다
    const isMyTurn = isActiveApprover(doc, me);
    if (isMyTurn) {
      badge = { label: '내 결재 순서', toneClass: 'bg-red-500 text-white font-extrabold border-red-500 animate-pulse' };
    }
  }

  return (
    <div className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
      {doc.isPostApproval && (
        <span className="inline-flex items-center gap-0.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[0.625rem] font-extrabold text-rose-600 dark:text-rose-400">
          <AlertTriangle size={10} className="shrink-0" />
          <span>후결</span>
        </span>
      )}
      <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[0.65625rem] border ${badge.toneClass}`}>
        {badge.label}
      </span>
    </div>
  );
}
