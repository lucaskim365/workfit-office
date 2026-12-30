import { FileCheck2 } from 'lucide-react';
import { weekRangeText } from '@/domain/weeklyMeeting/engine';
import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import { ApprovalDocumentView } from '@/modules/gw/approval/ApprovalDocumentView';
import { Button } from '@/shared/ui/Button';
import { Modal } from '@/shared/ui/Modal';

/**
 * 결재 올리기 확인 창 — 안내 글(결재·참조·주의할 점) 아래에, 지금 올리면 만들어질 결재 문서를 머리(제목·기안자·결재란)까지 그대로 미리 보여 준다.
 * doc 은 창을 열 때 새로 읽은 표로 만든, 저장하지 않은 문서(previewReportDoc). 올릴 수 있는 사람에게만 열린다.
 */
export function ReportPreviewModal({ week, doc, note, submitting, onClose, onSubmit }: { week: string; doc: ApprovalDoc; note: string; submitting: boolean; onClose: () => void; onSubmit: () => void }) {
  return (
    <Modal
      open
      onClose={submitting ? () => undefined : onClose}
      title={`결재 올리기 — 주간업무보고 (${weekRangeText(week)})`}
      width={900}
      footer={
        <>
          <Button onClick={onClose} disabled={submitting}>
            취소
          </Button>
          <Button variant="primary" onClick={onSubmit} disabled={submitting}>
            <FileCheck2 size={14} /> {submitting ? '올리는 중…' : '결재 올리기'}
          </Button>
        </>
      }
    >
      <p className="mb-3 whitespace-pre-line rounded-lg bg-panel-alt px-3 py-2 text-xs leading-relaxed text-ink2">{note}</p>
      <p className="mb-1.5 text-xs font-bold text-ink2">문서 미리 보기 (문서 번호와 결재 도장은 올릴 때 찍힙니다)</p>
      <div className="overflow-x-auto border border-border bg-white">
        <div className="mx-auto w-fit">
          <ApprovalDocumentView doc={doc} isPreview />
        </div>
      </div>
    </Modal>
  );
}
