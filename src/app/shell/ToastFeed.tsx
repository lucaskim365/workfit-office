import { notificationBody } from '@/domain/liveNotification/schema';
import { useEffect, useRef, useState } from 'react';
import { registerToastListener } from '@/features/notification/useNotifications';

interface ToastData {
  type: string;
  who: string;
  text: string;
  icon: string;
  color: string;
}

const TOAST_VISIBLE = 4200;
const TOAST_ANIM = 450;

interface ToastItem {
  id: number;
  data: ToastData;
  leaving: boolean;
}

/** 우하단 실시간 알림 토스트 피드 — Live Notification 구독으로 실시간 토스트 노출 */
export function ToastFeed() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const uid = useRef(0);

  useEffect(() => {
    return registerToastListener((data) => {
      const id = ++uid.current;
      setItems((list) => [...list, { id, data, leaving: false }]);
      
      setTimeout(() => {
        setItems((list) => list.map((it) => (it.id === id ? { ...it, leaving: true } : it)));
        setTimeout(() => setItems((list) => list.filter((it) => it.id !== id)), TOAST_ANIM + 50);
      }, TOAST_VISIBLE);
    });
  }, []);

  const close = (id: number) => setItems((list) => list.filter((x) => x.id !== id));

  return (
    <div className="pointer-events-none fixed bottom-[1.125rem] right-[1.125rem] z-[80] flex flex-col items-end gap-2.5">
      {items.map((it) => (
        <div
          key={it.id}
          style={{
            borderLeft: `3px solid ${it.data.color}`,
            transform: it.leaving ? 'translateX(1.5rem)' : 'translateX(0)',
            opacity: it.leaving ? 0 : 1,
            transition: `opacity ${TOAST_ANIM}ms ease, transform ${TOAST_ANIM}ms cubic-bezier(.4,0,.2,1)`,
            animation: it.leaving ? 'none' : 'toast-in .4s cubic-bezier(.4,0,.2,1)',
          }}
          className="pointer-events-auto flex w-80 items-start gap-3 rounded-[0.8125rem] border border-border bg-panel px-3.5 py-[0.8125rem] shadow-[0_0.75rem_2rem_rgba(16,24,48,0.18)]"
        >
          <span
            style={{ background: `${it.data.color}1a`, color: it.data.color }}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[0.625rem] text-[1.0625rem]"
          >
            {it.data.icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-1.5">
              <span style={{ color: it.data.color, background: `${it.data.color}14` }} className="rounded-[0.3125rem] px-[0.4375rem] py-px text-[0.59375rem] font-extrabold">
                {it.data.type}
              </span>
              <span className="truncate text-[0.71875rem] font-bold text-ink">{it.data.who}</span>
            </div>
            <div className="text-[0.71875rem] leading-snug text-ink2">
              {notificationBody(it.data)}
            </div>
          </div>
          <button onClick={() => close(it.id)} className="grid h-5 w-5 shrink-0 place-items-center rounded-md text-[0.8125rem] text-ink3 hover:text-ink">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
