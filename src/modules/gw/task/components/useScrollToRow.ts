import { useCallback, useEffect, useRef, type RefObject } from 'react';

/** 사용자가 직접 움직이면 따라가기를 멈춘다 */
const USER_EVENTS = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
/** 표 높이가 이만큼 안 바뀌면 다 그려진 것으로 보고 멈춘다 */
const IDLE_MS = 1500;
/** 아무리 늦어도 이때는 멈춘다 */
const MAX_MS = 8000;

/**
 * 표 안의 한 줄(예: 이번 주 날짜 머리줄)을 화면 맨 위 — 고정 막대 바로 아래로 옮긴다.
 *
 * 옮기기 시작한 뒤에도 데이터가 늦게 와서 위쪽 칸이 길어지면 줄이 밀려 내려간다(중간에 멈춘 것처럼 보임).
 * 그래서 옮긴 뒤 표(contentRef) 높이가 바뀔 때마다 자리를 다시 맞추고, 높이가 잠잠해지거나
 * 사용자가 휠·터치·키·클릭으로 직접 움직이면 바로 멈춘다.
 */
export function useScrollToRow({
  targetRef,
  barRef,
  contentRef,
  extraOffset,
}: {
  /** 맨 위에 올 줄 */
  targetRef: RefObject<HTMLElement | null>;
  /** 화면 위에 붙는(sticky) 막대 — 그 아래에 줄을 놓는다 */
  barRef: RefObject<HTMLElement | null>;
  /** 높이가 바뀌는지 지켜볼 표 */
  contentRef: RefObject<HTMLElement | null>;
  /** 막대 아래에 더 띄울 거리(px) — 막대 밑에 떠 있는 다른 머리줄 등. 없으면 4px */
  extraOffset?: () => number;
}) {
  const stopRef = useRef<(() => void) | null>(null);

  const align = useCallback(
    (behavior: ScrollBehavior) => {
      const row = targetRef.current;
      if (!row) return false;
      const bar = barRef.current;
      // 막대가 붙는 자리(top, 상단 바·탭 줄 높이) + 막대 높이 — 이만큼 띄워야 줄이 막대에 가리지 않는다
      // 문서 전체에 scroll-padding-top(상단 바·탭 줄 높이, index.css)이 이미 걸려 있어 scrollIntoView 가 그만큼 더 띄운다 — 두 번 띄우지 않게 뺀다
      const rootPad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      const offset = (bar ? (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight : 0) - rootPad;
      row.style.scrollMarginTop = `${offset + (extraOffset ? extraOffset() : 4)}px`;
      row.scrollIntoView({ behavior, block: 'start', inline: 'nearest' });
      return true;
    },
    [targetRef, barRef, extraOffset],
  );

  const start = useCallback(() => {
    stopRef.current?.();
    if (!align('smooth')) return;
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return;

    let first = true;
    let idle = window.setTimeout(() => stop(), IDLE_MS);
    const hard = window.setTimeout(() => stop(), MAX_MS);
    const ro = new ResizeObserver(() => {
      // 지켜보기 시작할 때 한 번 불린다 — 그때는 부드럽게 옮기는 중이라 건드리지 않는다
      if (first) {
        first = false;
        return;
      }
      align('auto');
      window.clearTimeout(idle);
      idle = window.setTimeout(() => stop(), IDLE_MS);
    });
    function stop() {
      ro.disconnect();
      window.clearTimeout(idle);
      window.clearTimeout(hard);
      USER_EVENTS.forEach((ev) => window.removeEventListener(ev, stop, true));
      if (stopRef.current === stop) stopRef.current = null;
    }
    ro.observe(content);
    USER_EVENTS.forEach((ev) => window.addEventListener(ev, stop, { capture: true, passive: true }));
    stopRef.current = stop;
  }, [align, contentRef]);

  // 화면을 떠나면 멈춘다
  useEffect(() => () => stopRef.current?.(), []);

  return start;
}
