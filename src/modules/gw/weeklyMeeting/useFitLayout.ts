import { useLayoutEffect, useRef, useState } from 'react';
import { sheetScreenScale } from '@/lib/sheet';

/**
 * 화면에서는 표를 넓게 편다(글이 좁은 칸에 몰리지 않게) — 글씨 크기는 그대로, 열만 넓힌다.
 * 결재 문서는 종이 폭이라 긴 줄은 문서에서 더 자주 꺾인다(직접 넣은 줄바꿈은 그대로).
 */
const SCREEN_WIDTH = 1280;
/** 팀 상자의 테두리·안쪽 여백(좌우 합) — 표 폭을 화면에 맞출 때 뺀다 */
const SECTION_CHROME = 34;
/** 크게 볼 때 표가 줄어드는 한계 */
const SCREEN_MIN_WIDTH = 320;

/**
 * 표 폭(디자인 단위) — 표를 놓을 자리의 폭에 맞춘다.
 * 크게 보기(125% 등)에서는 화면 폭을 넘지 않게 그만큼 줄인다 — 글씨만 커지고 오른쪽이 잘리지 않는다.
 */
export function useFitWidth(zoom: number) {
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);
  const [avail, setAvail] = useState(SCREEN_WIDTH + SECTION_CHROME);
  useLayoutEffect(() => {
    if (!listEl) return;
    const measure = () => setAvail(listEl.clientWidth / sheetScreenScale());
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(listEl);
    return () => watch.disconnect();
  }, [listEl]);
  return { setListEl, tableWidth: Math.max(SCREEN_MIN_WIDTH, Math.min(SCREEN_WIDTH, Math.floor(avail / zoom) - SECTION_CHROME)) };
}

/** 위에 붙는 띠 — 붙었을 때의 아래 끝(화면 위에서부터 px). 팀으로 건너뛰거나 꾸밈 단추를 붙일 때 띠에 가리지 않게 쓴다 */
export function useStickyBar() {
  const barRef = useRef<HTMLDivElement>(null);
  const [barBottom, setBarBottom] = useState(0);
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => setBarBottom((parseFloat(getComputedStyle(bar).top) || 0) + bar.getBoundingClientRect().height);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(bar);
    return () => watch.disconnect();
  }, []);
  return { barRef, barBottom };
}
