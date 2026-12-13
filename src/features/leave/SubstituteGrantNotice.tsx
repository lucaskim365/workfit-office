import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Gift } from 'lucide-react';
import { useNotifications } from '@/features/notification/useNotifications';
import { notificationRepo } from '@/data/notification/notification.repo';
import { substituteLedgerStore } from '@/data/substituteLedger/substituteLedger.repo';
import { useLeave } from '@/features/gw/useLeave';
import { formatMinutes, SUBSTITUTE_GRANT_NOTICE_TITLE } from '@/domain/leave/substituteLedger';
import type { LiveNotification } from '@/domain/liveNotification/schema';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';

export const isSubstituteGrantNotice = (n: LiveNotification) => !n.read && n.title === SUBSTITUTE_GRANT_NOTICE_TITLE;

/**
 * 대체휴무가 지급되면 그 사람이 처음 접속했을 때 한 번 띄우는 창.
 * 읽지 않은 '대체휴무 지급' 알림을 모아 보여 주고, 닫으면(어떤 방법이든) 읽음 처리해 다시 뜨지 않는다.
 */
export function SubstituteGrantNotice({ userId, ledgerPath }: { userId: string | undefined; ledgerPath: string }) {
  const navigate = useNavigate();
  const notis = useNotifications(userId);
  const bal = useLeave(userId);
  const [shown, setShown] = useState<LiveNotification[]>([]);
  /** 이번 접속에서 이미 띄운 알림 — 읽음 처리가 늦게 반영돼도 다시 띄우지 않는다 */
  const seen = useRef(new Set<string>());

  const fresh = useMemo(() => notis.filter((n) => isSubstituteGrantNotice(n) && !seen.current.has(n.id)), [notis]);

  useEffect(() => {
    if (shown.length > 0 || fresh.length === 0) return;
    fresh.forEach((n) => seen.current.add(n.id));
    setShown(fresh);
    // 서버가 넣은 원장 줄을 잔여에 바로 반영
    void substituteLedgerStore.hydrate();
  }, [fresh, shown.length]);

  const close = (go: boolean) => {
    const ids = shown.map((n) => n.id);
    setShown([]);
    for (const id of ids) void notificationRepo.markAsRead(id).catch(() => undefined);
    if (go) navigate(ledgerPath);
  };

  return (
    <Modal
      open={shown.length > 0}
      onClose={() => close(false)}
      width={420}
      title={
        <span className="flex items-center gap-1.5">
          <Gift size={15} className="text-teal" />
          대체휴무가 지급되었습니다
        </span>
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button size="sm" onClick={() => close(true)}>휴가 내역 보기</Button>
          <Button size="sm" variant="primary" onClick={() => close(false)}>확인</Button>
        </div>
      }
    >
      <ul className="space-y-2">
        {shown.map((n) => (
          <li key={n.id} className="rounded-lg border border-border bg-panel-alt px-3 py-2 text-[0.78125rem] leading-relaxed text-ink">
            {n.text}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[0.75rem] text-ink2">
        남은 대체휴무 <strong className="tabular-nums text-teal">{formatMinutes(bal.substituteHoliday.remainingMin)}</strong>
      </p>
    </Modal>
  );
}
