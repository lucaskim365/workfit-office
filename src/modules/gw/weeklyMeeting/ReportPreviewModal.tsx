import { useRef, useState, type MouseEvent } from 'react';
import { Bold, FileCheck2, Italic, Strikethrough } from 'lucide-react';
import { reportTeamOfRow, weekRangeText } from '@/domain/weeklyMeeting/engine';
import { SIDES, sameText, sideText, type CellText, type TeamSide } from '@/domain/weeklyMeeting/cellEdit';
import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import { ApprovalDocumentView } from '@/modules/gw/approval/ApprovalDocumentView';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';
import { CellTextEditor, PLAIN, type CellTextEditorHandle, type Flags } from './CellTextEditor';
import type { Block } from './useWeeklyBlocks';

const TOOLS = [
  { flag: 'b', label: '굵게 (Ctrl+B)', Icon: Bold },
  { flag: 'i', label: '기울임 (Ctrl+I)', Icon: Italic },
  { flag: 'x', label: '취소선 (Ctrl+Shift+X)', Icon: Strikethrough },
] as const;

/**
 * 결재 올리기 확인 창 — 안내 글(결재·참조·주의할 점) 아래에, 지금 올리면 만들어질 결재 문서를 머리(제목·기안자·결재란)까지 그대로 미리 보여 준다.
 * doc 은 창을 열 때 새로 읽은 표로 만든, 저장하지 않은 문서(previewReportDoc). 올릴 수 있는 사람에게만 열린다.
 * 문서의 내용 칸을 누르면 그 칸을 고치는 창이 뜬다 — 고친 글은 그 팀의 표에 저장되고(onEdit) 문서를 다시 만든다. blocks 는 문서에 쌓인 순서 그대로의 팀 목록.
 */
export function ReportPreviewModal({
  week,
  doc,
  note,
  blocks,
  submitting,
  onClose,
  onSubmit,
  onEdit,
}: {
  week: string;
  doc: ApprovalDoc;
  note: string;
  blocks: readonly Block[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: () => void;
  /** 한 칸을 고쳐 저장하고 문서를 다시 만든다 */
  onEdit: (block: Block, side: TeamSide, next: CellText) => Promise<void>;
}) {
  /** 고치는 칸 — 없으면 null */
  const [cell, setCell] = useState<{ block: Block; side: TeamSide } | null>(null);
  const [saving, setSaving] = useState(false);
  const [active, setActive] = useState<Flags>(PLAIN);
  const editor = useRef<CellTextEditorHandle>(null);
  const busy = submitting || saving;

  /** 문서에서 누른 칸 → 팀과 칸(내용 줄만) */
  const pickCell = (e: MouseEvent) => {
    if (busy) return;
    const at = (e.target as HTMLElement).closest('[data-sheet-cell]')?.getAttribute('data-sheet-cell');
    if (!at) return;
    const [row, col] = at.split(':').map(Number);
    const block = blocks[reportTeamOfRow(row)];
    const side = SIDES[col];
    if (block && side) setCell({ block, side });
  };

  const save = async (next: CellText) => {
    if (!cell) return;
    if (sameText(next, sideText(cell.block.texts, cell.side))) {
      setCell(null);
      return;
    }
    setSaving(true);
    try {
      await onEdit(cell.block, cell.side, next);
    } finally {
      setSaving(false);
      setCell(null);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={`결재 올리기 — 주간업무보고 (${weekRangeText(week)})`}
      width={900}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="primary" onClick={onSubmit} disabled={busy}>
            <FileCheck2 size={14} /> {submitting ? '올리는 중…' : '결재 올리기'}
          </Button>
        </>
      }
    >
      <p className="mb-3 whitespace-pre-line rounded-lg bg-panel-alt px-3 py-2 text-xs leading-relaxed text-ink2">{note}</p>
      <p className="mb-1.5 text-xs font-bold text-ink2">
        문서 미리 보기 <span className="font-normal text-ink3">— 내용 칸을 누르면 바로 고칠 수 있습니다(팀 표에도 저장됩니다). 문서 번호와 결재 도장은 올릴 때 찍힙니다.</span>
      </p>
      <div className={`overflow-x-auto border border-border bg-white ${saving ? 'opacity-60' : ''}`} onClick={pickCell}>
        <div className="mx-auto w-fit">
          <ApprovalDocumentView doc={doc} isPreview />
        </div>
      </div>
      {cell && (
        <Modal
          open
          onClose={() => editor.current?.cancel()}
          title={`${cell.block.icon} ${cell.block.label} — ${String(cell.block.sheet.rows[0][cell.block.sheet.cols[SIDES.indexOf(cell.side)]] ?? '')}`}
          width={640}
          footer={
            // 누를 때 글상자의 초점이 풀리지 않게(풀리면 그대로 저장된다)
            <div className="flex w-full items-center gap-1.5" onMouseDown={(e) => e.preventDefault()}>
              {TOOLS.map(({ flag, label, Icon }) => (
                <button
                  key={flag}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={active[flag]}
                  onClick={() => editor.current?.toggle(flag)}
                  className={`grid h-8 w-8 place-items-center rounded-lg border ${active[flag] ? 'border-teal bg-teal text-white' : 'border-border bg-panel text-ink2 hover:bg-panel-alt'}`}
                >
                  <Icon size={14} />
                </button>
              ))}
              <span className="ml-auto" />
              <Button onClick={() => editor.current?.cancel()} disabled={saving}>
                취소
              </Button>
              <Button variant="primary" onClick={() => editor.current?.commit()} disabled={saving}>
                {saving ? '저장 중…' : '저장'}
              </Button>
            </div>
          }
        >
          <div className="rounded-lg border-2 border-[#1a73e8] bg-white px-3 py-2 text-sm leading-relaxed text-[#1c2536]">
            <CellTextEditor
              ref={editor}
              initial={sideText(cell.block.texts, cell.side)}
              label={`${cell.block.label} 내용`}
              onCommit={(next) => void save(next)}
              onCancel={() => setCell(null)}
              onDirty={() => undefined}
              onActive={setActive}
            />
          </div>
        </Modal>
      )}
    </Modal>
  );
}
