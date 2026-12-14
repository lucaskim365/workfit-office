import type { MinuteRange } from '@/domain/workPlan/timeGrid';
import { isCopyGesture, COPY_BADGE_CLASS } from './dragCopy';
import { useState, useMemo, useRef, useEffect, Fragment, type ReactNode } from 'react';
import type { User } from '@/domain/user/schema';
import type { WorkPlan } from '@/domain/workPlan/schema';
import type { WorkPlanItem } from '@/domain/workPlan/item';
import {
  buildCalendarMonth,
  moveCalendarMonth,
} from '@/domain/calendarEvent/calendarDate';
import { canMoveEntry, type DayCell, type DayEntry, type MemoPlanRef } from '@/domain/workPlan/dayEntries';
import { EntryLine } from './EntryLine';
import { ImportantScheduleText } from './ImportantScheduleText';
import { ENTRY_GAP, GROUP_TOP_EDGE, IMPORTANT_HEAD, NAME_COL, NAME_COL_EDGE, PERSON_EDGE, IMPORTANT_CELL_BG, dayColLook, dayHeadTone, NAME_TEXT, RANK_TEXT } from './gridLook';
import { weekOfMonth, weekOfMonthLabel } from '@/domain/workPlan/weekOfMonth';
import { SPAN_FILL, SPAN_LANE, weekSpans } from './weekSpans';
import { isChairAccount, isUnwrittenWeek } from './teamWeekGroups';
import { useWorkPlanRosterOrder } from '@/features/workPlan/useWorkPlanRosterOrder';
import { CellMemo } from './CellMemo';
import { lineToneOf } from './entryKind';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  LocateFixed,
} from 'lucide-react';

import { useHolidays } from '@/features/holiday/useHolidays';
import { useScrollToRow } from './useScrollToRow';
import { BirthdayMark } from '@/features/birthday/BirthdayProvider';
import { rem, uiScale } from '@/shared/lib/uiScale';

const WEEKDAYS_KO_MON = ['월', '화', '수', '목', '금', '토', '일'];

interface DayInfo {
  dateStr: string;
  dayNum: number;
  monthNum: number;
  weekdayKo: string;
  dayOfWeek: number;
  isSat: boolean;
  isSun: boolean;
  isToday: boolean;
  inCurrentMonth: boolean;
  holidayName?: string;
  isRedDay: boolean;
}

interface WeekBlock {
  weekNum: number;
  /** 화면에 보이는 주차 — '2주차', 다른 달 주차면 '12월 5주차' */
  title: string;
  label: string;
  hasToday: boolean;
  days: DayInfo[];
}

/** 날짜 열 선·바탕 — 주간 탭과 같다(gridLook) */
const colLook = (d: DayInfo) => dayColLook({ isToday: d.isToday, isRed: d.isRedDay, isSat: d.isSat });
const colCls = (d: DayInfo) => {
  const look = colLook(d);
  return `${look.edge} ${look.bg}`;
};

/** 업무계획 한정 — 대표이사 계정은 '위원장 / 위원회'로 */
/** 마우스 옆 안내의 요일(일요일=0) */
const HOVER_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const displayName = (m: User) => (isChairAccount(m) ? '위원장' : m.name);
const rankOf = (m: User) => (isChairAccount(m) ? '위원회' : m.position || m.jobTitle || m.dept || '');

/** 본표와 상단 고정 날짜 머리행이 같은 열 너비를 쓰도록 공유한다 */
const MATRIX_COLGROUP = (
  <colgroup>
    <col style={{ width: '5.9375rem' }} />
    {Array.from({ length: 7 }, (_, i) => (
      <col key={i} style={{ width: 'calc((100% - 5.9375rem) / 7)' }} />
    ))}
  </colgroup>
);

interface WorkPlanTeamMonthlyMatrixProps {
  actor: User;
  todayStr: string;
  members: User[];
  /** 칸 더블클릭·[+] → 그 날짜·그 사람으로 새 일정. 없으면(사용 중이 아닌 계정) 진입점도 없다. */
  onCreate?: (date: string, member: User) => void;
  /** 복사한 업무가 있으면 — 내 칸을 누르면 그날에 붙여넣는다 */
  onPaste?: (date: string) => void;
  /** 칩·여러 날 막대 클릭 */
  onOpenEntry: (entry: DayEntry) => void;
  /** 내 일반 업무를 끌어서 다른 날로 옮긴다. 없으면(사용 중이 아닌 계정) 끌 수 없다 */
  /** 끌어 놓기 — copy 면 같은 내용으로 새로 만들고(Ctrl), 아니면 옮긴다 */
  onMoveItem?: (item: WorkPlanItem, date: string, range?: MinuteRange, copy?: boolean) => void;
  /** 내 칸 메모 저장. 없으면(사용 중이 아닌 계정) 메모는 보기만. 실패하면 이유를 담아 throw */
  onSaveMemo?: (date: string, memoPlan: MemoPlanRef | null, text: string) => Promise<void>;
  /** 보고 있는 달(YYYY-MM) — 화면이 들고 칸 조립 범위로도 쓴다 */
  month: string;
  onMonthChange: (month: string) => void;
  /** 화면이 만든 칸 조회([[useDayEntryIndex]]) — 표는 받아서 그리기만 한다 */
  cellOf: (userId: string, date: string) => DayCell;
  /** 예전 글 원본 — 전사 공통 일정 줄에 쓴다 */
  workPlans: WorkPlan[];
  onOpenCompanySchedule?: (date: string, existingText?: string, planId?: string) => void;
  /** 상단 고정 바 우측에 놓일 부서 필터·검색 */
  filters?: ReactNode;
  /** 날짜 머리 누르기 → 하루 상세 팝업 */
  onOpenDay?: (date: string) => void;
  /** 하루 상세에 열린 날짜 — 머리에 표시 */
  selectedDate?: string | null;
  /** 칸 데이터(일정·외근·결재…)를 아직 받는 중 — 다 받은 뒤에 이번 주차로 옮긴다 */
  loading?: boolean;
  /** 주 보기 — 주어지면 그 월요일이 든 한 주만 그리고 상단 바는 주 이동 */
  weekStart?: string | null;
  onWeekChange?: (monday: string) => void;
  /** 상단 바 맨 앞에 놓일 보기 전환 */
  viewSwitch?: ReactNode;
}

/** 칸 메모 글 크기 — 주간 탭과 같다 */
const MEMO_LOOK = { memo: 'text-[0.6875rem]', mark: 10 } as const;

/** 'YYYY-MM-DD' 에 일수를 더한다(UTC) */
const plusDays = (date: string, days: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

/** 그 날이 든 주의 월요일 */
const mondayOfDate = (date: string) => plusDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

export function WorkPlanTeamMonthlyMatrix({
  actor,
  todayStr,
  members: allMembers,
  month,
  onMonthChange,
  cellOf,
  workPlans: monthlyPlans,
  onCreate,
  onPaste,
  onOpenEntry,
  onMoveItem,
  onSaveMemo,
  onOpenCompanySchedule,
  filters,
  onOpenDay,
  selectedDate,
  loading = false,
  weekStart = null,
  onWeekChange,
  viewSwitch,
}: WorkPlanTeamMonthlyMatrixProps) {
  const { placedElsewhere } = useWorkPlanRosterOrder();
  /** 이름 아래 작은 글 — 겸직 부서 자리에 놓인 사람은 본직 부서, 아니면 직급 */
  const displayRank = (m: User) => (!isChairAccount(m) && placedElsewhere(m) ? m.dept : rankOf(m));
  /** 끌고 있는 내 업무와, 놓으려는 내 칸의 날짜 */
  const [draggedItem, setDraggedItem] = useState<WorkPlanItem | null>(null);
  const [dropDate, setDropDate] = useState<string | null>(null);
  const [dropCopy, setDropCopy] = useState(false);
  /** 마우스 옆 안내 — 누구·며칠(주간 표와 같게) */
  const [hover, setHover] = useState<{ name: string; date: string; x: number; y: number } | null>(null);
  const endDrag = () => {
    setDraggedItem(null);
    setDropDate(null);
  };
  // 내 행은 주마다 맨 위에
  const members = useMemo(() => {
    const me = allMembers.find((m) => m.id === actor.id);
    return me ? [me, ...allMembers.filter((m) => m.id !== actor.id)] : allMembers;
  }, [allMembers, actor.id]);
  // 현재 조회 중인 월 (YYYY-MM)
  // 주 보기는 그 주 월요일이 든 달에서 그 주를 찾는다 — 화면의 달(month)과 상관없이
  const currentMonth = weekStart ? weekStart.slice(0, 7) : month;
  const setCurrentMonth = (next: string | ((prev: string) => string)) =>
    onMonthChange(typeof next === 'function' ? next(month) : next);
  const currentWeekRef = useRef<HTMLTableRowElement | null>(null);
  /** 이번 주차의 '중요 일정' 줄 — 자동 이동 때 이 줄을 고정 날짜 머리줄 바로 아래에 맞춘다 */
  const currentImportantRef = useRef<HTMLTableRowElement | null>(null);
  /** 고정 상단 바와 주차 머리행 — 스크롤 위치의 주차를 상단 바에 표시하는 데 쓴다 */
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const weekHeaderRefs = useRef(new Map<number, HTMLTableRowElement>());
  const [visibleWeekNum, setVisibleWeekNum] = useState<number | null>(null);
  /** 본표 가로 스크롤 영역 — 상단 고정 날짜 머리행의 가로 위치를 맞추는 데 쓴다 */
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const stickyWeekScrollRef = useRef<HTMLDivElement | null>(null);

  // 공휴일 데이터 조회 및 날짜별 매핑
  const holidaysQuery = useHolidays();
  const holidayMap = useMemo(() => {
    const map = new Map<string, string>();
    (holidaysQuery.data ?? []).forEach((h) => {
      map.set(h.date, h.name);
    });
    return map;
  }, [holidaysQuery.data]);

  // 1. 달력 월간 셀을 바탕으로 일주일(월~일 7일) 단위 주차(WeekBlock) 목록 생성
  const weeks = useMemo(() => {
    let cells: { date: string; inCurrentMonth: boolean }[] = [];
    try {
      cells = buildCalendarMonth(currentMonth);
    } catch {
      cells = [];
    }

    const list: WeekBlock[] = [];
    for (let i = 0; i < cells.length; i += 7) {
      const chunk = cells.slice(i, i + 7);
      // 이번 달 날짜가 하루라도 포함된 주차만 포함
      const hasCurrentMonth = chunk.some((c) => c.inCurrentMonth);
      if (!hasCurrentMonth) continue;

      const first = chunk[0];
      const last = chunk[6];
      // weekNum 은 달력 줄 번호(내부 키·스크롤 순서), 화면에 보이는 주차는 title(수요일이 든 달 기준)
      const weekNum = Math.floor(i / 7) + 1;
      const wk = weekOfMonth(first.date);
      const title = !wk ? `${weekNum}주차` : wk.month === Number(currentMonth.slice(5, 7)) ? `${wk.week}주차` : `${wk.month}월 ${wk.week}주차`;
      const fM = Number(first.date.slice(5, 7));
      const fD = Number(first.date.slice(8));
      const lM = Number(last.date.slice(5, 7));
      const lD = Number(last.date.slice(8));
      const label = `${title} (${fM}월 ${fD}일 ~ ${lM}월 ${lD}일)`;
      const hasToday = chunk.some((c) => c.date === todayStr);

      const days: DayInfo[] = chunk.map((c, colIdx) => {
        const [y, m, d] = c.date.split('-').map(Number);
        const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0(일) ~ 6(토)
        const holidayName = holidayMap.get(c.date);
        const isRedDay = dow === 0 || Boolean(holidayName);

        return {
          dateStr: c.date,
          dayNum: d,
          monthNum: m,
          weekdayKo: WEEKDAYS_KO_MON[colIdx],
          dayOfWeek: dow,
          isSat: dow === 6,
          isSun: dow === 0,
          isToday: c.date === todayStr,
          inCurrentMonth: c.inCurrentMonth,
          holidayName,
          isRedDay,
        };
      });

      list.push({
        weekNum,
        title,
        label,
        hasToday,
        // 주 보기는 달 경계를 넘는 날도 흐리게 하지 않는다
        days: weekStart ? days.map((day) => ({ ...day, inCurrentMonth: true })) : days,
      });
    }

    return weekStart ? list.filter((w) => w.days[0].dateStr === weekStart) : list;
  }, [currentMonth, todayStr, holidayMap, weekStart]);

  // 2. 칸 목록은 화면이 만들어 내려 준다(cellOf) — 같은 범위는 monthGridDates(month)
  // 전사 공통 중요 일정 맵 (__COMPANY__)
  const companyPlansMap = useMemo(() => {
    const map = new Map<string, WorkPlan>();
    for (const plan of monthlyPlans) {
      if (plan.ownerUserId === '__COMPANY__') map.set(plan.date, plan);
    }
    return map;
  }, [monthlyPlans]);

  // 이번 주차 날짜 머리줄을 화면 맨 위(고정 상단 바 바로 아래)로 — 늦게 온 데이터로 표가 길어져도 자리를 다시 맞춘다
  const scrollToCurrentWeek = useScrollToRow({
    targetRef: currentImportantRef,
    barRef: stickyBarRef,
    contentRef: tableScrollRef,
    extraOffset: () => {
      const head = currentWeekRef.current?.getBoundingClientRect();
      const important = currentImportantRef.current?.getBoundingClientRect();
      const headerH = head && important ? important.top - head.top : 0;
      // 1px 덜 띄워 본표 머리줄이 고정 머리줄 밑으로 완전히 숨게(반올림으로 머리줄 끝이 살짝 비치지 않게)
      return 4 * uiScale() - 1 + headerH;
    },
  });

  // 이번 달 월간을 열면 칸 데이터를 다 받은 뒤 한 번 옮긴다(같은 달을 보는 동안 다시 옮기지 않는다)
  const hasMembers = members.length > 0;
  const autoScrolledFor = useRef<string | null>(null);
  useEffect(() => {
    const key = weekStart || currentMonth !== todayStr.slice(0, 7) ? null : currentMonth;
    if (key === null) {
      autoScrolledFor.current = null;
      return;
    }
    if (loading || !hasMembers || autoScrolledFor.current === key) return;
    // 그린 다음 프레임에 — 방금 들어온 데이터의 칸 높이가 잡힌 뒤
    const frame = requestAnimationFrame(() => {
      autoScrolledFor.current = key;
      scrollToCurrentWeek();
    });
    return () => cancelAnimationFrame(frame);
  }, [currentMonth, todayStr, hasMembers, weekStart, loading, scrollToCurrentWeek]);

  useEffect(() => {
    const update = () => {
      const barBottom = stickyBarRef.current?.getBoundingClientRect().bottom ?? 0;
      let current: number | null = null;
      weekHeaderRefs.current.forEach((row, weekNum) => {
        // 머리줄이 고정 머리줄 자리(상단 바 아래 틈 + 테두리)까지 올라오면 그 주차 — 자동 이동으로 꼭 그 자리에 놓였을 때도 잡히게 여유 4px
        if (row.getBoundingClientRect().top <= barBottom + 4 * uiScale() + 1 + 4 && (current === null || weekNum > current)) current = weekNum;
      });
      // 표 끝을 지나 스크롤했으면 고정 날짜 머리행을 내린다
      const tableBottom = tableScrollRef.current?.getBoundingClientRect().bottom ?? Infinity;
      if (tableBottom <= barBottom + 48) current = null;
      setVisibleWeekNum(current);
    };
    update();
    // 스크롤 컨테이너가 화면 레이아웃에 따라 달라서 캡처 단계에서 모든 스크롤을 받는다
    document.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      document.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [currentMonth]);

  const handlePrevMonth = () => {
    setCurrentMonth((prev) => moveCalendarMonth(prev, -1));
  };

  const handleNextMonth = () => {
    setCurrentMonth((prev) => moveCalendarMonth(prev, 1));
  };

  const handleThisMonth = () => {
    setCurrentMonth(todayStr.slice(0, 7));
  };

  const [yearNum, monthNum] = currentMonth.split('-').map(Number);
  const stickyWeek = visibleWeekNum !== null ? weeks.find((w) => w.weekNum === visibleWeekNum) : undefined;

  /**
   * 주차 날짜 머리행의 칸들 (주차 + 월~일) — 본표와 상단 고정 머리행이 함께 쓴다. 주간 탭 날짜 머리와 같은 모양:
   * 왼쪽 정렬 '요일 날짜', 오늘은 하늘 바탕 + 좌우 2px 선 + '· 오늘', 토요일 파랑·일요일·공휴일 빨강(공휴일 이름은 옆에), 다른 달은 'M/D' 흐리게.
   */
  const renderWeekHeaderCells = (week: WeekBlock) => (
    <>
      <th
        title={`${week.days[0].monthNum}/${week.days[0].dayNum}~${week.days[6].monthNum}/${week.days[6].dayNum}`}
        className={`${NAME_COL} border-b border-b-border-hi px-2 py-1.5 text-left text-[0.8125rem] font-semibold ${week.hasToday ? 'text-sky-700 dark:text-sky-300' : 'text-ink3'}`}
      >
        {week.title}
      </th>

      {week.days.map((d) => {
        const isOtherMonth = !d.inCurrentMonth;
        const targetMonth = d.dateStr.slice(0, 7);
        const look = colLook(d);
        const tone = d.isToday
          ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
          : `${look.bg} ${dayHeadTone({ isRed: d.isRedDay, isSat: d.isSat })}`;

        return (
          <th
            key={d.dateStr}
            onClick={() => {
              if (onOpenDay) onOpenDay(d.dateStr);
              else if (isOtherMonth) setCurrentMonth(targetMonth);
            }}
            title={onOpenDay ? '그날 모두의 일정 보기' : d.holidayName}
            className={`truncate border-b border-b-border-hi ${look.edge} px-2 py-1.5 text-left text-[0.8125rem] font-semibold ${tone} ${
              isOtherMonth ? 'opacity-45 hover:opacity-100' : ''
            } ${onOpenDay || isOtherMonth ? 'cursor-pointer' : ''} ${
              selectedDate === d.dateStr ? 'shadow-[inset_0_-0.125rem_0_0] shadow-teal' : ''
            }`}
          >
            {d.weekdayKo} {isOtherMonth ? `${d.monthNum}/${d.dayNum}` : d.dayNum}
            {d.isToday && <span className="font-normal"> · 오늘</span>}
            {d.holidayName && <span className="ml-1 text-[0.6875rem] font-normal">{d.holidayName}</span>}
          </th>
        );
      })}
    </>
  );

  const weekHeaderRowClass = (_week: WeekBlock) => 'bg-panel';

  return (
    <div className="space-y-2">
      {/* ── 월간 상단 툴바 (스크롤해도 상단 고정) ── */}
      <div ref={stickyBarRef} className="sticky top-[var(--shell-top)] z-40">
      <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-panel px-2 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {viewSwitch}
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          {weekStart && onWeekChange ? (
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => onWeekChange(plusDays(weekStart, -7))} aria-label="지난주" className="grid h-7 w-7 place-items-center rounded-md text-ink3 transition-colors hover:bg-panel-alt hover:text-ink">
                <ChevronLeft size={16} />
              </button>
              <button type="button" onClick={() => onWeekChange(mondayOfDate(todayStr))} className="h-7 rounded-md px-2 text-[0.75rem] font-semibold text-ink2 transition-colors hover:bg-panel-alt hover:text-ink">
                이번 주
              </button>
              <button type="button" onClick={() => onWeekChange(plusDays(weekStart, 7))} aria-label="다음 주" className="grid h-7 w-7 place-items-center rounded-md text-ink3 transition-colors hover:bg-panel-alt hover:text-ink">
                <ChevronRight size={16} />
              </button>
            </div>
          ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="이전 달"
              className="grid h-7 w-7 place-items-center rounded-md text-ink3 transition-colors hover:bg-panel-alt hover:text-ink"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={handleThisMonth}
              className="h-7 rounded-md px-2 text-[0.75rem] font-semibold text-ink2 transition-colors hover:bg-panel-alt hover:text-ink"
            >
              이번 달
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="다음 달"
              className="grid h-7 w-7 place-items-center rounded-md text-ink3 transition-colors hover:bg-panel-alt hover:text-ink"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          )}

          <h2 className="ml-1 text-[0.875rem] font-bold text-ink flex items-center gap-1.5">
            {weekStart && weeks[0] ? (
              <span>
                {weekOfMonthLabel(weeks[0].days[0].dateStr)}
                <span className="ml-1.5 text-[0.75rem] font-medium text-ink3">
                  {weeks[0].days[0].monthNum}/{weeks[0].days[0].dayNum} ~ {weeks[0].days[6].monthNum}/{weeks[0].days[6].dayNum}
                </span>
              </span>
            ) : (
              <span>{yearNum}년 {monthNum}월</span>
            )}
          </h2>

          {!weekStart && currentMonth === todayStr.slice(0, 7) && (
            <button
              type="button"
              onClick={scrollToCurrentWeek}
              title="이번 주로" className="flex h-7 items-center gap-1 rounded-md px-2 text-[0.75rem] font-semibold text-ink3 transition-colors hover:bg-panel-alt hover:text-ink"
            >
              <LocateFixed size={12} />
              <span>이번 주</span>
            </button>
          )}
        </div>

        {/* 필터·검색 및 액션 버튼 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {filters}
        </div>
      </div>

      </div>

      {/* 스크롤 중인 주차의 날짜·요일 머리행 — 아래쪽 사람 행에서도 날짜가 보이도록 상단 바 아래에 붙인다.
          본표는 가로 스크롤 래퍼 안에 있어 머리행에 sticky를 걸 수 없으므로 같은 열 구성으로 따로 그린다. */}
      {stickyWeek && (
        <div
          ref={(el) => {
            stickyWeekScrollRef.current = el;
            if (el && tableScrollRef.current) el.scrollLeft = tableScrollRef.current.scrollLeft;
          }}
          className="absolute inset-x-0 top-full mt-1 overflow-hidden rounded-lg border border-border-hi bg-panel shadow-md"
        >
          <table className="w-full min-w-[61.25rem] table-fixed border-collapse text-left text-[0.6875rem]">
            {MATRIX_COLGROUP}
            <thead>
              <tr className={weekHeaderRowClass(stickyWeek)}>{renderWeekHeaderCells(stickyWeek)}</tr>
            </thead>
          </table>
        </div>
      )}
      </div>

      {/* ── 일주일 단위로 끊어서 아래로 이어지는 단일 통합 매트릭스 표 (가로너비 일치 & 일체형 엑셀 뷰) ── */}
      <div
        ref={tableScrollRef}
        onScroll={(e) => {
          if (stickyWeekScrollRef.current) stickyWeekScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
        }}
        className="overflow-x-auto rounded-xl border border-border-hi bg-panel scrollbar-thin [contain:inline-size]"
      >
        <table className="w-full min-w-[61.25rem] table-fixed border-collapse text-left text-[0.6875rem] select-text">
          {MATRIX_COLGROUP}

          <tbody>
            {weeks.map((week, wIdx) => {
              return (
                <Fragment key={week.weekNum}>
                  {/* 주차 구분 날짜 헤더 행 (주차 정보 + 7개 요일 날짜) */}
                  <tr
                    ref={(row) => {
                      if (row) weekHeaderRefs.current.set(week.weekNum, row);
                      else weekHeaderRefs.current.delete(week.weekNum);
                      if (week.hasToday) currentWeekRef.current = row;
                    }}
                    className={`${wIdx > 0 ? GROUP_TOP_EDGE : ''} ${weekHeaderRowClass(week)}`}
                  >
                    {renderWeekHeaderCells(week)}
                  </tr>

                  {/* 중요 일정 — 전사 공통(주간 탭과 같은 모양) */}
                  <tr
                    ref={(row) => {
                      if (week.hasToday) currentImportantRef.current = row;
                    }}
                    className="bg-panel"
                  >
                    <th className={`${IMPORTANT_HEAD} border-b border-b-border px-2 py-1 text-left text-[0.75rem] font-bold`}>중요 일정</th>
                    {week.days.map((d) => {
                      const dayStr = d.dateStr;
                      const cPlan = companyPlansMap.get(dayStr);
                      const content = cPlan?.content?.trim() || '';
                      return (
                        <td
                          key={dayStr}
                          onClick={() => onOpenCompanySchedule?.(dayStr, content, cPlan?.id)}
                          className={`group/cell cursor-pointer border-b border-b-border ${colLook(d).edge} ${IMPORTANT_CELL_BG} px-2 py-1 align-top text-[0.75rem] text-rose-600 ${!d.inCurrentMonth ? 'opacity-50' : ''}`}
                        >
                          {content ? (
                            <ImportantScheduleText text={content} />
                          ) : (
                            <span className="text-[0.6875rem] text-ink3 opacity-0 group-hover/cell:opacity-70">+ 등록</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {/* 해당 주차의 임직원 줄 — 나는 맨 위, 굵은 아래 선으로 구분 */}
                  {members.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-[0.75rem] text-ink3">
                        조회된 직원이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    members.map((member) => {
                      const isMe = member.id === actor.id;
                      const weekDates = week.days.map((day) => day.dateStr);
                      const spans = weekSpans(weekDates.map((date) => [date]), (date) => cellOf(member.id, date).entries);
                      const spanKeys = new Set(spans.map((sp) => sp.key));
                      // 이번 주 미작성 — 이름을 진한 주황으로(글자를 덧붙이지 않는다)
                      const unwritten = isUnwrittenWeek(member.id, cellOf, todayStr, weekDates);
                      // 줄 아래 선 — 나는 맨 위라 굵은 선으로 다른 사람과 나눈다
                      const edge = isMe && members.length > 1 ? 'border-b-2 border-b-[#c9d1dc]' : PERSON_EDGE;
                      return (
                        <tr
                          key={`${week.weekNum}-${member.id}`}
                          className="group/row bg-panel hover:bg-[#fafbfc] dark:hover:bg-panel-alt/20"
                        >
                          <th
                            scope="row"
                            className={`${isMe ? `${NAME_COL_EDGE} bg-sky-50/70 dark:bg-sky-950/20` : NAME_COL} px-2 py-1 text-left align-top font-normal ${edge}`}
                          >
                            <div className="flex items-center gap-1">
                              <span className={`truncate ${NAME_TEXT} ${unwritten ? 'text-orange-700 dark:text-orange-300' : 'text-ink'}`} title={unwritten ? '이번 주 미작성' : undefined}>
                                {displayName(member)}
                              </span>
                              <BirthdayMark userId={member.id} />
                              {isMe && <span className="rounded bg-teal-soft/60 px-1 text-[0.6875rem] font-bold text-teal">나</span>}
                            </div>
                            <div className={`truncate ${RANK_TEXT} leading-tight text-ink3`}>{displayRank(member)}</div>
                          </th>

                          {/* 7일치 칸 (월~일) */}
                          {week.days.map((d, dayIndex) => {
                            const dayStr = d.dateStr;
                            const cell = cellOf(member.id, dayStr);
                            // 여러 날 외근·출장·휴가는 시작 칸에서 한 줄로 길게 그리고, 걸친 칸은 그만큼 위를 비운다
                            const entries = cell.entries.filter((entry) => !spanKeys.has(entry.key));
                            const covering = spans.filter((sp) => sp.start <= dayIndex && dayIndex <= sp.end);
                            const lanes = covering.length ? Math.max(...covering.map((sp) => sp.lane)) + 1 : 0;
                            const starting = spans.filter((sp) => sp.start === dayIndex);
                            // 내 칸을 누르면 새 일정, 남의 칸을 누르면 그날 상세(팝업)
                            const onCellClick = isMe
                              ? onPaste ? () => onPaste(dayStr) : onCreate ? () => onCreate(dayStr, member) : undefined
                              : onOpenDay ? () => onOpenDay(dayStr) : undefined;
                            // 끌고 있는 업무는 내 칸에만 놓을 수 있다
                            const droppable = isMe && draggedItem !== null;
                            const canAdd = isMe && !!onCreate && !onPaste;

                            return (
                              <td
                                key={dayStr}
                                onMouseMove={(e) => setHover({ name: displayName(member), date: dayStr, x: e.clientX, y: e.clientY })}
                                onMouseLeave={() => setHover(null)}
                                onDragOver={droppable ? (e) => {
                                  e.preventDefault();
                                  const copy = isCopyGesture(e);
                                  e.dataTransfer.dropEffect = copy ? 'copy' : 'move';
                                  if (dropDate !== dayStr) setDropDate(dayStr);
                                  if (dropCopy !== copy) setDropCopy(copy);
                                } : undefined}
                                onDrop={droppable ? (e) => {
                                  e.preventDefault();
                                  const copy = isCopyGesture(e);
                                  if (copy || draggedItem.date !== dayStr) onMoveItem?.(draggedItem, dayStr, undefined, copy);
                                  endDrag();
                                } : undefined}
                                // 위(일정) 칸 누르기 — 내 칸은 일정 창, 남의 칸은 하루 상세. 아래 메모 칸은 CellMemo 가 받는다
                                onClick={onCellClick}
                                title={isMe && onPaste ? '여기에 붙여넣기' : undefined}
                                // h-px: 칸 안 div 가 행 높이를 꽉 채우게(h-full) — 줄이 늘면 위 일정 칸만 늘고 메모 칸은 바닥에 그대로
                                className={`group/cell relative h-px px-1.5 py-1 align-top ${colCls(d)} ${edge} ${
                                  isMe && onPaste ? 'cursor-copy hover:!bg-teal-soft/20' : onCellClick ? 'cursor-pointer' : ''
                                } ${!d.inCurrentMonth ? 'opacity-50' : ''} ${droppable && dropDate === dayStr ? 'outline outline-2 -outline-offset-2 outline-teal' : ''}`}
                              >
                                {droppable && dropDate === dayStr && dropCopy && <span className={COPY_BADGE_CLASS}>+ 복사</span>}
                                <div className="flex h-full flex-col">
                                  {lanes > 0 && <div className="shrink-0" style={{ height: rem(lanes * SPAN_LANE) }} aria-hidden />}
                                  {starting.map((sp) => {
                                    const days = sp.end - sp.start + 1;
                                    return (
                                      <div
                                        key={sp.key}
                                        className={`absolute z-[1] rounded-r ${SPAN_FILL[lineToneOf(sp.entry)]}`}
                                        style={{
                                          top: rem(4 + sp.lane * SPAN_LANE),
                                          left: rem(6),
                                          width: `calc(${days} * 100% + ${days - 1}px - ${rem(12)})`,
                                        }}
                                      >
                                        <EntryLine entry={sp.entry} onOpen={onOpenEntry} hideTime />
                                      </div>
                                    );
                                  })}
                                  <div className={`min-h-[1.375rem] ${ENTRY_GAP} ${canAdd ? 'pr-5' : ''}`}>
                                    {entries.map((entry) => {
                                      const line = <EntryLine entry={entry} onOpen={onOpenEntry} wrap />;
                                      const item = entry.item;
                                      if (!onMoveItem || !item || !canMoveEntry(entry, actor.id)) return <Fragment key={entry.key}>{line}</Fragment>;
                                      return (
                                        <div
                                          key={entry.key}
                                          draggable
                                          onDragStart={(e) => {
                                            e.dataTransfer.effectAllowed = 'copyMove';
                                            e.dataTransfer.setData('text/plain', item.title);
                                            setDraggedItem(item);
                                          }}
                                          onDragEnd={endDrag}
                                          className={draggedItem?.id === item.id ? 'opacity-50' : ''}
                                        >
                                          {line}
                                        </div>
                                      );
                                    })}
                                  </div>
                                  {/* 아래 칸: 메모 — 바닥에 붙는다. 내 칸은 눌러서 바로 고친다 */}
                                  <div className="mt-auto">
                                    <CellMemo
                                      key={`${cell.memoPlan?.id ?? 'new'}|${cell.memo ?? ''}`}
                                      text={cell.memo}
                                      label={`${displayName(member)} ${d.monthNum}월 ${d.dayNum}일 메모`}
                                      onSave={isMe && onSaveMemo ? (text) => onSaveMemo(dayStr, cell.memoPlan, text) : undefined}
                                      look={MEMO_LOOK}
                                    />
                                  </div>
                                </div>
                                {canAdd && (
                                  <button
                                    type="button"
                                    aria-label={`${d.monthNum}월 ${d.dayNum}일 일정 추가`}
                                    title="일정 추가"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onCreate!(dayStr, member);
                                    }}
                                    className={`absolute right-1 top-1 z-[2] grid h-[1.125rem] w-[1.125rem] place-items-center rounded text-ink3 transition-opacity hover:text-ink2 hover:opacity-100 group-hover/cell:opacity-80 ${lanes > 0 ? 'opacity-0' : 'opacity-50'}`}
                                  >
                                    <Plus size={13} strokeWidth={2.5} />
                                  </button>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 마우스 옆 안내 — 누구·며칠 */}
      {hover && !draggedItem && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 rounded bg-ink/85 px-1.5 py-0.5 text-[0.6875rem] text-panel"
          style={{ left: hover.x + 12, top: hover.y + 14 }}
        >
          {hover.name} · {Number(hover.date.slice(5, 7))}월 {Number(hover.date.slice(8))}일 {HOVER_WEEKDAYS[new Date(`${hover.date}T00:00:00Z`).getUTCDay()]}
        </div>
      )}
    </div>
  );
}
