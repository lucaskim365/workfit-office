import { useAuthz } from '@/features/authz/useAuthz';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { drafterTitleOf, stepTitleOf } from '@/domain/approvalDoc/stampTitle';
import { inCompanyView, isLumefabDoc, parseCompanyView, type CompanyView } from '@/domain/approvalDoc/company';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { useApplyDeepLinkOnce } from '@/shared/lib/deepLink';
import { useAuth } from '@/app/auth/AuthProvider';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useDeptArchiveDocs } from '@/features/gw/useDeptArchiveDocs';
import { X, Send, Folder, User as UserIcon, MessageSquare, Printer, Check, Eye, Share2, RotateCcw, Search, Settings, FileSpreadsheet } from 'lucide-react';
import { useApprovalUnread } from '@/features/gw/useApprovalUnread';
import { correctSelection, resolveSelectedDoc } from './selection';
import { arrangeList, docPosition, type ListOrder } from './listView';
import { pageOfIndex, pageSlice } from '@/shared/lib/paging';
import { Pager } from '@/shared/ui/Pager';
import { UNREAD_TRACKED_BOXES } from '@/domain/approvalDoc/unread';
import {
  useApprovalBoxes,
  useDecideStep,
  useRecallApproval,
  useSubmitApproval,
  useDeleteToTrash,
  useRestoreFromTrash,
  usePermanentlyDelete,
  useConfirmPostRead,
  useBatchDecideStep,
  useBatchRestoreFromTrash,
  useBatchPermanentlyDelete,
  useAllApprovals,
} from '@/features/gw/useApprovals';
import {
  useReceivedPostReads,
  useDocPostReads,
  useSharePostRead,
  useAutoMarkPostRead,
  useLegacyPostReadImport,
} from '@/features/gw/usePostReadShares';
import { postReadDocIdsFor, unreadPostReadDocIdsFor } from '@/domain/approvalPostRead/engine';
import {
  activeSteps,
  currentApproverIds,
  matchesBox,
  isMyApprovedDone,
  byRecent,
  getEffectiveRecipients,
} from '@/domain/approvalDoc/engine';
import { type ApprovalBox, type ApprovalDoc } from '@/domain/approvalDoc/schema';
import {
  APPROVAL_SEARCH_SCOPES,
  resolveDocBox,
  searchApprovalDocs,
  type ApprovalSearchScope,
  type DocBoxTarget,
} from '@/domain/approvalDoc/search';
import type { User } from '@/domain/user/schema';
import { fmtDateTime, KIND_TONE, won } from './utils/approvalUtils';
import { DocStatusBadge, STATUS_STRIPES, docStatusStripe } from './components/ApprovalBadges';
import { DocTypeIcon } from './components/DocTypeIcon';
import { useUsers } from '@/features/user/useUsers';

import { ApprovalOpinionModal } from './components/ApprovalOpinionModal';
import { RecallConfirmModal } from './components/RecallConfirmModal';
import { ApprovalDocumentView } from '@/modules/gw/approval/ApprovalDocumentView';
import { DraftFormSelectModal } from './components/DraftFormSelectModal';
import { CompletedFormsSettingsModal } from './components/CompletedFormsSettingsModal';
import { formCounts, loadPinnedForms, pinnedForms, savePinnedForms } from './completedForms';
import { useApprovalForms } from '@/features/gw/useApprovalForms';
import { draftCatalogForms } from '@/domain/approvalForm/schema';
import { absenceRepo } from '@/data/absence/absence.repo';
import { approvalProcessRepo } from '@/data/approvalProcess/approvalProcess.repo';
import { docNoOf } from '@/domain/approvalDoc/docNo';
import { canSeeCcBox, isTeamLeadFinalDoc } from '@/domain/approvalDoc/teamLeadFinal';


/**
 * 전자결재 결재함(§7.2) — 좌 함 탭(대기·상신·완료·참조·임시) + 중 목록 + 우 상세.
 * 상세는 결재선 진행 타임라인 + 내 차례면 승인/반려/보류 액션, 기안자면 회수/재상신/편집.
 * 모든 전이는 features 훅(엔진 위임) → 성공 시 캐시 무효화로 함·배지 자동 갱신.
 */
/** 검색 드롭다운에 한 번에 그리는 최대 건수 — 넘치면 건수만 알리고 검색어를 더 좁히게 한다 */
/** 왼쪽 함 개수 — 급하지 않은 것은 동그라미 없이 파란 글자만(급한 것은 빨간 동그라미) */
const PLAIN_COUNT = 'text-teal';

/** 문서를 연 동안 쓰는 함 고르기 상자 — 왼쪽 함 목록과 같은 순서·이름 */
const BOX_PICKER_GROUPS: { title: string; boxes: { key: Exclude<ScreenBox, '수신참조'>; label: string }[] }[] = [
  { title: '임시', boxes: [{ key: '임시', label: '임시 저장함' }] },
  { title: '개인 문서함', boxes: [{ key: '상신', label: '상신함' }, { key: '참조', label: '참조함' }] },
  { title: '결재함', boxes: [{ key: '대기', label: '받은 결재함' }, { key: '반려', label: '반려함' }, { key: '후열', label: '후열함' }] },
  { title: '공유 문서함', boxes: [{ key: '수신', label: '수신함' }, { key: '문서함', label: '부서 문서함' }] },
  { title: '관리', boxes: [{ key: '완료', label: '완료함' }, { key: '삭제', label: '휴지통' }] },
];

/** 화면의 함 — 저장된 결재함 + 부서 문서함 */
type ScreenBox = ApprovalBox | '문서함' | '수신참조';
/** 결재함 회사 보기 — 들어올 때마다 '전체'(고른 보기는 그 화면에 있는 동안만) */
const COMPANY_VIEW_OPTIONS: { key: CompanyView; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'workfit', label: '워크핏' },
  { key: 'lumefab', label: '루미팹' },
];
const COMPANY_VIEW_TITLE: Record<CompanyView, string> = { all: '', workfit: '[워크핏] ', lumefab: '[루미팹] ' };

const BOX_LABEL: Record<ApprovalBox, string> = {
  대기: '받은 결재함',
  상신: '상신함',
  반려: '반려함',
  임시: '임시 저장함',
  수신: '수신함',
  참조: '참조함',
  후열: '후열함',
  완료: '기결재 완료함',
  삭제: '휴지통',
};



export default function ApprovalScreen() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const me = user?.id ?? '';
  const [showFormSelectModal, setShowFormSelectModal] = useState(false);
  const org = useOrgTree();
  const userObj = org.userById(me);
  const { data: users = [] } = useUsers();

  const { byBox, isLoading } = useApprovalBoxes(me);
  // 안읽음(대기·참조·수신·반려·후열) — 읽음 기록은 DB, 규칙은 domain/approvalDoc/unread
  const unreadState = useApprovalUnread(me, byBox, isLoading);
  const { data: allDocs = [] } = useAllApprovals();
  const [params] = useSearchParams();
  const location = useLocation();
  const boxParam = params.get('box') as ScreenBox | null;

  const [box, setBox] = useState<ScreenBox>(() => boxParam || '대기');

  // 후열(공람) 전달 — 본인 앞 전달을 읽는다.
  const { can: canAuthz } = useAuthz();
  useLegacyPostReadImport(me, canAuthz('approval.postread.forward'));
  const { data: recvPostReads = [] } = useReceivedPostReads([me]);
  const postReadIdsOf = (uid: string) => postReadDocIdsFor(recvPostReads, uid);
  const myUnreadPostReadIds = useMemo(() => unreadPostReadDocIdsFor(recvPostReads, me), [recvPostReads, me]);

  const activePendingCount = useMemo(() => {
    const list = byBox['대기'] ?? [];
    return list.filter((d) => {
      const approvers = currentApproverIds(d);
      return approvers.includes(me);
    }).length;
  }, [byBox, me]);

  const [selId, setSelId] = useState<string | null>(() => params.get('doc'));
  const [doneFilter, setDoneFilter] = useState<'all' | 'draft' | 'approved'>('all');
  const [todoFilter, setTodoFilter] = useState<'pending' | 'progress' | 'done' | 'all'>('pending');
  const [rejectFilter, setRejectFilter] = useState<'all' | 'rejected' | 'chain'>('all');
  const [draftFilter, setDraftFilter] = useState<'all' | 'progress' | 'rejected' | 'completed'>('all');

  // 서식 필터(완료함·수신함) — 고른 서식(null = 그 함 전체). 함을 옮기면 비운다. 완료함은 사이드바 바로가기와 같은 값
  const [formFilter, setFormFilter] = useState<string | null>(null);
  const [savedPinned, setSavedPinned] = useState<string[] | null>(() => loadPinnedForms(me));
  const [showCompletedFormsSettings, setShowCompletedFormsSettings] = useState(false);
  const { data: approvalForms = [] } = useApprovalForms();

  // 회사 보기 — 전체(합쳐서)·워크핏만·루미팹만. 모든 함에 똑같이 적용.
  // 기본은 늘 '전체' — 마지막 보기를 기억하면 '루미팹'으로 둔 채 다시 들어와 워크핏 결재 문서를 못 보는 일이 생긴다.
  // (주소에 ?company= 가 있으면 그것 — 새로고침·뒤로가기 때 고른 보기 유지)
  const [companyView, setCompanyViewState] = useState<CompanyView>(() => parseCompanyView(params.get('company')) ?? 'all');
  const setCompanyView = (v: CompanyView) => {
    setCompanyViewState(v);
    const nextUrl = new URL(window.location.href);
    if (v === 'all') nextUrl.searchParams.delete('company');
    else nextUrl.searchParams.set('company', v);
    window.history.replaceState(null, '', nextUrl.toString());
  };
  const inView = (d: ApprovalDoc) => inCompanyView(d, companyView);
  /** 검색·알림으로 연 문서가 지금 보기에서 걸러지면 '전체'로 넓힌다 */
  const widenViewFor = (d: ApprovalDoc) => {
    if (!inCompanyView(d, companyView)) setCompanyView('all');
  };

  const handleSelectBox = (newBox: ScreenBox, formCode: string | null = null) => {
    setSearchQuery('');
    setSearchBoxFilter('all');
    setBox(newBox);
    setFormFilter(formCode);
    setSelId(null);
    if (newBox === '대기') setTodoFilter('pending');
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('box', newBox);
    nextUrl.searchParams.delete('doc');
    window.history.replaceState(null, '', nextUrl.toString());
  };

  const handleSelectDoc = (d: ApprovalDoc) => {
    setSelId(d.id);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('box', box);
    nextUrl.searchParams.set('doc', d.docNo || d.id);
    window.history.replaceState(null, '', nextUrl.toString());
  };

  const handleSelectDocById = (targetDocId: string) => {
    setSelId(targetDocId);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('doc', targetDocId);
    window.history.replaceState(null, '', nextUrl.toString());
  };

  // 부서 문서함 — 같은 부서의 결재 완료·공개 문서(목록과 검색이 같이 쓴다)
  const deptArchiveDocs = useDeptArchiveDocs(me);
  // 수신참조함(완료함 아래) — 정해진 사람(손승원 상무이사)만, 결재 완료·팀장 전결 문서 전부(결재선과 상관없이)
  const ccBoxVisible = canSeeCcBox(me);
  const ccBoxDocs = useMemo(
    () => (ccBoxVisible ? allDocs.filter((d) => isTeamLeadFinalDoc(d, (uid) => org.userById(uid)?.jobTitle)).sort(byRecent) : []),
    [ccBoxVisible, allDocs, org],
  );

  /** isReceivedBoxMatch 용 내 부서 표기('부서명||부서id') */
  const myDeptKey = useMemo(() => {
    const deptId = org.depts.find((d) => d.name === userObj?.dept)?.id;
    return userObj ? (deptId ? `${userObj.dept}||${deptId}` : userObj.dept) : undefined;
  }, [org, userObj]);

  /** 문서가 보이는 결재함으로 옮기고 그 함의 상태 필터도 맞춘다(딥링크·검색 공용) */
  const applyBoxTarget = (t: DocBoxTarget | { box: ScreenBox }) => {
    if ('doneFilter' in t) setDoneFilter(t.doneFilter);
    if ('draftFilter' in t) setDraftFilter(t.draftFilter);
    if ('rejectFilter' in t) setRejectFilter(t.rejectFilter);
    if ('todoFilter' in t) setTodoFilter(t.todoFilter);
    setFormFilter(null);
    setBox(t.box);
  };

  // ── 상단 문서 검색 — 규칙은 domain/approvalDoc/search(PWA 와 공용) ──
  // 검색어가 있으면 가운데 목록이 곧 검색 결과다(드롭다운 없음). 지우거나 왼쪽 함을 누르면 원래 함 목록으로 돌아간다.
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBoxFilter, setSearchBoxFilter] = useState<ApprovalSearchScope>('all');
  const searching = searchQuery.trim() !== '';

  const searchResults = useMemo(
    () => (searching ? searchApprovalDocs(searchQuery, searchBoxFilter, byBox, deptArchiveDocs) : []),
    [searching, searchQuery, searchBoxFilter, byBox, deptArchiveDocs],
  );

  const closeSearch = () => {
    setSearchQuery('');
    setSearchBoxFilter('all');
  };

  // 문서를 열면(선택해 상세가 보이면) 읽음으로 기록 — 한 번 읽으면 끝
  const { markRead, markRejectionRead } = unreadState;
  useEffect(() => {
    if (selId) markRead(selId);
  }, [selId, markRead]);



  // 다중 선택 상태 & 일괄 처리 훅
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBatchApproveConfirm, setShowBatchApproveConfirm] = useState(false);
  // 목록 툴바 — 정렬·안읽음만 보기
  const [listOrder, setListOrder] = useState<ListOrder>('recent');
  const [unreadOnly, setUnreadOnly] = useState(false);
  // 문서를 열었을 때 목록을 접어 상세를 넓게 보기
  const [isListCollapsed, setIsListCollapsed] = useState(false);

  const batchDecide = useBatchDecideStep();
  const batchRestore = useBatchRestoreFromTrash();
  const batchPermanentDelete = useBatchPermanentlyDelete();

  // 본인 결재함 목록
  const list = useMemo(() => {
    if (box === '문서함' || box === '수신참조') return [];

    // 1. 본인의 기본 문서 목록
    const myDeptObj = org.depts.find((d) => d.name === userObj?.dept);
    const myDeptNameOrId = userObj ? (myDeptObj ? `${userObj.dept}||${myDeptObj.id}` : userObj.dept) : '';
    const combined = allDocs.filter((d) => matchesBox(d, me, box as ApprovalBox, myDeptNameOrId, undefined, postReadIdsOf(me)));
    // 받은 결재함은 내가 승인하고 끝난 문서도 함께 둔다('완료' 필터) — 완료함까지 가지 않고 이어 보게
    if (box === '대기') combined.push(...allDocs.filter((d) => isMyApprovedDone(d, me)));

    // 3. ID 기준 중복 제거 및 최신 상신순 재정렬
    const uniqueMap = new Map<string, ApprovalDoc>();
    combined.forEach((d) => uniqueMap.set(d.id, d));
    const docs = Array.from(uniqueMap.values()).sort(byRecent);
    // 회사 보기 — 워크핏만·루미팹만이면 거른다
    return docs.filter((d) => inCompanyView(d, companyView));
  }, [box, allDocs, me, org, userObj, recvPostReads, companyView]);

  // 완료함, 결재함 필터링 적용
  const filteredList = useMemo(() => {
    if (searching) return searchResults.filter((d) => inCompanyView(d, companyView));
    if (box === '문서함') return deptArchiveDocs.filter((d) => inCompanyView(d, companyView));
    if (box === '수신참조') return ccBoxDocs.filter((d) => inCompanyView(d, companyView));

    if (box === '완료') {
      const byForm = formFilter ? list.filter((d: ApprovalDoc) => d.docType === formFilter) : list;
      if (doneFilter === 'draft') {
        return byForm.filter((d: ApprovalDoc) => d.drafterId === me);
      }
      if (doneFilter === 'approved') {
        return byForm.filter((d: ApprovalDoc) => d.steps.some((s) => s.approverId === me && s.decision === '승인'));
      }
      return byForm;
    }
    if (box === '상신') {
      if (draftFilter === 'progress') {
        return list.filter((d: ApprovalDoc) => d.status === '진행중');
      }
      if (draftFilter === 'completed') {
        return list.filter((d: ApprovalDoc) => d.status === '완료' || d.status === '시행대기');
      }
      if (draftFilter === 'rejected') {
        return list.filter((d: ApprovalDoc) => d.status === '반려' || d.status === '긴급 조치 사후 검토 반려' || d.status === '시행반송');
      }
      return list;
    }
    if (box === '반려') {
      const isMyReject = (d: ApprovalDoc) =>
        d.steps.some(
          (s) =>
            (s.approverId === me || s.delegatedFromId === me) &&
            s.decision === '반려'
        );
      if (rejectFilter === 'rejected') {
        return list.filter(isMyReject);
      }
      if (rejectFilter === 'chain') {
        return list.filter((d: ApprovalDoc) => !isMyReject(d));
      }
      return list;
    }
    if (box === '대기') {
      if (todoFilter === 'pending') {
        return list.filter((d: ApprovalDoc) => {
          const approvers = currentApproverIds(d);
          return approvers.includes(me);
        });
      }
      if (todoFilter === 'progress') {
        return list.filter((d: ApprovalDoc) => {
          const approvers = currentApproverIds(d);
          return d.status === '진행중' && !approvers.includes(me);
        });
      }
      if (todoFilter === 'done') {
        return list.filter((d: ApprovalDoc) => isMyApprovedDone(d, me));
      }
      return list;
    }
    if (box === '수신') return formFilter ? list.filter((d: ApprovalDoc) => d.docType === formFilter) : list;
    return list;
  }, [searching, searchResults, box, list, deptArchiveDocs, ccBoxDocs, doneFilter, todoFilter, rejectFilter, me, draftFilter, formFilter, companyView]);

  // 완료함 서식 바로가기 — 서식 이름은 서식 마스터(code)에서, 없으면 docType 그대로
  const completedDocs = useMemo(() => {
    const myDeptObj = org.depts.find((d) => d.name === userObj?.dept);
    const myDeptNameOrId = userObj ? (myDeptObj ? `${userObj.dept}||${myDeptObj.id}` : userObj.dept) : '';
    return allDocs.filter((d) => matchesBox(d, me, '완료', myDeptNameOrId, undefined, postReadIdsOf(me)));
  }, [allDocs, me, org, userObj, recvPostReads]);
  const formNameOf = (code: string) => approvalForms.find((f) => f.code === code)?.name ?? code;
  // 숫자는 회사 보기(전체·워크핏·루미팹)를 따른다 — 바로가기 목록(pinned)은 보기를 바꿔도 그대로 둔다
  const completedFormCounts = useMemo(
    () => formCounts(completedDocs.filter((d) => inCompanyView(d, companyView))),
    [completedDocs, companyView]
  );
  const pinned = useMemo(() => pinnedForms(savedPinned, completedDocs), [savedPinned, completedDocs]);
  // 툴바 서식 필터에 고를 서식 — 지금 보는 함(완료함·수신함)에 문서가 있는 서식만
  const hasFormFilter = box === '완료' || box === '수신';
  const boxFormCounts = useMemo(() => (hasFormFilter ? formCounts(list) : []), [hasFormFilter, list]);
  const completedFormOptions = useMemo(() => {
    const countOf = new Map(completedFormCounts.map((f) => [f.code, f.count]));
    // 내 완료함에 문서가 있는 서식(많은 순) 다음에 아직 문서가 없는 활성 서식
    const codes = [...completedFormCounts.map((f) => f.code), ...draftCatalogForms(approvalForms).map((f) => f.code)];
    return [...new Set(codes)].map((code) => ({
      code,
      name: approvalForms.find((f) => f.code === code)?.name ?? code,
      count: countOf.get(code) ?? 0,
    }));
  }, [completedFormCounts, approvalForms]);

  // 선택된 selId를 기반으로 현재 열람할 문서를 결정 (단일 진실 원천)
  // 선택이 없으면 null — 목록만 보이고, 문서를 눌러야 상세가 열린다(맨 앞 문서 자동 열람 없음)
  const selDoc = useMemo(() => resolveSelectedDoc(selId, filteredList, allDocs), [selId, filteredList, allDocs]);

  // 툴바(검색 줄)는 상단에 고정되고, 목록 상자는 그 아래에서 따로 스크롤된다(상세 본문은 페이지와 함께) — 툴바 높이를 재서 목록 위치·높이를 맞춘다
  const [toolbarEl, setToolbarEl] = useState<HTMLDivElement | null>(null);
  const [toolbarH, setToolbarH] = useState(60);
  /** 목록·상세 칸 — 쪽을 옮기거나 문서를 열 때 그 윗부분이 고정 툴바 바로 아래 보이게 화면을 올린다(목록이 따로 스크롤되지 않으므로) */
  const contentRef = useRef<HTMLDivElement>(null);
  const revealContentTop = useCallback(() => {
    const el = contentRef.current;
    if (!el) return;
    const barBottom = toolbarEl?.getBoundingClientRect().bottom ?? (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
    const gap = el.getBoundingClientRect().top - barBottom - 12;
    if (gap < 0) window.scrollBy({ top: gap });
  }, [toolbarEl]);
  useEffect(() => {
    if (!toolbarEl) return;
    const ro = new ResizeObserver(() => setToolbarH(toolbarEl.offsetHeight));
    ro.observe(toolbarEl);
    return () => ro.disconnect();
  }, [toolbarEl]);

  /** 상세 닫기 → 목록만 보기. 주소의 doc 도 지워 새로고침해도 다시 열리지 않게 한다. */
  const handleCloseDoc = () => {
    setSelId(null);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('doc');
    window.history.replaceState(null, '', nextUrl.toString());
  };

  // 함이나 필터가 바뀌면 다중 선택 초기화
  useEffect(() => {
    setSelectedIds([]);
  }, [box, doneFilter, todoFilter, rejectFilter, draftFilter, formFilter, searching]);

  // 딥링크(?box=BOX&doc=ID) → 결재함 및 문서 동기화.
  // **주소가 바뀔 때 한 번만** 적용한다. 결재 목록(allDocs)은 실시간으로 갱신되므로 그때마다
  // 다시 적용하면, 다른 탭·다른 직원의 결재로 목록이 바뀔 때마다 사용자가 옮겨 간 함·문서를
  // 알림으로 들어온 문서로 되돌려 버린다.
  const deepDocId = params.get('doc');
  const deepBox = params.get('box') as ScreenBox | null;
  // location.key 는 이동할 때마다 새로 생긴다 — 같은 알림을 다시 눌러도 다시 적용되고, 목록 갱신으로는 바뀌지 않는다.
  const deepLinkKey = deepDocId || deepBox ? `${location.key}|${deepBox ?? ''}|${deepDocId ?? ''}` : null;
  const deepTargetDoc = deepDocId ? allDocs.find((d) => d.id === deepDocId || d.docNo === deepDocId) ?? null : null;
  useApplyDeepLinkOnce(deepLinkKey, !deepDocId || deepTargetDoc !== null, () => {
    const urlBox = deepBox;

    setFormFilter(null);
    // 1. URL에 box만 있는 경우
    if (!deepTargetDoc) {
      if (urlBox) setBox(urlBox);
      return;
    }

    const targetDoc = deepTargetDoc;
    widenViewFor(targetDoc);
    setSelId(targetDoc.id);

    // 2. 함이 지정되지 않았으면 문서가 실제로 보이는 함을 자동 판정
    if (urlBox) setBox(urlBox);
    else applyBoxTarget(resolveDocBox(targetDoc, me, myDeptKey));
  });

  // 목록 변화 시 선택 보정 — 선택한 문서가 아예 사라졌을 때만 선택을 비운다(다음 문서를 대신 열지 않음)
  useEffect(() => {
    const corrected = correctSelection(selId, allDocs);
    if (corrected !== selId) setSelId(corrected);

    setSelectedIds((prev) => {
      const next = prev.filter((id) => filteredList.some((d: ApprovalDoc) => d.id === id));
      if (JSON.stringify(prev) === JSON.stringify(next)) return prev; // 참조 비교 우회 방어
      return next;
    });
  }, [filteredList, selId, allDocs]);


  // 지금 보이는 목록 — 툴바의 정렬·안읽음만 보기 반영(안읽음은 추적 결재함에서만)
  // 검색 결과는 여러 함이 섞여 있어 안읽음만 보기·체크(일괄 동작)는 쓰지 않는다
  const isTrackedBox = !searching && (UNREAD_TRACKED_BOXES as readonly string[]).includes(box);
  const isRowUnread = (id: string) => (searching ? unreadState.isUnreadAnywhere(id) : unreadState.isUnreadInBox(box, id));
  const displayedList = arrangeList(filteredList, {
    order: listOrder,
    unreadOnly: unreadOnly && isTrackedBox,
    isUnread: isRowUnread,
  });
  const position = selDoc ? docPosition(displayedList, selDoc.id) : null;

  // 쪽 나누기 — 함·필터·정렬이 바뀌면 1쪽부터
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  useEffect(() => {
    setPage(1);
  }, [box, doneFilter, todoFilter, rejectFilter, draftFilter, formFilter, unreadOnly, listOrder, companyView, searchQuery, searchBoxFilter]);
  const pageList = pageSlice(displayedList, page, pageSize);
  // 문서를 연 채 위 고르기 상자로 함을 바꾸면 — 그 함의 첫 문서를 이어서 연다(빈 함이면 목록 화면)
  const [openFirstDoc, setOpenFirstDoc] = useState(false);
  const firstDoc = displayedList[0];
  // 그리기 전에 연다 — 왼쪽 함 목록이 한 번 깜빡 보였다 사라지지 않게
  useLayoutEffect(() => {
    if (!openFirstDoc) return;
    setOpenFirstDoc(false);
    if (firstDoc) handleSelectDoc(firstDoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFirstDoc, firstDoc]);
  /** 쪽을 옮기면 체크한 문서는 풀린다(전체 선택이 지금 쪽 기준이라) */
  const goPage = (p: number) => {
    setPage(p);
    setSelectedIds([]);
    revealContentTop();
  };
  // 열린 문서(알림으로 연 문서·이전/다음 이동)가 다른 쪽에 있으면 그 쪽을 보여 준다
  const selIndex = selDoc ? displayedList.findIndex((d) => d.id === selDoc.id) : -1;
  useEffect(() => {
    if (selIndex >= 0) setPage(pageOfIndex(selIndex, pageSize));
  }, [selIndex, pageSize]);
  // 문서를 열면(목록에서 누르기·◀ ▶·알림) 상세 첫머리가 보이게
  const selDocId = selDoc?.id;
  useEffect(() => {
    if (selDocId) revealContentTop();
  }, [selDocId, revealContentTop]);
  // 내가 기안한 반려 문서를 열면 상신함 빨간 동그라미에서 뺀다(반려될 때마다 다시 켜진다)
  useEffect(() => {
    if (selDoc) markRejectionRead(selDoc);
  }, [selDoc, markRejectionRead]);

  /** 내가 지금 승인할 수 있는 문서 — 일괄 승인 대상 */
  const isApprovable = (d: ApprovalDoc) => {
    if (box !== '대기' || todoFilter === 'progress') return false;
    const approvers = currentApproverIds(d);
    return approvers.includes(me);
  };
  /** 체크박스 선택 가능 — 일괄 승인·복원 대상이거나, 읽음 처리할 수 있는 문서 */
  const isDocSelectable = (d: ApprovalDoc) => {
    if (searching) return false;
    if (box === '삭제') return true;
    if (box === '대기') return isApprovable(d) || unreadState.isUnreadInBox(box, d.id);
    return isTrackedBox;
  };

  // 다중 선택 처리 헬퍼
  // 전체 선택은 지금 보이는 쪽만
  const selectableList = pageList.filter(isDocSelectable);
  // 선택 중 일괄 승인할 수 있는 것·안읽은 것만 각 동작의 대상이다(승인 못 하는 문서를 승인 요청하지 않게)
  const approvableSelectedIds = selectedIds.filter((id) => {
    const d = filteredList.find((x) => x.id === id);
    return Boolean(d && isApprovable(d));
  });
  const unreadSelectedIds = selectedIds.filter((id) => unreadState.isUnreadInBox(box, id));
  const handleMarkSelectedRead = () => {
    unreadSelectedIds.forEach((id) => unreadState.markRead(id));
    setSelectedIds([]);
  };
  const isAllSelected = selectableList.length > 0 && selectedIds.length === selectableList.length;
  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableList.map((d: ApprovalDoc) => d.id));
    }
  };


  const toggleSelectOne = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // 일괄 승인 실행 — 의견은 모달에서 바로 받는다(상태에 넣었다 읽으면 갱신 전 값이라 늘 기본 문구가 저장됐다)
  const handleBatchApprove = async (comment: string) => {
    if (approvableSelectedIds.length === 0) return;
    try {
      await batchDecide.mutateAsync({
        docIds: approvableSelectedIds,
        userId: me,
        comment: comment.trim() || '일괄 승인 처리되었습니다.',
      });
      setShowBatchApproveConfirm(false);
      setSelectedIds([]);
    } catch (err: any) {
      alert(`일괄 승인 중 오류가 발생했습니다: ${err.message || String(err)}`);
    }
  };

  // 일괄 복원 실행
  const handleBatchRestore = async () => {
    if (selectedIds.length === 0) return;
    if (confirm(`선택한 ${selectedIds.length}건의 문서를 휴지통에서 복원하시겠습니까?`)) {
      try {
        await batchRestore.mutateAsync(selectedIds);
        setSelectedIds([]);
      } catch (err: any) {
        alert(`일괄 복원 중 오류가 발생했습니다: ${err.message || String(err)}`);
      }
    }
  };

  // 일괄 영구 삭제 실행
  const handleBatchPermanentDelete = async () => {
    if (selectedIds.length === 0) return;
    if (confirm(`[경고] 선택한 ${selectedIds.length}건의 문서를 영구 삭제하시겠습니까?\n이 작업은 복구할 수 없습니다.`)) {
      try {
        await batchPermanentDelete.mutateAsync(selectedIds);
        setSelectedIds([]);
      } catch (err: any) {
        alert(`일괄 삭제 중 오류가 발생했습니다: ${err.message || String(err)}`);
      }
    }
  };

  // 정렬 — 고를 문서가 있으면 둘째 줄(전체 선택 줄) 오른쪽, 없으면 그 줄 없이 첫 줄 끝에
  const hasSelectRow = selectableList.length > 0 || selectedIds.length > 0;
  const sortSelect = (
      <select
        value={listOrder}
        onChange={(e) => setListOrder(e.target.value as ListOrder)}
        className="rounded-lg border border-border bg-panel px-2 py-1 text-[0.6875rem] font-bold text-ink2 cursor-pointer outline-none focus:border-teal"
        title="정렬"
      >
        <option value="recent">최신순</option>
        <option value="oldest">오래된순</option>
      </select>
  );

  if (!user) return <div className="p-10 text-center text-[0.8125rem] text-ink3">로그인이 필요합니다.</div>;

  return (
    <div
      className="w-full px-4 pt-2 pb-6 min-w-[57.5rem]"
      style={{ '--appr-bar': `${toolbarH}px` } as CSSProperties}
    >
      {/* 너비 — 1906px 화면에서 문서를 열어도(왼쪽 함 + 목록 + 문서 종이 800) 가로 스크롤이 생기지 않게 여백·칸 폭을 맞췄다 */}
      <div className="flex gap-3 items-start w-full">
        {/* 좌: 함 탭 (사이드바 - 상단 밀착형) — 문서를 열면 접고, 함 바꾸기는 좁은 목록 위 고르기 상자로 */}
        <div className={`${selDoc ? 'hidden' : ''} w-[8.5rem] rounded-xl border border-border bg-panel p-1.5 flex flex-col gap-1.5 self-start shadow-sm shrink-0 sticky top-[calc(var(--shell-top)+0.5rem)] z-10`}>

          <button
            onClick={() => setShowFormSelectModal(true)}
            className="w-full rounded-lg bg-teal py-2 text-[0.78125rem] font-bold text-white hover:opacity-90 transition-all flex items-center justify-center gap-1 shadow-sm mb-0.5 cursor-pointer"
          >
            + 새 상신
          </button>

          {/* 회사 보기 — 모든 함에 적용 */}
          <div className="mb-1 grid grid-cols-3 gap-0.5 rounded-lg bg-panel-alt p-0.5" role="radiogroup" aria-label="회사 보기">
            {COMPANY_VIEW_OPTIONS.map((o) => (
              <button
                key={o.key}
                type="button"
                role="radio"
                aria-checked={companyView === o.key}
                onClick={() => setCompanyView(o.key)}
                className={`rounded-md py-1 text-[0.6875rem] font-bold transition-colors ${
                  companyView === o.key
                    ? o.key === 'lumefab' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-panel text-teal shadow-xs'
                    : 'text-ink3 hover:text-ink'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>

          {/* 임시 저장함 단독 버튼 (새 상신 바로 밑 배치) */}
          <button
            onClick={() => handleSelectBox('임시')}
            className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[0.78125rem] transition-colors mb-1 ${box === '임시' ? 'bg-teal-soft font-bold text-teal' : 'text-ink2 hover:bg-panel-alt'
              }`}
          >
            <span className="flex items-center gap-1.5">
              <span>임시 저장함</span>
            </span>
            {(byBox['임시'] ?? []).filter(inView).length > 0 && (
              <span className={`grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full px-1.5 text-[0.625rem] font-bold ${PLAIN_COUNT}`}>
                {(byBox['임시'] ?? []).filter(inView).length}
              </span>
            )}
          </button>

          {[
            {
              title: '개인 문서함',
              boxes: [
                { key: '상신', label: '상신함' },
                { key: '참조', label: '참조함' },
              ] as const,
            },
            {
              title: '결재함',
              boxes: [
                { key: '대기', label: '받은 결재함' },
                { key: '반려', label: '반려함' },
                { key: '후열', label: '후열함' },
              ] as const,
            },

            {
              title: '공유 문서함',
              boxes: [
                { key: '수신', label: '수신함' },
                { key: '문서함', label: '부서 문서함' },
              ] as const,
            },
            {
              title: '관리',
              boxes: [
                { key: '완료', label: '완료함' },
                { key: '삭제', label: '휴지통' },
              ] as const,
            },
          ].map((g) => (
            <div key={g.title} className="flex flex-col gap-0.5 border-t border-border/70 pt-2">
              {/* 구역 이름 — 연한 글씨로만(띠·바탕 없이) */}
              <div className="px-2 pb-0.5 text-[0.625rem] font-bold tracking-wide text-ink3">
                {g.title}
              </div>
              <div className="space-y-0.5">
                {g.boxes.map((bInfo) => {
                  const b = bInfo.key;
                  const label = bInfo.label;
                  // 회사 보기 — 워크핏만·루미팹만이면 그 회사 문서만 센다
                  const filtered = companyView !== 'all';
                  const inGroup = inView;
                  const pendingCount = filtered
                    ? (byBox['대기'] ?? []).filter((d) => inView(d) && currentApproverIds(d).includes(me)).length
                    : activePendingCount;
                  let newCount = b === '반려' || b === '문서함' ? 0 : unreadState.unreadCount(b as ApprovalBox);

                  const unconfirmedPostReadCount = (byBox['후열'] ?? []).filter(
                    (d) => inGroup(d) && (d.steps.some((s) => s.delegatedFromId === me && !s.postReadAt) || myUnreadPostReadIds.has(d.id))
                  ).length;

                  // 배지 개수 산출
                  let badgeCount = 0;
                  if (b === '문서함') {
                    const myDeptName = userObj?.dept ?? '';
                    const myDeptObj = org.depts.find((d) => d.name === myDeptName);
                    const myDeptId = myDeptObj?.id ?? '';
                    const deptDocsCount = allDocs.filter((d) => {
                      const vis = d.visibility ?? '부서';
                      if (vis === '비공개') return false;

                      const drafterUser = org.userById(d.drafterId);
                      const drafterCurrentDeptName = drafterUser?.dept ?? '';
                      const drafterCurrentDeptObj = org.depts.find((dept) => dept.name === drafterCurrentDeptName);
                      const drafterCurrentDeptId = drafterCurrentDeptObj?.id ?? '';
                      const docDeptId = d.drafterDeptId || drafterCurrentDeptId;

                      if (!inView(d)) return false;
                      return docDeptId === myDeptId || (!docDeptId && d.drafterDept === myDeptName);
                    }).length;
                    badgeCount = deptDocsCount;
                  } else {
                    const myDeptObj = org.depts.find((d) => d.name === userObj?.dept);
                    const myDeptNameOrId = userObj ? (myDeptObj ? `${userObj.dept}||${myDeptObj.id}` : userObj.dept) : '';
                    const combined = allDocs.filter((d) => inGroup(d) && matchesBox(d, me, b as ApprovalBox, myDeptNameOrId, undefined, postReadIdsOf(me)));
                    if (filtered && b !== '반려') newCount = combined.filter((d) => unreadState.isUnreadInBox(b, d.id)).length;


                    const uniqueIds = new Set(combined.map((d) => d.id));
                    if (b === '상신') {
                      // 반려된 내 문서 중 반려 뒤로 아직 열어 보지 않은 것만
                      badgeCount = Array.from(uniqueIds)
                        .map(id => combined.find(d => d.id === id)!)
                        .filter((d) => unreadState.isRejectionUnreadDoc(d))
                        .length;
                    } else if (b === '반려') {
                      badgeCount = Array.from(uniqueIds)
                        .map(id => combined.find(d => d.id === id)!)
                        .filter((d) => unreadState.isUnreadDoc(d))
                        .length;
                    } else if (b === '대기') {
                      badgeCount = pendingCount;
                    } else {
                      badgeCount = uniqueIds.size;
                    }
                  }


                  const hasBadge = badgeCount > 0;

                  const badgeClass = b === '대기'
                    ? (pendingCount > 0
                      ? 'bg-red-500 text-white animate-pulse'
                      : PLAIN_COUNT)
                    : b === '상신'
                      ? (badgeCount > 0
                        ? 'bg-red-500 text-white animate-pulse'
                        : PLAIN_COUNT)
                      : b === '반려'
                        ? (badgeCount > 0
                          ? 'bg-rose-500 text-white animate-pulse'
                          : PLAIN_COUNT)
                        : b === '후열'
                          ? (unconfirmedPostReadCount > 0
                            ? 'bg-amber-500 text-white animate-pulse'
                            : PLAIN_COUNT)
                          : PLAIN_COUNT;

                  const row = (
                    <button
                      key={b}
                      onClick={() => handleSelectBox(b)}
                      className={`flex w-full items-center justify-between gap-1 rounded-lg pl-3 pr-2 py-1.5 text-[0.78125rem] transition-colors ${box === b && !(b === '완료' && formFilter && pinned.includes(formFilter)) ?'bg-teal-soft font-bold text-teal' : 'text-ink2 hover:bg-panel-alt'}`}
                    >

                      {/* 글자가 길어도 줄바꿈하지 않는다 — 넘치면 이름만 말줄임 */}
                      <span className="flex min-w-0 items-center gap-1">
                        <span className="truncate whitespace-nowrap">{label}</span>
                        {newCount > 0 && (
                          <span className="shrink-0 whitespace-nowrap rounded-full bg-red-500/10 px-1 text-[0.5625rem] font-extrabold text-red-600" title="아직 열어보지 않은 문서">
                            새 {newCount}
                          </span>
                        )}
                      </span>
                      {hasBadge && b !== '문서함' && (
                        <span className={`grid h-[1.125rem] min-w-[1.125rem] shrink-0 place-items-center rounded-full px-1.5 text-[0.625rem] font-bold ${badgeClass}`}>
                          {badgeCount}
                        </span>
                      )}
                    </button>
                  );
                  if (b !== '완료') return row;

                  // 완료함 — 오른쪽 톱니바퀴로 아래에 둘 서식을 고르고, 서식별로 바로 본다
                  return (
                    <Fragment key={b}>
                      <div className="flex items-center gap-0.5">
                        <div className="min-w-0 flex-1">{row}</div>
                        <button
                          type="button"
                          onClick={() => setShowCompletedFormsSettings(true)}
                          title="완료함 서식 바로가기 설정"
                          className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-ink3 hover:bg-panel-alt hover:text-teal transition-colors"
                        >
                          <Settings size={13} />
                        </button>
                      </div>
                      {/* 수신참조함 — 정해진 사람에게만, 설정 없이 늘 완료함 바로 아래 */}
                      {ccBoxVisible && (() => {
                        const count = ccBoxDocs.filter(inView).length;
                        return (
                          <button
                            onClick={() => handleSelectBox('수신참조')}
                            className={`flex w-full items-center justify-between gap-1 rounded-lg pl-5 pr-2 py-1 text-[0.75rem] transition-colors ${box === '수신참조' ? 'bg-teal-soft font-bold text-teal' : 'text-ink3 hover:bg-panel-alt hover:text-ink2'}`}
                          >
                            <span className="truncate whitespace-nowrap">수신참조함</span>
                            {count > 0 && <span className="shrink-0 text-[0.625rem] font-bold">{count}</span>}
                          </button>
                        );
                      })()}
                      {pinned.map((code) => {
                        const active = box === '완료' && formFilter === code;
                        const count = completedFormCounts.find((f) => f.code === code)?.count ?? 0;
                        return (
                          <button
                            key={code}
                            onClick={() => handleSelectBox('완료', code)}
                            className={`flex w-full items-center justify-between gap-1 rounded-lg pl-5 pr-2 py-1 text-[0.75rem] transition-colors ${active ? 'bg-teal-soft font-bold text-teal' : 'text-ink3 hover:bg-panel-alt hover:text-ink2'}`}
                          >
                            <span className="truncate whitespace-nowrap">{formNameOf(code)}</span>
                            {count > 0 && <span className="shrink-0 text-[0.625rem] font-bold">{count}</span>}
                          </button>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* 우측 영역: 타이틀 바 + (목록 & 상세) */}
        <div className="flex-1 flex flex-col gap-3">
          {/* 목록 툴바(목록·상세 위 전체 너비) — 스크롤해도 상단에 고정
              첫 줄: 함 이름·개수 | 상태 필터·안읽음만 | 검색,  둘째 줄: 전체 선택·일괄 동작 | 정렬 */}
          {/* 문서를 열면 목록 툴바(함 이름·필터·검색)는 숨기고, 문서 칸 맨 위의 문서 도구 모음이 대신한다 */}
          {!selDoc && (
          <div ref={setToolbarEl} className="sticky top-[var(--shell-top)] z-20 -mt-3 pt-3 bg-bg">
          <div className="rounded-xl border border-border bg-panel shadow-sm text-[0.75rem] font-bold text-ink2">
            <div className="flex items-center gap-3 px-3.5 py-2">
                <span className="shrink-0 text-[0.8125rem] font-extrabold text-ink">
                  {searching ? (<>
                  {companyView !== 'all' && <span className={companyView === 'lumefab' ? 'text-indigo-600' : 'text-teal'}>{COMPANY_VIEW_TITLE[companyView]}</span>}
                  검색 결과<span className="text-ink3"> · {displayedList.length}</span>
                  </>) : (<>
                  {companyView !== 'all' && <span className={companyView === 'lumefab' ? 'text-indigo-600' : 'text-teal'}>{COMPANY_VIEW_TITLE[companyView]}</span>}
                  {box === '문서함' ? '문서함' : box === '수신참조' ? '수신참조함' : BOX_LABEL[box as ApprovalBox]}
                  {hasFormFilter && formFilter && <span> · {formNameOf(formFilter)}</span>}
                  <span className="text-ink3"> · {displayedList.length}</span>
                  </>)}
                </span>
              {!searching && <div className="flex min-w-0 items-center gap-2">
              {/* 결재함별 상태 필터 — 글자 크기만큼의 작은 묶음 버튼(목록 폭에 따라 늘어나지 않게) */}
              {box === '대기' && (
                <FilterSegment
                  value={todoFilter}
                  onChange={setTodoFilter}
                  activeClass="bg-teal text-white"
                  options={[
                    { key: 'all', label: '전체' },
                    { key: 'pending', label: '결재대기중', count: activePendingCount },
                    { key: 'progress', label: '진행중' },
                    { key: 'done', label: '완료' },
                  ]}
                />
              )}
              {box === '상신' && (
                <FilterSegment
                  value={draftFilter}
                  onChange={setDraftFilter}
                  activeClass="bg-blue-600 text-white"
                  options={[
                    { key: 'all', label: '전체' },
                    { key: 'progress', label: '진행중' },
                    {
                      key: 'rejected',
                      label: '반려',
                      count: (byBox['상신'] ?? []).filter(
                        (d) => d.status === '반려' || d.status === '긴급 조치 사후 검토 반려' || d.status === '시행반송',
                      ).length,
                    },
                    { key: 'completed', label: '완료' },
                  ]}
                />
              )}
              {hasFormFilter && (
                // 서식 — 지금 보는 함(완료함·수신함)에 있는 서식을 모두 고를 수 있다. 완료함은 사이드바 바로가기와 같은 값
                <select
                  value={formFilter ?? ''}
                  onChange={(e) => setFormFilter(e.target.value || null)}
                  title="서식"
                  className={`h-[1.625rem] max-w-[10rem] rounded-lg border px-2 text-[0.71875rem] font-bold outline-none cursor-pointer transition-colors ${formFilter ? 'border-teal bg-teal-soft text-teal' : 'border-border bg-panel text-ink2 hover:border-teal'}`}
                >
                  <option value="">전체 서식</option>
                  {formFilter && !boxFormCounts.some((f) => f.code === formFilter) && (
                    <option value={formFilter}>{formNameOf(formFilter)} 0</option>
                  )}
                  {boxFormCounts.map((f) => (
                    <option key={f.code} value={f.code}>
                      {formNameOf(f.code)} {f.count}
                    </option>
                  ))}
                </select>
              )}
              {box === '완료' && (
                <FilterSegment
                  value={doneFilter}
                  onChange={setDoneFilter}
                  activeClass="bg-teal text-white"
                  options={[
                    { key: 'all', label: '전체' },
                    { key: 'draft', label: '기안한 문서' },
                    { key: 'approved', label: '결재한 문서' },
                  ]}
                />
              )}
              {box === '반려' && (
                <FilterSegment
                  value={rejectFilter}
                  onChange={setRejectFilter}
                  activeClass="bg-rose-500 text-white"
                  options={[
                    { key: 'all', label: '전체' },
                    { key: 'rejected', label: '내가 직접 반려' },
                    { key: 'chain', label: '결재참여 반려' },
                  ]}
                />
              )}
              {isTrackedBox && (
                <button
                  type="button"
                  onClick={() => setUnreadOnly((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1 text-[0.6875rem] font-bold transition-all cursor-pointer ${unreadOnly ? 'border-rose-500 bg-rose-500 text-white' : 'border-border text-ink3 hover:text-ink hover:border-rose-400'}`}
                  title="안읽은 문서만 보기"
                >
                  안읽음만
                </button>
              )}
              </div>}
          {/* 검색 — 입력하면 아래 목록이 바로 검색 결과로 바뀐다. ESC·✕ 로 지우면 원래 함 목록 */}
          <div className="relative ml-auto w-[22rem] min-w-[12rem] shrink">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') closeSearch();
                }}
                placeholder="결재 문서명, 문서번호, 기안자 검색..."
                className={`w-full rounded-lg border pl-8.5 pr-8 py-1.5 text-[0.75rem] text-ink placeholder:text-ink3 outline-none focus:border-teal focus:bg-panel focus:ring-1 focus:ring-teal/30 transition-all shadow-2xs ${searching ? 'border-teal bg-panel' : 'border-border bg-panel-alt/50 hover:bg-panel'}`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={closeSearch}
                  title="검색 지우기"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink3 hover:text-ink p-0.5 rounded cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
          </div>
              {!hasSelectRow && !searching && sortSelect}
            </div>
            {searching && (
            // 검색 중 둘째 줄 — 찾을 함(범위)과 정렬
            <div className="flex min-h-[2.25rem] items-center gap-2 border-t border-border px-3.5 py-1">
              <span className="shrink-0 text-[0.6875rem] font-semibold text-ink3">찾을 곳</span>
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                {APPROVAL_SEARCH_SCOPES.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSearchBoxFilter(tab.key)}
                    className={`rounded-md px-2 py-0.5 text-[0.6875rem] font-bold transition-colors cursor-pointer ${
                      searchBoxFilter === tab.key ? 'bg-teal text-white' : 'border border-border bg-panel text-ink3 hover:text-ink hover:border-teal/40'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">{sortSelect}</div>
            </div>
            )}
            {hasSelectRow && (
            <div className="flex min-h-[2.25rem] items-center gap-2 border-t border-border px-3.5 py-1">
              {selectableList.length > 0 && (
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={isAllSelected}
                    onChange={toggleSelectAll}
                    className="rounded border-border text-teal focus:ring-teal cursor-pointer h-3.5 w-3.5"
                    title="전체 선택/해제"
                  />
                  {selectedIds.length === 0 && <span className="text-[0.6875rem] font-semibold text-ink3">전체 선택</span>}
                </label>
              )}
              {selectedIds.length > 0 && (
                <div className="flex items-center gap-1.5 animate-fadeIn">
                  <span className="text-[0.6875rem] font-extrabold text-teal bg-teal/10 border border-teal/20 px-2 py-0.5 rounded-md">
                    {selectedIds.length}개 선택
                  </span>
                  {box === '대기' && approvableSelectedIds.length > 0 && (
                    <button
                      onClick={() => setShowBatchApproveConfirm(true)}
                      className="rounded-lg bg-gradient-to-r from-teal to-emerald-600 px-2.5 py-1 text-[0.6875rem] font-bold text-white shadow-sm hover:shadow-md transition-all cursor-pointer"
                    >
                      일괄 승인 {approvableSelectedIds.length}
                    </button>
                  )}
                  {box === '삭제' && (
                    <>
                      <button
                        onClick={handleBatchRestore}
                        className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal px-2.5 py-1 text-[0.6875rem] font-bold text-white shadow-sm hover:shadow-md transition-all cursor-pointer"
                      >
                        일괄 복원
                      </button>
                      <button
                        onClick={handleBatchPermanentDelete}
                        className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-[0.6875rem] font-bold text-rose-600 hover:bg-rose-500 hover:text-white transition-all cursor-pointer"
                      >
                        영구 삭제
                      </button>
                    </>
                  )}
                  {isTrackedBox && unreadSelectedIds.length > 0 && (
                    <button
                      onClick={handleMarkSelectedRead}
                      className="rounded-lg border border-border bg-panel px-2.5 py-1 text-[0.6875rem] font-bold text-ink2 hover:border-teal hover:text-teal transition-all cursor-pointer"
                    >
                      읽음 처리 {unreadSelectedIds.length}
                    </button>
                  )}
                </div>
              )}
              <div className="ml-auto flex items-center gap-2">{sortSelect}</div>
            </div>
            )}
          </div>
          </div>
          )}

          <div ref={contentRef} className="flex items-start gap-3">
            {/* 목록 — 문서를 열기 전에는 전체 너비(한 줄 표), 열면 왼쪽 224px(두 줄 — 여러 문서를 빠르게 넘겨보기 좋게 분할 유지) */}
            {(
              <div className={`min-w-0 flex flex-col self-start ${selDoc ? `w-[14rem] shrink-0 ${isListCollapsed ? 'hidden' : ''}` : 'flex-1'}`}>
              {/* 목록 상자는 따로 스크롤하지 않는다(쪽 나누기로 한 쪽 최대 50건) — 화면 스크롤 하나로만 움직여 이중 스크롤이 생기지 않게 */}
              <div className="rounded-xl border border-border bg-panel flex flex-col min-w-0 shadow-sm animate-fadeIn">

                {/* 문서를 연 동안 함 바꾸기 — 왼쪽 함 목록 대신. 바꾸면 그 함의 첫 문서를 연다 */}
                {selDoc && (
                  <div className="flex items-center justify-between gap-2 border-b border-border px-2.5 py-2">
                    <select
                      value={searching ? '' : box}
                      onChange={(e) => {
                        handleSelectBox(e.target.value as ScreenBox);
                        setOpenFirstDoc(true);
                      }}
                      title="결재함 바꾸기"
                      className="min-w-0 flex-1 rounded-lg border border-border bg-panel px-2 py-1 text-[0.75rem] font-extrabold text-ink outline-none cursor-pointer hover:border-teal focus:border-teal"
                    >
                      {searching && <option value="">검색 결과</option>}
                      {BOX_PICKER_GROUPS.map((g) => (
                        <optgroup key={g.title} label={g.title}>
                          {g.boxes.map((o) => (
                            <option key={o.key} value={o.key}>{o.label}</option>
                          ))}
                        </optgroup>
                      ))}
                      {ccBoxVisible && <option value="수신참조">수신참조함</option>}
                    </select>
                    <span className="shrink-0 text-[0.6875rem] font-bold tabular-nums text-ink3">{displayedList.length}건</span>
                  </div>
                )}

                {/* 좁은 목록의 색 띠 범례 — 지금 쪽에 있는 상태만 */}
                {selDoc && pageList.length > 0 && (() => {
                  const shown = new Set(pageList.map((d) => docStatusStripe(d, me).key));
                  return (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-border px-3 py-1.5 text-[0.625rem] text-ink3">
                      {STATUS_STRIPES.filter((s) => shown.has(s.key)).map((s) => (
                        <span key={s.key} className="flex items-center gap-1">
                          <span className={`h-2.5 w-[0.1875rem] rounded-full ${s.bar}`} />
                          {s.label}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* 목록 데이터 영역 */}
                <div>
                  {isLoading && <div className="py-10 text-center text-[0.75rem] text-ink3">불러오는 중…</div>}
                  {!isLoading && displayedList.length === 0 && (
                    <div className="py-14 text-center text-[0.75rem] text-ink3">{searching ? '검색 조건과 일치하는 문서가 없습니다.' : unreadOnly && isTrackedBox ? '안읽은 문서가 없습니다.' : '문서가 없습니다.'}</div>
                  )}
                  {pageList.map((d: ApprovalDoc) => {
                    const isRecentCompleted = d.status === '완료' && d.completedAt && (Date.now() - new Date(d.completedAt).getTime() < 24 * 60 * 60 * 1000);
                    const isChecked = selectedIds.includes(d.id);
                    const isUnread = isRowUnread(d.id);
                    const isActive = selDoc?.id === d.id || selDoc?.docNo === d.docNo;
                    const tone = isActive
                      ? 'bg-teal-soft/50 border-l-teal'
                      : isRecentCompleted
                        ? 'bg-teal-soft/15 border-l-transparent hover:bg-teal-soft/25'
                        : 'border-l-transparent hover:bg-panel-alt';
                    // 체크 칸 — 고를 수 없는 문서도 자리를 비워 둬 칸이 줄 맞게
                    const check = (
                      <span className="flex w-3.5 shrink-0 items-center">
                        {isDocSelectable(d) && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => { }}
                            onClick={(e) => toggleSelectOne(d.id, e)}
                            className="rounded border-border text-teal focus:ring-teal cursor-pointer h-3.5 w-3.5"
                          />
                        )}
                      </span>
                    );
                    // 제목 — 안읽음은 굵게 + 빨간 점(작은 점만), 루미팹 문서 표시, 최근 완료는 글자로
                    const title = (
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        {isUnread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" title="안읽음" />}
                        {isLumefabDoc(d) && (
                          <span className="shrink-0 rounded bg-indigo-500/10 px-1 text-[0.625rem] font-extrabold text-indigo-600">루미팹</span>
                        )}
                        <span className={`min-w-0 truncate text-[0.78125rem] ${isUnread ? 'font-extrabold text-ink' : 'font-medium text-ink2'}`}>{d.title}</span>
                        {isRecentCompleted && <span className="shrink-0 text-[0.625rem] font-bold text-teal">최근 완료</span>}
                      </span>
                    );
                    const when = fmtDateTime(d.submittedAt ?? d.createdAt);

                    // 넓은 목록 — 한 줄 표: 체크 · 서식 · 기안자 · 제목 · 문서번호 · 상태 · 날짜
                    if (!selDoc) {
                      return (
                        <button
                          key={d.id}
                          onClick={() => handleSelectDoc(d)}
                          className={`flex w-full items-center gap-3 border-b border-l-4 border-b-border px-3.5 py-2.5 text-left transition-colors ${tone}`}
                        >
                          {check}
                          <DocTypeIcon type={d.docType} size={14} className="text-ink3 shrink-0" />
                          <span className="flex w-[10rem] shrink-0 items-baseline gap-1.5 truncate text-[0.75rem]">
                            <span className="shrink-0 text-ink">{d.drafterName}</span>
                            <span className="truncate text-[0.6875rem] text-ink3">{org_nameFallback(d)}</span>
                          </span>
                          {title}
                          <span className="w-[8.5rem] shrink-0 truncate font-mono text-[0.6875rem] text-ink3">{docNoOf(d)}</span>
                          <span className="flex w-[8rem] shrink-0 justify-end"><DocStatusBadge doc={d} me={me} /></span>
                          <span className="w-[7.25rem] shrink-0 text-right text-[0.6875rem] tabular-nums text-ink3">{when}</span>
                        </button>
                      );
                    }

                    // 좁은 목록(상세 열림) — 정보는 최소로: 앞쪽 세로 색 띠(상태) · 제목 / 기안자 · 날짜
                    const stripe = docStatusStripe(d, me);
                    const day = (d.submittedAt ?? d.createdAt ?? '').slice(5, 10).replace('-', '.');
                    const dimmed = !isUnread && !isActive;
                    return (
                      <button
                        key={d.id}
                        onClick={() => handleSelectDoc(d)}
                        title={stripe.label}
                        className={`flex w-full items-stretch gap-2.5 border-b border-b-border py-2 pl-2 pr-3 text-left transition-colors ${isActive ? 'bg-teal-soft/50' : 'hover:bg-panel-alt'}`}
                      >
                        {/* 읽은 문서는 띠·글자를 한 단계 흐리게(안읽은 문서의 굵기는 그대로) — 지금 연 문서·내 결재 순서는 흐리지 않는다 */}
                        <span className={`w-[0.1875rem] shrink-0 rounded-full ${stripe.bar} ${dimmed && stripe.key !== 'myTurn' ? 'opacity-60' : ''}`} />
                        {isDocSelectable(d) && <span className="mt-0.5 flex shrink-0">{check}</span>}
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {isUnread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" title="안읽음" />}
                            <span className={`min-w-0 truncate text-[0.78125rem] ${isUnread ? 'font-extrabold text-ink' : isActive ? 'font-bold text-ink' : 'font-normal text-ink3'}`}>{d.title}</span>
                          </span>
                          <span className={`flex items-center justify-between gap-2 text-[0.65625rem] ${dimmed ? 'text-ink3/75' : 'text-ink2'}`}>
                            <span className="truncate">{d.drafterName}</span>
                            <span className="shrink-0 tabular-nums">{day}</span>
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* 쪽 번호 — 넓은 목록은 늘(n개씩 보기를 바꿀 수 있게), 좁은 목록은 한 쪽을 넘을 때만 */}
                {(selDoc ? displayedList.length > pageSize : displayedList.length > 0) && (
                  <Pager
                    total={displayedList.length}
                    page={page}
                    pageSize={pageSize}
                    onPage={goPage}
                    onPageSize={selDoc ? undefined : (n) => { setPageSize(n); goPage(1); }}
                    compact={Boolean(selDoc)}
                    className="shrink-0 border-t border-border px-3 py-2"
                  />
                )}
              </div>
              </div>
            )}
            {/* 상세 — 문서를 눌렀을 때만, 목록 오른쪽 */}
            {selDoc && (
            <div className="rounded-xl border border-border bg-panel flex-1 min-w-0 shadow-sm">
                <DocDetail
                  nav={
                    <>
                      <button
                        type="button"
                        onClick={handleCloseDoc}
                        title="목록으로"
                        className="flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1 text-[0.71875rem] font-bold text-ink2 hover:border-teal hover:text-teal transition-colors cursor-pointer"
                      >
                        ← 목록
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsListCollapsed((v) => !v)}
                        title={isListCollapsed ? '왼쪽 목록 다시 보기' : '왼쪽 목록을 접고 문서를 넓게 보기'}
                        className="shrink-0 rounded-lg px-1.5 py-1 text-[0.6875rem] font-bold text-ink3 hover:bg-panel-alt hover:text-teal transition-colors cursor-pointer"
                      >
                        {isListCollapsed ? '목록 펼치기' : '목록 접기'}
                      </button>
                      {position && position.index > 0 && (
                        <div className="flex shrink-0 items-center gap-1 text-[0.71875rem] font-bold text-ink3">
                          <button
                            type="button"
                            disabled={!position.prevId}
                            onClick={() => { const d = displayedList.find((x) => x.id === position.prevId); if (d) handleSelectDoc(d); }}
                            title="이전 문서"
                            className="grid h-7 w-7 place-items-center rounded-md border border-border text-ink2 hover:bg-panel-alt disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          >
                            ◀
                          </button>
                          <span className="tabular-nums" data-testid="doc-position">{position.index} / {position.total}</span>
                          <button
                            type="button"
                            disabled={!position.nextId}
                            onClick={() => { const d = displayedList.find((x) => x.id === position.nextId); if (d) handleSelectDoc(d); }}
                            title="다음 문서"
                            className="grid h-7 w-7 place-items-center rounded-md border border-border text-ink2 hover:bg-panel-alt disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          >
                            ▶
                          </button>
                        </div>
                      )}
                    </>
                  }
                  key={selDoc.id}
                  doc={selDoc}
                  me={me}
                  users={users}
                  onEdit={(d) => navigate(`/gw/approval/edit/${d.id}`)}
                  onSelectDocId={handleSelectDocById}
                />
            </div>
            )}
          </div>
        </div>
      </div>





      {/* 일괄 승인 경고 및 의견 입력 모달 */}
      {showBatchApproveConfirm && (
        <ApprovalOpinionModal
          title="일괄 결재 승인 확인"
          description={
            <div className="space-y-1 text-amber-700 dark:text-amber-300 font-semibold">
              <p>선택하신 <span className="font-extrabold underline">{approvableSelectedIds.length}건</span>의 결재 문서를 일괄 승인하시겠습니까?</p>
              <p className="text-[0.71875rem] font-normal text-amber-600 dark:text-amber-400">
                ※ 일괄 승인 처리 후에는 결재를 취소하거나 이전 상태로 되돌릴 수 없습니다.
              </p>
            </div>
          }
          confirmText="일괄 승인 확정"
          confirmTone="bg-teal"
          busy={batchDecide.isPending}
          onConfirm={(comment) => handleBatchApprove(comment)}
          onClose={() => setShowBatchApproveConfirm(false)}
        />
      )}

      {/* 새 상신 양식 선택 모달 */}
      {showFormSelectModal && (
        <DraftFormSelectModal
          open={showFormSelectModal}
          onClose={() => setShowFormSelectModal(false)}
          onSelect={(form, company) => {
            navigate(`/gw/approval/new?type=${encodeURIComponent(form.code)}${company ? `&company=${company}` : ''}`);
          }}
        />
      )}

      <CompletedFormsSettingsModal
        open={showCompletedFormsSettings}
        options={completedFormOptions}
        selected={pinned}
        onClose={() => setShowCompletedFormsSettings(false)}
        onSave={(codes) => {
          savePinnedForms(me, codes);
          setSavedPinned(codes);
          setShowCompletedFormsSettings(false);
          // 보고 있던 서식을 뺐으면 완료함 전체로
          if (box === '완료' && formFilter && !codes.includes(formFilter)) setFormFilter(null);
        }}
      />
    </div>
  );
}


/** 목록 보조 표기(기안자명은 상세에서 org 로 해석 — 목록은 부서 비정규화 사용). */
function org_nameFallback(d: ApprovalDoc): string {
  return d.drafterDept || '기안';
}

function DocDetail({
  nav,
  doc,
  me,
  users,
  onEdit,
  onSelectDocId,
}: {
  /** 문서 도구 모음 왼쪽 — 목록으로·목록 접기·이전/다음 */
  nav?: ReactNode;
  doc: ApprovalDoc;
  me: string;
  users: User[];
  onEdit: (d: ApprovalDoc) => void;
  onSelectDocId?: (id: string) => void;
}) {
  const navigate = useNavigate();
  const org = useOrgTree();
  const { can: canAuthz } = useAuthz();
  const canForwardPostRead = canAuthz('approval.postread.forward');
  const decide = useDecideStep();
  const submitM = useSubmitApproval();
  const recallM = useRecallApproval();
  const deleteM = useDeleteToTrash();
  const restoreM = useRestoreFromTrash();
  const permDeleteM = usePermanentlyDelete();
  const confirmPostReadM = useConfirmPostRead();
  const [reject, setReject] = useState<{ seq: number; comment: string } | null>(null);
  // 시트 서식 문서 엑셀 받기 — 문서 보기가 다 읽으면 받는 함수를 넘겨준다(시트 문서가 아니면 null)
  const [sheetExport, setSheetExport] = useState<{ run: () => Promise<void> } | null>(null);
  const [exporting, setExporting] = useState(false);
  const onSheetExportReady = useCallback((fn: (() => Promise<void>) | null) => setSheetExport(fn ? { run: fn } : null), []);
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showRecallModal, setShowRecallModal] = useState(false);
  const [approveComment, setApproveComment] = useState('');
  const [err, setErr] = useState('');

  const nameOf = (id: string) => {
    const u = org.userById(id) || users.find((x) => x.id === id);
    if (!u) return id;
    return u.status === '미사용' ? `${u.name}(퇴사)` : u.name;
  };

  const busy = decide.isPending || submitM.isPending || recallM.isPending || deleteM.isPending || restoreM.isPending || permDeleteM.isPending || confirmPostReadM.isPending;

  const postReadStep = useMemo(() => doc.steps.find((s) => s.delegatedFromId === me), [doc.steps, me]);

  // 내 차례(직접 활성 결재자 또는 대결자)의 seq.
  const [mySeq, setMySeq] = useState<number | null>(null);
  const myStep = useMemo(() => doc.steps.find((s) => s.seq === mySeq), [doc.steps, mySeq]);
  /** 아래 결재 바 안내 — 내 다음 차례(참조 제외, 아직 결정 안 한 사람) */
  const nextApproverName = useMemo(() => {
    if (mySeq == null) return '';
    const next = doc.steps
      .filter((s) => s.seq > mySeq && s.kind !== '참조' && s.decision === '대기')
      .sort((a, b) => a.seq - b.seq)[0];
    return next ? next.approverName || org.userById(next.approverId)?.name || '' : '';
  }, [doc.steps, mySeq, org]);
  const isMyStepAgreement = myStep?.kind === '합의';

  useEffect(() => {
    let isMounted = true;
    async function resolveMySeq() {
      if (!doc || !me) {
        if (isMounted) setMySeq(null);
        return;
      }
      const acts = activeSteps(doc);
      // 1) 본인이 직접 결재자인 경우
      const direct = acts.find((s) => s.approverId === me && s.kind !== '참조');
      if (direct) {
        if (isMounted) setMySeq(direct.seq);
        return;
      }
      // 2) 본인이 대결자로 지정된 부재자의 결재 단계인 경우 (옵션 ON 상태일 때만)
      const isProxyEnabled = await approvalProcessRepo.isOptionEnabled('proxy_approval');
      if (isProxyEnabled) {
        for (const actStep of acts) {
          if (actStep.kind === '참조') continue;
          const abs = await absenceRepo.get(actStep.approverId);
          if (abs.isAbsent && abs.delegateUserId === me) {
            const now = new Date();
            const startValid = !abs.startDate || now >= new Date(abs.startDate);
            const endValid = !abs.endDate || now <= new Date(abs.endDate);
            if (startValid && endValid) {
              if (isMounted) setMySeq(actStep.seq);
              return;
            }
          }
        }
      }
      if (isMounted) setMySeq(null);
    }
    resolveMySeq();
    return () => {
      isMounted = false;
    };
  }, [doc, me]);
  const iAmDrafter = doc.drafterId === me;
  const canRecall = iAmDrafter && doc.status === '진행중';
  const approvedApprovers = useMemo(() => {
    const seen = new Set<string>();
    const list: { name: string; position: string | null; dept: string | null }[] = [];
    for (const s of doc.steps) {
      if (s.kind !== '참조' && s.decision === '승인') {
        if (!seen.has(s.approverId)) {
          seen.add(s.approverId);
          const u = users.find((user) => user.id === s.approverId);
          list.push({
            name: s.approverName || u?.name || s.approverId,
            position: s.approverPos || u?.position || null,
            dept: s.approverDept || u?.dept || null,
          });
        }
      }
    }
    return list;
  }, [doc.steps, users]);
  const hasApprovedSteps = approvedApprovers.length > 0;
  const canResubmit = iAmDrafter && (doc.status === '반려' || doc.status === '긴급 조치 사후 검토 반려' || doc.status === '회수' || doc.status === '시행반송');
  const canEditDraft = iAmDrafter && doc.status === '임시저장';
  const isInTrash = iAmDrafter && doc.status === '삭제';

  // 기결재 문서 후열(공람) 전달 모달 상태
  const [showForwardPostReadModal, setShowForwardPostReadModal] = useState(false);
  const [forwardTargetUserId, setForwardTargetUserId] = useState('');
  const [forwardMemo, setForwardMemo] = useState('');
  // 전달 기록은 DB(approvalPostReadShares)에 둔다 — 수신자·다른 PC에서도 같은 이력이 보인다.
  const { data: docShares = [] } = useDocPostReads(doc.id);
  const sharePostReadM = useSharePostRead();
  useAutoMarkPostRead(doc.id, me);

  const handleSendPostRead = async () => {
    if (!canForwardPostRead) {
      alert('후열 전달 기능은 시스템관리자(operator)만 사용할 수 있습니다.');
      return;
    }
    if (!forwardTargetUserId) {
      alert('후열로 전달할 임직원을 선택해주세요.');
      return;
    }
    const targetUser = org.userById(forwardTargetUserId) || users.find((u) => u.id === forwardTargetUserId);
    try {
      const { notified } = await sharePostReadM.mutateAsync({
        doc: { id: doc.id, docNo: doc.docNo, title: doc.title },
        fromUserId: me,
        fromUserName: org.userById(me)?.name || '관리자',
        toUserId: forwardTargetUserId,
        toUserName: targetUser?.name || forwardTargetUserId,
        toUserDept: targetUser?.dept || '',
        memo: forwardMemo,
      });
      alert(
        notified
          ? `${targetUser?.name || '해당 사용자'} 님에게 후열(공람) 문서로 전달되었습니다.`
          : `${targetUser?.name || '해당 사용자'} 님에게 전달은 완료되었으나 알림 발송에 실패했습니다.`,
      );
      setShowForwardPostReadModal(false);
      setForwardTargetUserId('');
      setForwardMemo('');
    } catch (e) {
      // 모달과 입력값을 그대로 두어 다시 시도할 수 있게 한다.
      alert(`후열 전달에 실패했습니다: ${e instanceof Error ? e.message : String(e)}`);
    }
  };


  const run = async (fn: () => Promise<unknown>) => {
    setErr('');
    try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : '처리 중 오류가 발생했습니다.'); }
  };

  const toTrash = () => {
    if (window.confirm('이 임시저장 문서를 휴지통으로 보내시겠습니까?')) {
      run(() => deleteM.mutateAsync(doc.id));
    }
  };
  const restoreTrash = () => run(() => restoreM.mutateAsync(doc.id));
  const permDelete = () => {
    if (window.confirm('이 문서를 영구 삭제하시겠습니까? 복구할 수 없습니다.')) {
      run(() => permDeleteM.mutateAsync(doc.id));
    }
  };

  const handleConfirmApprove = () => {
    if (mySeq == null) return;
    run(() =>
      decide.mutateAsync({
        id: doc.id,
        seq: mySeq,
        userId: me,
        decision: '승인',
        comment: approveComment.trim() || undefined,
      })
    ).then(() => {
      setShowApproveModal(false);
      setApproveComment('');
    });
  };

  const hold = () => mySeq != null && run(() => decide.mutateAsync({ id: doc.id, seq: mySeq, userId: me, decision: '보류' }));
  const doReject = () => {
    if (!reject) return;
    if (!reject.comment.trim()) { setErr('반려 사유를 입력하세요.'); return; }
    run(() => decide.mutateAsync({ id: doc.id, seq: reject.seq, userId: me, decision: '반려', comment: reject.comment }))
      .then(() => setReject(null));
  };

  const activeIds = currentApproverIds(doc);

  return (
    <div className="flex flex-col min-w-0">
      {/* 문서 도구 모음 — 화면 맨 위에 붙어 있다: 목록으로·이전/다음 · 상태·제목 · 엑셀·인쇄 (결재 동작은 맨 아래 바) */}
      <div className="sticky top-[var(--shell-top)] z-20 flex items-center gap-2 rounded-t-xl border-b border-border bg-panel px-3 py-2 min-w-0 shadow-[0_6px_10px_-8px_rgb(0_0_0/0.18)] print:hidden">
        {nav}
        <span className="mx-0.5 h-4 w-px shrink-0 bg-border" />
        <DocStatusBadge doc={doc} me={me} />
        <h2 className="min-w-0 truncate text-[0.9375rem] font-bold text-ink">{doc.title}</h2>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2">

            {sheetExport && (
              <button
                type="button"
                disabled={exporting}
                onClick={async () => {
                  setExporting(true);
                  try {
                    await sheetExport.run();
                  } catch (e) {
                    setErr(`엑셀 파일을 만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
                  } finally {
                    setExporting(false);
                  }
                }}
                title="이 문서를 엑셀 파일(.xlsx)로 받기 — 화면에 보이는 모양 그대로(비공개 칸은 가린 대로)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-hi bg-panel px-2.5 py-1 text-[0.6875rem] font-semibold text-ink2 hover:border-teal hover:text-teal transition-all disabled:opacity-50"
              >
                <FileSpreadsheet size={13} />
                <span>{exporting ? '만드는 중…' : '엑셀'}</span>
              </button>
            )}
            <button
              onClick={() => window.print()}
              title="결재 문서 인쇄"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-hi bg-panel px-2.5 py-1 text-[0.6875rem] font-semibold text-ink2 hover:border-teal hover:text-teal transition-all"
            >
              <Printer size={13} />
              <span>인쇄</span>
            </button>
        </div>
      </div>
      {/* 문서 정보 & 미니 결재선 (너비 충분 시 우측 배치, 좁아지면 자연스럽게 아래로 래핑) */}
      <div className="border-b border-border px-3 py-2.5 min-w-0">
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 min-w-0">
          {/* 좌측: 문서 기본 정보 */}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="text-[0.71875rem] text-ink3">
              {docNoOf(doc)} · {doc.docType} · 기안 <span className="font-medium text-ink2">{nameOf(doc.drafterId)}</span>({doc.drafterDept}) · {fmtDateTime(doc.submittedAt ?? doc.createdAt)}
            </div>
            {(doc.amount != null || doc.form) && (
              <div className="pt-0.5 flex flex-wrap gap-1.5 text-[0.6875rem]">
                {doc.amount != null && <span className="rounded-md bg-panel-alt px-2 py-0.5 font-semibold text-ink2">금액 {won(doc.amount)}</span>}
                {doc.form && (
                  <span className="rounded-md bg-panel-alt px-2 py-0.5 font-semibold text-ink2">
                    {doc.form.leaveType} · {doc.form.startDate}~{doc.form.endDate} · {doc.form.days}일
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 우측: 결재선 플로우차트 (우측 정렬 & 자연스러운 래핑) */}
          <div className="shrink-0 flex items-center justify-end select-none">
            {(() => {
              const approvalSteps = doc.steps.filter((s) => s.kind !== '참조').sort((a, b) => a.seq - b.seq);

              // 병렬 그룹으로 묶기
              const flowGroups: any[] = [];
              approvalSteps.forEach((s) => {
                if (s.parallelGroup) {
                  const existing = flowGroups.find((g) => g.isParallel && g.id === s.parallelGroup);
                  if (existing) {
                    existing.steps.push(s);
                  } else {
                    flowGroups.push({
                      id: s.parallelGroup,
                      isParallel: true,
                      steps: [s],
                    });
                  }
                } else {
                  flowGroups.push({
                    id: 'seq-' + s.seq,
                    isParallel: false,
                    steps: [s],
                  });
                }
              });

              const totalCount = 1 + flowGroups.length; // 기안자 + 결재 단계 수

              // 일반 카드 크기 정의
              let cardWidthClass = 'w-[5.625rem] h-[4.75rem]';
              let nameFontClass = 'text-[0.6875rem]';
              let subFontClass = 'text-[0.5625rem]';
              let arrowFontClass = 'text-[0.6875rem]';
              let gapClass = 'gap-1.5';
              let paddingClass = 'p-2';

              if (totalCount >= 6) {
                cardWidthClass = 'w-[4.25rem] h-[4rem]';
                nameFontClass = 'text-[0.59375rem]';
                subFontClass = 'text-[0.46875rem]';
                arrowFontClass = 'text-[0.53125rem]';
                gapClass = 'gap-1';
                paddingClass = 'p-1';
              } else if (totalCount >= 5) {
                cardWidthClass = 'w-[4.75rem] h-[4.25rem]';
                nameFontClass = 'text-[0.625rem]';
                subFontClass = 'text-[0.5rem]';
                arrowFontClass = 'text-[0.5625rem]';
                gapClass = 'gap-1';
                paddingClass = 'p-1.5';
              } else if (totalCount >= 4) {
                cardWidthClass = 'w-[5.125rem] h-[4.5rem]';
                nameFontClass = 'text-[0.65625rem]';
                subFontClass = 'text-[0.53125rem]';
                arrowFontClass = 'text-[0.625rem]';
                gapClass = 'gap-1';
                paddingClass = 'p-1.5';
              }

              // 병렬 카드 전용 크기 정의
              let parallelCardWidthClass = 'w-[8.125rem] h-[2.875rem]';
              let parallelPaddingClass = 'px-2 py-1.2';
              let parallelNameFontClass = 'text-[0.6875rem]';
              let parallelSubFontClass = 'text-[0.5625rem]';

              if (totalCount >= 6) {
                parallelCardWidthClass = 'w-[6.875rem] h-[2.5rem]';
                parallelPaddingClass = 'px-1.5 py-1';
                parallelNameFontClass = 'text-[0.59375rem]';
                parallelSubFontClass = 'text-[0.46875rem]';
              } else if (totalCount >= 5) {
                parallelCardWidthClass = 'w-[7.375rem] h-[2.625rem]';
                parallelPaddingClass = 'px-2 py-1';
                parallelNameFontClass = 'text-[0.625rem]';
                parallelSubFontClass = 'text-[0.5rem]';
              }

              return (
                <div className={'flex flex-wrap items-center ' + gapClass}>
                  {/* 기안자 카드 */}
                  <div className={cardWidthClass + ' ' + paddingClass + ' shrink-0 flex flex-col justify-between rounded-xl border border-teal/20 bg-teal-soft/10 text-center shadow-xs'}>
                    <div className={subFontClass + ' font-bold text-teal'}>기안</div>
                    <div className="flex flex-col items-center justify-center flex-1 min-w-0">
                      <span className={nameFontClass + ' font-semibold text-ink truncate w-full'}>
                        {doc.drafterName || nameOf(doc.drafterId)}
                      </span>
                      <span className={subFontClass + ' text-ink3 truncate w-full mt-0.5'}>
                        {drafterTitleOf(doc, org.userById(doc.drafterId)) || doc.drafterDept}
                      </span>
                    </div>
                    <div className={'rounded bg-teal/15 py-0.2 ' + subFontClass + ' font-bold text-teal'}>상신</div>
                  </div>

                  {/* 결재권자 카드들 */}
                  {flowGroups.map((group) => {
                    return (
                      <Fragment key={group.id}>
                        <span className={'text-ink3 ' + arrowFontClass + ' font-bold shrink-0'} style={{ lineHeight: '1' }}>➔</span>
                        {group.isParallel ? (
                          // 병렬 단계: 슬림 가로형 카드
                          <div className="flex flex-col gap-1 shrink-0">
                            {group.steps.map((s: typeof approvalSteps[number]) => {
                              const isActive = activeIds.includes(s.approverId) && (s.decision === '대기' || s.decision === '보류') && s.kind !== '참조';
                              let statusText: string = s.decision;
                              let statusBg = 'bg-ink3/10 text-ink3';
                              if (s.decision === '승인') {
                                statusText = '승인';
                                statusBg = 'bg-teal-soft text-teal';
                              } else if (s.decision === '반려') {
                                statusText = '반려';
                                statusBg = 'bg-red-500/10 text-red-500';
                              } else if (s.decision === '보류') {
                                statusText = s.kind === '합의' ? '협의요청' : '보류';
                                statusBg = s.kind === '합의' ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/20 dark:text-purple-400 border border-purple-200' : 'bg-amber/10 text-amber';
                              } else if (isActive) {
                                statusText = s.kind === '합의' ? '합의대기' : '결재대기';
                                statusBg = s.kind === '합의' ? 'bg-purple-600 text-white animate-pulse' : 'bg-amber text-white animate-pulse';
                              }

                              return (
                                <div key={s.seq} className={parallelCardWidthClass + ' ' + parallelPaddingClass + ' flex items-center justify-between rounded-xl border shadow-xs transition-all gap-1.5 ' + (isActive ? 'border-teal bg-teal-soft/30 ring-2 ring-teal/30 scale-102' : 'border-border bg-panel')}>
                                  <div className="flex flex-col items-start min-w-0 flex-1">
                                    <span className={parallelNameFontClass + ' font-bold text-ink truncate w-full'}>
                                      {s.approverName || nameOf(s.approverId)}
                                    </span>
                                    <span className={parallelSubFontClass + ' text-ink3 truncate w-full'}>
                                      {stepTitleOf(doc, s, org.userById(s.approverId)) || '—'}
                                      {s.delegatedFromId && <span className="ml-1 text-[0.46875rem] text-amber font-bold">(대결)</span>}
                                    </span>
                                  </div>
                                  <div className="flex flex-col items-end shrink-0 gap-0.5">
                                    <div className="flex items-center gap-1">
                                      <span className="text-[0.5rem] text-ink3 font-medium">Seq{s.seq}</span>
                                      <span className={(KIND_TONE[s.kind] || 'text-ink2') + ' ' + parallelSubFontClass + ' font-bold'}>{s.kind}</span>
                                    </div>
                                    <div className={'rounded px-1 py-0.2 ' + parallelSubFontClass + ' font-bold ' + statusBg}>
                                      {statusText}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          // 단일 순차 단계: 기존 세로 3단 카드 유지
                          (() => {
                            const s = group.steps[0];
                            const isActive = activeIds.includes(s.approverId) && (s.decision === '대기' || s.decision === '보류') && s.kind !== '참조';
                            let statusText: string = s.decision;
                            let statusBg = 'bg-ink3/10 text-ink3';
                            if (s.decision === '승인') {
                              statusText = '승인';
                              statusBg = 'bg-teal-soft text-teal';
                            } else if (s.decision === '반려') {
                              statusText = '반려';
                              statusBg = 'bg-red-500/10 text-red-500';
                            } else if (s.decision === '보류') {
                              statusText = s.kind === '합의' ? '협의요청' : '보류';
                              statusBg = s.kind === '합의' ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/20 dark:text-purple-400 border border-purple-200' : 'bg-amber/10 text-amber';
                            } else if (isActive) {
                              statusText = s.kind === '합의' ? '합의대기' : '결재대기';
                              statusBg = s.kind === '합의' ? 'bg-purple-600 text-white animate-pulse' : 'bg-amber text-white animate-pulse';
                            }

                            return (
                              <div className={cardWidthClass + ' ' + paddingClass + ' shrink-0 flex flex-col justify-between rounded-xl border text-center shadow-xs transition-all ' + (isActive ? 'border-teal bg-teal-soft/30 ring-2 ring-teal/30 scale-102' : 'border-border bg-panel')}>
                                <div className={'flex items-center justify-between ' + subFontClass + ' font-bold'}>
                                  <span className="text-ink3">Seq{s.seq}</span>
                                  <span className={KIND_TONE[s.kind] || 'text-ink2'}>{s.kind}</span>
                                </div>
                                <div className="flex flex-col items-center justify-center flex-1 min-w-0">
                                  <span className={nameFontClass + ' font-semibold text-ink truncate w-full'}>
                                    {s.approverName || nameOf(s.approverId)}
                                  </span>
                                  <span className={subFontClass + ' text-ink3 truncate w-full mt-0.5'}>
                                    {stepTitleOf(doc, s, org.userById(s.approverId)) || '—'}
                                  </span>
                                  {s.delegatedFromId && <span className="text-[0.46875rem] text-amber truncate w-full">대결</span>}
                                </div>
                                <div className={'rounded py-0.2 ' + subFontClass + ' font-bold ' + statusBg}>
                                  {statusText}
                                </div>
                              </div>
                            );
                          })()
                        )}
                      </Fragment>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      </div>

      {/* 헤더 아래 본문 영역 */}
      <div className="px-3 py-4 min-w-0 flex-1">
        {/* 수신/참조자 목록 (슬림 인라인 배치 & 수신/참조 태그 명시) */}
        {(() => {
          const effectiveRecipients = getEffectiveRecipients(doc);
          if (effectiveRecipients.length === 0 && !doc.steps.some((s) => s.kind === '참조')) return null;
          return (
            <div className="mb-2.5 flex items-center gap-2 text-[0.6875rem] leading-none">
              <span className="text-ink3 font-semibold shrink-0 select-none flex items-center gap-1">
                <span>└─</span>
                <Share2 size={11} className="text-teal shrink-0" />
                <span>공유처:</span>
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {effectiveRecipients.map((r) => {
                  let detailInfo = '';
                  let isRetired = false;
                  if (r.type === 'user') {
                    const u = org.userById(r.id) || users.find((x) => x.id === r.id);
                    if (u) {
                      detailInfo = ` (${u.dept} ${u.position})`;
                      isRetired = u.status === '미사용';
                    }
                  } else if (r.type === 'dept') {
                    detailInfo = ' (부서)';
                  }
                  const label = r.type === 'drafter' ? '[기안자]' : '[수신]';
                  const displayName = isRetired ? `${r.name.replace('(퇴사)', '')}(퇴사)` : r.name;
                  return (
                    <span key={r.id} className="inline-flex items-center gap-1 text-teal font-medium">
                      <span className="text-[0.59375rem] opacity-75 font-bold">{label}</span>
                      <span className="shrink-0">{r.type === 'dept' ? <Folder size={11} className="text-amber-500 inline" /> : <UserIcon size={11} className="text-teal inline" />}</span>
                      <span>{displayName}{detailInfo}</span>
                    </span>
                  );
                })}
                {doc.steps.filter((s) => s.kind === '참조').map((s) => {
                  const u = org.userById(s.approverId) || users.find((x) => x.id === s.approverId);
                  const isRetired = u?.status === '미사용';
                  const displayName = isRetired ? `${u?.name || s.approverName || s.approverId}(퇴사)` : (s.approverName || nameOf(s.approverId));

                  const pos = s.approverPos || u?.position || '';
                  const dept = s.approverDept || u?.dept || '';
                  const posDept = dept || pos ? ` (${dept} ${pos})` : '';
                  return (
                    <span key={s.approverId} className="inline-flex items-center gap-1 text-teal font-medium">
                      <span className="text-[0.59375rem] opacity-75 font-bold">[참조]</span>
                      <span>{displayName}{posDept}</span>
                    </span>
                  );
                })}

              </div>
            </div>
          );
        })()}
        {/* 결재 진행 및 결재자 심사의견 / 코멘트 이력 카드 (기안자 및 모든 열람자 확인 가능, 인쇄 시에는 문서에 미표시) */}
        {(() => {
          const stepsWithComments = doc.steps.filter((s) => s.comment && s.comment.trim() && s.decision !== '대기');
          if (stepsWithComments.length === 0) return null;
          return (
            <div className="mb-4 rounded-xl border border-teal/30 bg-teal/5 p-3.5 text-[0.75rem] text-ink animate-fade-in print:hidden">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5 font-bold text-teal">
                  <MessageSquare size={14} className="shrink-0" />
                  <span>결재자 심사의견 / 코멘트 ({stepsWithComments.length}건)</span>
                </div>
                <span className="text-[0.65625rem] text-ink3 font-medium">결재자가 남긴 처리 의견입니다</span>
              </div>
              <div className="space-y-2">
                {stepsWithComments.map((s, idx) => {
                  const u = org.userById(s.approverId) || users.find((x) => x.id === s.approverId);
                  const approverName = s.approverName || u?.name || s.approverId;
                  const approverPos = s.approverPos || u?.position || '';
                  const approverDept = s.approverDept || u?.dept || '';
                  const isReject = s.decision === '반려';
                  return (
                    <div
                      key={idx}
                      className={`rounded-lg p-2.5 border ${isReject
                          ? 'border-danger/30 bg-danger/5'
                          : 'border-border/60 bg-panel shadow-2xs'
                        }`}
                    >
                      <div className="flex items-center justify-between text-[0.6875rem] mb-1">
                        <div className="flex items-center gap-1.5 font-bold">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[0.625rem] font-extrabold ${isReject ? 'bg-danger text-white' : 'bg-teal/15 text-teal'
                              }`}
                          >
                            {s.decision || s.kind}
                          </span>
                          <span className="text-ink">{approverName} {approverPos}</span>
                          {approverDept && <span className="text-ink3 font-normal">({approverDept})</span>}
                        </div>
                        <span className="text-ink3">{s.decidedAt ? fmtDateTime(s.decidedAt) : ''}</span>
                      </div>
                      <div className="text-[0.71875rem] text-ink leading-relaxed whitespace-pre-wrap wrap-anywhere pl-2 border-l-2 border-teal/40 ml-1">
                        “{s.comment}”
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* 기결재 문서 후열(공람) 전달 이력 */}
        {docShares.length > 0 && (
          <div className="mb-4 rounded-xl border border-teal/40 bg-teal-soft/20 p-3.5 text-[0.75rem] text-ink animate-fade-in print:hidden">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 font-bold text-teal">
                <Send size={13} className="shrink-0" />
                <span>후열(공람) 전달 이력 ({docShares.length}건)</span>
              </div>
              <span className="text-[0.65625rem] text-ink3 font-medium">기결재 완료 후 추가로 전달된 수신자 목록입니다</span>
            </div>
            <div className="space-y-1.5">
              {docShares.map((share) => (
                <div
                  key={share.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-panel p-2.5 border border-border text-[0.71875rem]"
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-teal-soft px-1.5 py-0.5 text-[0.625rem] font-bold text-teal">
                      후열 수신
                    </span>
                    <span className="font-bold text-ink">{share.toUserName}</span>
                    <span className="text-ink3 font-mono text-[0.6875rem]">({share.toUserDept})</span>
                    {share.memo && (
                      <span className="text-ink2 text-[0.6875rem] ml-1">
                        — &ldquo;{share.memo}&rdquo;
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[0.65625rem] text-ink3">
                    <span>전달자: {share.fromUserName}</span>
                    <span>·</span>
                    <span className="font-mono">{share.sentAt?.slice(0, 16).replace('T', ' ')}</span>
                    <span>·</span>
                    {share.readAt ? (
                      <span className="font-semibold text-teal">확인함 ({share.readAt.slice(0, 16).replace('T', ' ')})</span>
                    ) : (
                      <span className="font-semibold text-amber-600">미확인</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 결재 문서 — 머리줄 없이 바로 종이(A4)를 보인다. 종이 밖은 진한 회색 책상(실제 문서를 펼쳐 보는 느낌), 인쇄·엑셀은 위 제목 줄 */}
        <div className="approval-desk overflow-x-auto rounded-xl bg-[#9aa0a8] px-2 py-6 print:bg-transparent print:p-0">
          <ApprovalDocumentView doc={doc} currentUser={{ id: me, dept: org.userById(me)?.dept }} onSheetExportReady={onSheetExportReady} />
        </div>

      </div>

      {/* 결재 바 — 결재선에 관여하는 동작(승인·반려·보류·회수·상신·후열 확인 등)은 화면 맨 아래에 붙여 둔다. 할 일이 없으면 바도 없다 */}
      <div className="sticky bottom-0 z-20 rounded-b-xl border-t border-border bg-panel shadow-[0_-6px_14px_-8px_rgb(0_0_0/0.2)] [&:not(:has(>:not(:empty)))]:hidden print:hidden">
        {err && <p className="mx-4 mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-[0.71875rem] font-semibold text-red-500">{err}</p>}

        {/* 반려 사유 입력 */}
        {reject && (
          <div className="mx-4 mt-3 rounded-xl border border-red-500/40 bg-red-500/5 p-3">
            <div className="mb-1.5 text-[0.71875rem] font-bold text-red-500">반려 사유</div>
            <textarea
              value={reject.comment}
              onChange={(e) => setReject({ ...reject, comment: e.target.value })}
              rows={2}
              autoFocus
              placeholder="반려 사유를 입력하세요(필수)"
              className="w-full resize-none rounded-lg border border-border-hi bg-panel px-3 py-2 text-[0.75rem] text-ink outline-none focus:border-red-500"
            />
            <div className="mt-2 flex justify-end gap-2">
              <button onClick={() => setReject(null)} className="rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold text-ink3 hover:bg-panel-alt">취소</button>
              <button onClick={doReject} disabled={busy} className="rounded-lg bg-red-500 px-3.5 py-1.5 text-[0.75rem] font-bold text-white hover:opacity-90 disabled:opacity-50">반려 확정</button>
            </div>
          </div>
        )}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-4 py-2.5 empty:hidden">
        {mySeq != null && !reject && (
          <span className="mr-auto flex items-center gap-2 text-[0.75rem] font-bold text-orange-600">
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-orange-500" />
            내 결재 차례입니다
            {nextApproverName && <span className="font-medium text-ink3">· 다음 결재: {nextApproverName}</span>}
          </span>
        )}
        {mySeq != null && !reject && (
          <>
            <button onClick={() => setReject({ seq: mySeq, comment: '' })} disabled={busy} className="rounded-lg border border-red-500/50 px-3.5 py-2 text-[0.78125rem] font-bold text-red-500 hover:bg-red-500/5 disabled:opacity-50">반려</button>
            <button onClick={hold} disabled={busy} className="rounded-lg border border-border-hi px-3.5 py-2 text-[0.78125rem] font-bold text-ink2 hover:border-ink3 disabled:opacity-50">
              {isMyStepAgreement ? '협의 요청' : '보류'}
            </button>
            <button onClick={() => setShowApproveModal(true)} disabled={busy} className="rounded-lg bg-teal px-4 py-2 text-[0.78125rem] font-bold text-white hover:opacity-90 disabled:opacity-50">승인</button>
          </>
        )}
        {canRecall && (
          <button
            type="button"
            onClick={() => setShowRecallModal(true)}
            disabled={busy}
            className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-[0.78125rem] font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-500 hover:text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
            title={hasApprovedSteps ? '이미 승인한 결재자가 있는 문서를 사유 입력 후 회수합니다' : '상신한 문서를 회수합니다'}
          >
            <RotateCcw size={14} />
            <span>{hasApprovedSteps ? '결재 회수' : '회수'}</span>
          </button>
        )}
        {canEditDraft && (
          <>
            <button onClick={toTrash} disabled={busy} className="rounded-lg border border-red-500/50 px-3.5 py-2 text-[0.78125rem] font-bold text-red-500 hover:bg-red-500/5 disabled:opacity-50">삭제</button>
            <button onClick={() => onEdit(doc)} disabled={busy} className="rounded-lg border border-border-hi px-3.5 py-2 text-[0.78125rem] font-bold text-ink2 hover:border-teal hover:text-teal disabled:opacity-50">편집</button>
            <button onClick={() => run(() => submitM.mutateAsync({ id: doc.id, userId: me }))} disabled={busy} className="rounded-lg bg-teal px-4 py-2 text-[0.78125rem] font-bold text-white hover:opacity-90 disabled:opacity-50">상신</button>
          </>
        )}
        {isInTrash && (
          <>
            <button onClick={permDelete} disabled={busy} className="rounded-lg border border-red-500/50 px-3.5 py-2 text-[0.78125rem] font-bold text-red-500 hover:bg-red-500/5 disabled:opacity-50">영구삭제</button>
            <button onClick={restoreTrash} disabled={busy} className="rounded-lg bg-teal px-4 py-2 text-[0.78125rem] font-bold text-white hover:opacity-90 disabled:opacity-50">복구</button>
          </>
        )}
        {canResubmit && (
          <>
            <button onClick={() => onEdit(doc)} disabled={busy} className="rounded-lg border border-border-hi px-3.5 py-2 text-[0.78125rem] font-bold text-ink2 hover:border-teal hover:text-teal disabled:opacity-50">편집</button>
            <button onClick={() => run(() => submitM.mutateAsync({ id: doc.id, userId: me }))} disabled={busy} className="rounded-lg bg-teal px-4 py-2 text-[0.78125rem] font-bold text-white hover:opacity-90 disabled:opacity-50">재상신</button>
          </>
        )}
        {postReadStep && (
          postReadStep.postReadAt ? (
            <span className="rounded-lg bg-teal/15 px-3 py-1.5 text-[0.75rem] font-bold text-teal border border-teal/30 flex items-center gap-1.5">
              <Check size={13} strokeWidth={2.5} />
              <span>후열 확인 완료 ({fmtDateTime(postReadStep.postReadAt)})</span>
            </span>
          ) : (
            <button
              onClick={() => run(() => confirmPostReadM.mutateAsync({ id: doc.id, seq: postReadStep.seq, userId: me }))}
              disabled={busy}
              className="rounded-lg bg-amber-500 text-white px-4 py-2 text-[0.78125rem] font-bold shadow-sm hover:opacity-90 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Eye size={14} />
              <span>후열 확인</span>
            </button>
          )
        )}
        {canForwardPostRead && doc.status === '완료' && (
          <button
            type="button"
            onClick={() => setShowForwardPostReadModal(true)}
            className="rounded-lg bg-teal-soft text-teal border border-teal/40 px-3.5 py-2 text-[0.78125rem] font-bold hover:bg-teal hover:text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="시스템관리자(operator) 전용: 기결재 문서 후열(공람) 전달"
          >
            <Send size={14} />
            <span>후열 전달 (공람)</span>
          </button>
        )}

        {/* 취소 결재 관련 액션 및 상태 인디케이터 */}
        {doc.status === '취소완료' && (
          <span className="rounded-lg bg-rose-500/10 text-rose-600 border border-rose-500/30 px-3.5 py-1.5 text-[0.75rem] font-bold flex items-center gap-1.5 shadow-2xs">
            <span>취소 완료됨</span>
            {doc.cancelledByDocId && (
              <button
                type="button"
                onClick={() => (onSelectDocId ? onSelectDocId(doc.cancelledByDocId!) : navigate(`/gw/approval?doc=${doc.cancelledByDocId}`))}
                className="underline hover:text-rose-700 font-semibold cursor-pointer ml-1"
                title="취소를 승인한 취소 기안 문서 보기"
              >
                (취소결재: {doc.cancelledByDocId})
              </button>
            )}
          </span>
        )}
        {(doc.status === '완료' || doc.status === '시행대기') && doc.cancelDraftId && (
          <span className="rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30 px-3.5 py-1.5 text-[0.75rem] font-bold flex items-center gap-1.5 shadow-2xs">
            <span>취소 결재 진행중</span>
            <button
              type="button"
              onClick={() => (onSelectDocId ? onSelectDocId(doc.cancelDraftId!) : navigate(`/gw/approval?doc=${doc.cancelDraftId}`))}
              className="underline hover:text-amber-800 dark:hover:text-amber-300 font-semibold cursor-pointer ml-1"
              title="진행 중인 취소 기안 문서 보기"
            >
              (문서 바로가기)
            </button>
          </span>
        )}
        {(doc.status === '완료' || doc.status === '시행대기') && !doc.cancelDraftId && !doc.cancelledAt && doc.drafterId === me && (
          <button
            type="button"
            onClick={() => navigate(`/gw/approval/new?type=취소신청&cancelTargetId=${doc.id}`)}
            className="rounded-lg border border-red-500/50 bg-red-50 text-red-600 dark:bg-red-950/30 dark:border-red-800 dark:text-red-400 px-3.5 py-2 text-[0.78125rem] font-bold hover:bg-red-500 hover:text-white transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="기결재 완료된 문서의 효력을 취소하기 위한 취소 기안을 작성합니다"
          >
            <RotateCcw size={14} />
            <span>취소 기안 작성</span>
          </button>
        )}

      </div>
      </div>

      {/* 기결재 문서 후열(공람) 전달 모달 (시스템관리자/operator 전용) */}
      {canForwardPostRead && showForwardPostReadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-border bg-panel p-6 shadow-2xl animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-border pb-3.5">
              <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
                <Send className="h-4 w-4 text-teal shrink-0" />
                <span>기결재 문서 후열(공람) 전달</span>
                <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[0.65625rem] font-bold text-amber-600 border border-amber-500/20">
                  관리자 전용
                </span>
              </h2>
              <button
                type="button"
                onClick={() => setShowForwardPostReadModal(false)}
                className="rounded-lg p-1 text-ink3 hover:bg-panel-alt hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="rounded-xl bg-panel-alt/50 p-3 border border-border">
                <div className="text-[0.6875rem] text-ink3 font-medium">문서 번호 / 제목</div>
                <div className="text-[0.78125rem] font-bold text-ink mt-0.5">[{docNoOf(doc)}] {doc.title}</div>
              </div>

              <div>
                <label className="block text-[0.71875rem] font-bold text-ink2 mb-1.5">후열 수신 대상자 *</label>
                <select
                  value={forwardTargetUserId}
                  onChange={(e) => setForwardTargetUserId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-panel-alt/50 px-3 text-[0.75rem] text-ink outline-none focus:border-teal"
                  autoFocus
                >
                  <option value="">후열(공람)로 전달할 사원을 선택하세요</option>
                  {users
                    .filter((u) => u.status === '사용' && u.id !== me)
                    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.dept} / {u.position})
                      </option>
                    ))}
                </select>
                {forwardTargetUserId && docShares.some((s) => s.toUserId === forwardTargetUserId && !s.readAt) && (
                  <p className="mt-1.5 text-[0.6875rem] font-semibold text-amber-600">이미 전달되어 아직 확인하지 않은 사용자입니다. 다시 전달하면 알림이 한 번 더 갑니다.</p>
                )}
              </div>

              <div>
                <label className="block text-[0.71875rem] font-bold text-ink2 mb-1.5">전달 메모 (선택)</label>
                <textarea
                  value={forwardMemo}
                  onChange={(e) => setForwardMemo(e.target.value)}
                  placeholder="예: 업무 참조 바랍니다, 기결재 완료본 확인 요망"
                  rows={2}
                  className="w-full rounded-xl border border-border bg-panel-alt/50 p-3 text-[0.75rem] text-ink outline-none focus:border-teal resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowForwardPostReadModal(false)}
                  className="rounded-xl px-4 py-2 text-[0.75rem] font-bold text-ink2 hover:bg-panel-alt"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleSendPostRead}
                  disabled={sharePostReadM.isPending}
                  className="rounded-xl bg-teal px-4 py-2 text-[0.75rem] font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
                >
                  후열 전달하기
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 단일 결재 승인 의견 입력 모달 */}

      {showApproveModal && (
        <ApprovalOpinionModal
          title={isMyStepAgreement ? "합의 승인 확인" : "결재 승인 확인"}
          description={
            <div className="space-y-1 text-teal-800 dark:text-teal-200 font-semibold">
              <p className="font-extrabold text-[0.8125rem] text-ink">{doc.title}</p>
              <p className="text-[0.71875rem] font-normal text-ink2">
                {isMyStepAgreement ? "위 결재 문서를 합의 승인하시겠습니까?" : "위 결재 문서를 승인하시겠습니까?"}
              </p>
            </div>
          }
          confirmText="승인 확정"
          confirmTone="bg-teal"
          busy={decide.isPending}
          onConfirm={(comment) => {
            setApproveComment(comment);
            handleConfirmApprove();
          }}
          onClose={() => setShowApproveModal(false)}
        />
      )}

      {/* 결재 문서 회수 확인/사유 입력 모달 */}
      {showRecallModal && (
        <RecallConfirmModal
          open={showRecallModal}
          docTitle={doc.title}
          approvedApprovers={approvedApprovers}
          busy={busy}
          onConfirm={async (reason) => {
            await run(() => recallM.mutateAsync({ id: doc.id, userId: me, reason }));
            setShowRecallModal(false);
          }}
          onClose={() => setShowRecallModal(false)}
        />
      )}
    </div>
  );
}

/** 결재함별 상태 필터 묶음 버튼 — 툴바 안에서 글자 크기만큼만 차지한다. 개수가 있으면 배지로. */
function FilterSegment<T extends string>({
  value,
  onChange,
  options,
  activeClass,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { key: T; label: string; count?: number }[];
  activeClass: string;
}) {
  return (
    <div className="flex items-center rounded-lg border border-border bg-panel-alt/40 p-0.5">
      {options.map((o) => {
        const active = value === o.key;
        return (
          <button
            key={o.key}
            type="button"
            onClick={() => onChange(o.key)}
            className={`flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[0.6875rem] font-bold transition-all cursor-pointer ${active ? `${activeClass} shadow-2xs` : 'text-ink3 hover:text-ink'}`}
          >
            {o.label}
            {o.count !== undefined && o.count > 0 && (
              <span className={`rounded-full px-1.5 text-[0.5625rem] font-extrabold ${active ? 'bg-white/90 text-ink' : 'bg-red-500 text-white'}`}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
