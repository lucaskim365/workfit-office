import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bold, ChevronLeft, ChevronRight, ClipboardPaste, FileCheck2, Italic, Pencil, Strikethrough } from 'lucide-react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useHolidayDates } from '@/features/holiday/useHolidays';
import { useWeeklyMeetingAccess } from '@/features/weeklyMeeting/useWeeklyMeeting';
import { dayText, reportDayOf, shiftWeek, weekStartOf } from '@/domain/weeklyMeeting/engine';
import { SIDES, sideText, type CellText, type TeamSide } from '@/domain/weeklyMeeting/cellEdit';
import { calendarToday } from '@/domain/calendarEvent/calendarDate';
import { textRuns } from '@/lib/sheet';
import { fmtDateTime } from '@/modules/gw/_gw';
import { CellTextEditor, PLAIN, type CellTextEditorHandle, type Flags } from '@/modules/gw/weeklyMeeting/CellTextEditor';
import { ReportPreviewModal } from '@/modules/gw/weeklyMeeting/ReportPreviewModal';
import { useCellEditing } from '@/modules/gw/weeklyMeeting/useCellEditing';
import { WeekPicker } from '@/modules/gw/weeklyMeeting/WeekPicker';
import { useReportSubmit } from '@/modules/gw/weeklyMeeting/useReportSubmit';
import { useWeeklyBlocks, type Block } from '@/modules/gw/weeklyMeeting/useWeeklyBlocks';
import MobileCommonHeader from './MobileCommonHeader';

const TOOLS = [
  { flag: 'b', label: '굵게', Icon: Bold },
  { flag: 'i', label: '기울임', Icon: Italic },
  { flag: 'x', label: '취소선', Icon: Strikethrough },
] as const;

/** 꾸밈(굵게·기울임·취소선)을 살려 글을 그린다 */
function RichText({ value }: { value: CellText }) {
  return (
    <p className="whitespace-pre-wrap break-words text-[0.8125rem] leading-relaxed text-[#1c2536] [overflow-wrap:anywhere]">
      {textRuns(value.text, value.marks).map((run, k) => (
        <span key={k} className={`${run.b ? 'font-bold' : ''} ${run.i ? 'italic' : ''} ${run.x ? 'line-through' : ''}`}>
          {run.text}
        </span>
      ))}
    </p>
  );
}

/**
 * 휴대폰 주간 회의 — PC 화면과 같은 표를 팀마다 카드로, 이번 주·다음 주 칸을 위아래로 쌓아 보여 준다.
 * 칸의 [고치기]를 누르면 그 자리에서 쓰고 [완료]로 그 칸만 저장한다(저장·겹침 처리는 PC 와 같은 useCellEditing).
 * 팀 설정은 PC 에서 한다.
 */
export default function MobileWeeklyMeetingScreen() {
  const { user } = useAuth();
  const nav = useNavigate();
  const access = useWeeklyMeetingAccess();
  const holidays = useHolidayDates();
  const today = calendarToday();
  const thisWeek = weekStartOf(today);
  const [week, setWeek] = useState(thisWeek);
  const [active, setActive] = useState<Flags>(PLAIN);
  const editorRef = useRef<CellTextEditorHandle>(null);
  const list = useRef<HTMLDivElement>(null);

  const { blocks, makeBlocks, sheetsQ, isLoading } = useWeeklyBlocks(week, access.allowed);
  const cells = useCellEditing({ week, blocks, actor: { id: user?.id ?? '', name: user?.name ?? '' } });
  const report = useReportSubmit({ week, enabled: access.allowed, blocks, makeBlocks, refetchSheets: sheetsQ.refetch, docPath: (id) => `/m/approval/${id}` });
  /** 결재 미리 보기 창에서 칸을 고침 — 팀 표에 저장하고 문서를 다시 만든다 */
  const editFromPreview = async (b: Block, side: TeamSide, next: CellText) => {
    await cells.replaceCell(b, side, next);
    await report.refresh();
  };
  const reportDay = reportDayOf(week, (d) => holidays.has(d));
  const loading = access.isLoading || isLoading;
  const busy = cells.busy || report.pending;

  const jumpTo = (deptId: string) => list.current?.querySelector(`[data-weekly-team="${CSS.escape(deptId)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const navBtn = 'grid h-8 w-8 place-items-center rounded-lg border border-border bg-white text-ink2 active:scale-95 disabled:opacity-40';

  const cell = (b: Block, side: TeamSide, c: number) => {
    const editing = cells.editing?.deptId === b.deptId && cells.editing.side === side ? cells.editing : null;
    const texts = cells.pending?.deptId === b.deptId ? cells.pending.texts : b.texts;
    const value = sideText(texts, side);
    const title = String(b.sheet.rows[0][b.sheet.cols[c]] ?? '');
    return (
      <div key={side} className="border-t border-[#eaecf0] px-3 py-2.5">
        <div className="mb-1.5 flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-xs font-bold text-[#475467]">{title}</h3>
          {!editing && side === 'left' && b.lastPlan && (
            <button
              type="button"
              onClick={() => void cells.loadLastPlan(b)}
              disabled={busy}
              className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[#d0d5dd] bg-white px-2 text-[0.6875rem] font-semibold text-[#475467] active:scale-95 disabled:opacity-40"
              aria-label={`${b.label} 지난주 계획 불러오기`}
            >
              <ClipboardPaste size={12} /> 지난주 계획
            </button>
          )}
          {!editing && (
            <button
              type="button"
              onClick={() => cells.requestEdit(b, side)}
              disabled={busy}
              className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[#d0d5dd] bg-white px-2 text-[0.6875rem] font-semibold text-[#475467] active:scale-95 disabled:opacity-40"
              aria-label={`${b.label} ${title} 고치기`}
            >
              <Pencil size={12} /> 고치기
            </button>
          )}
        </div>
        {editing ? (
          <>
            <div className="rounded-lg border-2 border-[#1a73e8] bg-white px-2.5 py-2 text-[0.8125rem] leading-relaxed text-[#1c2536] shadow-[0_0_0_0.1875rem_rgba(26,115,232,0.25)]">
              <CellTextEditor
                ref={editorRef}
                initial={editing.initial}
                label={title}
                onCommit={(next) => void cells.commitEdit(b, side, next)}
                onCancel={cells.cancelEdit}
                onDirty={cells.markDirty}
                onActive={setActive}
              />
            </div>
            {/* 누를 때 글상자의 초점이 풀리지 않게(풀리면 그대로 저장된다) */}
            <div className="mt-2 flex items-center gap-1.5" role="toolbar" aria-label="글자 꾸밈" onMouseDown={(e) => e.preventDefault()}>
              {TOOLS.map(({ flag, label, Icon }) => (
                <button
                  key={flag}
                  type="button"
                  aria-label={label}
                  aria-pressed={active[flag]}
                  onClick={() => editorRef.current?.toggle(flag)}
                  className={`grid h-9 w-9 place-items-center rounded-lg border ${active[flag] ? 'border-teal bg-teal text-white' : 'border-[#d0d5dd] bg-white text-[#475467]'}`}
                >
                  <Icon size={15} />
                </button>
              ))}
              <button type="button" onClick={() => editorRef.current?.cancel()} className="ml-auto h-9 rounded-lg border border-[#d0d5dd] bg-white px-3 text-xs font-semibold text-[#475467]">
                취소
              </button>
              <button type="button" onClick={() => editorRef.current?.commit()} className="h-9 rounded-lg bg-teal px-4 text-xs font-bold text-white">
                완료
              </button>
            </div>
          </>
        ) : value.text ? (
          <RichText value={value} />
        ) : (
          <p className="text-xs text-[#98a2b3]">아직 쓴 내용이 없습니다</p>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden" style={{ background: '#f2f8fc' }}>
      <MobileCommonHeader title="주간 회의" subtitle="팀별 금주 업무 내역 · 차주 업무 계획" />

      {!access.isLoading && !access.allowed ? (
        <div className="m-4 rounded-xl border border-border bg-white p-6 text-center text-[0.8125rem] text-ink2">부서장 이상과 발표자로 지정된 사람만 볼 수 있는 화면입니다.</div>
      ) : (
        <>
          <div className="shrink-0 border-b border-border/60 bg-white/90 px-3 py-2">
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => setWeek(shiftWeek(week, -1))} disabled={busy} className={navBtn} aria-label="지난주">
                <ChevronLeft size={16} />
              </button>
              <WeekPicker week={week} onPick={setWeek} disabled={busy} />
              <button type="button" onClick={() => setWeek(shiftWeek(week, 1))} disabled={busy} className={navBtn} aria-label="다음 주">
                <ChevronRight size={16} />
              </button>
              {week !== thisWeek && (
                <button type="button" onClick={() => setWeek(thisWeek)} disabled={busy} className="h-8 rounded-lg border border-border bg-white px-2 text-[0.6875rem] font-semibold text-ink2 disabled:opacity-40">
                  이번 주
                </button>
              )}
              {report.canSubmit && (
                <button
                  type="button"
                  onClick={() => void report.open()}
                  disabled={busy || loading || blocks.length === 0}
                  className="ml-auto flex h-8 items-center gap-1 rounded-lg bg-teal px-2.5 text-xs font-bold text-white active:scale-95 disabled:opacity-40"
                >
                  <FileCheck2 size={14} /> 결재 올리기
                </button>
              )}
            </div>
            <p className="mt-1.5 text-[0.6875rem] text-ink3">
              {reportDay ? `결재 올리는 날 ${dayText(reportDay)}${reportDay === today ? ' — 오늘' : ''}` : '이 주는 일하는 날이 없습니다'}
              {!report.canSubmit && report.submitterText ? ` · 결재는 ${report.submitterText} 님이 올립니다` : ''}
            </p>
            {blocks.length > 1 && (
              <nav className="-mx-3 mt-2 flex gap-1.5 overflow-x-auto px-3 pb-0.5" aria-label="팀 바로가기">
                {blocks.map((b) => (
                  <button
                    key={b.deptId}
                    type="button"
                    onClick={() => jumpTo(b.deptId)}
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[0.6875rem] font-semibold ${b.mine ? 'border-teal bg-teal-soft/40 text-teal' : 'border-border bg-white text-ink2'}`}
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

          {/* data-weekly-keep — 이 안을 눌러도 칸 선택이 풀리지 않는다(useCellEditing) */}
          <div ref={list} data-weekly-keep className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {report.report && (
              <div className="rounded-lg border border-teal/30 bg-teal-soft/30 px-3 py-2 text-[0.6875rem] leading-relaxed text-ink2">
                이 주는 <b>{report.report.submittedByName || '누군가'}</b> 님이 {fmtDateTime(report.report.submittedAt)}에 결재에 올렸습니다. 그 뒤에 고친 내용은 그 문서에 들어가지 않습니다.{' '}
                <button type="button" onClick={() => nav(`/m/approval/${report.report!.docId}`)} className="font-bold text-teal">
                  결재 문서 보기
                </button>
              </div>
            )}
            {loading ? (
              <div className="py-10 text-center text-[0.8125rem] text-ink3">불러오는 중…</div>
            ) : blocks.length === 0 ? (
              <div className="rounded-xl border border-border bg-white p-6 text-center text-[0.8125rem] text-ink2">조직도에 부서가 없습니다.</div>
            ) : (
              blocks.map((b) => (
                <section key={b.deptId} data-weekly-team={b.deptId} className={`overflow-hidden rounded-xl border bg-white shadow-sm ${b.mine ? 'border-teal' : 'border-border'}`} aria-label={`${b.deptName} 주간업무`}>
                  <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2.5">
                    <h2 className="text-sm font-extrabold text-[#1c2536]">
                      <span className="mr-1" aria-hidden>
                        {b.icon}
                      </span>
                      {b.label}
                    </h2>
                    {b.headText && <span className="text-[0.6875rem] text-[#667085]">{b.headText}</span>}
                    {b.mine && <span className="rounded-full bg-teal px-1.5 py-0.5 text-[0.5625rem] font-bold text-white">내 부서</span>}
                    <span className="ml-auto text-[0.625rem] text-[#98a2b3]">
                      {cells.pending?.deptId === b.deptId ? '저장 중…' : b.saved ? `${fmtDateTime(b.saved.updatedAt)} 저장` : '아직 저장한 적 없음'}
                    </span>
                  </header>
                  {SIDES.map((side, c) => cell(b, side, c))}
                </section>
              ))
            )}
          </div>
        </>
      )}
      {report.preview && <ReportPreviewModal week={week} doc={report.preview} note={report.note} blocks={blocks} submitting={report.pending} onClose={report.close} onSubmit={() => void report.submit()} onEdit={editFromPreview} />}
    </div>
  );
}
