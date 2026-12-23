import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { movePinnedRoom, pinDragTarget } from '@/features/chat/pinnedRooms';

/**
 * 휴대폰 방 목록 — 고정한 방의 손잡이를 잡고 위아래로 끌어 고정 순서를 바꾼다.
 * 줄 전체는 스크롤·길게 누르기(메뉴)와 손동작이 겹쳐서 손잡이에서만 끈다(손잡이는 touch-action: none).
 * 끄는 손가락이 이웃 고정방의 가운데를 넘으면 그때마다 자리를 바꾼다 — 놓을 자리를 따로 그리지 않아도 줄이 따라 움직인다.
 * 고정한 줄에는 `data-pin-row={방 번호}` 를 단다. 줄이 옮겨지면 손잡이가 DOM 에서 다시 꽂혀 포인터를 놓칠 수 있어, 움직임은 창(window)에서 듣는다.
 */
export function usePinDrag(me: string) {
  const [dragId, setDragId] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const start = useCallback(
    (e: ReactPointerEvent, roomId: string) => {
      e.preventDefault();
      e.stopPropagation();
      stop.current?.();
      const pointerId = e.pointerId;
      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const rows = [...document.querySelectorAll<HTMLElement>('[data-pin-row]')].map((el) => {
          const r = el.getBoundingClientRect();
          return { id: el.dataset.pinRow ?? '', top: r.top, height: r.height };
        });
        const target = pinDragTarget(rows, roomId, ev.clientY);
        if (target) movePinnedRoom(me, roomId, target);
      };
      const end = (ev?: PointerEvent) => {
        if (ev && ev.pointerId !== pointerId) return;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        stop.current = null;
        setDragId(null);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      stop.current = () => end();
      setDragId(roomId);
    },
    [me],
  );

  return { dragId, start };
}
