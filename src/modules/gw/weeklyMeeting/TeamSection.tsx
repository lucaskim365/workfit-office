import { useMemo, useRef, useState } from 'react';
import { Bold, ClipboardPaste, Italic, Strikethrough } from 'lucide-react';
import { teamSheet, type TeamTexts } from '@/domain/weeklyMeeting/engine';
import { SIDES, type CellText, type TeamSide } from '@/domain/weeklyMeeting/cellEdit';
import { DOC_SHEET_VIEW } from '@/domain/approvalForm/sheet/approvalSheet';
import { SheetView } from '@/lib/sheet';
import { fmtDateTime } from '@/modules/gw/_gw';
import { CellTextEditor, PLAIN, type CellTextEditorHandle, type Flags } from './CellTextEditor';
import type { Block } from './useWeeklyBlocks';

/** 글을 쓰는 줄 — 팀 표는 머리 줄(0) 아래 큰 칸 한 줄 */
const BODY_ROW = 1;
/** 화면의 칸 여백·줄 간격 — 문서보다 넉넉하게 */
const CELL_ROOMY = '!px-3 !py-2 leading-relaxed';
/** 고른 칸 — 파란 테두리 */
const PICKED = 'outline outline-2 -outline-offset-2 outline-[#1a73e8]';
/** 쓰는 칸 — 파란 테두리 바깥에 연한 파란 테두리가 한 겹 더(구글 시트의 입력 모양) */
const WRITING = `${PICKED} shadow-[0_0_0_0.25rem_rgba(26,115,232,0.3)]`;
/** 꾸밈 단추가 차지하는 높이(디자인 단위) — 화면 위에 붙을 때 띠 아래로 이만큼 내려 놓는다 */
const TOOLBAR_ROOM = 50;

const TOOLS = [
  { flag: 'b', label: '굵게 (Ctrl+B)', Icon: Bold },
  { flag: 'i', label: '기울임 (Ctrl+I)', Icon: Italic },
  { flag: 'x', label: '취소선 (Ctrl+Shift+X)', Icon: Strikethrough },
] as const;

const sideAt = (target: EventTarget): TeamSide => {
  const col = (target as HTMLElement).closest('[data-sheet-cell]')?.getAttribute('data-sheet-cell')?.split(':')[1];
  return col === '1' ? 'right' : 'left';
};

/**
 * 팀 상자 하나 — 머리 줄(팀 이름·부서장·저장 시각)과 팀 표.
 * 시트처럼 쓴다: 눌러서 칸을 고르고, 두 번 누르거나 Enter·F2 로 그 칸 안에서 쓰고, 칸을 벗어나면 저장된다.
 */
export function TeamSection({
  block: b,
  week,
  zoom,
  tableWidth,
  barBottom,
  editing,
  pickedSide,
  pendingTexts,
  onPick,
  onOpen,
  onCommit,
  onCancel,
  onDirty,
  onHistory,
  onLoadLastPlan,
  disabled,
}: {
  block: Block;
  week: string;
  zoom: number;
  /** 표 폭(디자인 단위) */
  tableWidth: number;
  /** 위에 붙는 띠의 아래 끝(px) — 꾸밈 단추가 그 아래에 붙는다 */
  barBottom: number;
  /** 이 팀에서 쓰고 있는 칸(없으면 null) */
  editing: { side: TeamSide; initial: CellText } | null;
  /** 이 팀에서 고른 칸(없으면 null) */
  pickedSide: TeamSide | null;
  /** 저장하는 동안 먼저 보여 줄 글(저장 중이 아니면 null) */
  pendingTexts: TeamTexts | null;
  onPick: (side: TeamSide | null) => void;
  /** 칸을 열어 달라 — 열지 말지는 받는 쪽이 정한다 */
  onOpen: (side: TeamSide) => void;
  onCommit: (side: TeamSide, next: CellText) => void;
  onCancel: () => void;
  onDirty: () => void;
  onHistory: (dir: 'undo' | 'redo') => void;
  /** 지난주 '차주 업무 계획'을 금주 업무 내역에 넣어 달라 */
  onLoadLastPlan: () => void;
  /** 저장·올리기 중 — 단추를 끈다 */
  disabled: boolean;
}) {
  const [active, setActive] = useState<Flags>(PLAIN);
  const editorRef = useRef<CellTextEditorHandle>(null);
  /** 표 상자 — 키보드로 편집을 끝내면 여기로 초점을 돌려 방향키·Enter 가 이어지게 한다 */
  const grid = useRef<HTMLDivElement>(null);
  const focusGrid = () => grid.current?.focus({ preventScroll: true });
  const sheet = useMemo(() => (pendingTexts ? teamSheet(week, pendingTexts) : b.sheet), [pendingTexts, week, b.sheet]);
  // 화면용 표 — 열 너비만 화면에 맞춘 것(내용·서식은 그대로). 결재 문서에는 원래 표(b.sheet)가 들어간다
  const shown = useMemo(() => ({ ...sheet, colWidths: Object.fromEntries(sheet.cols.map((c) => [c, tableWidth / sheet.cols.length])) }), [sheet, tableWidth]);

  return (
    <section data-weekly-team={b.deptId} className={`rounded-xl border bg-white p-4 shadow-sm ${b.mine ? 'border-teal' : 'border-border'}`} style={{ zoom }} aria-label={`${b.deptName} 주간업무`}>
      <header className="mb-2 flex min-h-7 flex-wrap items-center gap-2">
        <h2 className="text-base font-extrabold text-[#1c2536]">
          <span className="mr-1.5" aria-hidden>
            {b.icon}
          </span>
          {b.label}
        </h2>
        {b.headText && <span className="text-xs text-[#667085]">{b.headText}</span>}
        {b.mine && <span className="rounded-full bg-teal px-2 py-0.5 text-[0.625rem] font-bold text-white">내 부서</span>}
        {editing && <span className="rounded-full bg-[#1a73e8] px-2 py-0.5 text-[0.625rem] font-bold text-white">입력 중</span>}
        {b.lastPlan && (
          <button
            type="button"
            data-weekly-keep
            onClick={onLoadLastPlan}
            disabled={disabled}
            className="flex h-6 items-center gap-1 rounded-md border border-[#d0d5dd] bg-white px-1.5 text-[0.6875rem] font-semibold text-[#475467] hover:bg-[#f2f4f7] disabled:opacity-40"
            title="지난주에 쓴 '차주 업무 계획'을 금주 업무 내역에 넣습니다"
          >
            <ClipboardPaste size={12} /> 지난주 계획 불러오기
          </button>
        )}
        <span className="ml-auto text-[0.6875rem] text-[#98a2b3]">{pendingTexts ? '저장 중…' : editing ? '' : b.saved ? `${fmtDateTime(b.saved.updatedAt)} 저장` : '아직 저장한 적 없음'}</span>
      </header>
      {/* 꾸밈 단추 — 쓰는 칸 바로 위에 뜨고, 글이 길어 스크롤하면 화면 위(붙는 띠 아래)에 붙어 따라온다. 높이 0 이라 표를 밀지 않는다 */}
      {editing && (
        <div
          data-weekly-keep
          className="sticky z-10 h-0"
          // 띠 아래 끝(화면 px, 확대만큼 나눔) + 단추 높이(확대와 함께 커지므로 rem 그대로)
          style={{ top: `calc(${barBottom / zoom}px + ${TOOLBAR_ROOM / 16}rem)` }}
        >
          <div
            className={`absolute bottom-1.5 flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#d0d5dd] bg-white p-1 shadow-md ${editing.side === 'left' ? 'right-1/2 mr-1' : 'right-0'}`}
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
      <div
        ref={grid}
        data-weekly-keep
        tabIndex={0}
        role="group"
        aria-label={`${b.deptName} 표 — 방향키로 칸을 고르고 Enter 로 씁니다`}
        className="cursor-cell outline-none"
        // 키보드로 들어오면 왼쪽 칸부터 고른다(마우스로 누르면 바로 뒤 onClick 이 누른 칸으로 바꾼다)
        onFocus={(e) => {
          if (e.target === e.currentTarget && !pickedSide) onPick('left');
        }}
        // 쓰는 칸의 여백을 눌러도 입력이 끝나지 않게(글상자가 초점을 잃지 않게)
        onMouseDown={(e) => {
          const el = e.target as HTMLElement;
          if (editing && !el.isContentEditable && el.closest('[data-sheet-cell]')?.querySelector('[contenteditable]')) e.preventDefault();
        }}
        onClick={(e) => onPick(sideAt(e.target))}
        onDoubleClick={(e) => onOpen(sideAt(e.target))}
        onKeyDown={(e) => {
          if (editing) return;
          const key = e.key.toLowerCase();
          if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
            e.preventDefault();
            onHistory(key === 'y' || e.shiftKey ? 'redo' : 'undo');
            return;
          }
          if (!pickedSide) return;
          if (e.key === 'Enter' || e.key === 'F2') {
            e.preventDefault();
            onOpen(pickedSide);
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') {
            const next = e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey) ? 'left' : 'right';
            // 끝 칸에서의 Tab 은 화면의 다음 자리로 넘어가게 둔다
            if (e.key === 'Tab' && next === pickedSide) return;
            e.preventDefault();
            onPick(next);
          } else if (e.key === 'Escape') {
            onPick(null);
          }
        }}
      >
        <SheetView
          sheet={shown}
          thinBorderColor={DOC_SHEET_VIEW.thinBorderColor}
          cellClassName={(r, c) => {
            if (r !== BODY_ROW) return '!py-1.5';
            if (editing && SIDES[c] === editing.side) return `${CELL_ROOMY} ${WRITING}`;
            return SIDES[c] === pickedSide ? `${CELL_ROOMY} ${PICKED}` : CELL_ROOMY;
          }}
          renderCell={(r, c) =>
            editing && r === BODY_ROW && SIDES[c] === editing.side ? (
              <CellTextEditor
                ref={editorRef}
                initial={editing.initial}
                label={String(sheet.rows[0][sheet.cols[c]] ?? '')}
                onCommit={(next, how) => {
                  if (how === 'tab') onPick(editing.side === 'left' ? 'right' : 'left');
                  if (how !== 'blur') focusGrid();
                  onCommit(editing.side, next);
                }}
                onCancel={() => {
                  focusGrid();
                  onCancel();
                }}
                onDirty={onDirty}
                onActive={setActive}
              />
            ) : undefined
          }
        />
      </div>
    </section>
  );
}
