import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import type { EventKind, EventTarget } from './eventFormMapping';

type OutsideKind = Extract<EventKind, 'OUTSIDE' | 'TRIP'>;

/** 종류마다 쓰는 신청서(서식 코드) — 근태 화면의 [외근 신청]·[출장 신청]과 같은 서식 */
const DRAFT_FORMS: Record<OutsideKind, Array<{ code: string; label: string }>> = {
  OUTSIDE: [{ code: '외근', label: '외근 신청서 쓰기' }],
  TRIP: [
    { code: '국내출장', label: '국내출장 신청서 쓰기' },
    { code: '해외출장', label: '해외출장 신청서 쓰기' },
  ],
};

/**
 * 직접 등록 권한이 없는 사람의 새 일정 창 — 외근·출장을 누르면 종류를 바꾸는 대신 신청서 안내를 보인다.
 * `covers(kind)` 가 참인 종류 단추는 눌러도 종류가 바뀌지 않는다.
 */
export function useOutsideByApproval(target: EventTarget) {
  const [shown, setShown] = useState<OutsideKind | null>(null);
  const on = target.mode === 'create' && Boolean(target.outsideByApproval);
  return {
    shown,
    covers: (kind: EventKind): kind is OutsideKind => on && (kind === 'OUTSIDE' || kind === 'TRIP'),
    show: (kind: OutsideKind) => setShown(kind),
    hide: () => setShown(null),
  };
}

/** 외근·출장은 신청서 결재가 끝나면 올라간다는 안내 — PC 는 신청서 작성으로 가는 단추, 모바일은 글만(작성은 PC) */
export function OutsideByApprovalNotice({ kind, date, mobile = false }: { kind: OutsideKind; date: string; mobile?: boolean }) {
  const navigate = useNavigate();
  const name = kind === 'TRIP' ? '출장' : '외근';
  return (
    <div role="status" className={`flex flex-wrap items-center gap-2 border-b border-border bg-amber-soft/60 text-[0.71875rem] text-ink2 ${mobile ? 'mt-2 rounded-lg border px-3 py-2' : 'px-5 py-2'}`}>
      <span className="min-w-0 flex-1">
        {name}은 신청서의 결재가 끝나면 업무계획에 자동으로 올라갑니다.
        {mobile && ' PC 전자결재에서 신청해 주세요.'}
      </span>
      {!mobile &&
        DRAFT_FORMS[kind].map((form) => (
          <Button
            key={form.code}
            size="sm"
            variant="accent"
            onClick={() => navigate(`/gw/approval/new?type=${encodeURIComponent(form.code)}&date=${date}`)}
          >
            <FileText size={12} />
            {form.label}
          </Button>
        ))}
    </div>
  );
}
