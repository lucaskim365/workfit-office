import type { ReactNode } from 'react';
import { useCommuteLoadFailure } from '@/features/commute/useCommute';

/**
 * 근태를 받지 못했다는 안내와 다시 시도 단추 — 빈 결과가 "기록 없음"으로 읽히지 않게.
 * busy 면 다시 받는 중이라 단추를 잠근다.
 */
export function CommuteFailNotice({
  onRetry,
  busy = false,
  className = '',
  children = '근태를 불러오지 못했습니다.',
}: {
  onRetry: () => void;
  busy?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[0.78125rem] text-amber-900 ${className}`}
    >
      <span>{children}</span>
      <button
        type="button"
        onClick={onRetry}
        disabled={busy}
        className="shrink-0 cursor-pointer rounded-lg border border-amber-600/40 bg-white px-2.5 py-1 text-[0.75rem] font-bold text-amber-900 hover:bg-amber-50 disabled:cursor-default disabled:opacity-60"
      >
        {busy ? '불러오는 중…' : '다시 시도'}
      </button>
    </div>
  );
}

/** 화면에 걸린 근태 조회 중 끝내 받지 못한 것이 있을 때의 안내. 받는 중이거나 받았으면 아무것도 그리지 않는다. */
export function CommuteLoadNotice({ className = '' }: { className?: string }) {
  const { failed, retry } = useCommuteLoadFailure();
  if (!failed) return null;
  return (
    <CommuteFailNotice onRetry={retry} className={className}>
      근태를 불러오지 못했습니다. 아래 내용은 실제 기록과 다를 수 있습니다.
    </CommuteFailNotice>
  );
}
