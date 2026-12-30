import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bold, ChevronLeft, ChevronRight, FileCheck2, Italic, Settings2, Strikethrough } from 'lucide-react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useHolidayDates } from '@/features/holiday/useHolidays';
import { useSaveWeeklySheet, useSaveWeeklyTeams, useSubmitWeeklyReport, useWeeklyMeetingAccess, useWeeklyReport, useWeeklySheets, useWeeklyTeams } from '@/features/weeklyMeeting/useWeeklyMeeting';
import { WeeklyReportPartialError, WeeklySheetConflictError } from '@/data/weeklyMeeting/weeklyMeeting.repo';
import {
  carryTexts,
  dayText,
  isBlankTeam,
  orderTeams,
  reportDayOf,
  reportDepts,
  shiftWeek,
  stackReport,
  teamIcon,
  teamLabel,
  teamSheet,
  teamTexts,
  topHeadId,
  weekRangeText,
  weekStartOf,
  type TeamTexts,
  type WeeklySheet,
} from '@/domain/weeklyMeeting/engine';
import { DOC_SHEET_VIEW } from '@/domain/approvalForm/sheet/approvalSheet';
import { calendarToday } from '@/domain/calendarEvent/calendarDate';
import { SheetView, parseSheet, sheetScreenScale, type Sheet } from '@/lib/sheet';
import { GwHead, fmtDateTime } from '@/modules/gw/_gw';
import { TeamSettingsModal, type TeamSettingRow } from './TeamSettingsModal';
import { CellTextEditor, PLAIN, type CellText, type CellTextEditorHandle, type Flags } from './CellTextEditor';
import { Button } from '@/shared/ui/Button';
import { alertDialog, confirmDialog } from '@/shared/ui/dialog';

/**
 * 화면에서는 표를 넓게 편다(글이 좁은 칸에 몰리지 않게) — 글씨 크기는 그대로, 열만 넓힌다.
 * 결재 문서는 종이 폭(DOC_SHEET_VIEW)이라 긴 줄은 문서에서 더 자주 꺾인다(직접 넣은 줄바꿈은 그대로).
 * 크게 보기(125% 등)에서는 화면 폭을 넘지 않게 표 폭을 그만큼 줄인다 — 글씨만 커지고 오른쪽이 잘리지 않는다
 */
const SCREEN_WIDTH = 1280;
/** 팀 상자의 테두리·안쪽 여백(좌우 합) — 표 폭을 화면에 맞출 때 뺀다 */
const SECTION_CHROME = 34;
/** 크게 볼 때 표가 줄어드는 한계 — 이보다 좁아지면 옆으로 스크롤한다 */
const SCREEN_MIN_WIDTH = 480;
/** 꾸밈 단추가 차지하는 높이(디자인 단위) — 화면 위에 붙을 때 띠 아래로 이만큼 내려 놓는다 */
const TOOLBAR_ROOM = 50;
/** 화면의 칸 여백·줄 간격 — 문서보다 넉넉하게 */
const CELL_ROOMY = '!px-3 !py-2 leading-relaxed';

/** 회의 때 크게 보기 — 글씨를 키우고 표 폭은 화면에 맞게 줄인다(줄바꿈이 늘어난다) */
const ZOOMS = [1, 1.25, 1.5, 2] as const;

interface Block {
  deptId: string;
  deptName: string;
  /** 화면·문서에 적을 팀 이름 — 팀 설정의 이름, 없으면 조직도 이름에서 끝의 '팀'을 뗀 것 */
  label: string;
  icon: string;
  /** 부서 이름 옆에 적을 사람 — 발표자를 정했으면 그 사람, 아니면 부서장('홍길동 부장') */
  headText: string;
  /** 발표자로 정해 둔 사람(없으면 '' — 부서장) */
  reporterId: string;
  saved: WeeklySheet | null;
  /** 쓴 글 — 저장된 것, 없으면 지난주 예정 업무를 왼쪽에 채운 새 글 */
  texts: TeamTexts;
  /** 팀 표 — 결재 문서에 이 표가 담긴다(화면에는 열 너비만 넓혀 그린다) */
  sheet: Sheet;
  /** 내 부서인가 */
  mine: boolean;
}

type TeamSide = 'left' | 'right';
const SIDES: readonly TeamSide[] = ['left', 'right'];
/** 글을 쓰는 줄 — 팀 표는 머리 줄(0) 아래 큰 칸 한 줄 */
const BODY_ROW = 1;

/** 고른 칸 */
interface Picked {
  deptId: string;
  side: TeamSide;
}

interface Editing extends Picked {
  /** 칸에 처음 넣을 글 */
  initial: CellText;
  /** 내가 이 칸에서 마지막으로 본 저장된 글 — 다른 사람이 그사이 이 칸을 바꿨는지 가린다 */
  seen: CellText;
  /** 저장에 실패해 쓰던 글로 다시 연 칸 */
  retry: boolean;
  /** 고치기 시작할 때 본 저장 시각 — 그사이 다른 사람이 저장했는지 가린다 */
  base: string;
  dirty: boolean;
}

/** 저장한 칸 변경 하나 */
interface HistoryStep extends Picked {
  before: CellText;
  after: CellText;
}

const sideText = (t: TeamTexts, side: TeamSide): CellText =>
  side === 'left' ? { text: t.left, marks: t.leftMarks ?? [] } : { text: t.right, marks: t.rightMarks ?? [] };

function withSide(t: TeamTexts, side: TeamSide, next: CellText): TeamTexts {
  const l = side === 'left' ? next : sideText(t, 'left');
  const r = side === 'right' ? next : sideText(t, 'right');
  return { left: l.text, right: r.text, ...(l.marks.length ? { leftMarks: l.marks } : {}), ...(r.marks.length ? { rightMarks: r.marks } : {}) };
}

/** 부서장 표기 — 이름 + 직책(팀장·소장 등). 직책이 없는 사람은 직급 */
const personLabel = (u: { name: string; position: string; jobTitle?: string | null }) => `${u.name} ${(u.jobTitle ?? '').trim() || u.position}`;

/** 부서장이 아닌 사람 표기 — 이름 + 직급(직책이 모두 '팀원'이라 가려지지 않으므로) */
const memberLabel = (u: { name: string; position: string }) => `${u.name} ${u.position}`;

const sameText = (a: CellText, b: CellText) => a.text === b.text && JSON.stringify(a.marks) === JSON.stringify(b.marks);

const TOOLS = [
  { flag: 'b', label: '굵게 (Ctrl+B)', Icon: Bold },
  { flag: 'i', label: '기울임 (Ctrl+I)', Icon: Italic },
  { flag: 'x', label: '취소선 (Ctrl+Shift+X)', Icon: Strikethrough },
] as const;

/**
 * 주간 회의 — 팀별 주간업무 표를 한 화면에 세로로 모아 보고 고친다.
 * 시트처럼 쓴다: 칸을 눌러 고르고, 두 번 누르거나 Enter 로 그 칸 안에서 바로 쓰고, 칸을 벗어나면 저장된다.
 * 팀장급 이상이면 어느 팀 표든 고칠 수 있고, [결재 올리기]는 그 순간의 표를 결재 문서 한 건으로 올린다(올리는 사람 자가결재, 맨 위 부서장 참조).
 */
export default function WeeklyMeetingScreen() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const access = useWeeklyMeetingAccess();
  const org = useOrgTree();
  const holidays = useHolidayDates();
  const today = calendarToday();
  const thisWeek = weekStartOf(today);
  const [week, setWeek] = useState(thisWeek);
  const [zoom, setZoom] = useState<number>(1);
  // 표를 놓을 자리의 폭(디자인 단위) — 크게 볼 때 표가 화면 밖으로 나가지 않게 폭을 맞춘다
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
  const tableWidth = Math.max(SCREEN_MIN_WIDTH, Math.min(SCREEN_WIDTH, Math.floor(avail / zoom) - SECTION_CHROME));
  /** 화면용 표 — 열 너비만 화면에 맞춘 것(내용·서식은 그대로). 결재 문서에는 원래 표(b.sheet)가 들어간다 */
  const screenSheet = (sheet: Sheet): Sheet => ({ ...sheet, colWidths: Object.fromEntries(sheet.cols.map((c) => [c, tableWidth / sheet.cols.length])) });
  const [picked, setPicked] = useState<Picked | null>(null);
  const [editingState, setEditing] = useState<Editing | null>(null);
  /** 저장하는 동안 화면에 먼저 보여 줄 글 */
  const [pending, setPending] = useState<{ deptId: string; texts: TeamTexts } | null>(null);
  const [active, setActive] = useState<Flags>(PLAIN);
  const editorRef = useRef<CellTextEditorHandle>(null);
  /** 팀 표 상자 — 키보드로 편집을 끝내면 여기로 초점을 돌려 방향키·Enter 가 이어지게 한다 */
  const grids = useRef(new Map<string, HTMLDivElement>());
  /** 이 화면에서 내가 저장한 칸 변경 — 되돌리기·다시 실행용(새로고침하면 사라진다) */
  const history = useRef<{ undo: HistoryStep[]; redo: HistoryStep[] }>({ undo: [], redo: [] });
  /** 위에 붙는 띠 — 팀으로 건너뛸 때 띠에 가리지 않게 그 아래로 맞춘다 */
  const barRef = useRef<HTMLDivElement>(null);
  /** 붙는 띠가 위에 붙었을 때의 아래 끝(화면 위에서부터 px) — 꾸밈 단추가 그 아래에 붙는다 */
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
  const jumpTo = (deptId: string) => {
    const el = document.querySelector(`[data-weekly-team="${CSS.escape(deptId)}"]`);
    if (!el) return;
    const under = barBottom;
    window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - under - 8, behavior: 'smooth' });
  };
  const focusGrid = (deptId: string) => grids.current.get(deptId)?.focus({ preventScroll: true });

  const sheetsQ = useWeeklySheets(week, access.allowed);
  const prevQ = useWeeklySheets(shiftWeek(week, -1), access.allowed, false);
  const reportQ = useWeeklyReport(week, access.allowed);
  const teamsQ = useWeeklyTeams(access.allowed);
  const saveTeams = useSaveWeeklyTeams();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const save = useSaveWeeklySheet();
  const submit = useSubmitWeeklyReport();

  /** 저장된 표들로 팀 상자 목록을 만든다 — 결재에 올리기 직전에 새로 읽은 표로도 다시 만든다 */
  const makeBlocks = useCallback((saved: readonly WeeklySheet[]): Block[] => {
    const prev = new Map((prevQ.data ?? []).map((s) => [s.deptId, s]));
    const depts = reportDepts(org.depts);
    const teams = teamsQ.data ?? [];
    const teamOf = new Map(teams.map((t) => [t.deptId, t]));
    // 부서장은 직책으로, 부서장 대신 정한 발표자는 직급으로 적는다
    const personText = (reporterId: string, headUserId?: string | null) => {
      const reporter = org.userById(reporterId);
      if (reporter) return memberLabel(reporter);
      const head = org.userById(headUserId);
      return head ? personLabel(head) : '';
    };
    const textsOf = (raw: string | undefined) => {
      const sheet = parseSheet(raw);
      return sheet ? teamTexts(sheet) : null;
    };
    const myDept = (org.userById(user?.id)?.dept ?? '').trim();
    const block = (deptId: string, deptName: string, headUserId: string | null | undefined, s: WeeklySheet | null): Block => {
      // 발표자로 정한 사람이 지금 없는 사람(퇴사 등)이면 부서장으로
      const team = teamOf.get(deptId);
      const reporterId = org.userById(team?.reporterId)?.id ?? '';
      const label = team?.label.trim() || teamLabel(deptName);
      // 저장한 적 없는 팀은 지난주 '다음 주 예정 업무'를 이번 주 왼쪽 칸에 미리 채운다(저장 전까지는 화면에만)
      const last = textsOf(prev.get(deptId)?.sheet);
      const texts = textsOf(s?.sheet) ?? (last ? carryTexts(last) : { left: '', right: '' });
      return { deptId, deptName, label, icon: teamIcon(label, deptName), headText: personText(reporterId, headUserId), reporterId, saved: s, texts, sheet: teamSheet(week, texts), mine: Boolean(myDept) && deptName.trim() === myDept };
    };
    const out = depts.map((d) => block(d.id, d.name, d.headUserId, saved.find((x) => x.deptId === d.id) ?? null));
    // 그 주에 글을 쓴 뒤 없어진 부서 — 지난 주를 볼 때 내용이 사라지지 않게 뒤에 붙인다
    for (const s of saved) {
      if (!out.some((b) => b.deptId === s.deptId)) out.push(block(s.deptId, s.deptName || s.deptId, null, s));
    }
    return orderTeams(out, teams);
  }, [prevQ.data, teamsQ.data, org, week, user?.id]);
  const blocks = useMemo(() => makeBlocks(sheetsQ.data ?? []), [makeBlocks, sheetsQ.data]);

  // 고치던 표의 부서가 조직도에서 사라지면 편집을 끝난 것으로 본다(단추가 모두 꺼진 채 남지 않게)
  const editing = editingState && blocks.some((b) => b.deptId === editingState.deptId) ? editingState : null;
  const dirty = Boolean(editing?.dirty) || Boolean(pending);

  // 표와 꾸밈 단추 밖을 누르면 칸 선택을 푼다(쓰던 칸은 초점을 잃으면서 저장된다)
  useEffect(() => {
    const clear = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.('[data-weekly-keep]')) setPicked(null);
    };
    document.addEventListener('mousedown', clear);
    return () => document.removeEventListener('mousedown', clear);
  }, []);

  // 다른 주로 옮기면 되돌리기 기록을 비운다(그 주의 칸이 아니므로)
  useEffect(() => {
    history.current = { undo: [], redo: [] };
  }, [week]);

  // 고치던 내용이 있으면 새로고침·창 닫기 전에 브라우저가 한 번 묻는다
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const reportDay = reportDayOf(week, (d) => holidays.has(d));
  const loading = access.isLoading || sheetsQ.isLoading || prevQ.isLoading || teamsQ.isLoading;
  const actor = { id: user?.id ?? '', name: user?.name ?? '' };

  /** 칸을 연다 — retrySeen 을 주면 저장에 실패해 쓰던 글(initial)로 다시 여는 것(그때 본 원래 글을 넘긴다) */
  const startEdit = (b: Block, side: TeamSide, initial: CellText = sideText(b.texts, side), retrySeen?: CellText) => {
    setPicked({ deptId: b.deptId, side });
    setActive(PLAIN);
    setEditing({ deptId: b.deptId, side, initial, seen: retrySeen ?? initial, retry: Boolean(retrySeen), base: b.saved?.updatedAt ?? '', dirty: Boolean(retrySeen) });
  };

  /**
   * 팀의 한 칸을 저장한다 — 저장하는 동안 화면에는 새 글을 먼저 보여 준다.
   * 다른 사람이 그사이 같은 팀 표를 저장했어도, 내 칸이 내가 볼 때(seen)와 같으면 그 사람 글 위에 내 칸만 얹어 묻지 않고 저장한다
   * (왼쪽·오른쪽을 서로 다른 사람이 써도 서로 지우지 않게). 내 칸까지 바뀌었을 때만 덮어쓸지 묻는다 — 덮어써도 내 칸만 바뀐다.
   */
  const persistCell = async (b: Block, side: TeamSide, next: CellText, seen: CellText, base: string): Promise<boolean> => {
    const send = (texts: TeamTexts, baseUpdatedAt: string, force = false) => {
      setPending({ deptId: b.deptId, texts });
      return save.mutateAsync({ input: { weekStart: week, deptId: b.deptId, deptName: b.deptName, sheet: teamSheet(week, texts), baseUpdatedAt, force }, actor });
    };
    try {
      let conflict: WeeklySheetConflictError | null = null;
      try {
        await send(withSide(b.texts, side, next), base);
        return true;
      } catch (e) {
        if (!(e instanceof WeeklySheetConflictError)) throw e;
        conflict = e;
      }
      // 그 사람이 저장한 글(못 읽으면 내 화면의 글) 위에 내 칸만 얹는다
      const parsed = parseSheet(conflict.latest.sheet);
      const theirs = parsed ? teamTexts(parsed) : b.texts;
      const merged = withSide(theirs, side, next);
      if (parsed && sameText(sideText(theirs, side), seen)) {
        try {
          await send(merged, conflict.latest.updatedAt);
          return true;
        } catch (e) {
          if (!(e instanceof WeeklySheetConflictError)) throw e;
          conflict = e;
        }
      }
      const ok = await confirmDialog(`${conflict.message}\n내 내용으로 덮어쓰면 그 사람이 이 칸에 쓴 내용이 사라집니다. 덮어쓸까요?`, { okLabel: '덮어쓰기', danger: true });
      if (!ok) return false;
      await send(merged, conflict.latest.updatedAt, true);
      return true;
    } catch (e) {
      await alertDialog(`저장하지 못했습니다: ${(e as Error)?.message || e}`);
      return false;
    } finally {
      setPending(null);
    }
  };

  /** 칸 편집을 마침 — 칸을 열 때의 글과 달라졌으면 바로 저장한다(실패하면 쓰던 글 그대로 칸을 다시 연다) */
  const commitEdit = async (b: Block, side: TeamSide, next: CellText) => {
    // 비교 기준은 칸을 열 때 넣은 글 — 그사이 다른 사람이 저장한 글과 비교하면 고치지 않고 닫아도 저장하려 든다
    const opened = editing?.deptId === b.deptId && editing.side === side ? editing : null;
    const before = opened?.initial ?? sideText(b.texts, side);
    const base = opened?.base ?? b.saved?.updatedAt ?? '';
    setEditing(null);
    // 저장에 실패해 다시 연 칸(dirty)은 처음 글과 같아 보여도 저장한다
    if (sameText(next, before) && !opened?.retry) return;
    if (await persistCell(b, side, next, opened?.seen ?? before, base)) {
      history.current.undo.push({ deptId: b.deptId, side, before: opened?.seen ?? before, after: next });
      history.current.redo = [];
    } else {
      startEdit(b, side, next, opened?.seen ?? before);
    }
  };

  /** 되돌리기(Ctrl+Z)·다시 실행(Ctrl+Y) — 이 화면에서 내가 저장한 칸을 하나씩. 그 뒤 칸이 다른 내용으로 바뀌었으면 되돌리지 않는다 */
  const stepHistory = async (dir: 'undo' | 'redo') => {
    if (busy) return;
    const h = history.current;
    const [from, to] = dir === 'undo' ? [h.undo, h.redo] : [h.redo, h.undo];
    const step = from.pop();
    if (!step) return;
    const b = blocks.find((x) => x.deptId === step.deptId);
    const [now, want] = dir === 'undo' ? [step.after, step.before] : [step.before, step.after];
    if (!b || !sameText(sideText(b.texts, step.side), now)) {
      history.current = { undo: [], redo: [] };
      await alertDialog('그 뒤에 칸 내용이 바뀌어 되돌릴 수 없습니다.');
      return;
    }
    setPicked({ deptId: b.deptId, side: step.side });
    if (await persistCell(b, step.side, want, now, b.saved?.updatedAt ?? '')) to.push(step);
    else from.push(step);
  };

  const submitReport = async () => {
    if (!user) return;
    const empty = blocks.filter((b) => isBlankTeam(b.texts)).map((b) => b.label);
    // 저장한 적 없는데 글이 있는 팀 — 지난주 '다음 주 예정 업무'를 옮겨 온 글이다
    const carried = blocks.filter((b) => !b.saved && !isBlankTeam(b.texts)).map((b) => b.label);
    // 부서장으로 적힌 사람이 지금 없는 사람(퇴사 등)이면 참조 없이 올린다
    const reference = org.userById(topHeadId(org.depts, user.id));
    const referenceId = reference?.id ?? null;
    const lines = [
      `${weekRangeText(week)} 주간업무를 결재 문서로 올립니다.`,
      `결재: ${user.name} (자가결재 — 올리면 바로 결재 완료)`,
      `참조: ${reference ? personLabel(reference) : '없음'}`,
      '',
      '올리는 순간에 저장되어 있는 내용이 문서에 담기고, 올린 뒤 표를 고쳐도 문서는 바뀌지 않습니다.',
    ];
    if (empty.length) lines.push(`아직 비어 있는 표: ${empty.join(', ')}`);
    if (carried.length) lines.push(`이번 주에 아직 쓰지 않은 표(지난주 예정 업무를 옮겨 온 내용이 들어갑니다): ${carried.join(', ')}`);
    if (reportQ.data) lines.push(`이 주는 이미 올린 문서(${reportQ.data.docId})가 있습니다. 올리면 문서가 하나 더 만들어집니다.`);
    if (!(await confirmDialog(lines.join('\n'), { okLabel: '결재 올리기' }))) return;
    // 확인 창이 떠 있는 동안 다른 사람이 저장했을 수 있다 — 한 번 더 읽어 그 내용으로 올린다
    const fresh = (await sheetsQ.refetch()).data;
    const sheet = stackReport((fresh ? makeBlocks(fresh) : blocks).map((b) => ({ title: `${b.icon} ${b.label}${b.headText ? ` (${b.headText})` : ''}`, sheet: b.sheet })));
    const drafterDept = org.userById(user.id)?.dept ?? user.dept ?? '';
    try {
      const report = await submit.mutateAsync({ input: { weekStart: week, sheet, referenceId, drafterDept }, actor });
      if (await confirmDialog(`결재 문서 ${report.docId} 로 올렸습니다. 문서를 열어 볼까요?`, { okLabel: '문서 보기', cancelLabel: '닫기' })) {
        navigate(`/gw/approval?doc=${report.docId}`);
      }
    } catch (e) {
      if (e instanceof WeeklyReportPartialError) {
        const where = {
          submit: `문서 ${e.docId} 가 임시저장함에 남았습니다. 전자결재의 임시저장함에서 그 문서를 지운 뒤 다시 올려 주세요(편집하지 말고 지우세요).`,
          approve: `문서 ${e.docId} 가 결재 대기함에 남았습니다. 전자결재에서 그 문서를 직접 승인하면 끝납니다. 여기서 다시 올리면 문서가 하나 더 만들어집니다.`,
          record: `문서 ${e.docId} 는 결재까지 끝났습니다. 다만 이 화면에 '올렸음' 표시를 남기지 못했습니다. 다시 올리지 않아도 됩니다.`,
        }[e.stage];
        await alertDialog(`${e.stage === 'record' ? '결재에 올렸습니다.' : '결재 올리기가 도중에 멈췄습니다.'}\n${where}\n(${e.message})`);
        return;
      }
      await alertDialog(`결재에 올리지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };

  if (!access.isLoading && !access.allowed) {
    return (
      <div className="mx-auto w-full max-w-[62.5rem] px-4 py-5 sm:px-6 sm:py-6">
        <GwHead icon="weekly-meeting" name="주간 회의" />
        <div className="mt-6 rounded-xl border border-border bg-panel p-8 text-center text-sm text-ink2">부서장 이상과 발표자로 지정된 사람만 볼 수 있는 화면입니다.</div>
      </div>
    );
  }

  /** 팀 설정 창에 넣을 줄 — 지금 화면 순서대로 */
  const settingRows = (): TeamSettingRow[] =>
    blocks
      // 지금 조직도에 있는 부서만(지난 주를 볼 때 딸려 오는 없어진 부서는 뺀다)
      .filter((b) => org.depts.some((d) => d.id === b.deptId))
      .map((b) => {
        const headId = org.depts.find((d) => d.id === b.deptId)?.headUserId;
        const head = org.userById(headId);
        const members = org.users.filter((u) => (u.dept ?? '').trim() === b.deptName.trim() && u.id !== headId).map((u) => ({ id: u.id, text: memberLabel(u) }));
        // 발표자로 정해 둔 사람이 그 부서 사람이 아니게 됐어도 목록에 보이게(창에는 부서장으로 보이는데 실제로는 그 사람인 일이 없게)
        const reporter = org.userById(b.reporterId);
        if (reporter && !members.some((m) => m.id === reporter.id)) members.push({ id: reporter.id, text: `${memberLabel(reporter)} (다른 부서)` });
        return {
          deptId: b.deptId,
          deptName: b.deptName,
          label: (teamsQ.data ?? []).find((t) => t.deptId === b.deptId)?.label ?? '',
          reporterId: b.reporterId,
          headText: head ? personLabel(head) : '',
          members,
        };
      });

  const navBtn = 'grid h-8 w-8 place-items-center rounded-lg border border-border bg-panel text-ink2 hover:bg-panel-alt disabled:opacity-40';
  const busy = Boolean(editing) || Boolean(pending) || save.isPending || submit.isPending;

  return (
    <div className="mx-auto w-full max-w-[93.75rem] px-4 py-5 sm:px-6 sm:py-6">
      <GwHead
        icon="weekly-meeting"
        name="주간 회의"
        desc="팀별 주간업무를 한 화면에 모아 봅니다. 왼쪽은 이번 주 업무 요약, 오른쪽은 다음 주 예정 업무입니다. 칸을 두 번 눌러 바로 쓰고, 칸 밖을 누르면 저장되어 다른 사람 화면에도 반영됩니다."
      />

      {/* 스크롤해도 화면 위에 붙어 있는 띠 — 주 이동·팀 설정·크게 보기·결재 올리기, 그 아래 팀 바로가기 */}
      <div ref={barRef} className="sticky top-[var(--shell-top)] z-20 mt-2 bg-bg py-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setWeek(shiftWeek(week, -1))} disabled={busy} className={navBtn} title="지난주" aria-label="지난주">
            <ChevronLeft size={16} />
          </button>
          <span className="w-32 text-center text-sm font-bold text-ink">{weekRangeText(week)}</span>
          <button type="button" onClick={() => setWeek(shiftWeek(week, 1))} disabled={busy} className={navBtn} title="다음 주" aria-label="다음 주">
            <ChevronRight size={16} />
          </button>
          {week !== thisWeek && (
            <button type="button" onClick={() => setWeek(thisWeek)} disabled={busy} className="ml-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-xs font-semibold text-ink2 hover:bg-panel-alt disabled:opacity-40">
              이번 주
            </button>
          )}
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${reportDay === today ? 'bg-amber/15 text-amber' : 'bg-panel-alt text-ink2'}`}>
          {reportDay ? `결재 올리는 날 ${dayText(reportDay)}${reportDay === today ? ' — 오늘' : ''}` : '이 주는 일하는 날이 없습니다'}
        </span>
        <button type="button" onClick={() => setSettingsOpen(true)} disabled={busy || loading} className="ml-auto flex h-8 items-center gap-1 rounded-lg border border-border bg-panel px-2.5 text-xs font-semibold text-ink2 hover:bg-panel-alt disabled:opacity-40" title="팀 순서·회의에서 부르는 이름·발표자">
          <Settings2 size={14} /> 팀 설정
        </button>
        <div className="flex h-8 overflow-hidden rounded-lg border border-border bg-panel text-xs font-bold" role="group" aria-label="크게 보기">
          {ZOOMS.map((z) => (
            <button key={z} type="button" onClick={() => setZoom(z)} aria-pressed={zoom === z} className={`px-2.5 ${zoom === z ? 'bg-teal text-white' : 'text-ink2 hover:bg-panel-alt'}`}>
              {Math.round(z * 100)}%
            </button>
          ))}
        </div>
        <Button variant="primary" onClick={submitReport} disabled={busy || loading || blocks.length === 0} title={editing ? '쓰던 칸을 마친 뒤에 올릴 수 있습니다' : undefined}>
          <FileCheck2 size={14} /> 결재 올리기
        </Button>
      </div>
      {blocks.length > 1 && (
        <nav className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="팀 바로가기">
          {blocks.map((b) => (
            <button
              key={b.deptId}
              type="button"
              onClick={() => jumpTo(b.deptId)}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold hover:bg-panel-alt ${b.mine ? 'border-teal bg-teal-soft/40 text-teal' : 'border-border bg-panel text-ink2'}`}
            >
              <span className="mr-1" aria-hidden>
                {b.icon}
              </span>
              {b.label}
            </button>
          ))}
        </nav>
      )}
      </div>

      {reportQ.data && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-teal/30 bg-teal-soft/30 px-3 py-2 text-xs text-ink2">
          <span>
            이 주는 <b>{reportQ.data.submittedByName || '누군가'}</b> 님이 {fmtDateTime(reportQ.data.submittedAt)}에 결재에 올렸습니다 ({reportQ.data.docId}).
          </span>
          <button type="button" onClick={() => navigate(`/gw/approval?doc=${reportQ.data!.docId}`)} className="font-bold text-teal hover:underline">
            결재 문서 보기
          </button>
        </div>
      )}

      {loading ? (
        <div className="mt-10 text-center text-sm text-ink3">불러오는 중…</div>
      ) : blocks.length === 0 ? (
        <div className="mt-6 rounded-xl border border-border bg-panel p-8 text-center text-sm text-ink2">조직도에 부서가 없습니다. 관리자 콘솔에서 부서를 먼저 등록해 주세요.</div>
      ) : (
        <div ref={setListEl} className="mt-2 pb-10">
          <div className="mx-auto flex w-fit flex-col gap-5">
            {blocks.map((b) => {
              const edit = editing?.deptId === b.deptId ? editing : null;
              const saving = pending?.deptId === b.deptId;
              const sheet = saving ? teamSheet(week, pending.texts) : b.sheet;
              const pickedSide = picked?.deptId === b.deptId ? picked.side : null;
              const sideAt = (target: EventTarget): TeamSide => {
                const col = (target as HTMLElement).closest('[data-sheet-cell]')?.getAttribute('data-sheet-cell')?.split(':')[1];
                return col === '1' ? 'right' : 'left';
              };
              return (
                <section key={b.deptId} data-weekly-team={b.deptId} className={`rounded-xl border bg-white p-4 shadow-sm ${b.mine ? 'border-teal' : 'border-border'}`} style={{ zoom }} aria-label={`${b.deptName} 주간업무`}>
                  <header className="mb-2 flex min-h-7 flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-[#1c2536]">
                      <span className="mr-1.5" aria-hidden>
                        {b.icon}
                      </span>
                      {b.label}
                    </h2>
                    {b.headText && <span className="text-xs text-[#667085]">{b.headText}</span>}
                    {b.mine && <span className="rounded-full bg-teal px-2 py-0.5 text-[0.625rem] font-bold text-white">내 부서</span>}
                    {edit && <span className="rounded-full bg-[#1a73e8] px-2 py-0.5 text-[0.625rem] font-bold text-white">입력 중</span>}
                    <span className="ml-auto text-[0.6875rem] text-[#98a2b3]">
                      {saving ? '저장 중…' : edit ? '' : b.saved ? `${fmtDateTime(b.saved.updatedAt)} 저장` : '아직 저장한 적 없음'}
                    </span>
                  </header>
                  {/* 꾸밈 단추 — 쓰는 칸 바로 위에 뜨고, 글이 길어 스크롤하면 화면 위(붙는 띠 아래)에 붙어 따라온다. 높이 0 이라 표를 밀지 않는다 */}
                  {edit && (
                    <div data-weekly-keep className="sticky z-10 h-0" // 띠 아래 끝(화면 px, 확대만큼 나눔) + 단추 높이(확대와 함께 커지므로 rem 그대로)
                      style={{ top: `calc(${barBottom / zoom}px + ${TOOLBAR_ROOM / 16}rem)` }}>
                      <div
                        className={`absolute bottom-1.5 flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#d0d5dd] bg-white p-1 shadow-md ${edit.side === 'left' ? 'right-1/2 mr-1' : 'right-0'}`}
                        role="toolbar"
                        aria-label="글자 꾸밈"
                        // 누를 때 칸의 선택이 풀리지 않게(풀리면 칸 편집이 끝난다)
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        {TOOLS.map(({ flag, label, Icon }) => (
                          <button
                            key={flag}
                            type="button"
                            title={label}
                            aria-label={label}
                            aria-pressed={active[flag]}
                            onClick={() => editorRef.current?.toggle(flag)}
                            className={`grid h-7 w-7 place-items-center rounded border ${active[flag] ? 'border-teal bg-teal text-white' : 'border-[#d0d5dd] bg-white text-[#475467] hover:bg-[#f2f4f7]'}`}
                          >
                            <Icon size={14} />
                          </button>
                        ))}
                        <span className="px-1.5 text-[0.6875rem] text-[#98a2b3]">Enter 줄바꿈 · Ctrl+Enter 마침 · Esc 취소</span>
                      </div>
                    </div>
                  )}
                  {/* 시트처럼 — 눌러서 칸을 고르고, 두 번 누르거나 Enter·F2 로 그 칸 안에서 쓴다 */}
                  <div
                    ref={(el) => {
                      if (el) grids.current.set(b.deptId, el);
                      else grids.current.delete(b.deptId);
                    }}
                    data-weekly-keep
                    tabIndex={0}
                    role="group"
                    aria-label={`${b.deptName} 표 — 방향키로 칸을 고르고 Enter 로 씁니다`}
                    // 키보드로 들어오면 왼쪽 칸부터 고른다(마우스로 누르면 바로 뒤 onClick 이 누른 칸으로 바꾼다)
                    onFocus={(e) => {
                      if (e.target === e.currentTarget && picked?.deptId !== b.deptId) setPicked({ deptId: b.deptId, side: 'left' });
                    }}
                    className="cursor-cell outline-none"
                    // 쓰는 칸의 여백을 눌러도 입력이 끝나지 않게(글상자가 초점을 잃지 않게)
                    onMouseDown={(e) => {
                      const el = e.target as HTMLElement;
                      if (edit && !el.isContentEditable && el.closest('[data-sheet-cell]')?.querySelector('[contenteditable]')) e.preventDefault();
                    }}
                    onClick={(e) => setPicked({ deptId: b.deptId, side: sideAt(e.target) })}
                    onDoubleClick={(e) => {
                      if (!busy) startEdit(b, sideAt(e.target));
                    }}
                    onKeyDown={(e) => {
                      if (edit) return;
                      const key = e.key.toLowerCase();
                      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
                        e.preventDefault();
                        void stepHistory(key === 'y' || e.shiftKey ? 'redo' : 'undo');
                        return;
                      }
                      if (!pickedSide) return;
                      if (e.key === 'Enter' || e.key === 'F2') {
                        e.preventDefault();
                        if (!busy) startEdit(b, pickedSide);
                      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') {
                        const next = e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey) ? 'left' : 'right';
                        // 끝 칸에서의 Tab 은 화면의 다음 자리로 넘어가게 둔다
                        if (e.key === 'Tab' && next === pickedSide) return;
                        e.preventDefault();
                        setPicked({ deptId: b.deptId, side: next });
                      } else if (e.key === 'Escape') {
                        setPicked(null);
                      }
                    }}
                  >
                    <SheetView
                      sheet={screenSheet(sheet)}
                      thinBorderColor={DOC_SHEET_VIEW.thinBorderColor}
                      // 고른 칸은 파란 테두리, 쓰는 칸은 그 바깥에 연한 파란 테두리가 한 겹 더(구글 시트의 입력 모양)
                      cellClassName={(r, c) => {
                        if (r !== BODY_ROW) return '!py-1.5';
                        if (edit && SIDES[c] === edit.side) return `${CELL_ROOMY} outline outline-2 -outline-offset-2 outline-[#1a73e8] shadow-[0_0_0_0.25rem_rgba(26,115,232,0.3)]`;
                        return SIDES[c] === pickedSide ? `${CELL_ROOMY} outline outline-2 -outline-offset-2 outline-[#1a73e8]` : CELL_ROOMY;
                      }}
                      renderCell={(r, c) =>
                        edit && r === BODY_ROW && SIDES[c] === edit.side ? (
                          <CellTextEditor
                            ref={editorRef}
                            initial={edit.initial}
                            label={String(sheet.rows[0][sheet.cols[c]] ?? '')}
                            onCommit={(next, how) => {
                              if (how === 'tab') setPicked({ deptId: b.deptId, side: edit.side === 'left' ? 'right' : 'left' });
                              if (how !== 'blur') focusGrid(b.deptId);
                              void commitEdit(b, edit.side, next);
                            }}
                            onCancel={() => {
                              focusGrid(b.deptId);
                              setEditing(null);
                            }}
                            onDirty={() => setEditing((cur) => (cur && !cur.dirty ? { ...cur, dirty: true } : cur))}
                            onActive={setActive}
                          />
                        ) : undefined
                      }
                    />
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
      {settingsOpen && (
        <TeamSettingsModal
          initial={settingRows()}
          saving={saveTeams.isPending}
          onClose={() => setSettingsOpen(false)}
          onSave={async (rows) => {
            try {
              await saveTeams.mutateAsync({ rows: rows.map((r, order) => ({ deptId: r.deptId, label: r.label, order, reporterId: r.reporterId })), actor });
              setSettingsOpen(false);
            } catch (e) {
              await alertDialog(`저장하지 못했습니다: ${(e as Error)?.message || e}`);
            }
          }}
        />
      )}
    </div>
  );
}
