import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, FileCheck2, Settings2 } from 'lucide-react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useHolidayDates } from '@/features/holiday/useHolidays';
import { useSaveWeeklyTeams, useWeeklyMeetingAccess } from '@/features/weeklyMeeting/useWeeklyMeeting';
import { WeeklyTeamsConflictError } from '@/data/weeklyMeeting/weeklyMeeting.repo';
import { dayText, reportDayOf, shiftWeek, teamSettingChanges, weekStartOf } from '@/domain/weeklyMeeting/engine';
import { calendarToday } from '@/domain/calendarEvent/calendarDate';
import { GwHead, fmtDateTime } from '@/modules/gw/_gw';
import { Button } from '@/shared/ui/Button';
import { alertDialog } from '@/shared/ui/dialog';
import { ReportPreviewModal } from './ReportPreviewModal';
import { TeamSection } from './TeamSection';
import { WeekPicker } from './WeekPicker';
import { TeamSettingsModal, type TeamSettingRow } from './TeamSettingsModal';
import { useCellEditing } from './useCellEditing';
import { useFitWidth, useStickyBar } from './useFitLayout';
import { useReportSubmit } from './useReportSubmit';
import { memberLabel, personLabel, useWeeklyBlocks, type Block } from './useWeeklyBlocks';
import type { CellText, TeamSide } from '@/domain/weeklyMeeting/cellEdit';

/** 회의 때 크게 보기 — 글씨를 키우고 표 폭은 화면에 맞게 줄인다(줄바꿈이 늘어난다) */
const ZOOMS = [1, 1.25, 1.5, 2] as const;

/**
 * 주간 회의 — 팀별 주간업무 표를 한 화면에 세로로 모아 보고 고친다.
 * 들어온 사람은 어느 팀 표든 고칠 수 있다(칸 고르기·쓰기·저장은 useCellEditing, 팀 상자는 TeamSection).
 * [결재 올리기]는 팀들 위 조직의 부서장(본부장)만 — 올릴 문서를 미리 보여 주는 확인 창을 거쳐 올린다(useReportSubmit).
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
  const { setListEl, tableWidth } = useFitWidth(zoom);
  const { barRef, barBottom } = useStickyBar();

  const { blocks, makeBlocks, sheetsQ, teamsQ, isLoading } = useWeeklyBlocks(week, access.allowed);
  const actor = { id: user?.id ?? '', name: user?.name ?? '' };
  const cells = useCellEditing({ week, blocks, actor });
  const saveTeams = useSaveWeeklyTeams();
  const report = useReportSubmit({ week, enabled: access.allowed, blocks, makeBlocks, refetchSheets: sheetsQ.refetch, docPath: (id) => `/gw/approval?doc=${id}` });
  /** 팀 설정 창 — 열 때의 줄(저장할 때 무엇이 바뀌었는지 가리는 기준). 닫혀 있으면 null */
  const [settings, setSettings] = useState<TeamSettingRow[] | null>(null);

  /** 결재 미리 보기 창에서 칸을 고침 — 팀 표에 저장하고 문서를 다시 만든다 */
  const editFromPreview = async (b: Block, side: TeamSide, next: CellText) => {
    await cells.replaceCell(b, side, next);
    await report.refresh();
  };
  const reportDay = reportDayOf(week, (d) => holidays.has(d));
  const loading = access.isLoading || isLoading;
  const busy = cells.busy || report.pending;

  const jumpTo = (deptId: string) => {
    const el = document.querySelector(`[data-weekly-team="${CSS.escape(deptId)}"]`);
    if (el) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - barBottom - 8, behavior: 'smooth' });
  };

  /** 팀 설정 창에 넣을 줄 — 지금 화면 순서대로, 저장되어 있는 값과 함께 */
  const settingRows = (): TeamSettingRow[] =>
    blocks
      // 지금 조직도에 있는 부서만(지난 주를 볼 때 딸려 오는 없어진 부서는 뺀다)
      .filter((b) => org.depts.some((d) => d.id === b.deptId))
      .map((b) => {
        const stored = (teamsQ.data ?? []).find((t) => t.deptId === b.deptId);
        const headId = org.depts.find((d) => d.id === b.deptId)?.headUserId;
        const head = org.userById(headId);
        const members = org.users.filter((u) => (u.dept ?? '').trim() === b.deptName.trim() && u.id !== headId).map((u) => ({ id: u.id, text: memberLabel(u) }));
        // 발표자로 정해 둔 사람이 그 부서 사람이 아니게 됐어도 목록에 보이게(창에는 부서장으로 보이는데 실제로는 그 사람인 일이 없게)
        const reporter = org.userById(b.reporterId);
        if (reporter && !members.some((m) => m.id === reporter.id)) members.push({ id: reporter.id, text: `${memberLabel(reporter)} (다른 부서)` });
        return {
          deptId: b.deptId,
          deptName: b.deptName,
          label: stored?.label ?? '',
          reporterId: b.reporterId,
          icon: stored?.icon ?? '',
          order: stored?.order ?? null,
          updatedAt: stored?.updatedAt ?? '',
          headText: head ? personLabel(head) : '',
          members,
        };
      });

  const saveSettings = async (rows: TeamSettingRow[]) => {
    try {
      await saveTeams.mutateAsync({ rows: teamSettingChanges(settings ?? [], rows), actor });
      setSettings(null);
    } catch (e) {
      if (e instanceof WeeklyTeamsConflictError) {
        await alertDialog(`${e.message}\n창을 닫았다가 다시 열어 바뀐 내용을 확인한 뒤 고쳐 주세요. 지금 고친 내용은 저장되지 않았습니다.`);
        return;
      }
      // 줄을 하나씩 저장하므로 앞 줄은 이미 저장됐을 수 있다 — 창을 닫아 다시 열 때 저장된 값부터 보게 한다
      setSettings(null);
      await alertDialog(`팀 설정을 끝까지 저장하지 못했습니다(일부만 저장됐을 수 있습니다). [팀 설정]을 다시 열어 확인해 주세요.\n(${(e as Error)?.message || e})`);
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

  const navBtn = 'grid h-8 w-8 place-items-center rounded-lg border border-border bg-panel text-ink2 hover:bg-panel-alt disabled:opacity-40';

  return (
    <div className="mx-auto w-full max-w-[93.75rem] px-4 py-5 sm:px-6 sm:py-6">
      <GwHead
        icon="weekly-meeting"
        name="주간 회의"
        desc="팀별 주간업무를 한 화면에 모아 봅니다. 왼쪽은 금주 업무 내역, 오른쪽은 차주 업무 계획입니다. 칸을 두 번 눌러 바로 쓰고, 칸 밖을 누르면 저장되어 다른 사람 화면에도 반영됩니다."
      />

      {/* 스크롤해도 화면 위에 붙어 있는 띠 — 주 이동·팀 설정·크게 보기·결재 올리기, 그 아래 팀 바로가기 */}
      <div ref={barRef} className="sticky top-[var(--shell-top)] z-20 mt-2 bg-bg py-2">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setWeek(shiftWeek(week, -1))} disabled={busy} className={navBtn} title="지난주" aria-label="지난주">
              <ChevronLeft size={16} />
            </button>
            <WeekPicker week={week} onPick={setWeek} disabled={busy} />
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
          <button
            type="button"
            onClick={() => setSettings(settingRows())}
            disabled={busy || loading}
            className="ml-auto flex h-8 items-center gap-1 rounded-lg border border-border bg-panel px-2.5 text-xs font-semibold text-ink2 hover:bg-panel-alt disabled:opacity-40"
            title="팀 순서·아이콘·회의에서 부르는 이름·발표자"
          >
            <Settings2 size={14} /> 팀 설정
          </button>
          <div className="flex h-8 overflow-hidden rounded-lg border border-border bg-panel text-xs font-bold" role="group" aria-label="크게 보기">
            {ZOOMS.map((z) => (
              <button key={z} type="button" onClick={() => setZoom(z)} aria-pressed={zoom === z} className={`px-2.5 ${zoom === z ? 'bg-teal text-white' : 'text-ink2 hover:bg-panel-alt'}`}>
                {Math.round(z * 100)}%
              </button>
            ))}
          </div>
          {report.canSubmit ? (
            <Button variant="primary" onClick={() => void report.open()} disabled={busy || loading || blocks.length === 0} title={cells.editing ? '쓰던 칸을 마친 뒤에 올릴 수 있습니다' : undefined}>
              <FileCheck2 size={14} /> 결재 올리기
            </Button>
          ) : (
            <span className="text-xs text-ink3">{report.submitterText ? `결재는 ${report.submitterText} 님이 올립니다` : '결재를 올릴 부서장이 조직도에 지정되어 있지 않습니다'}</span>
          )}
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

      {report.report && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-teal/30 bg-teal-soft/30 px-3 py-2 text-xs text-ink2">
          <span>
            이 주는 <b>{report.report.submittedByName || '누군가'}</b> 님이 {fmtDateTime(report.report.submittedAt)}에 결재에 올렸습니다 ({report.report.docId}). 그 뒤에 고친 내용은 그 문서에 들어가지 않습니다.
          </span>
          <button type="button" onClick={() => navigate(`/gw/approval?doc=${report.report!.docId}`)} className="font-bold text-teal hover:underline">
            결재 문서 보기
          </button>
        </div>
      )}

      {loading ? (
        <div className="mt-10 text-center text-sm text-ink3">불러오는 중…</div>
      ) : blocks.length === 0 ? (
        <div className="mt-6 rounded-xl border border-border bg-panel p-8 text-center text-sm text-ink2">조직도에 부서가 없습니다. 관리자 콘솔에서 부서를 먼저 등록해 주세요.</div>
      ) : (
        // contain:inline-size — 이 상자의 폭은 바깥이 정한다(안의 넓은 표가 화면을 밀어 넓히지 않게. 창을 줄이면 표도 따라 줄어든다)
        <div ref={setListEl} className="mt-2 pb-10 [contain:inline-size]">
          <div className="mx-auto flex w-fit flex-col gap-5">
            {blocks.map((b) => (
              <TeamSection
                key={b.deptId}
                block={b}
                week={week}
                zoom={zoom}
                tableWidth={tableWidth}
                barBottom={barBottom}
                editing={cells.editing?.deptId === b.deptId ? cells.editing : null}
                pickedSide={cells.picked?.deptId === b.deptId ? cells.picked.side : null}
                pendingTexts={cells.pending?.deptId === b.deptId ? cells.pending.texts : null}
                onPick={(side) => cells.setPicked(side ? { deptId: b.deptId, side } : null)}
                onOpen={(side) => {
                  if (!report.pending) cells.requestEdit(b, side);
                }}
                onCommit={(side, next) => void cells.commitEdit(b, side, next)}
                onCancel={cells.cancelEdit}
                onDirty={cells.markDirty}
                onLoadLastPlan={() => void cells.loadLastPlan(b)}
                disabled={busy}
                onHistory={(dir) => {
                  if (!report.pending) void cells.stepHistory(dir);
                }}
              />
            ))}
          </div>
        </div>
      )}
      {report.preview && <ReportPreviewModal week={week} doc={report.preview} note={report.note} blocks={blocks} submitting={report.pending} onClose={report.close} onSubmit={() => void report.submit()} onEdit={editFromPreview} />}
      {settings && <TeamSettingsModal initial={settings} saving={saveTeams.isPending} onClose={() => setSettings(null)} onSave={saveSettings} />}
    </div>
  );
}
