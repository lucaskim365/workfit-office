import { useCallback, useLayoutEffect, useRef } from 'react';

/** 화면마다 마지막 스크롤 위치 */
const saved = new Map<string, number>();
/** 방에 들어가 있는 화면 — 돌아오면 자리를 되돌린다. 다른 메뉴에 갔다 오면(표시가 없으면) 맨 위에서 시작한다 */
const returning = new Set<string>();

/** 방에 들어갈 때 부른다 — 목록으로 돌아오면 보던 자리에서 이어 본다 */
export function keepScrollForReturn(key: string): void {
  returning.add(key);
}

/**
 * 스크롤 위치 지키기 — 대화 목록에서 방에 들어갔다 나오면 보던 자리에서 이어 본다(다른 메뉴에 갔다 오면 맨 위).
 * 목록은 방을 여는 동안 화면에서 사라졌다가 다시 그려지므로, 스크롤할 때마다 자리를 적어 두고 다시 그려질 때 한 번 되돌린다.
 * ready: 내용이 그려졌나(목록이 비어 있을 때 되돌리면 맨 위로 붙는다).
 */
export function useKeepScroll(key: string, ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  /** 자리를 정해 준 스크롤 칸 — 칸이 새로 그려지면 다시 정한다. 이 훅을 쓰는 화면은 그대로 있고 칸만 사라졌다 나타나기도 한다 */
  const settled = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !ready || settled.current === el) return;
    settled.current = el;
    const top = returning.delete(key) ? saved.get(key) : 0;
    saved.set(key, top ?? 0);
    if (top) el.scrollTop = top;
  });
  const onScroll = useCallback(() => {
    // 자리를 정하기 전(내용이 아직 없을 때)의 0 은 적지 않는다
    const el = ref.current;
    if (el && settled.current === el) saved.set(key, el.scrollTop);
  }, [key]);
  return { ref, onScroll };
}
