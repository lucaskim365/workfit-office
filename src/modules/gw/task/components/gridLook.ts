/* 업무계획 주간·월간 표가 같이 쓰는 칸 모양 — 둘이 늘 같은 선·바탕으로 보이게 한 곳에 둔다 */

/** 이름 열 — 옅은 회색 바탕, 오른쪽 2px 선으로 일정 칸과 나눈다 */
export const NAME_COL_EDGE = 'border-r-2 border-r-border-hi';
export const NAME_COL_BG = 'bg-[#f4f6f9] dark:bg-panel-alt/40';
export const NAME_COL = `${NAME_COL_EDGE} ${NAME_COL_BG}`;

/** 사람과 사람 사이 가로 선 — 기본 칸 선(#e3e8f0)보다 조금 진하게, 날짜 세로 선(#d4dbe7)보다는 옅게 */
export const PERSON_EDGE = 'border-b border-b-[#d9dfe8] dark:border-b-border-hi';

/** 한 칸 안 업무 줄 사이 간격 — 4px(화면 배율과 상관없이 고정). 업무끼리 분리되어 보이게 */
export const ENTRY_GAP = 'space-y-[4px]';

/** 중요 일정 줄 — 예전 화면처럼 노란 칸. 이름 칸은 진한 노랑, 날짜 칸은 오늘·토·일·공휴일 구분 없이 늘 옅은 노랑 */
export const IMPORTANT_HEAD = `${NAME_COL_EDGE} bg-amber-100/70 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300`;
export const IMPORTANT_CELL_BG = 'bg-amber-50 dark:bg-amber-950/20';

/** 묶음(부서·주차)이 바뀌는 굵은 위 선 */
export const GROUP_TOP_EDGE = 'border-t-2 border-t-[#c9d1dc]';

/**
 * 날짜 열 모양 — 머리·중요 일정·사람 칸이 같이 쓴다.
 * 세로 선(날짜 구분)은 가로 선(border-border)보다 한 단계 진하게, 오늘은 좌우 2px 하늘 테두리,
 * 토 옅은 파랑·일/공휴일 옅은 빨강 바탕(오늘이면 오늘 바탕이 먼저).
 */
export function dayColLook(d: { isToday: boolean; isRed: boolean; isSat: boolean }): { edge: string; bg: string } {
  const edge = d.isToday ? 'border-x-2 border-x-sky-300/80' : 'border-l border-l-border-hi';
  const bg = d.isToday
    ? 'bg-sky-50/70 dark:bg-sky-950/25'
    : d.isRed
      ? 'bg-rose-50/50 dark:bg-rose-950/15'
      : d.isSat
        ? 'bg-blue-50/50 dark:bg-blue-950/20'
        : '';
  return { edge, bg };
}

/** 날짜 머리 글 색 — 일요일·공휴일 빨강, 토요일 파랑 */
export const dayHeadTone = (d: { isRed: boolean; isSat: boolean }) =>
  d.isRed ? 'text-rose-600' : d.isSat ? 'text-blue-600 dark:text-blue-300' : 'text-ink2';

/** 이름 열 글자 — 이름은 크게(13px)·조금 굵게, 아래 직급(또는 본직 부서)은 11px */
export const NAME_TEXT = 'text-[0.8125rem] font-semibold';
export const RANK_TEXT = 'text-[0.6875rem]';

/*
 * 글자 크기는 세 단계만 쓴다(업무계획 표·툴바·칸 글 공통):
 *   13px(0.8125rem) 이름·날짜 머리·부서명·표 머리 / 12px(0.75rem) 칸 안 일정 글·중요 일정·툴바 / 11px(0.6875rem) 직급·시각·메모·요약·작은 표시
 * 툴바 제목(14px)만 예외.
 */
