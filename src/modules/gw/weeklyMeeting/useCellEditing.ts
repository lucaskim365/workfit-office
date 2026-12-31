import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSaveWeeklySheet } from '@/features/weeklyMeeting/useWeeklyMeeting';
import { WeeklySheetConflictError, type Actor } from '@/data/weeklyMeeting/weeklyMeeting.repo';
import { teamSheet, teamTexts, type TeamTexts, type WeeklySheet } from '@/domain/weeklyMeeting/engine';
import { mergeCell, sameText, sideText, withSide, type CellText, type TeamSide } from '@/domain/weeklyMeeting/cellEdit';
import { parseSheet } from '@/lib/sheet';
import { alertDialog, confirmDialog } from '@/shared/ui/dialog';
import type { Block } from './useWeeklyBlocks';

/** 고른 칸 */
interface Picked {
  deptId: string;
  side: TeamSide;
}

/** 쓰고 있는 칸 */
interface Editing extends Picked {
  /** 칸에 처음 넣을 글 */
  initial: CellText;
  /** 내가 이 칸에서 마지막으로 본 저장된 글 — 다른 사람이 그사이 이 칸을 바꿨는지 가린다 */
  seen: CellText;
  /** 저장에 실패해 쓰던 글로 다시 연 칸 — 처음 글과 같아 보여도 저장한다 */
  retry: boolean;
  /** 칸을 열 때 본 저장 시각 — 그사이 다른 사람이 저장했는지 가린다 */
  base: string;
  /** 그 시각의 팀 글 전체 — 저장할 때 이 글 위에 내 칸을 얹는다(시각과 글이 늘 짝이 맞게) */
  texts: TeamTexts;
  dirty: boolean;
}

/** 저장한 칸 변경 하나 */
interface HistoryStep extends Picked {
  before: CellText;
  after: CellText;
}

/**
 * 칸 고르기·쓰기·저장·되돌리기 — 시트처럼: 칸을 벗어나면 그 칸만 저장한다.
 * - 다른 사람이 그사이 같은 팀 표를 저장했어도 서로 다른 칸이면 묻지 않고 합친다(mergeCell). 같은 칸일 때만 덮어쓸지 묻는다.
 * - 저장하는 동안 다른 칸을 열려고 하면 기억해 두었다가 저장이 끝나면 연다.
 * - [지난주 계획 불러오기]는 지난주 '차주 업무 계획'을 금주 업무 내역 칸에 넣어 저장한다.
 * - 되돌리기·다시 실행은 이 화면에서 내가 저장한 칸만(새로고침·주 이동으로 사라진다).
 */
export function useCellEditing({ week, blocks, actor }: { week: string; blocks: readonly Block[]; actor: Actor }) {
  const save = useSaveWeeklySheet();
  const [picked, setPickedState] = useState<Picked | null>(null);
  const [editingState, setEditing] = useState<Editing | null>(null);
  /** 저장하는 동안 화면에 먼저 보여 줄 글 */
  const [pending, setPending] = useState<{ deptId: string; texts: TeamTexts } | null>(null);
  const history = useRef<{ undo: HistoryStep[]; redo: HistoryStep[] }>({ undo: [], redo: [] });
  /** 저장 중인가 — 화면이 다시 그려지기 전에 들어온 누름도 가릴 수 있게 따로 둔다 */
  const saving = useRef(false);
  /** 저장하는 동안 열려고 한 칸 */
  const queued = useRef<Picked | null>(null);
  const latest = useRef(blocks);
  useLayoutEffect(() => {
    latest.current = blocks;
  }, [blocks]);

  // 고치던 표의 부서가 조직도에서 사라지면 편집을 끝난 것으로 본다(단추가 모두 꺼진 채 남지 않게)
  const editing = editingState && blocks.some((b) => b.deptId === editingState.deptId) ? editingState : null;
  const busy = Boolean(editing) || Boolean(pending) || save.isPending;
  const dirty = Boolean(editing?.dirty) || Boolean(pending);

  /** 칸을 고른다 — 저장이 끝나면 열려고 기억해 둔 칸이 있는데 다른 칸을 고르거나 선택을 풀면 그 기억은 버린다 */
  const setPicked = (next: Picked | null) => {
    const q = queued.current;
    if (q && (!next || next.deptId !== q.deptId || next.side !== q.side)) queued.current = null;
    setPickedState(next);
  };

  // 표와 꾸밈 단추 밖을 누르면 칸 선택을 푼다(쓰던 칸은 초점을 잃으면서 저장된다)
  useEffect(() => {
    const clear = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('[data-weekly-keep]')) return;
      queued.current = null;
      setPickedState(null);
    };
    document.addEventListener('mousedown', clear);
    return () => document.removeEventListener('mousedown', clear);
  }, []);

  // 다른 주로 옮기면 되돌리기 기록과 기억해 둔 칸을 비운다(그 주의 칸이 아니므로)
  useEffect(() => {
    history.current = { undo: [], redo: [] };
    queued.current = null;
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

  /** texts·base: 그 팀의 저장된 글과 그 저장 시각(짝). initial 을 주면 그 글로 연다(저장 실패 뒤 쓰던 글 — retrySeen 은 그때 본 원래 글) */
  const open = (at: Picked, texts: TeamTexts, base: string, retry?: { initial: CellText; seen: CellText }) => {
    const initial = retry?.initial ?? sideText(texts, at.side);
    setPickedState({ deptId: at.deptId, side: at.side });
    setEditing({ deptId: at.deptId, side: at.side, initial, seen: retry?.seen ?? initial, retry: Boolean(retry), base, texts, dirty: Boolean(retry) });
  };

  /** 칸을 연다 — 저장 중이면 기억해 두었다가 저장이 끝나면 연다. 이미 쓰는 칸이 있으면 아무 일도 없다 */
  const requestEdit = (b: Block, side: TeamSide) => {
    if (editingState) return;
    if (saving.current) {
      queued.current = { deptId: b.deptId, side };
      setPickedState({ deptId: b.deptId, side });
      return;
    }
    open({ deptId: b.deptId, side }, b.texts, b.saved?.updatedAt ?? '');
  };

  /** 저장이 끝난 뒤 — 기다리던 칸이 있으면 연다(방금 저장한 팀이면 방금 저장된 글에서). 저장에 실패했으면(saved 없음) 기억만 버린다 */
  const settleQueued = (saved: WeeklySheet | null) => {
    const q = queued.current;
    queued.current = null;
    if (!q || !saved) return;
    const b = latest.current.find((x) => x.deptId === q.deptId);
    if (!b) return;
    const parsed = q.deptId === saved.deptId ? parseSheet(saved.sheet) : null;
    if (parsed) open(q, teamTexts(parsed), saved.updatedAt);
    else open(q, b.texts, b.saved?.updatedAt ?? '');
  };

  /** 팀의 한 칸을 저장한다 — 저장하는 동안 화면에는 새 글을 먼저 보여 준다. 저장된 표를 돌려준다(못 했으면 null) */
  const persistCell = async (b: Block, side: TeamSide, next: CellText, seen: CellText, base: string, baseTexts: TeamTexts): Promise<WeeklySheet | null> => {
    const send = (texts: TeamTexts, baseUpdatedAt: string, force = false) => {
      setPending({ deptId: b.deptId, texts });
      return save.mutateAsync({ input: { weekStart: week, deptId: b.deptId, deptName: b.deptName, sheet: teamSheet(week, texts), baseUpdatedAt, force }, actor });
    };
    saving.current = true;
    try {
      let conflict: WeeklySheetConflictError;
      try {
        return await send(withSide(baseTexts, side, next), base);
      } catch (e) {
        if (!(e instanceof WeeklySheetConflictError)) throw e;
        conflict = e;
      }
      // 그 사람이 저장한 글(못 읽으면 내가 본 글) 위에 내 칸만 얹는다
      const parsed = parseSheet(conflict.latest.sheet);
      const merged = mergeCell(parsed ? teamTexts(parsed) : baseTexts, side, next, seen);
      if (parsed && merged.clean) {
        try {
          return await send(merged.texts, conflict.latest.updatedAt);
        } catch (e) {
          if (!(e instanceof WeeklySheetConflictError)) throw e;
          conflict = e;
        }
      }
      const ok = await confirmDialog(`${conflict.message}\n내 내용으로 덮어쓰면 그 사람이 이 칸에 쓴 내용이 사라집니다. 덮어쓸까요?`, { okLabel: '덮어쓰기', danger: true });
      if (!ok) return null;
      return await send(merged.texts, conflict.latest.updatedAt, true);
    } catch (e) {
      await alertDialog(`저장하지 못했습니다: ${(e as Error)?.message || e}`);
      return null;
    } finally {
      saving.current = false;
      setPending(null);
    }
  };

  /** 칸 편집을 마침 — 칸을 열 때의 글과 달라졌으면 바로 저장한다(실패하면 쓰던 글 그대로 칸을 다시 연다) */
  const commitEdit = async (b: Block, side: TeamSide, next: CellText) => {
    // 비교 기준은 칸을 열 때 넣은 글 — 그사이 다른 사람이 저장한 글과 비교하면 고치지 않고 닫아도 저장하려 든다
    const opened = editing?.deptId === b.deptId && editing.side === side ? editing : null;
    const before = opened?.initial ?? sideText(b.texts, side);
    const seen = opened?.seen ?? before;
    const base = opened?.base ?? b.saved?.updatedAt ?? '';
    const baseTexts = opened?.texts ?? b.texts;
    setEditing(null);
    if (sameText(next, before) && !opened?.retry) return;
    const saved = await persistCell(b, side, next, seen, base, baseTexts);
    settleQueued(saved);
    if (saved) {
      history.current.undo.push({ deptId: b.deptId, side, before: seen, after: next });
      history.current.redo = [];
    } else {
      open({ deptId: b.deptId, side }, baseTexts, base, { initial: next, seen });
    }
  };

  const cancelEdit = () => setEditing(null);
  const markDirty = () => setEditing((cur) => (cur && !cur.dirty ? { ...cur, dirty: true } : cur));

  /** 되돌리기(Ctrl+Z)·다시 실행(Ctrl+Y) — 내가 저장한 칸을 하나씩. 그 뒤 칸이 다른 내용으로 바뀌었으면 되돌리지 않는다 */
  const stepHistory = async (dir: 'undo' | 'redo') => {
    if (busy || saving.current) return;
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
    const saved = await persistCell(b, step.side, want, now, b.saved?.updatedAt ?? '', b.texts);
    settleQueued(saved);
    if (saved) to.push(step);
    else from.push(step);
  };

  /** 칸을 열지 않고 한 칸의 글을 바꿔 저장한다(불러오기·결재 미리 보기에서 고치기). 저장했으면 true — 되돌리기(Ctrl+Z)로 돌아간다 */
  const replaceCell = async (b: Block, side: TeamSide, next: CellText): Promise<boolean> => {
    if (editingState || saving.current) return false;
    const before = sideText(b.texts, side);
    const saved = await persistCell(b, side, next, before, b.saved?.updatedAt ?? '', b.texts);
    settleQueued(saved);
    if (!saved) return false;
    history.current.undo.push({ deptId: b.deptId, side, before, after: next });
    history.current.redo = [];
    return true;
  };

  /** 지난주 '차주 업무 계획'을 금주 업무 내역에 넣는다 — 이미 쓴 글이 있으면 바꿀지 묻는다. 저장한 것은 되돌리기(Ctrl+Z)로 돌아간다 */
  const loadLastPlan = async (b: Block) => {
    if (busy || saving.current || !b.lastPlan) return;
    const before = sideText(b.texts, 'left');
    if (sameText(before, b.lastPlan) && b.saved) return;
    if (before.text.trim() && !sameText(before, b.lastPlan)) {
      const ok = await confirmDialog(`${b.label}의 금주 업무 내역에 쓴 내용이 지난주 '차주 업무 계획'으로 바뀝니다. 불러올까요?`, { okLabel: '불러오기' });
      if (!ok) return;
    }
    await replaceCell(b, 'left', b.lastPlan);
  };

  return { picked, setPicked, editing, pending, busy, requestEdit, commitEdit, cancelEdit, markDirty, stepHistory, loadLastPlan, replaceCell };
}
