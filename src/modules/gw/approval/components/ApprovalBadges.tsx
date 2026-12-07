import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import { AlertTriangle } from 'lucide-react';
import { STATUS_BADGE } from '../utils/approvalUtils';
import { isActiveApprover } from '@/domain/approvalDoc/engine';

/**
 * 좁은 목록(문서를 연 상태) 앞쪽 세로 띠 — 뱃지 대신 색으로만 상태를 구분한다.
 * 내 결재 순서는 고령 사용자도 알아보게 깜빡임을 남긴다.
 */
export const STATUS_STRIPES = [
  { key: 'myTurn', label: '내 결재 순서', bar: 'bg-orange-500 animate-pulse' },
  { key: 'progress', label: '진행중', bar: 'bg-sky-500' },
  { key: 'done', label: '완료', bar: 'bg-emerald-500' },
  { key: 'rejected', label: '반려', bar: 'bg-red-500' },
  { key: 'other', label: '기타', bar: 'bg-ink3/40' },
] as const;
export type StatusStripeKey = (typeof STATUS_STRIPES)[number]['key'];

export function docStatusStripe(doc: ApprovalDoc, me?: string): (typeof STATUS_STRIPES)[number] {
  const key: StatusStripeKey =
    doc.status === '진행중'
      ? me && isActiveApprover(doc, me) ? 'myTurn' : 'progress'
      : doc.status === '완료' || doc.status === '시행대기'
        ? 'done'
        : doc.status === '반려' || doc.status === '시행반송' || doc.status === '긴급 조치 사후 검토 반려'
          ? 'rejected'
          : 'other';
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
    <div className="inline-flex items-center gap-1">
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
