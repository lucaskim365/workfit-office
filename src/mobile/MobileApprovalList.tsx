import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { ClipboardCheck, Settings, X, Info, Search, Check, ChevronDown } from 'lucide-react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useApprovalBoxes, useBatchDecideStep } from '@/features/gw/useApprovals';
import { useReceivedPostReads } from '@/features/gw/usePostReadShares';
import { unreadPostReadDocIdsFor } from '@/domain/approvalPostRead/engine';
import MobileNotificationBell from './MobileNotificationBell';
import { byRecent, currentApproverIds, isMyApprovedDone } from '@/domain/approvalDoc/engine';
import { useApprovalUnread } from '@/features/gw/useApprovalUnread';
import { useDeptArchiveDocs } from '@/features/gw/useDeptArchiveDocs';
import { APPROVAL_SEARCH_SCOPES, searchApprovalDocs, type ApprovalSearchScope } from '@/domain/approvalDoc/search';
import type { ApprovalBox, ApprovalDoc } from '@/domain/approvalDoc/schema';
import { useApprovalForms } from '@/features/gw/useApprovalForms';
import { formCounts } from '@/modules/gw/approval/completedForms';
import { useMobileBack } from './useMobileBack';
import { docNoOf } from '@/domain/approvalDoc/docNo';

/**
 * 모바일 PWA 전자결재 결재함 — 열람·결재 중심(Flutter 모바일과 동일 스코프).
 * 웹 데스크톱과 동일한 useApprovalBoxes 훅/엔진을 재사용하므로 데이터가 실시간 공유된다.
 */
const BOX_PRIORITY: Record<ApprovalBox | '문서함', number> = {
  '상신': 1,    // 상신함
  '참조': 2,    // 참조함
  '대기': 3,    // 받은 결재함
  '반려': 4,    // 반려함
  '수신': 5,    // 수신함
  '완료': 6,    // 완료함
  '후열': 7,    // 후열함
  '문서함': 8,  // 부서문서함
  '임시': 9,    // 임시저장함
  '삭제': 10,   // 휴지통
};

const FIXED_BOXES: { key: ApprovalBox | '문서함'; label: string }[] = [
  { key: '상신', label: '상신함' },
  { key: '참조', label: '참조함' },
  { key: '대기', label: '받은 결재함' },
  { key: '반려', label: '반려함' },
  { key: '수신', label: '수신함' },
  { key: '완료', label: '완료함' },
];

const EXTRA_BOX_OPTIONS: { key: ApprovalBox | '문서함'; label: string }[] = [
  { key: '후열', label: '후열함' },
  { key: '문서함', label: '부서문서함' },
  { key: '임시', label: '임시저장함' },
  { key: '삭제', label: '휴지통' },
];

/** 문서 일시(상신/생성) 포맷 — YYYY.MM.DD HH:mm. */
export function fmtDocDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 상태 배지 색상(문서 상태별). */
export function statusColor(status: string): string {
  switch (status) {
    case '완료':
      return '#16a34a';
    case '반려':
      return '#e0483b';
    case '진행중':
      return '#2563eb';
    default:
      return '#8a8f98';
  }
}

export default function MobileApprovalList() {
  const { user } = useAuth();
  const nav = useNavigate();
  const back = useMobileBack('/m');
  const me = user!.id;
  const { byBox, counts, isLoading } = useApprovalBoxes(me);
  const { data: recvPostReads = [] } = useReceivedPostReads([me]);
  const [box, setBox] = useState<ApprovalBox | '문서함'>('대기');
  const [todoFilter, setTodoFilter] = useState<'pending' | 'progress' | 'done' | 'all'>('pending');
  const [draftFilter, setDraftFilter] = useState<'all' | 'progress' | 'completed' | 'rejected'>('all');
  const [doneFilter, setDoneFilter] = useState<'all' | 'draft' | 'approved'>('all');
  // 완료함·수신함 서식 — null = 전체 서식. 함을 옮기면 비운다. 아래에서 올라오는 목록으로 고른다(PC 완료함의 서식 드롭다운과 같다)
  const [formFilter, setFormFilter] = useState<string | null>(null);
  const [isFormSheetOpen, setIsFormSheetOpen] = useState(false);
  const { data: approvalForms = [] } = useApprovalForms();
  const formNameOf = (code: string) => approvalForms.find((f) => f.code === code)?.name ?? code;
  const [rejectFilter, setRejectFilter] = useState<'all' | 'rejected' | 'chain'>('all');
  // 안읽음(대기·참조·수신·반려·후열) — 웹과 같은 DB 기록·같은 규칙
  const unreadState = useApprovalUnread(me, byBox, isLoading);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBoxFilter, setSearchBoxFilter] = useState<ApprovalSearchScope>('all');
  const deptArchiveDocs = useDeptArchiveDocs(me);

  // 일괄 승인 — 받은 결재함 '대기중'(전부 내 차례)에서만. 승인은 웹과 같은 useBatchDecideStep(문서마다 내 차례인지 다시 확인).
  const batchDecide = useBatchDecideStep();
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBatchConfirm, setShowBatchConfirm] = useState(false);
  const [batchComment, setBatchComment] = useState('');
  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds([]);
  };


  // 1. 내가 즉시 승인/결재해야 할 활성 대기 건수 (전임자 승계 건 포함)
  const activePendingCount = useMemo(() => {
    const list = byBox['대기'] ?? [];
    return list.filter((d: ApprovalDoc) => {
      const approvers = currentApproverIds(d);
      return approvers.includes(me);
    }).length;
  }, [byBox, me]);

  // 2. 상신한 문서 중 반려되어 아직 열어 보지 않은 건수(반려 뒤에 열면 빠진다)
  const { isRejectionUnreadDoc } = unreadState;
  const rejectedDraftCount = useMemo(
    () => (byBox['상신'] ?? []).filter((d) => isRejectionUnreadDoc(d)).length,
    [byBox, isRejectionUnreadDoc],
  );

  // 3. 아직 열람하지 않은 반려 문서 건수
  const unreadRejectedCount = unreadState.unreadCount('반려');

  // 4. 사후 열람 확인이 필요한 후열 문서 건수
  const unconfirmedPostReadCount = useMemo(() => {
    const list = byBox['후열'] ?? [];
    const unread = unreadPostReadDocIdsFor(recvPostReads, me);
    return list.filter((d) => d.steps.some((s) => s.delegatedFromId === me && !s.postReadAt) || unread.has(d.id)).length;
  }, [byBox, me, recvPostReads]);

  // 로컬스토리지 키 설정 (사용자별 안전 격리)
  const STORAGE_KEY = `workfit-approval-extra-tabs-v3-${me}`;

  // 로컬스토리지에서 추가 활성화 탭 읽기 (레거시 키 호환 fallback)
  const [extraTabs, setExtraTabs] = useState<(ApprovalBox | '문서함')[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('workfit-approval-extra-tabs-v3');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 현재 활성화된 모든 결재함 탭들
  const activeBoxes = useMemo(() => {
    const extra = EXTRA_BOX_OPTIONS.filter((b) => extraTabs.includes(b.key));
    const combined = [...FIXED_BOXES, ...extra];
    return combined.sort((a, b) => BOX_PRIORITY[a.key] - BOX_PRIORITY[b.key]);
  }, [extraTabs]);

  // 설정 변경 모달 열림 여부
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // 모달 안에서 편집할 임시 설정 값
  const [tempExtraTabs, setTempExtraTabs] = useState<(ApprovalBox | '문서함')[]>(extraTabs);

  const openSettings = () => {
    setTempExtraTabs(extraTabs);
    setIsSettingsOpen(true);
  };

  const handleToggleExtraTab = (key: ApprovalBox | '문서함') => {
    setTempExtraTabs((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const saveSettings = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tempExtraTabs));
    setExtraTabs(tempExtraTabs);
    setIsSettingsOpen(false);

    // 만약 현재 선택된 탭(box)이 새 설정에서 제외되었다면, 첫 번째 고정 탭인 '대기'로 이동
    const isStillActive = [...FIXED_BOXES.map((b) => b.key), ...tempExtraTabs].includes(box);
    if (!isStillActive) {
      setBox('대기');
    }
  };

  const docs = useMemo(() => {
    if (box === '문서함') return deptArchiveDocs;

    const rawDocs = byBox[box as ApprovalBox] ?? [];

    // 1. 받은 결재함 필터링 — 내가 승인하고 끝난 문서도 함께 둔다('완료' 필터, 웹과 같게)
    if (box === '대기') {
      const myDone = (byBox['완료'] ?? []).filter((d) => isMyApprovedDone(d, me));
      if (todoFilter === 'pending') {
        return rawDocs.filter((d: ApprovalDoc) => {
          const approvers = currentApproverIds(d);
          return approvers.includes(me);
        });
      }
      if (todoFilter === 'progress') {
        return rawDocs.filter((d: ApprovalDoc) => {
          const approvers = currentApproverIds(d);
          return d.status === '진행중' && !approvers.includes(me);
        });
      }
      if (todoFilter === 'done') return myDone;
      const ids = new Set(rawDocs.map((d) => d.id));
      return [...rawDocs, ...myDone.filter((d) => !ids.has(d.id))].sort(byRecent);
    }

    // 2. 상신함 필터링
    if (box === '상신') {
      if (draftFilter === 'progress') return rawDocs.filter((d) => d.status === '진행중');
      if (draftFilter === 'completed') return rawDocs.filter((d) => d.status === '완료' || d.status === '시행대기');
      if (draftFilter === 'rejected') {
        return rawDocs.filter((d) => d.status === '반려' || d.status === '긴급 조치 사후 검토 반려' || d.status === '시행반송');
      }
      return rawDocs;
    }

    // 3. 기결재 완료함 필터링
    if (box === '완료') {
      const byForm = formFilter ? rawDocs.filter((d) => d.docType === formFilter) : rawDocs;
      if (doneFilter === 'draft') return byForm.filter((d) => d.drafterId === me);
      if (doneFilter === 'approved') return byForm.filter((d) => d.steps.some((s) => s.approverId === me && s.decision === '승인'));
      return byForm;
    }

    // 4. 수신함 — 서식 필터만
    if (box === '수신') return formFilter ? rawDocs.filter((d) => d.docType === formFilter) : rawDocs;


    // 4.5 반려함 필터링
    if (box === '반려') {
      const isMyReject = (d: ApprovalDoc) =>
        d.steps.some(
          (s) =>
            (s.approverId === me || s.delegatedFromId === me) &&
            s.decision === '반려'
        );
      if (rejectFilter === 'rejected') {
        return rawDocs.filter(isMyReject);
      }
      if (rejectFilter === 'chain') {
        return rawDocs.filter((d: ApprovalDoc) => !isMyReject(d));
      }
      return rawDocs;
    }

    return rawDocs;
  }, [byBox, box, todoFilter, draftFilter, doneFilter, formFilter, rejectFilter, me, deptArchiveDocs]);

  // 서식 필터는 완료함·수신함에 — 고를 서식은 지금 보는 함에 문서가 있는 것만
  const hasFormFilter = box === '완료' || box === '수신';
  const formFilterDocs = hasFormFilter ? byBox[box] ?? [] : [];
  const boxFormCounts = useMemo(() => formCounts(formFilterDocs), [formFilterDocs]);

  // 검색 — 규칙은 domain/approvalDoc/search(PC 와 공용). 검색어가 있을 때만 결과 목록을 보인다.
  const searchResults = useMemo(
    () => searchApprovalDocs(searchQuery, searchBoxFilter, byBox, deptArchiveDocs),
    [searchQuery, searchBoxFilter, byBox, deptArchiveDocs],
  );

  const isSearching = searchQuery.trim().length > 0;

  const canBatchApprove = !isSearching && box === '대기' && todoFilter === 'pending' && docs.length > 0;
  // 승인되어 목록에서 빠진 문서는 선택에서도 뺀다
  const batchIds = selectedIds.filter((id) => docs.some((d) => d.id === id));
  const allSelected = docs.length > 0 && batchIds.length === docs.length;
  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const runBatchApprove = async () => {
    if (batchIds.length === 0) return;
    try {
      await batchDecide.mutateAsync({ docIds: batchIds, userId: me, comment: batchComment.trim() || '일괄 승인 처리되었습니다.' });
      setShowBatchConfirm(false);
      setBatchComment('');
      exitSelectMode();
    } catch (e) {
      window.alert(`일괄 승인 중 오류가 발생했습니다: ${e instanceof Error ? e.message : e}`);
    }
  };

  return (
    <div className="flex h-full flex-col" style={{ background: '#f0f4f8' }}>
      <header className="m-header flex shrink-0 items-center gap-2 px-2 py-3 text-white">
        <button onClick={back} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[1.125rem] hover:bg-white/10">←</button>
        <span className="flex items-center gap-1.5 text-[0.9375rem] font-bold"><ClipboardCheck size={17} /> 전자결재</span>
        <div className="ml-auto flex items-center gap-1">
          <MobileNotificationBell />
          <button onClick={openSettings} title="결재함 설정" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-white/10">
            <Settings size={18} strokeWidth={2} />
          </button>
        </div>
      </header>

      {/* ── 검색 바 ── */}
      <div className="shrink-0 border-b border-[#e2e8f0] bg-white px-3 py-2">
        <div className="relative flex items-center">
          <Search size={14} className="absolute left-3 text-ink3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="결재 문서명, 문서번호, 기안자 검색…"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-1.5 pl-8.5 pr-8 text-[0.75rem] text-ink placeholder:text-ink3 outline-none focus:border-[#3b82f6] focus:bg-white transition-all shadow-2xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchBoxFilter('all');
              }}
              className="absolute right-2.5 p-1 text-ink3 hover:text-ink"
              title="검색어 지우기"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* 검색어가 있을 때 문서함 필터 칩 */}
        {isSearching && (
          <div className="flex items-center gap-1 overflow-x-auto pt-2 pb-0.5 no-scrollbar">
            <span className="text-[0.625rem] font-bold text-ink3 shrink-0 mr-1">문서함:</span>
            {APPROVAL_SEARCH_SCOPES.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setSearchBoxFilter(chip.key)}
                className={`rounded-full px-2.5 py-0.5 text-[0.625rem] font-bold shrink-0 transition-all ${
                  searchBoxFilter === chip.key
                    ? 'bg-[#3b82f6] text-white shadow-2xs'
                    : 'bg-slate-100 text-ink3 hover:bg-slate-200'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 결재함 탭 (검색 모드가 아닐 때만 노출) */}
      {!isSearching && (
        <>
          <div 
            className="flex shrink-0 border-b border-[#e2e8f0] bg-white overflow-x-auto whitespace-nowrap scrollbar-none flex-row flex-nowrap"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
        {activeBoxes.map((b) => {
          const active = b.key === box;
          const rawCnt = counts[b.key as ApprovalBox] ?? 0;
          const cnt =
            b.key === '대기'
              ? activePendingCount
              : b.key === '반려'
              ? unreadRejectedCount
              : b.key === '상신'
              ? rejectedDraftCount
              : rawCnt;

          // 스마트 뱃지 색상 정책 (웹과 완벽 통일)
          const badgeBg =
            b.key === '대기'
              ? activePendingCount > 0
                ? '#ef4444' // 내 차례 결재가 있으면 빨간색 경고
                : '#94a3b8' // 내 차례가 아니면 일반 회색
              : b.key === '상신'
              ? '#ef4444' // 반려된 상신 문서 경고 레드
              : b.key === '반려'
              ? '#f43f5e' // 미열람 반려 문서 로즈 레드
              : b.key === '후열'
              ? unconfirmedPostReadCount > 0
                ? '#f59e0b' // 미확인 후열 문서 주황 앰버
                : '#94a3b8'
              : '#94a3b8';

          const shouldPulse =
            (b.key === '대기' && activePendingCount > 0) ||
            (b.key === '상신' && rejectedDraftCount > 0) ||
            (b.key === '반려' && unreadRejectedCount > 0) ||
            (b.key === '후열' && unconfirmedPostReadCount > 0);

          return (
            <button
              key={b.key}
              onClick={() => {
                setBox(b.key);
                exitSelectMode();
                setTodoFilter('pending');
                setDraftFilter('all');
                setDoneFilter('all');
                setFormFilter(null);
                setRejectFilter('all');
              }}
              className={`relative flex-1 shrink-0 px-4 py-2.5 text-[0.78125rem] font-bold transition-colors ${active ? 'text-ink' : 'text-ink3'}`}
            >
              <span className="inline-flex items-center gap-1">
                {b.label}
                {b.key !== '반려' && unreadState.unreadCount(b.key as ApprovalBox) > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-red-500" title={`안읽음 ${unreadState.unreadCount(b.key as ApprovalBox)}건`} />
                )}
                {cnt > 0 && (
                  <span
                    className={`grid h-[0.9375rem] min-w-[0.9375rem] place-items-center rounded-full px-1 text-[0.59375rem] font-extrabold text-white ${
                      shouldPulse ? 'animate-pulse' : ''
                    }`}
                    style={{ background: badgeBg }}
                  >
                    {cnt}
                  </span>
                )}
              </span>
              {active && <span className="absolute inset-x-3 bottom-0 h-[0.15625rem] rounded-full" style={{ background: '#3b82f6' }} />}
            </button>
          );
        })}
      </div>

      {box === '대기' && (
        <div className="flex shrink-0 border-b border-black/5 bg-white p-2.5 gap-2 select-none">
          {(['all', 'pending', 'progress', 'done'] as const).map((f) => {
            const label = f === 'pending' ? '대기중' : f === 'progress' ? '진행중' : f === 'done' ? '완료' : '전체';
            const active = todoFilter === f;
            return (
              <button
                key={f}
                onClick={() => {
                  setTodoFilter(f);
                  exitSelectMode();
                }}
                className={`flex-1 min-w-0 whitespace-nowrap rounded-xl py-2 text-[0.75rem] font-bold transition-all flex items-center justify-center gap-1 ${
                  active ? 'bg-[#3b82f6] text-white shadow-sm shadow-[#3b82f6]/20' : 'bg-black/5 text-ink3 hover:bg-black/10'
                }`}
              >
                <span>{label}</span>
                {f === 'pending' && activePendingCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[0.59375rem] font-extrabold ${
                      active ? 'bg-white text-red-600' : 'bg-red-500 text-white'
                    }`}
                  >
                    {activePendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {box === '상신' && (
        <div className="flex shrink-0 border-b border-black/5 bg-white p-2.5 gap-2 select-none">
          {(['all', 'progress', 'rejected', 'completed'] as const).map((f) => {
            const label = f === 'all' ? '전체' : f === 'progress' ? '진행중' : f === 'rejected' ? '반려' : '완료';
            const active = draftFilter === f;
            return (
              <button
                key={f}
                onClick={() => setDraftFilter(f)}
                className={`flex-1 min-w-0 whitespace-nowrap rounded-xl py-2 text-[0.75rem] font-bold transition-all flex items-center justify-center gap-1 ${
                  active ? 'bg-[#2563eb] text-white shadow-sm shadow-[#2563eb]/20' : 'bg-black/5 text-ink3 hover:bg-black/10'
                }`}
              >
                <span>{label}</span>
                {f === 'rejected' && rejectedDraftCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[0.59375rem] font-extrabold ${
                      active ? 'bg-white text-red-600' : 'bg-red-500 text-white'
                    }`}
                  >
                    {rejectedDraftCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {box === '완료' && (
        <div className="flex shrink-0 border-b border-black/5 bg-white p-2.5 gap-2 select-none">
          {(['all', 'draft', 'approved'] as const).map((f) => {
            const label = f === 'all' ? '전체' : f === 'draft' ? '기안한 문서' : '결재한 문서';
            const active = doneFilter === f;
            return (
              <button
                key={f}
                onClick={() => setDoneFilter(f)}
                className={`flex-1 rounded-xl py-2 text-[0.75rem] font-bold transition-all ${
                  active ? 'bg-[#3b82f6] text-white shadow-sm shadow-[#3b82f6]/20' : 'bg-black/5 text-ink3 hover:bg-black/10'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      {hasFormFilter && (
        <div className={`shrink-0 border-b border-black/5 bg-white px-2.5 pb-2.5 select-none ${box === '수신' ? 'pt-2.5' : ''}`}>
          <button
            type="button"
            onClick={() => setIsFormSheetOpen(true)}
            className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-[0.75rem] font-bold transition-all ${
              formFilter ? 'border-[#3b82f6] bg-[#3b82f6]/10 text-[#2563eb]' : 'border-black/10 bg-white text-ink2'
            }`}
          >
            <span className="truncate">서식: {formFilter ? formNameOf(formFilter) : '전체'}</span>
            <ChevronDown size={15} className="shrink-0" />
          </button>
        </div>
      )}

      {box === '반려' && (
        <div className="flex shrink-0 border-b border-black/5 bg-white p-2.5 gap-2 select-none">
          {(['all', 'rejected', 'chain'] as const).map((f) => {
            const label = f === 'all' ? '전체' : f === 'rejected' ? '내가 직접 반려' : '결재참여 반려';
            const active = rejectFilter === f;
            return (
              <button
                key={f}
                onClick={() => setRejectFilter(f)}
                className={`flex-1 rounded-xl py-2 text-[0.75rem] font-bold transition-all ${
                  active ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/20' : 'bg-black/5 text-ink3 hover:bg-black/10'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      </>
      )}

      {/* ── 본문 목록 영역 ── */}
      <div className="min-h-0 flex-1 overflow-y-auto" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {isSearching ? (
          /* 검색 결과 목록 */
          <div>
            <div className="flex items-center justify-between bg-slate-100/90 px-4 py-2 text-[0.6875rem] font-bold text-ink2 border-b border-slate-200">
              <span>
                {searchBoxFilter !== 'all' ? `[${APPROVAL_SEARCH_SCOPES.find((t) => t.key === searchBoxFilter)?.label}] ` : ''}
                검색 결과 ({searchResults.length}건)
              </span>
              <span className="text-[0.625rem] text-ink3">문서를 탭하여 상세 조회</span>
            </div>

            {searchResults.length === 0 ? (
              <div className="py-20 text-center text-[0.75rem] text-ink3">
                검색 조건과 일치하는 결재 문서가 없습니다.
              </div>
            ) : (
              searchResults.map((d) => (
                <ApprovalRow
                  key={d.id}
                  doc={d}
                  isUnread={unreadState.isUnreadAnywhere(d.id)}
                  onOpen={() => {
                    unreadState.markRead(d.id);
                    nav(`/m/approval/${d.id}`);
                  }}
                />
              ))
            )}
          </div>
        ) : (
          /* 기존 결재함 문서 목록 */
          <>
            {isLoading ? (
              <div className="py-16 text-center text-[0.75rem] text-ink3">불러오는 중…</div>
            ) : docs.length === 0 ? (
              <div className="py-16 text-center text-[0.75rem] text-ink3">
                {box === '대기' ? '결재할 문서가 없습니다.' : '문서가 없습니다.'}
              </div>
            ) : (
              <>
                {canBatchApprove && (
                  <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[0.75rem]">
                    {selectMode ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedIds(allSelected ? [] : docs.map((d) => d.id))}
                          className="font-bold text-[#2563eb]"
                        >
                          {allSelected ? '전체 해제' : '전체 선택'}
                        </button>
                        <span className="text-ink3">{batchIds.length}건 선택</span>
                        <button type="button" onClick={exitSelectMode} className="ml-auto font-bold text-ink3">
                          취소
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-ink3">여러 건을 한 번에 승인할 수 있습니다.</span>
                        <button type="button" onClick={() => setSelectMode(true)} className="ml-auto font-bold text-[#2563eb]">
                          선택
                        </button>
                      </>
                    )}
                  </div>
                )}
                {docs.map((d) => (
                  <ApprovalRow
                    key={d.id}
                    doc={d}
                    isUnread={unreadState.isUnreadInBox(box, d.id)}
                    checked={selectMode && canBatchApprove ? batchIds.includes(d.id) : undefined}
                    onOpen={() => {
                      if (selectMode && canBatchApprove) {
                        toggleSelect(d.id);
                        return;
                      }
                      unreadState.markRead(d.id);
                      nav(`/m/approval/${d.id}`);
                    }}
                  />
                ))}
              </>
            )}
          </>
        )}
      </div>

      {/* 반려함 안내 문구 */}
      {(box === '반려' || (box === '상신' && draftFilter === 'rejected')) && (
        <div className="shrink-0 border-t border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-center shadow-xs" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
          <p className="text-[0.75rem] text-slate-600 flex items-center justify-center gap-1.5 font-medium">
            <Info size={15} className="text-blue-500 shrink-0" strokeWidth={2.2} />
            <span>반려 문서의 <strong className="text-slate-800 font-bold">편집 및 재상신</strong>은 <strong className="text-blue-600 font-bold">PC 웹</strong>에서 진행해 주시기 바랍니다.</span>
          </p>
        </div>
      )}

      {selectMode && canBatchApprove && (
        <div className="shrink-0 border-t border-black/10 bg-white p-3 shadow-lg" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
          <button
            type="button"
            onClick={() => setShowBatchConfirm(true)}
            disabled={batchIds.length === 0 || batchDecide.isPending}
            className="w-full rounded-xl py-3 text-[0.9375rem] font-bold text-white active:scale-[0.98] transition-all disabled:opacity-40 shadow-sm"
            style={{ background: '#16a34a' }}
          >
            {batchIds.length > 0 ? `${batchIds.length}건 일괄 승인` : '승인할 문서를 선택하세요'}
          </button>
        </div>
      )}

      {showBatchConfirm && createPortal(
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-black/60 p-4" onClick={() => !batchDecide.isPending && setShowBatchConfirm(false)}>
          <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="border-b border-slate-100 px-5 py-3.5 text-[0.9375rem] font-bold text-ink">일괄 승인</div>
            <div className="space-y-3 px-5 py-4">
              <p className="text-[0.8125rem] font-semibold text-ink">
                선택한 <span className="text-[#16a34a]">{batchIds.length}건</span>을 모두 승인합니다.
              </p>
              <p className="text-[0.71875rem] text-amber-700">승인 후에는 취소하거나 되돌릴 수 없습니다.</p>
              <textarea
                value={batchComment}
                onChange={(e) => setBatchComment(e.target.value)}
                placeholder="의견 (선택 · 비우면 '일괄 승인 처리되었습니다.')"
                rows={3}
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[0.8125rem] text-ink outline-none focus:border-[#16a34a] focus:bg-white"
              />
            </div>
            <div className="flex gap-2.5 border-t border-slate-100 p-3">
              <button
                type="button"
                onClick={() => setShowBatchConfirm(false)}
                disabled={batchDecide.isPending}
                className="flex-1 rounded-xl border border-black/10 py-2.5 text-[0.875rem] font-bold text-ink2 disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={runBatchApprove}
                disabled={batchDecide.isPending || batchIds.length === 0}
                className="flex-1 rounded-xl py-2.5 text-[0.875rem] font-bold text-white disabled:opacity-50"
                style={{ background: '#16a34a' }}
              >
                {batchDecide.isPending ? '승인 중…' : '승인'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {isFormSheetOpen && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50" onClick={() => setIsFormSheetOpen(false)}>
          <div
            className="flex max-h-[70vh] w-full max-w-md flex-col rounded-t-2xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-black/5 px-5 py-3.5">
              <span className="text-[0.9375rem] font-bold text-ink">서식 선택</span>
              <button onClick={() => setIsFormSheetOpen(false)} className="p-1 text-ink3">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-2 py-2">
              {[{ code: null as string | null, count: formFilterDocs.length }, ...boxFormCounts].map((f) => {
                const active = formFilter === f.code;
                return (
                  <button
                    key={f.code ?? '__all'}
                    type="button"
                    onClick={() => {
                      setFormFilter(f.code);
                      setIsFormSheetOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-3 text-left text-[0.84375rem] ${active ? 'bg-[#3b82f6]/10 font-bold text-[#2563eb]' : 'text-ink active:bg-black/5'}`}
                  >
                    <span className="grid w-4 shrink-0 place-items-center">{active && <Check size={15} strokeWidth={3} />}</span>
                    <span className="min-w-0 flex-1 truncate">{f.code ? formNameOf(f.code) : '전체 서식'}</span>
                    <span className="shrink-0 text-[0.75rem] text-ink3">{f.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {isSettingsOpen && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-4" onClick={() => setIsSettingsOpen(false)}>
          <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
            <div className="flex items-center justify-between pb-3 border-b border-black/5">
              <span className="text-[0.9375rem] font-bold text-ink">결재함 설정</span>
              <button onClick={() => setIsSettingsOpen(false)} className="text-ink3 p-1">
                <X size={16} />
              </button>
            </div>
            
            <div className="py-4 space-y-3.5">
              <div className="text-[0.71875rem] text-ink3 font-medium">기본 노출 (고정)</div>
              <div className="grid grid-cols-2 gap-2">
                {FIXED_BOXES.map((b) => (
                  <div key={b.key} className="flex items-center gap-2 rounded-lg bg-black/[0.02] p-3 border border-black/5 opacity-60">
                    <input type="checkbox" checked disabled className="h-4 w-4 rounded accent-[#e6960c]" />
                    <span className="text-[0.78125rem] font-semibold text-ink3">{b.label}</span>
                  </div>
                ))}
              </div>

              <div className="h-px bg-black/5 my-2" />

              <div className="text-[0.71875rem] text-ink3 font-medium">추가 노출 선택</div>
              <div className="grid grid-cols-2 gap-2">
                {EXTRA_BOX_OPTIONS.map((b) => {
                  const active = tempExtraTabs.includes(b.key);
                  return (
                    <button
                      key={b.key}
                      onClick={() => handleToggleExtraTab(b.key)}
                      className={`flex items-center gap-2 rounded-lg border p-3 text-left transition-all ${active ? 'border-[#e6960c] bg-amber-50/10' : 'border-black/5 bg-white'}`}
                      style={active ? { background: '#e6960c15' } : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        readOnly
                        className="h-4 w-4 rounded accent-[#e6960c]"
                      />
                      <span className={`text-[0.78125rem] font-bold ${active ? 'text-[#e6960c]' : 'text-ink2'}`}>{b.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-2.5 mt-2">
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="flex-1 rounded-lg border py-2.5 text-[0.84375rem] font-bold text-ink2 border-black/10 bg-white active:bg-black/5"
              >
                취소
              </button>
              <button
                onClick={saveSettings}
                className="flex-1 rounded-lg py-2.5 text-[0.84375rem] font-bold text-white active:opacity-90"
                style={{ background: '#e6960c' }}
              >
                저장
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

/** checked 를 주면(선택 모드) 왼쪽에 체크 표시가 붙는다. */
function ApprovalRow({ doc, onOpen, isUnread, checked }: { doc: ApprovalDoc; onOpen: () => void; isUnread?: boolean; checked?: boolean }) {
  const drafter = doc.drafterName || doc.drafterId;
  
  let statusText: string = doc.status === '시행대기' ? '완료' : doc.status === '시행반송' ? '반려' : doc.status;
  let sColor = statusColor(statusText);

  return (
    <button
      onClick={onOpen}
      className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left active:bg-slate-50 transition-colors ${checked ? 'bg-emerald-50/60' : 'bg-white'}`}
    >
      {checked !== undefined && (
        <span
          className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 ${checked ? 'border-[#16a34a] bg-[#16a34a] text-white' : 'border-slate-300 bg-white'}`}
        >
          {checked && <Check size={13} strokeWidth={3} />}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[0.625rem] font-bold" style={{ background: '#dbeafe', color: '#1e40af' }}>
          {doc.docType}
        </span>
        <span
          className="shrink-0 rounded-md px-1.5 py-0.5 text-[0.625rem] font-bold"
          style={{ background: `${sColor}1f`, color: sColor }}
        >
          {statusText}
        </span>
        {isUnread && (
          <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[0.625rem] font-bold bg-rose-50 text-rose-600 border border-rose-200 animate-pulse">
            안읽음
          </span>
        )}
        <span className="ml-auto shrink-0 text-[0.625rem] tabular-nums text-ink3">{docNoOf(doc)}</span>
      </div>
      <div className="truncate text-[0.875rem] font-bold text-ink">{doc.title}</div>
      <div className="flex items-center gap-2 text-[0.6875rem] text-ink3">
        <span className="truncate">
          {drafter}
          {doc.drafterDept ? ` · ${doc.drafterDept}` : ''}
        </span>
        <span className="ml-auto shrink-0 tabular-nums">{fmtDocDate(doc.submittedAt ?? doc.createdAt)}</span>
      </div>
      </div>
    </button>
  );
}
