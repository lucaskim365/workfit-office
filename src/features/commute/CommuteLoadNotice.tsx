import { useCommuteLoadFailure } from '@/features/commute/useCommute';

/** 근태를 끝내 받지 못했을 때의 안내 — 빈 화면이 "기록 없음"으로 읽히지 않게. 받는 중이거나 받았으면 아무것도 그리지 않는다. */
export function CommuteLoadNotice({ className = '' }: { className?: string }) {
  const { failed, retry } = useCommuteLoadFailure();
  if (!failed) return null;
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[0.78125rem] text-amber-900 ${className}`}
    >
      <span>근태를 불러오지 못했습니다. 아래 내용은 실제 기록과 다를 수 있습니다.</span>
      <button type="button" onClick={retry} className="shrink-0 rounded-lg border border-amber-600/40 bg-white px-2.5 py-1 text-[0.75rem] font-bold text-amber-900 hover:bg-amber-50">
        다시 시도
      </button>
    </div>
  );
}
