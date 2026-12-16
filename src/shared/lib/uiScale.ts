/**
 * 화면 배율 — 설정 › 글자 크기(--font-scale)로 정한 html 글자 크기 ÷ 16.
 * 화면은 rem 으로 그려 이 배율만큼 커진다. 화면 좌표(마우스·getBoundingClientRect)를 디자인 단위(px 숫자)로 바꿀 때 나눈다.
 */
export const uiScale = (): number => {
  if (typeof window === 'undefined') return 1;
  const v = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return v > 0 ? v / 16 : 1;
};

/** 디자인 단위 px 숫자 → rem — 인라인 스타일 크기·위치가 글자 크기 설정과 함께 커지게 */
export const rem = (px: number): string => `${px / 16}rem`;

/** CSS 길이 — 숫자·'Npx' 는 rem 으로(글자 크기 설정과 함께 커지게), 그 밖('50%', 'auto' 등)은 그대로 */
export const len = <T extends string | number | undefined>(v: T): T | string => {
  if (typeof v === 'number') return rem(v);
  if (typeof v === 'string') {
    const m = /^(-?\d*\.?\d+)px$/.exec(v.trim());
    if (m) return rem(parseFloat(m[1]));
  }
  return v;
};
