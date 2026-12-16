import { useEffect, useMemo, useRef, useState } from 'react';
import { findHolidayWorkDuplicate, holidayWorkDateOf, holidayWorkDuplicateMessage } from '@/domain/approvalDoc/holidayWorkDuplicate';
import { TITLE_MODE_JOB_TITLE } from '@/domain/approvalDoc/stampTitle';
import { parseCompany, type ApprovalCompany } from '@/domain/approvalDoc/company';
import { staleDocKeys } from '@/domain/approvalDoc/staleValues';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { useAuth } from '@/app/auth/AuthProvider';
import { shouldSeedRecipients } from './recipientSeed';
import type { User } from '@/domain/user/schema';
import {
  type ApprovalDoc,
  type ApprovalStep,
  type LeaveForm,
  type LeaveType,
  type ApprovalRecipient,
  type RelatedDoc,
} from '@/domain/approvalDoc/schema';
import { CANCEL_FORM_CODE, RESERVED_BODY_KEY, amountFieldOf, documentBodyKeyOf, type ApprovalForm, type FieldValue } from '@/domain/approvalForm/schema';
import { TITLE_ROW, withBodyHeader, withSealTexts } from '@/domain/approvalForm/headerItems';
import { sheetHasLogo, sheetHeaderItems } from '@/domain/approvalForm/sheet/sheetHeader';
import { type ApprovalDraftInput } from '@/data/approvalDoc/approvalDoc.repo';
import { approvalProcessRepo } from '@/data/approvalProcess/approvalProcess.repo';
import { useCreateDraft, useSaveDraft, useSubmitApproval, useApprovalDoc, useCachedApprovalLookup } from '@/features/gw/useApprovals';
import { useActiveApprovalForms, useApprovalForms } from '@/features/gw/useApprovalForms';
import { approvalDocRepo } from '@/data/approvalDoc/approvalDoc.repo';
import { useRouteEngine } from '@/features/gw/useRouteEngine';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useLeave } from '@/features/gw/useLeave';
import { ApprovalLineBuilder } from '@/modules/gw/approval/ApprovalLineBuilder';
import { RelatedDocSearchModal } from '@/modules/gw/approval/RelatedDocSearchModal';
import { RelatedDocDetailModal } from '@/modules/gw/approval/RelatedDocDetailModal';
import { DraftConfirmDialog } from './components/DraftConfirmDialog';
import { DraftFormSelectModal } from './components/DraftFormSelectModal';
import { FormChangeConfirmDialog } from './components/FormChangeConfirmDialog';
import { DraftRecipientSection } from './components/DraftRecipientSection';
import { DraftApprovalLineModal } from './components/DraftApprovalLineModal';
import { DraftSubmitConfirmDialog } from './components/DraftSubmitConfirmDialog';
import { ApprovalDraftDocumentSheet } from './components/ApprovalDraftDocumentSheet';
import { REQUIRED_EMPTY_CLASS, SheetDraftForm, type RelatedSource } from './sheetForm/SheetDraftForm';
import { sheetDraftTouched } from '@/domain/approvalForm/sheet/draftTouched';
import { titleDefaultOf } from '@/domain/approvalForm/sheet/approvalSheet';
import { referenceUserIdsOf } from '@/domain/approvalForm/schema';
import { listXlsxAliasesOf } from '@/domain/approvalForm/sheet/listExcel';
import { isSheetDoc } from './sheetForm/SheetDocView';
import { SHEET_NAMED_KEY, namedFromLegacy, readNamed, secretNames, withoutNames, type NamedValues } from '@/domain/approvalForm/sheet/relatedImport';
import { SHEET_LABELED_KEY, labeledFromDoc, labeledFromLegacy } from '@/domain/approvalForm/sheet/labelMatch';
import type { Sheet } from '@/lib/sheet/core';
import { SHEET_OWN_KEY, readOwnSheet } from '@/domain/approvalForm/sheet/ownSheet';
import { keepOwnAutoNumbers } from '@/domain/approvalForm/sheet/docAutoNumbers';
import { korDateText, SHEET_VERSION_KEY } from '@/domain/approvalForm/sheet/approvalSheet';
import { LINK_KEY } from '@/domain/approvalDoc/linkType';
import { fetchFormVersionSheet, useFormVersionSheet, useSheetFormVersions, useSheetSwitches } from '@/features/gw/useApprovalFormVersions';
import { liveSheetVersion } from '@/domain/approvalForm/sheetSwitch';
import { parseVersionKey } from '@/domain/approvalForm/sheetVersion';
import { ApprovalDocumentView } from './ApprovalDocumentView';
import { usePermission } from '@/features/auth/usePermission';
import { fileStorage } from '@/shared/lib/storage';
import {
  getDefaultTimeWindow,
  calculateLeaveDays,
  isHalfDayLeave,
  isQuarterDayLeave,
} from '@/domain/leave/policy';
import { useHolidays } from '@/features/holiday/useHolidays';
import { X, AlertTriangle, GitFork, RefreshCw, Sparkles, History, FileText, CheckCircle2, ChevronRight, Eye, Trash2 } from 'lucide-react';
import { applyMasterToCurrent, hasMasterUpdate, serializeSheet } from './formFields/sheetModel';
import { TAB_HEARTBEAT_MS, draftAutosaveKeys, findOrphanNewDraft, getDraftTabId, markTabAlive, tabAliveKey } from './draftAutosaveKeys';
import { isEditableStatus } from '@/domain/approvalDoc/engine';
import { OvertimeAutoFill } from './components/OvertimeAutoFill';
import { useSheetHolidayWork } from './sheetForm/useSheetHolidayWork';
import { clockOf, hasPlanHoursAuto, HOLIDAY_PLAN_DATE_KEY, HOLIDAY_PLAN_END_KEY, HOLIDAY_PLAN_HOURS_KEY, HOLIDAY_PLAN_START_KEY, markOvertimeTimes, overtimeHours, OVERTIME_AUTOFILL_FIELD, type OvertimeFill } from '@/domain/commute/overtimeDraft';
import { DEFAULT_COMMUTE_POLICY } from '@/domain/commutePolicy/schema';
import { isRestDay } from '@/shared/ui/form/datePickerGrid';
import { nowLocalIso } from '@/shared/lib/datetime';
import { formatMinutes, substituteUseMinutes } from '@/domain/leave/substituteLedger';
import { LeavePeriodPicker, rangeLabel } from './components/leave/LeavePeriodPicker';
import { pickOfDocValues, type WorkDay } from '@/domain/leave/leavePicker';
import { LEAVE_PICKER_NAMES, leaveCellValues, leaveDocExtras, leaveFromValues } from '@/domain/approvalForm/sheet/leaveSheet';
import { useCommutePolicy } from '@/features/commute/useCommutePolicy';

/**
 * 브라우저 보관 상태 표시.
 *
 * 배포·새로고침 사고로 작성 내용이 사라진 뒤 붙였다. 보관되고 있다는 사실이 보여야
 * 사용자가 안심한다. 서버 임시저장과 헷갈리지 않게 "보관"이라고 부른다 —
 * 이건 이 브라우저에만 있다.
 *
 * **마지막으로 보관된 시각을 그대로 붙박아 둔다.** 경과 초를 세면 숫자가 계속 움직여
 * 시선을 뺏고, "자동 보관 중"처럼 상태만 쓰면 지금 저장 중이라는 건지 끝났다는 건지
 * 알 수 없다. 시각은 저장될 때만 바뀌므로 조용하면서도 갱신이 눈에 띈다.
 */
function AutosaveIndicator({ at }: { at: number | null }) {
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (at === null) return;
    setFlash(true);
    const id = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(id);
  }, [at]);

  if (at === null) return null;

  const stamp = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(at);

  return (
    <span
      className="flex items-center gap-1.5 px-1 text-[0.6875rem] font-semibold tabular-nums text-ink3"
      title="작성 중인 내용이 이 브라우저에 보관됩니다. 새로고침하거나 탭을 닫아도 복구할 수 있습니다."
    >
      <span className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${flash ? 'bg-ok' : 'bg-ink3/40'}`} />
      마지막 보관 {stamp}
    </span>
  );
}

export default function ApprovalDraftScreen() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { id: editDocId } = useParams<{ id?: string }>();

  // 수정할 문서가 있는 경우 전체 목록 훅을 통해 단일 문서 도출
  const fetchedDoc = useApprovalDoc(editDocId);
  const cancelTargetId = params.get('cancelTargetId') ?? undefined;
  const cancelTargetDoc = useApprovalDoc(cancelTargetId);

  if (!user) {
    return (
      <div className="flex h-full items-center justify-center py-20 text-[0.8125rem] text-ink3">
        로그인이 필요한 서비스입니다.
      </div>
    );
  }

  /**
   * **수정할 문서를 다 받은 뒤에 본문을 마운트한다.**
   *
   * 예전에는 `fetchedDoc` 이 아직 없을 때도 `editDoc={null}` 로 먼저 그렸다. 그러면
   * 복구 검사가 "새 기안"으로 판단해 헛돌고, 문서가 도착해 다시 돌 때는 이미 검사를
   * 마쳤다고 표시돼 **두 번째 기회가 없었다.** "임시저장 문서를 편집하다 탭을 닫으면
   * 아무것도 안 남는다"가 여기서 나왔다.
   *
   * `key` 로 대상을 고정해, 다른 문서로 옮겨갈 때 이전 상태가 섞이지 않게 한다.
   */
  if (editDocId && !fetchedDoc) {
    return (
      <div className="flex h-full items-center justify-center py-20 text-[0.8125rem] text-ink3">
        문서를 불러오는 중…
      </div>
    );
  }

  if (cancelTargetId && !cancelTargetDoc) {
    return (
      <div className="flex h-full items-center justify-center py-20 text-[0.8125rem] text-ink3">
        취소 대상 문서를 불러오는 중…
      </div>
    );
  }

  return (
    <ApprovalDraftInner
      key={editDocId ?? (cancelTargetId ? `cancel_${cancelTargetId}` : 'new')}
      me={user}
      editDoc={fetchedDoc ?? null}
      cancelTargetDoc={cancelTargetDoc ?? null}
      fixedType={params.get('type') ?? undefined}
      fixedCompany={parseCompany(params.get('company'))}
      initialDate={params.get('date')}
      initialLeaveType={params.get('leaveType')}
      navigate={navigate}
    />
  );
}

function ApprovalDraftInner({
  me: sessionMe,
  editDoc,
  cancelTargetDoc,
  fixedType,
  fixedCompany,
  initialDate,
  initialLeaveType,
  navigate,
}: {
  me: User;
  editDoc?: ApprovalDoc | null;
  cancelTargetDoc?: ApprovalDoc | null;
  fixedType?: string;
  /** 서식 선택에서 '[루미팹] …'을 골랐을 때 */
  fixedCompany?: ApprovalCompany | null;
  initialDate?: string | null;
  initialLeaveType?: string | null;
  navigate: (url: string) => void;
}) {
  const { canAction } = usePermission();
  const canCreate = canAction('S_GW_APPROVAL', 'create');

  const { data: forms = [] } = useActiveApprovalForms();
  const org = useOrgTree();
  // 기안자 소속은 로그인 때 읽어 둔 값이 아니라 최신 조직 정보로 — 로그인 때 소속 읽기가 실패했거나 그 뒤 발령이 나도
  // 기안부서·결재선 규칙·문서 머리가 지금 소속을 쓰게 한다. 조직 정보에 아직 없으면 로그인 때 값
  const orgMe = org.userById(sessionMe.id);
  const me = useMemo<User>(
    () =>
      orgMe && orgMe.dept && orgMe.dept !== '미지정'
        ? { ...sessionMe, dept: orgMe.dept, position: orgMe.position || sessionMe.position, jobTitle: orgMe.jobTitle ?? sessionMe.jobTitle }
        : sessionMe,
    [sessionMe, orgMe]
  );
  const bal = useLeave(me.id);
  const userDeptId = useMemo(() => {
    return org.depts.find((d) => d.name === me.dept)?.id;
  }, [org.depts, me.dept]);

  const [code, setCode] = useState<string>(editDoc?.docType ?? (cancelTargetDoc ? '취소신청' : (fixedType ?? '기안')));
  // 회사 — 고친 문서는 그 문서의 회사, 취소 기안은 원문서의 회사, 새 문서는 서식 선택에서 고른 회사
  const [company, setCompany] = useState<ApprovalCompany | null>(
    parseCompany(editDoc ? editDoc.company : cancelTargetDoc ? cancelTargetDoc.company : fixedCompany)
  );
  const [title, setTitle] = useState(editDoc?.title ?? (cancelTargetDoc ? `[취소 신청] ${cancelTargetDoc.title}` : ''));
  const [securityLevel, setSecurityLevel] = useState<'일반' | '대외비' | '극비'>(editDoc?.securityLevel ?? cancelTargetDoc?.securityLevel ?? '일반');
  const [visibility, setVisibility] = useState<'부서' | '비공개'>(editDoc?.visibility === '비공개' || cancelTargetDoc?.visibility === '비공개' ? '비공개' : '부서');
  const [preservationPeriod, setPreservationPeriod] = useState<string>(editDoc?.preservationPeriod ?? cancelTargetDoc?.preservationPeriod ?? '5년');

  const [amount, setAmount] = useState<string>(editDoc?.amount != null ? String(editDoc.amount) : '');
  const [values, setValues] = useState<Record<string, FieldValue>>(() => {
    const initialVals = { ...(editDoc?.fieldValues ?? {}) };
    if (editDoc?.body && !initialVals[RESERVED_BODY_KEY]) {
      initialVals[RESERVED_BODY_KEY] = editDoc.body;
    }
    if (!editDoc && cancelTargetDoc) {
      initialVals['cancelTargetDocNo'] = cancelTargetDoc.docNo;
      initialVals['cancelTargetDocTitle'] = cancelTargetDoc.title;
      initialVals['cancelCategory'] = '전체 취소';
      initialVals['originalDrafter'] = cancelTargetDoc.drafterName || cancelTargetDoc.drafterId;
      initialVals[RESERVED_BODY_KEY] = `[취소 사유]\n- ${cancelTargetDoc.title} 건에 대한 결재 취소를 신청합니다.\n\n[취소 상세 내용]\n- `;
    }
    const targetDocForForm = editDoc ?? cancelTargetDoc;
    if (targetDocForForm?.docType === '휴가' && targetDocForForm.form) {
      if (!initialVals['leaveType']) initialVals['leaveType'] = targetDocForForm.form.leaveType;
      if (!initialVals['period']) initialVals['period'] = targetDocForForm.form.startDate;
      if (!initialVals['period__end']) initialVals['period__end'] = targetDocForForm.form.endDate;
      if (!initialVals['period__days']) initialVals['period__days'] = targetDocForForm.form.days;
      if (!initialVals['substituteId'] && targetDocForForm.form.substituteId) initialVals['substituteId'] = targetDocForForm.form.substituteId;
      if (!initialVals['emergencyContact'] && targetDocForForm.form.emergencyContact) initialVals['emergencyContact'] = targetDocForForm.form.emergencyContact;
      if (!initialVals[RESERVED_BODY_KEY] && (targetDocForForm.form as any).reason) initialVals[RESERVED_BODY_KEY] = (targetDocForForm.form as any).reason;
    }
    // URL 딥링크(근태/휴가 화면 등)에서 넘어온 날짜 및 유형 기본 바인딩
    if (!editDoc && !cancelTargetDoc && initialDate) {
      if (!initialVals['period']) initialVals['period'] = initialDate;
      if (!initialVals['period__end']) initialVals['period__end'] = initialDate;
      if (!initialVals['period__days']) initialVals['period__days'] = 1;
    }
    if (!editDoc && !cancelTargetDoc && initialLeaveType) {
      initialVals['leaveType'] = initialLeaveType;
      initialVals['period__days'] = calculateLeaveDays({
        leaveType: initialLeaveType,
        startDate: initialVals['period'] as string,
        endDate: initialVals['period__end'] as string,
      });
    }
    return initialVals;
  });

  // DB 공휴일 목록 — 휴가 일수 계산 시 자동 제외
  const { data: holidayList = [] } = useHolidays();

  const setVals = (patch: Record<string, FieldValue>) => setValues((prev) => ({ ...prev, ...patch }));
  const [steps, setSteps] = useState<ApprovalStep[]>(() => {
    if (editDoc?.steps && editDoc.steps.length > 0) return editDoc.steps;
    if (cancelTargetDoc && cancelTargetDoc.steps.length > 0) {
      // 원문서의 결재선 복제 (기안자 seq 1 제외, 결재 승인자들만 복제 후 seq 재정렬)
      const approvers = cancelTargetDoc.steps
        .filter((s) => s.seq > 1)
        .map((s, idx) => ({
          seq: idx + 2,
          parallelGroup: s.parallelGroup,
          executionType: s.executionType ?? ('sequential' as const),
          kind: s.kind,
          approverId: s.approverId,
          delegatedFromId: null,
          decision: '대기' as const,
          decidedAt: null,
          comment: '',
        }));
      if (approvers.length > 0) {
        return [
          {
            seq: 1,
            parallelGroup: null,
            executionType: 'sequential' as const,
            kind: '결재' as const,
            approverId: me.id,
            delegatedFromId: null,
            decision: '승인' as const,
            decidedAt: null,
            comment: '',
          },
          ...approvers,
        ];
      }
    }
    return [];
  });
  const [attachments, setAttachments] = useState<{ name: string; url: string }[]>(editDoc?.attachments ?? []);
  const [attachmentRetention, setAttachmentRetention] = useState<string>((editDoc as any)?.attachmentRetention ?? 'permanent');
  const [relatedDocs, setRelatedDocs] = useState<RelatedDoc[]>(() => {
    const list = [...(editDoc?.relatedDocs ?? [])];
    if (!editDoc && cancelTargetDoc && !list.some((r) => r.docId === cancelTargetDoc.id)) {
      list.push({
        docId: cancelTargetDoc.id,
        docNo: cancelTargetDoc.docNo,
        title: cancelTargetDoc.title,
        docType: cancelTargetDoc.docType,
        drafterName: cancelTargetDoc.drafterName || cancelTargetDoc.drafterId,
        drafterDept: cancelTargetDoc.drafterDept,
        completedAt: cancelTargetDoc.completedAt,
      });
    }
    return list;
  });

  const [showRelatedModal, setShowRelatedModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  /** 같은 날 이미 낸 휴일근로 문서 — 오류 띠에서 눌러 볼 수 있게 */
  const [dupDoc, setDupDoc] = useState<{ id: string; docNo: string } | null>(null);
  const [dupPreviewId, setDupPreviewId] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<ApprovalRecipient[]>(editDoc?.recipients ?? []);
  const [isAgreementEnabled, setIsAgreementEnabled] = useState(false);

  // 양식 선택 모달 및 양식 변경 확인 다이얼로그 상태
  const [showSelectModal, setShowSelectModal] = useState(false);
  const [showChangeConfirm, setShowChangeConfirm] = useState(false);
  const [isChangingFormSaving, setIsChangingFormSaving] = useState(false);

  // 후결(사후 승인) 옵션
  const [isPostApprovalSystemEnabled, setIsPostApprovalSystemEnabled] = useState(false);
  const [isPostApproval, setIsPostApproval] = useState<boolean>(editDoc?.isPostApproval ?? false);
  const [postApprovalReason] = useState<string>(editDoc?.postApprovalReason ?? '');
  const [postApprovalActionTaken, setPostApprovalActionTaken] = useState<string>(editDoc?.postApprovalActionTaken ?? '');
  const [postApprovalNecessity, setPostApprovalNecessity] = useState<string>(editDoc?.postApprovalNecessity ?? '');
  const [postApprovalCostDetails] = useState<string>(editDoc?.postApprovalCostDetails ?? '');
  const [postApprovalFollowup] = useState<string>(editDoc?.postApprovalFollowup ?? '');

  const defaultPostApprovedAt = useMemo(() => {
    if (editDoc?.postApprovedAt) return editDoc.postApprovedAt;
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 16);
  }, [editDoc]);

  const [postApprovedAt, setPostApprovedAt] = useState<string>(defaultPostApprovedAt);
  const [postApprovedById, setPostApprovedById] = useState<string>(editDoc?.postApprovedById ?? me.id);

  useEffect(() => {
    approvalProcessRepo.isOptionEnabled('dept_agreement').then(setIsAgreementEnabled);
  }, []);

  const handleFilesUpload = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    try {
      const uploaded = await Promise.all(
        files.map(async (f) => {
          const ext = f.name.split('.').pop() || '';
          const randomHex = Math.random().toString(36).substring(2, 8);
          const safePath = `chat/approval/${Date.now()}_${randomHex}.${ext}`;
          const url = await fileStorage.put(safePath, f, { contentType: f.type, filename: f.name });
          return { name: f.name, url };
        }),
      );
      setAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setError('파일 업로드 실패: ' + String(err));
    } finally {
      setUploading(false);
    }
  };

  // 최초 마운트 및 양식 선택 시점의 디폴트 상태 스냅샷 Ref
  const initialStateRef = useRef<{
    code: string;
    title: string;
    values: Record<string, FieldValue>;
    amount: string;
    attachments: { name: string; url: string }[];
    relatedDocs: RelatedDoc[];
    steps: ApprovalStep[];
    recipients: ApprovalRecipient[];
    /** 셀렉트 박스 3종. 이게 비교 대상에서 빠져 있어 값을 바꿔도 "작성한 게 없다"로 봤다. */
    securityLevel: string;
    visibility: string;
    preservationPeriod: string;
  } | null>(null);

  const prevCodeRef = useRef<string>('');

  // 양식 설정 직후의 초기 세팅이 완벽히 끝난 상태를 150ms 딜레이 후 캡처
  useEffect(() => {
    if (forms.length === 0) return;

    // 이미 해당 code에 대한 스냅샷이 저장되어 있다면 갱신을 건너뛰어 스냅샷 오염 방지
    if (initialStateRef.current && initialStateRef.current.code === code) {
      return;
    }

    const timer = setTimeout(() => {
      initialStateRef.current = {
        code,
        title,
        values: JSON.parse(JSON.stringify(values)),
        amount,
        attachments: JSON.parse(JSON.stringify(attachments)),
        relatedDocs: JSON.parse(JSON.stringify(relatedDocs)),
        steps: JSON.parse(JSON.stringify(steps)),
        recipients: JSON.parse(JSON.stringify(recipients)),
        securityLevel,
        visibility,
        preservationPeriod,
      };
    }, 150);

    return () => clearTimeout(timer);
  }, [code, forms, editDoc]);

  const hasManuallyEnteredValues = (): boolean => {
    // 1. 사용자 입력(제목, 금액, 첨부, 관련문서)이 유의미하게 존재하는 경우 무조건 작성 중으로 판정
    // 시트 서식 — 시트가 열리자마자 예약 키(__formVersion·__values·__rows·__refs·__named·__labeled)와 이름 붙은 칸 값(금액 키 등)이
    // values·amount 에 들어가므로 '값이 있나'로 보지 않고, 기안자가 쓴 칸이 있는지로 본다(틀이 처음 내보낸 값과 같으면 안 쓴 것)
    const isSheetDraft = sheetVersion !== null;
    const sheetTouched = isSheetDraft && !!sheetTpl?.sheet && sheetDraftTouched(sheetTpl.sheet, values);

    // 서식이 제목 칸에 미리 적어 둔 글 그대로면 쓴 것이 아니다
    const titleDefault = isSheetDraft && sheetTpl?.sheet ? titleDefaultOf(sheetTpl.sheet) : '';
    if (title.trim().length > 0 && title.trim() !== titleDefault) return true;
    if (!isSheetDraft && amount.trim().length > 0) return true;
    if (attachments.length > 0) return true;
    if (relatedDocs.length > 0) return true;
    if (sheetTouched) return true;

    // 2. values 내부 필드 검사 (표나 텍스트가 조금이라도 입력되었는지 직접 확인) — 예약 키(__로 시작)는 기안자가 쓴 값이 아니다
    const hasValues = !isSheetDraft && Object.entries(values).some(([k, v]) => {
      if (k.startsWith('__')) return false;
      if (v === null || v === undefined || v === '') return false;
      if (typeof v === 'string') {
        if (v.trim() === '') return false;
        // 표 필드인 경우 기본 빈 행만 있는 게 아니라 실제 셀에 입력이 있는지 검사
        if (v.includes('"rows"')) {
          try {
            const p = JSON.parse(v);
            if (Array.isArray(p.rows)) {
              return p.rows.some((r: any) =>
                Object.values(r).some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')
              );
            }
          } catch {}
        }
        return true;
      }
      return true;
    });
    if (hasValues) return true;

    if (!initialStateRef.current) return false;
    const initialState = initialStateRef.current;

    // 양식 코드 자체가 다르면 초기 상태 비교를 무시하고 false 처리
    if (code !== initialState.code) return false;

    // 각 핵심 상태의 최초 스냅샷 대비 변경 사항을 엄격히 감지
    const titleChanged = title.trim() !== initialState.title.trim();
    // 시트 서식의 값·금액은 위에서 판정했다(처음 상태를 찍은 뒤에 시트가 값을 내보내면 늘 '바뀜'이 되므로 여기서는 보지 않는다)
    const amountChanged = !isSheetDraft && amount.trim() !== initialState.amount.trim();
    const valuesChanged = !isSheetDraft && JSON.stringify(values) !== JSON.stringify(initialState.values);
    const filesChanged = JSON.stringify(attachments) !== JSON.stringify(initialState.attachments);
    const relatedDocsChanged = JSON.stringify(relatedDocs) !== JSON.stringify(initialState.relatedDocs);
    const stepsChanged = JSON.stringify(steps) !== JSON.stringify(initialState.steps);
    const recipientsChanged = JSON.stringify(recipients) !== JSON.stringify(initialState.recipients);
    const securityChanged = securityLevel !== initialState.securityLevel;
    const visibilityChanged = visibility !== initialState.visibility;
    const preservationChanged = preservationPeriod !== initialState.preservationPeriod;

    return (
      titleChanged ||
      amountChanged ||
      valuesChanged ||
      filesChanged ||
      relatedDocsChanged ||
      stepsChanged ||
      recipientsChanged ||
      securityChanged ||
      visibilityChanged ||
      preservationChanged
    );
  };

  // URL 쿼리에 type이 없고 신규 기안으로 진입한 경우, 양식 선택 모달 자동 오픈 (취소신청 기안인 경우 모달 생략)
  useEffect(() => {
    if (!editDoc && !cancelTargetDoc && !fixedType && !initialDate && !initialLeaveType) {
      const urlParams = new URLSearchParams(window.location.search);
      if (!urlParams.get('type') && !urlParams.get('cancelTargetId')) {
        setShowSelectModal(true);
      }
    }
  }, [editDoc, cancelTargetDoc, fixedType, initialDate, initialLeaveType]);

  // 상단 [양식 변경] 버튼 클릭 핸들러
  const handleClickChangeForm = () => {
    if (cancelTargetDoc) return;
    if (hasManuallyEnteredValues()) {
      setShowChangeConfirm(true);
    } else {
      setShowSelectModal(true);
    }
  };

  // 작성 중인 내용 임시 저장 후 새 양식 선택
  const handleSaveAndChange = async () => {
    // 임시저장 단추와 같은 검사를 거친다(제목 없음·서식을 아직 못 읽음 등) — 건너뛰면 안내 없이 실패하거나 잘못된 모양으로 저장된다
    const err = validate(false);
    if (err) {
      setShowChangeConfirm(false);
      setError(err);
      return;
    }
    setIsChangingFormSaving(true);
    try {
      await persistDraft();
      clearAutosave();
      setShowChangeConfirm(false);
      setShowSelectModal(true);
    } catch (e) {
      setError('임시 저장에 실패하여 양식 변경이 중단되었습니다: ' + String(e));
    } finally {
      setIsChangingFormSaving(false);
    }
  };

  // 새 기안은 탭마다 따로 보관한다(탭 간 덮어쓰기 방지) — [[draftAutosaveKeys.ts]]
  const [draftTabId] = useState(() => getDraftTabId(sessionStorage));
  const { draftKey, activeKey } = draftAutosaveKeys(me.id, editDoc?.id ?? null, draftTabId);
  const HISTORY_KEY = `draft_history_${me.id}`;

  /**
   * 브라우저 다중 버전 롤링 백업 (최근 20개 스냅샷 보관소)
   * 1개 키 덮어쓰기나 예기치 않은 새로고침, 양식 변경 시에도 이전 버전을 보존한다.
   * 자동 보관 시 최소 1분(60초) 간격을 지키고, 내용 변경이 있을 때만 새 스냅샷을 남긴다.
   */
  const saveToRollingHistory = (snapshotData: any, tag?: string) => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      let list: any[] = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) list = [];

      const latest = list[0];
      const latestTimestamp = latest ? Number(latest.timestamp) || 0 : 0;
      const isSameContent =
        latest &&
        latest.code === snapshotData.code &&
        latest.title === snapshotData.title &&
        JSON.stringify(latest.values) === JSON.stringify(snapshotData.values);

      // 자동 보관인 경우:
      // 1) 내용이 이전 스냅샷과 완전히 같다면 중복 등록하지 않음
      // 2) 이전 스냅샷 등록 후 최소 1분(60,000ms)이 경과하지 않았다면 스냅샷 도배 방지를 위해 건너뜀
      if (!tag) {
        if (isSameContent) return;
        const MIN_HISTORY_INTERVAL_MS = 60 * 1000;
        if (Date.now() - latestTimestamp < MIN_HISTORY_INTERVAL_MS) return;
      }

      const entry = {
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        docId: snapshotData.docId ?? null,
        code: snapshotData.code,
        title: snapshotData.title,
        timestamp: Date.now(),
        values: snapshotData.values,
        amount: snapshotData.amount,
        securityLevel: snapshotData.securityLevel,
        visibility: snapshotData.visibility,
        preservationPeriod: snapshotData.preservationPeriod,
        attachments: snapshotData.attachments,
        relatedDocs: snapshotData.relatedDocs,
        recipients: snapshotData.recipients,
        steps: snapshotData.steps,
        tag: tag || '자동 보관',
      };

      list.unshift(entry);
      if (list.length > 20) {
        list = list.slice(0, 20);
      }
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
    } catch {
      // LocalStorage Quota 초과 시 가장 오래된 항목 5개 삭제 후 복구 시도
      try {
        const raw = localStorage.getItem(HISTORY_KEY);
        let list: any[] = raw ? JSON.parse(raw) : [];
        if (list.length > 5) {
          list = list.slice(0, list.length - 5);
          localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
        }
      } catch {}
    }
  };

  // 작성 중인 내용 폐기 후 새 양식 선택
  const handleDiscardAndChange = () => {
    // 폐기 전 혹시 모를 실수를 대비하여 롤링 히스토리에 아카이빙
    saveToRollingHistory(
      {
        docId: editDoc?.id ?? null,
        code,
        title,
        values,
        amount,
        securityLevel,
        visibility,
        preservationPeriod,
        attachments,
        relatedDocs,
        recipients,
        steps,
      },
      '양식 변경 전 보관본'
    );
    clearAutosave();
    setValues({});
    setTitle('');
    setAmount('');
    setAttachments([]);
    setRelatedDocs([]);
    setShowChangeConfirm(false);
    setShowSelectModal(true);
  };

  // 모달에서 새 서식을 최종 선택했을 때
  const handleSelectNewForm = (newForm: ApprovalForm, nextCompany?: ApprovalCompany | null) => {
    setCode(newForm.code);
    setCompany(nextCompany ?? null);
    setValues({});
    setTitle('');
    setAmount('');
    navigate(`/gw/approval/new?type=${encodeURIComponent(newForm.code)}${nextCompany ? `&company=${nextCompany}` : ''}`);
  };

  /** 마지막으로 브라우저에 보관한 시각. 화면에 "마지막 보관 HH:MM:SS"로 보여 준다. */
  const [autosavedAt, setAutosavedAt] = useState<number | null>(null);

  /** 마지막으로 실제 쓰기가 일어난 시각. 스로틀 간격 판정에 쓴다. */
  const lastSnapshotAtRef = useRef(0);

  /** 최신 작업 스냅샷 페이로드 (언마운트 및 이탈 보관용) */
  const latestPayloadRef = useRef<any>(null);

  /** 복구 제안할 보관본과 그 출처 키(자기 탭 것이거나, 닫힌 탭이 남긴 것). */
  const bootDraftRef = useRef<{ data: unknown; active: boolean; draftKey: string; activeKey: string } | null>(null);
  if (bootDraftRef.current === null) {
    let data: unknown = null;
    try {
      const raw = localStorage.getItem(draftKey);
      data = raw ? JSON.parse(raw) : null;
    } catch { /* 형식이 깨졌으면 없는 것으로 본다 */ }
    bootDraftRef.current = {
      data,
      active: localStorage.getItem(activeKey) === 'true',
      draftKey,
      activeKey,
    };
    // 새 기안인데 이 탭의 보관본이 없으면, 닫힌 탭이 남긴 보관본을 찾는다.
    if (!editDoc && !(bootDraftRef.current.active && data)) {
      const orphan = findOrphanNewDraft(localStorage, me.id, draftTabId, Date.now());
      if (orphan) bootDraftRef.current = { data: orphan.data, active: true, draftKey: orphan.draftKey, activeKey: orphan.activeKey };
    }
  }

  // 이 탭이 열려 있다는 표시 — 다른 탭이 이 탭의 보관본을 가져가지 않게 한다.
  useEffect(() => {
    const beat = () => markTabAlive(localStorage, draftTabId, Date.now());
    beat();
    const timer = setInterval(beat, TAB_HEARTBEAT_MS);
    const gone = () => localStorage.removeItem(tabAliveKey(draftTabId));
    const onVisible = () => { if (document.visibilityState === 'visible') beat(); };
    window.addEventListener('pagehide', gone);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', gone);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [draftTabId]);

  const isDiscardedOrSubmittedRef = useRef(false);

  const clearAutosave = () => {
    isDiscardedOrSubmittedRef.current = true;
    localStorage.removeItem(draftKey);
    localStorage.removeItem(activeKey);
    setAutosavedAt(null);
  };

  // 브라우저 새로고침 / 탭 닫기 이탈 방지
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasManuallyEnteredValues()) {
        e.preventDefault();
        e.returnValue = ''; // 브라우저 표준 경고창 표시 유도
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [code, title, values, amount, attachments, relatedDocs, steps, recipients]);

  // 실시간 자동저장 및 비었을 때의 클리너 연동 (1.5초 디바운스)
  useEffect(() => {
    // 최초 상태 스냅샷이 캡처되기 전에는 기존 자동저장을 삭제하거나 덮어쓰지 않도록 가드
    if (!initialStateRef.current) return;

    const hasContent = hasManuallyEnteredValues();

    // 변경 사항이 없다면 추가 로컬 보관은 건너뜀 (기존 보관본을 함부로 삭제하지 않음)
    if (!hasContent) {
      return;
    }

    /**
     * **디바운스가 아니라 스로틀이다.**
     *
     * 디바운스는 "입력이 멈춘 뒤" 저장한다. 그래서 긴 글을 쉬지 않고 쓰면 타이머가
     * 계속 밀려 **한 번도 저장되지 않는다** — 정확히 가장 많이 잃는 상황이다.
     * 스로틀은 쓰는 도중에도 최소 주기마다 반드시 한 번 저장한다.
     *
     * 포커스 아웃(blur) 기준도 같은 이유로 쓰지 않는다. 한 칸에 오래 머무르면
     * 그 칸을 벗어난 적이 없어 한 번도 보관되지 않는다.
     */
    const payload = {
      docId: editDoc?.id ?? null,
      code,
      title,
      values,
      amount,
      securityLevel,
      visibility,
      preservationPeriod,
      attachments,
      relatedDocs,
      recipients,
      steps,
      isPostApproval,
      postApprovalActionTaken,
      postApprovalNecessity,
      postApprovedAt,
      postApprovedById,
      cancelTargetDocId: editDoc?.cancelTargetDocId ?? cancelTargetDoc?.id ?? null,
      company,
      timestamp: Date.now(),
    };
    latestPayloadRef.current = payload;

    const snapshot = () => {
      try {
        localStorage.setItem(draftKey, JSON.stringify(payload));
        localStorage.setItem(activeKey, 'true');
        lastSnapshotAtRef.current = Date.now();
        setAutosavedAt(lastSnapshotAtRef.current);
        saveToRollingHistory(payload);
      } catch (e) {
        console.warn('로컬 스토리지 임시보관 실패:', e);
      }
    };

    /**
     * 첫 변경은 즉시 저장하고, 그 뒤로는 최소 `SAVE_INTERVAL_MS` 간격을 지킨다.
     * 브라우저 로컬 스토리지에 5초 주기로 스로틀 저장한다.
     */
    const SAVE_INTERVAL_MS = 5000;
    const sinceLast = Date.now() - lastSnapshotAtRef.current;
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (sinceLast >= SAVE_INTERVAL_MS) {
      snapshot();
    } else {
      timer = setTimeout(snapshot, SAVE_INTERVAL_MS - sinceLast);
    }

    /**
     * 창을 떠나거나 탭을 닫을 때는 대기 없이 즉시 동기 보관
     */
    const flushIfHidden = () => { if (document.visibilityState === 'hidden') snapshot(); };
    window.addEventListener('blur', snapshot);
    window.addEventListener('pagehide', snapshot);
    window.addEventListener('beforeunload', snapshot);
    document.addEventListener('visibilitychange', flushIfHidden);

    return () => {
      // ⚠️ 주의: 리렌더링마다 도는 클린업에서는 대기 타이머만 해제해야 함!
      // 여기서 snapshot()을 동기 호출하면 키 입력할 때마다 저장이 발생함.
      if (timer) {
        clearTimeout(timer);
      }
      window.removeEventListener('blur', snapshot);
      window.removeEventListener('pagehide', snapshot);
      window.removeEventListener('beforeunload', snapshot);
      document.removeEventListener('visibilitychange', flushIfHidden);
    };
  }, [code, title, values, amount, securityLevel, visibility, preservationPeriod, attachments, relatedDocs, recipients, steps, isPostApproval, postApprovalActionTaken, postApprovalNecessity, postApprovedAt, postApprovedById, me.id, editDoc?.id]);

  // SPA 내부 라우팅 언마운트 시점에 대기 중이던 최신 변경사항 안전 저장
  useEffect(() => {
    return () => {
      if (isDiscardedOrSubmittedRef.current) return;
      if (!initialStateRef.current) return;
      if (!hasManuallyEnteredValues()) return;
      if (latestPayloadRef.current) {
        try {
          localStorage.setItem(draftKey, JSON.stringify(latestPayloadRef.current));
          localStorage.setItem(activeKey, 'true');
        } catch {}
      }
    };
  }, [draftKey, activeKey]);

  const hasCheckedAutosave = useRef(false);

  // 마운트 시 자동저장본 복구 제안
  useEffect(() => {
    if (hasCheckedAutosave.current) return;
    if (forms.length === 0) return; // 서식 정보가 로드될 때까지 대기

    // localStorage 를 다시 읽지 않는다 — 그 사이 clearAutosave() 가 지웠을 수 있다.
    const boot = bootDraftRef.current;
    let offered = false;
    if (boot?.active && boot.data) {
      {
        const data = boot.data as {
          docId?: string | null; code: string; timestamp: number;
        } & Record<string, unknown>;
        // 보관본이 지금 열고 있는 문서의 것일 때만 제안한다. 예전에는 editDoc 이 있으면
        // 검사 자체를 건너뛰어, **저장은 계속 하면서 꺼내지는 못하는** 상태였다.
        const sameTarget = (data?.docId ?? null) === (editDoc?.id ?? null);
        if (data && sameTarget && (Date.now() - data.timestamp < 24 * 60 * 60 * 1000)) {
          const formName = forms.find(f => f.code === data.code)?.name || data.code;
          setPendingAutosaveData(data);
          setAutosaveFormName(formName);
          setShowAutosaveRecoverModal(true);
          offered = true;
        }
      }
    }
    // 제안을 띄웠을 때만 플래그를 내린다. 예전에는 무조건 지워서, 이 화면에 잠깐
    // 들렀다 나가기만 해도 다음번 복구 제안이 사라졌다(내용은 남아 있는데도).
    if (offered && boot) localStorage.removeItem(boot.activeKey);
    hasCheckedAutosave.current = true;
  }, [me.id, forms, editDoc]);

  const [showConfirmClose, setShowConfirmClose] = useState(false);

  // 자동저장 복구 제안 모달 상태
  const [showAutosaveRecoverModal, setShowAutosaveRecoverModal] = useState(false);
  const [pendingAutosaveData, setPendingAutosaveData] = useState<any>(null);
  const [autosaveFormName, setAutosaveFormName] = useState('');

  // 로컬 임시 보관함 전체 조회/복구 모달 상태
  const [showBackupHistoryModal, setShowBackupHistoryModal] = useState(false);
  const [selectedBackupKey, setSelectedBackupKey] = useState<string | null>(null);
  const [backupHistoryVersion, setBackupHistoryVersion] = useState(0);

  const getAvailableBackups = (): Array<{
    key: string;
    docId: string | null;
    code: string;
    title: string;
    timestamp: number;
    tag?: string;
    data: any;
  }> => {
    const list: Array<{
      key: string;
      docId: string | null;
      code: string;
      title: string;
      timestamp: number;
      tag?: string;
      data: any;
    }> = [];
    const seenSignatures = new Set<string>();

    // 1. 활성 draftKey 검색
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('draft_autosave_') && !k.includes('active')) {
          const raw = localStorage.getItem(k);
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              const sig = `${parsed.code}_${parsed.title}_${parsed.timestamp}`;
              seenSignatures.add(sig);
              list.push({
                key: k,
                docId: parsed.docId ?? null,
                code: parsed.code || '기안',
                title: parsed.title || '(제목 없음)',
                timestamp: parsed.timestamp || 0,
                tag: '현재 작성중',
                data: parsed,
              });
            }
          } catch {}
        }
      }
    } catch {}

    // 2. 다중 버전 롤링 히스토리 검색
    try {
      const rawHist = localStorage.getItem(HISTORY_KEY);
      if (rawHist) {
        const histList = JSON.parse(rawHist);
        if (Array.isArray(histList)) {
          histList.forEach((h: any) => {
            const sig = `${h.code}_${h.title}_${h.timestamp}`;
            if (!seenSignatures.has(sig)) {
              seenSignatures.add(sig);
              list.push({
                key: h.id || `hist_${h.timestamp}`,
                docId: h.docId ?? null,
                code: h.code || '기안',
                title: h.title || '(제목 없음)',
                timestamp: h.timestamp || 0,
                tag: h.tag || '이전 보관본',
                data: h,
              });
            }
          });
        }
      }
    } catch {}

    return list.sort((a, b) => b.timestamp - a.timestamp);
  };

  const backups = useMemo(() => {
    if (!showBackupHistoryModal) return [];
    return getAvailableBackups();
  }, [showBackupHistoryModal, backupHistoryVersion]);

  /** 결재선 편집 모달 — 문서의 결재란 또는 상단 [결재선] 버튼으로 연다 */
  const [lineModalOpen, setLineModalOpen] = useState(false);
  /** 상신 전 확인창 */
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);

  useEffect(() => {
    approvalProcessRepo.isOptionEnabled('post_approval').then((enabled) => {
      setIsPostApprovalSystemEnabled(enabled);
    });
  }, []);

  useEffect(() => {
    // 서식별 보안 설정 자동 매핑
    if (code === '채용' || code === '인사') {
      setSecurityLevel('극비');
      setVisibility('비공개');
    } else if (code === '지출결의') {
      setSecurityLevel('대외비');
      setVisibility('부서');
    } else {
      setSecurityLevel('일반');
      setVisibility('부서');
    }
  }, [code]);


  // 서식 변경에 따른 기본 수신처/시행처 매핑 자동 주입
  useEffect(() => {
    if (!code || forms.length === 0 || editDoc) return;
    
    // 사용자가 서식을 실제로 바꿨을 때만 기본값을 주입하고, 이후 사용자 추가/삭제 수정 내역 보호
    if (prevCodeRef.current === code) return;
    prevCodeRef.current = code;

    const currentForm = forms.find((f) => f.code === code);
    if (!currentForm) return;

    // 1. 수신처 빌드
    const autoRecipients: ApprovalRecipient[] = [];

    // (A) 기본 수신 사용자
    if (currentForm.recipientUserId) {
      const u = org.users.find((x: any) => x.id === currentForm.recipientUserId);
      if (u) {
        autoRecipients.push({
          id: u.id,
          name: `${u.name} · ${u.dept}`,
          type: 'user' as const
        });
      }
    }
    // (B) 기본 수신 부서
    if (currentForm.recipientDeptId) {
      const d = org.depts.find((x: any) => x.id === currentForm.recipientDeptId);
      if (d) {
        autoRecipients.push({
          id: d.id,
          name: d.name,
          type: 'dept' as const
        });
      }
    }

    setRecipients(autoRecipients);

  }, [code, forms, org.users, org.depts, me, editDoc]);


  /**
   * [중요: 외부 실시간 웹소켓 이벤트로 인한 작성 중 내용 덮어쓰기 방지]
   * ApprovalDraftInner는 상위 ApprovalDraftScreen에서 `key={editDocId ?? 'new'}`로 감싸져 있어,
   * 마운트 시점에 이미 useState 초기값으로 editDoc의 모든 필드가 완벽하게 주입됩니다.
   * 예전에는 여기에 `useEffect(..., [editDoc])`가 존재하여 사내 다른 결재 문서가
   * 상신/승인될 때마다 웹소켓 실시간 이벤트로 인해 사용자가 타이핑 중이던 모든 내용이
   * 서버의 과거 데이터로 강제 롤백(덮어쓰기)되는 치명적인 데이터 소실 버그가 있었습니다.
   * 따라서 마운트 이후 백그라운드 editDoc 참조 갱신으로 사용자 입력을 덮어쓰지 않습니다.
   */

  // 이미 등록/저장된 기존 문서 편집이거나 취소 기안 작성 중에는 임의 양식 변경 제한
  const canChangeForm = !editDoc && !cancelTargetDoc;



  const handleAttemptClose = () => {
    if (hasManuallyEnteredValues()) {
      setShowConfirmClose(true);
    } else {
      navigate('/gw/approval');
    }
  };

  const create = useCreateDraft();
  const save = useSaveDraft();
  const submitM = useSubmitApproval();
  const route = useRouteEngine();
  const busy = create.isPending || save.isPending || submitM.isPending || uploading;

  const form: ApprovalForm | undefined = useMemo(() => forms.find((x) => x.code === code), [forms, code]);
  // 시트 서식 — 이 문서가 이미 쓴 버전이 있으면 그 틀, 없으면 서식의 최신 버전(§11.2)
  const sheetHeadsQuery = useSheetFormVersions();
  const sheetSwitchQuery = useSheetSwitches();
  const { latest: sheetLatest } = sheetHeadsQuery;
  const { switches: sheetSwitches } = sheetSwitchQuery;
  const savedSheetVersion = parseVersionKey(String(values[SHEET_VERSION_KEY] ?? ''));
  // 새 기안이 시트 서식인지는 버전 목록·적용 스위치를 읽어야 안다 — 아직 못 읽었거나 읽기에 실패한 동안은 '기존 양식'으로 보이므로 저장·상신을 막는다
  const sheetKindFromLive = !!form && savedSheetVersion?.formId !== form.id && !editDoc;
  const sheetKindUnknown: 'loading' | 'failed' | null = !sheetKindFromLive
    ? null
    : (sheetHeadsQuery.isError && sheetHeadsQuery.data === undefined) || (sheetSwitchQuery.isError && sheetSwitchQuery.data === undefined)
      ? 'failed'
      : sheetHeadsQuery.data === undefined || sheetSwitchQuery.data === undefined
        ? 'loading'
        : null;
  const sheetVersion = !form
    ? null
    : savedSheetVersion?.formId === form.id
      ? savedSheetVersion.version
      : // 기존 양식으로 쓰던 문서(임시 저장·반려 재상신) — 그 사이 '시트로 기안'을 켜도 기존 양식 그대로 이어 쓴다
        editDoc
        ? null
        : liveSheetVersion(form, sheetLatest, sheetSwitches);
  const sheetIssuesRef = useRef<string[]>([]);
  // 시트 서식의 비어 있는 필수 칸 이름표 — 상신 때만 막는다(임시 저장은 됨)
  const sheetRequiredRef = useRef<string[]>([]);
  const sheetFormulaErrorsRef = useRef<string[]>([]);
  // 시트에 든 문서 정보 칸(기안자·제목 등)은 문서 머리에서 뺀다 — 같은 틀을 SheetDraftForm 도 읽는다(같은 조회, 한 번만 받음)
  const { data: sheetTpl, isFetching: sheetTplLoading, isError: sheetTplFailed } = useFormVersionSheet(form && sheetVersion !== null ? form.id : null, sheetVersion);
  // 시트로 쓰는 문서는 기존 양식 항목을 그리지 않는다 — 기존 서식에 시트를 붙여도 항목 목록(옛 문서용)은 남아 있으므로
  const docForm = useMemo(() => {
    const f = withBodyHeader(form, sheetHeaderItems(sheetTpl?.sheet));
    // 시트 서식인지 아직 모르는 동안에도 항목을 그리지 않는다 — 빈 기존 양식이 잠깐 보였다가 시트로 바뀌지 않게
    // 그동안은 머리의 제목 줄도 숨긴다 — 제목 칸이 따로 있는 서식에서 제목 입력란이 잠깐 머리에 보였다가 자리를 옮기면, 치던 사람의 커서가 빠진다
    if (f && sheetKindUnknown) return { ...f, fields: [], hiddenHeaderItems: [...(f.hiddenHeaderItems ?? []), TITLE_ROW] };
    return f && sheetVersion !== null ? { ...f, fields: [] } : f;
  }, [form, sheetTpl, sheetVersion, sheetKindUnknown]);
  // 연동 유형 — 시트 서식이 대신하는 기존 서식 코드(휴가·외근·출장·휴일근무). 기존 서식은 서식 코드 그대로
  const linkCode = typeof values[LINK_KEY] === 'string' && values[LINK_KEY] ? String(values[LINK_KEY]) : code;
  /** 시트로 쓰는 휴일근무 신청서 — 같은 규칙(사후 신청·근태 기록으로만 시각)을 시트 칸에 */
  const isSheetHolidayWork = sheetVersion !== null && linkCode === '휴일근무';
  // 시트 연동 칸의 시스템 값 — 휴가 일수, 휴일근무 출근·퇴근 시각·근무 시간(근태 기록, 고칠 수 없음). 편집기 미리보기와 같은 훅
  const sheetHoliday = useSheetHolidayWork({ active: isSheetHolidayWork, workDate: String(values['workDate'] ?? ''), holidays: holidayList });
  // 시트 휴가원 — 사용기간·휴가 종류 칸은 기존 양식 휴가원과 같은 '사용기간 및 휴가 정보 선택' 창으로 고른다(화면설계서 V5.8)
  const isSheetLeave = sheetVersion !== null && linkCode === '휴가';
  const { policy: commutePolicy } = useCommutePolicy();
  const leaveDay: WorkDay = {
    workStartTime: commutePolicy?.workStartTime ?? '08:30',
    workEndTime: commutePolicy?.workEndTime ?? '17:30',
    breakStartTime: commutePolicy?.breakStartTime ?? '11:30',
    breakEndTime: commutePolicy?.breakEndTime ?? '12:30',
  };
  const [leavePickerOpen, setLeavePickerOpen] = useState(false);
  /**
   * 고른 휴가 — 화면 상태가 아니라 문서 값에서 읽는다(창에서 적용하면 문서 값에 넣는다). 그래서 다시 연 문서·보관본 불러오기·
   * 서식 바꾸기에서도 늘 문서 값과 같고, 시트에 칸이 없는 값(끝 날짜·일수·반차 단위 등)도 다음 저장 때 지워지지 않는다
   */
  const leavePicked = isSheetLeave ? leaveFromValues(values) : null;
  const leaveTpl = readOwnSheet(values[SHEET_OWN_KEY]) ?? sheetTpl?.sheet;
  const sheetSystemValues = (link: string, linked: Record<string, string>) => {
    if (!leavePicked || !leaveTpl) return sheetHoliday.systemValues(link, linked);
    const cells = leaveCellValues(leaveTpl, leavePicked);
    // 휴가 일수 칸이 있으면 고른 기간으로 계산한 값이 들어가게 — 고른 값으로 계산한다
    const picked = { ...linked, leaveType: leavePicked.leaveType, period: leavePicked.period, period__end: leavePicked.period__end || leavePicked.period };
    return { ...sheetHoliday.systemValues(link, picked), ...cells, ...(leavePicked.days > 0 ? { period__days: String(leavePicked.days) } : {}) };
  };
  const sheetSystemKey = isSheetLeave ? `${sheetHoliday.systemKey ?? ''}|${leavePicked ? JSON.stringify(leavePicked) : ''}` : sheetHoliday.systemKey;
  // 관련 문서 값 가져오기 — 관련 문서로 고른 문서의 이름 붙은 칸 값(시트 문서) 또는 필드 라벨 값(옛 서식 문서)
  const findDoc = useCachedApprovalLookup();
  const { data: allForms = [] } = useApprovalForms();
  /** 원본 문서 → 가져올 값(이름 값 + 칸 옆 글자 값) — 관련 문서로 건 문서와 검색해서 고른 문서가 같이 쓴다 */
  const sourceValuesOf = async (d: ApprovalDoc): Promise<NamedValues | null> => {
    // 비공개 칸 값은 그 문서를 쓴 사람과 결재한 사람만 가져온다(문서 보기에서 가려지는 사람은 가져올 수도 없게)
    const mine = d.drafterId === me.id || d.steps.some((s) => s.approverId === me.id && s.kind !== '참조');
    if (isSheetDoc(d.fieldValues)) {
      const named = readNamed(d.fieldValues[SHEET_NAMED_KEY]);
      // 원본 문서의 틀(문서가 고친 틀, 없으면 쓴 버전) — 처음 쓸 때 한 번만 읽는다
      let tplRead: Promise<Sheet | null> | null = null;
      const readTpl = () => {
        if (!tplRead) {
          const ver = parseVersionKey(String(d.fieldValues[SHEET_VERSION_KEY] ?? ''));
          const own = readOwnSheet(d.fieldValues[SHEET_OWN_KEY]);
          tplRead = own ? Promise.resolve(own) : ver ? fetchFormVersionSheet(ver.formId, ver.version) : Promise.resolve(null);
        }
        return tplRead;
      };
      // 칸 옆 글자(라벨) 값 — 비공개 칸은 처음부터 없다. 라벨 값이 없는 예전 문서는 틀과 저장 값으로 만든다(못 만들면 이름으로만)
      const labeled =
        d.fieldValues[SHEET_LABELED_KEY] !== undefined
          ? readNamed(d.fieldValues[SHEET_LABELED_KEY])
          : await readTpl()
              .then((t) => (t ? labeledFromDoc(t, d.fieldValues) : {}))
              .catch(() => ({}));
      if (mine) return { ...labeled, ...named };
      // 비공개 칸 이름은 틀에서 찾아 뺀다 — 틀을 못 읽으면 가져오지 않는다
      const tpl = await readTpl();
      return tpl ? { ...labeled, ...withoutNames(named, secretNames(tpl)) } : null;
    }
    const f = allForms.find((x) => x.code === d.docType);
    // 라벨 값은 쓴 사람이어도 비공개 항목을 뺀다(받는 칸이 비공개인지 모르니)
    return f ? { ...labeledFromLegacy(f.fields, d.fieldValues), ...namedFromLegacy(mine ? f.fields.map((x) => ({ ...x, isSecret: false })) : f.fields, d.fieldValues) } : null;
  };
  const relatedSources = useMemo<RelatedSource[]>(
    () =>
      relatedDocs.map((rd) => ({
        id: rd.docId,
        label: `${rd.docNo} ${rd.title}`,
        load: async () => {
          const d = findDoc(rd.docId);
          return d ? sourceValuesOf(d) : null;
        },
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relatedDocs, allForms, me.id]
  );
  // 문서 찾아 가져오기 — 고르기 창을 띄우고, 고르거나 닫으면 기다리던 쪽(SheetDraftForm)에 돌려준다
  const [importPick, setImportPick] = useState<{ resolve: (src: RelatedSource | null) => void } | null>(null);
  const searchSource = () => new Promise<RelatedSource | null>((resolve) => setImportPick({ resolve }));
  const closeImportPick = (src: RelatedSource | null) => {
    importPick?.resolve(src);
    setImportPick(null);
  };
  // 서식 칸이 통째로 바뀌기 전에 낸 문서를 다시 쓸 때 — 지금 서식에 없는 옛 칸의 값을 버리고 새 모양으로 쓴다(시트 문서는 해당 없음)
  useEffect(() => {
    if (!editDoc || editDoc.docType !== code) return;
    const stale = staleDocKeys(form?.fields, editDoc);
    if (stale.length === 0) return;
    setValues((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !stale.includes(k))));
  }, [form, editDoc, code]);
  // 휴일근로 신청서 자동 입력 — 서식에 출근 시각 칸이 있을 때만
  // 기존 양식 휴일근무의 자동 채우기 — 시트로 쓰는 문서는 해당 없음(기존 서식에 시트를 붙여도 항목 목록은 남아 있음)
  const isOvertimeAutoFill = sheetVersion === null && !!form?.fields.some((f) => f.key === OVERTIME_AUTOFILL_FIELD);
  const isHolidayWorkDoc = isOvertimeAutoFill || isSheetHolidayWork;
  const [legacyOvertimeFill, setOvertimeFill] = useState<OvertimeFill | null>(null);
  /** 근태 기록에서 받아 온 휴일근무 시각 — 기존 양식은 OvertimeAutoFill, 시트는 useSheetHolidayWork 가 받아 온다 */
  const overtimeFill = isSheetHolidayWork ? sheetHoliday.fill : legacyOvertimeFill;
  // 휴일근무 사전 신청서 — 예정 출근·퇴근 시각에서 예정 근무 시간을 계산해 넣는다(휴게시간과 겹친 만큼 뺀다, 사후 신청서와 같은 계산)
  const isPlanHoursAuto = sheetVersion === null && hasPlanHoursAuto(form?.fields ?? []);
  const planStart = String(values[HOLIDAY_PLAN_START_KEY] ?? '');
  const planEnd = String(values[HOLIDAY_PLAN_END_KEY] ?? '');
  useEffect(() => {
    if (!isPlanHoursAuto) return;
    const hours = overtimeHours('휴일', planStart, planEnd, commutePolicy ?? DEFAULT_COMMUTE_POLICY);
    const next = hours === null ? '' : String(hours);
    setValues((prev) => (String(prev[HOLIDAY_PLAN_HOURS_KEY] ?? '') === next ? prev : { ...prev, [HOLIDAY_PLAN_HOURS_KEY]: next }));
  }, [isPlanHoursAuto, planStart, planEnd, commutePolicy]);
  const bodyKey = documentBodyKeyOf(form?.fields);
  const amountField = form ? amountFieldOf(form) : undefined;

  const amountNum = useMemo(() => {
    // 시트로 쓰는 문서의 금액은 시트 금액 칸(amount)에서만 — 기존 양식으로 쓰다 만 보관본을 불러와도 옛 금액 항목 값이 문서 금액이 되지 않게
    if (sheetVersion === null && amountField && values[amountField.key] != null && values[amountField.key] !== '') {
      const n = Number(String(values[amountField.key]).replace(/,/g, ''));
      if (!isNaN(n)) return n;
    }
    const n = Number(amount.replace(/,/g, ''));
    return isNaN(n) || !amount ? null : n;
  }, [amount, amountField, values, sheetVersion]);

  // 실시간 결재선 규칙 엔진 연동 + 서식 기본 참조자 연동
  const lastAutoSteps = useRef<string>('');
  useEffect(() => {
    if (route.isLoading || !code || editDoc) return;
    let line = route.build({ drafterId: me.id, docType: code, linkType: linkCode !== code ? linkCode : null, amount: amountNum, docData: values });

    // 서식 기본 참조자(사용자, 여러 명)가 지정되어 있다면 결재선에 병합 (중복/본인 제외)
    for (const refId of referenceUserIdsOf(form)) {
      if (refId === me.id || line.some((s) => s.approverId === refId)) continue;
      line = [
        ...line,
        {
          seq: line.length + 1,
          parallelGroup: null,
          executionType: 'sequential' as const,
          kind: '참조' as const,
          approverId: refId,
          delegatedFromId: null,
          decision: '대기' as const,
          decidedAt: null,
          comment: '',
        },
      ];
    }

    const lineStr = JSON.stringify(line);
    const currentStr = JSON.stringify(steps);

    if (steps.length === 0 || currentStr === lastAutoSteps.current) {
      if (currentStr !== lineStr) {
        setSteps(line);
        lastAutoSteps.current = lineStr;
      }
    }
  }, [code, amountNum, values, route, me.id, steps, editDoc, form?.referenceUserId, form?.referenceUserIds]);

  // 서식 기본 수신처/참조부서 초기값 연동 — 서식마다 한 번만(조직 정보가 다시 와도 사용자가 지운 수신처를 되살리지 않는다)
  const recipientsSeededFor = useRef<string | null>(null);
  useEffect(() => {
    if (editDoc || !form) return;
    const seed = shouldSeedRecipients({
      editing: Boolean(editDoc),
      formCode: form.code,
      seededFor: recipientsSeededFor.current,
      orgReady: !org.isLoading,
      recipientCount: recipients.length,
    });
    if (!org.isLoading) recipientsSeededFor.current = form.code;
    if (seed) {
      const initialRecipients: ApprovalRecipient[] = [];
      if (form.recipientDeptId) {
        const dept = org.depts.find((d) => d.id === form.recipientDeptId);
        if (dept) initialRecipients.push({ id: dept.id, name: dept.name, type: 'dept' });
      }
      if (form.recipientUserId) {
        const u = org.userById(form.recipientUserId);
        if (u) initialRecipients.push({ id: u.id, name: u.name, type: 'user' });
      }
      if (form.referenceDeptId) {
        const dept = org.depts.find((d) => d.id === form.referenceDeptId);
        if (dept && !initialRecipients.some((r) => r.id === dept.id)) {
          initialRecipients.push({ id: dept.id, name: dept.name, type: 'dept' });
        }
      }
      if (initialRecipients.length > 0) {
        setRecipients(initialRecipients);
      }
    }
  }, [form, editDoc, org]);

  // 서식 마스터에 최신 업데이트(수식, 셀 병합, 열 구성 등)가 있는지 검사하여 일괄 반영 버튼 노출 여부 결정
  const hasFormMasterUpdates = useMemo(() => {
    if (!form || !form.fields || sheetVersion !== null) return false;
    return form.fields.some(
      (f) => f.type === '표' && !!f.placeholder && hasMasterUpdate(f.placeholder, values[f.key], f.options)
    );
  }, [form, values, sheetVersion]);

  // 최신 서식 변경사항을 모든 표에 일괄 스마트 병합 적용
  const handleApplyAllMasterUpdates = () => {
    if (!form || !form.fields) return;

    if (
      !confirm(
        '서식의 최신 표 구조를 적용할까요?\n\n직접 바꾼 표 구조·서식은 서식 기준으로 바뀌고, 입력한 값은 유지됩니다.'
      )
    ) {
      return;
    }

    const patch: Record<string, FieldValue> = {};
    for (const f of form.fields) {
      if (f.type !== '표' || !f.placeholder) continue;
      patch[f.key] = serializeSheet(applyMasterToCurrent(f.placeholder, values[f.key], f.options));
    }

    setVals(patch);
    alert('모든 표에 최신 서식 양식(수식, 병합 등)이 성공적으로 반영되었습니다.\n작성된 데이터는 안전하게 보존되었습니다.');
  };

  const isResubmit = !!editDoc && editDoc.status !== '임시저장';

  /** 시트 문서 값의 자동번호를 이 문서가 받은 것으로 맞춘다(남의 번호는 빼고, 받은 번호는 되살림) */
  const ownNumbers = (v: typeof values) => {
    const own = editDoc?.fieldValues;
    // 저장된 문서가 쓰던 틀 — 표 모양을 고쳤으면 그 틀, 아니면 지금과 같은 서식 버전일 때만 지금 틀(보관본을 불러와 버전이 달라졌으면 모름)
    const sameVersion = !!own && String(own[SHEET_VERSION_KEY] ?? '') === String(v[SHEET_VERSION_KEY] ?? '');
    const ownTpl = readOwnSheet(own?.[SHEET_OWN_KEY]) ?? (sameVersion ? sheetTpl?.sheet : null);
    return keepOwnAutoNumbers(readOwnSheet(v[SHEET_OWN_KEY]) ?? sheetTpl?.sheet, v, own, ownTpl);
  };

  const buildInput = (): ApprovalDraftInput => {
    let leave: LeaveForm | null = null;
    if (linkCode === '휴가') {
      const pStart = String(values['period'] || '');
      const lType = String(values['leaveType'] || '연차') as LeaveType;
      const isPart = isHalfDayLeave(lType) || isQuarterDayLeave(lType);
      const isQuarter = isQuarterDayLeave(lType);
      const pEnd = isPart ? pStart : String(values['period__end'] || pStart);

      const pDays = calculateLeaveDays({
        leaveType: lType,
        startDate: pStart,
        endDate: pEnd,
        rawDays: Number(values['period__days']) || undefined,
        title,
        holidays: holidayList,
      });

      const quarterSlot = isQuarter ? String(values['quarterSlot'] || 'PM2') : undefined;
      const timeWin = getDefaultTimeWindow(lType, quarterSlot);
      const startTime = String(values['startTime'] || timeWin.startTime);
      const endTime = String(values['endTime'] || timeWin.endTime);
      const reason = values[bodyKey] ? String(values[bodyKey]).trim() : undefined;
      const subId = values['substituteId'] ? String(values['substituteId']) : undefined;
      const subUser = subId ? org.userById(subId) : null;
      const emergencyContact = values['emergencyContact']
        ? String(values['emergencyContact'])
        : values['contactNumber']
        ? String(values['contactNumber'])
        : undefined;

      leave = {
        leaveType: lType,
        startDate: pStart,
        endDate: pEnd,
        startTime,
        endTime,
        days: pDays,
        reason,
        substituteId: subId,
        substituteName: subUser ? `${subUser.name} · ${subUser.dept}` : undefined,
        emergencyContact,
      };
    }

    const postApprovedUser = org.userById(postApprovedById);
    const combinedReason = [
      postApprovalActionTaken ? `[선조치 내용 및 결과]\n${postApprovalActionTaken.trim()}` : '',
      postApprovalNecessity ? `[긴급성 및 불가피성 소명]\n${postApprovalNecessity.trim()}` : '',
      postApprovalCostDetails ? `[소요 비용 및 내역]\n${postApprovalCostDetails.trim()}` : '',
      postApprovalFollowup ? `[후속 조치 및 재발 방지 대책]\n${postApprovalFollowup.trim()}` : '',
    ].filter(Boolean).join('\n\n') || postApprovalReason.trim();

    const myDeptObj = org.depts.find((d) => d.name === me.dept);
    const myDeptId = myDeptObj ? myDeptObj.id : '';

    return {
      docType: code,
      title: title.trim(),
      drafterId: me.id,
      drafterDept: me.dept,
      drafterDeptId: myDeptId,
      steps,
      amount: amountNum,
      body: values[bodyKey] ? String(values[bodyKey]).trim() : '',
      form: leave,
      // 직인 문구는 상신 시점 값으로 남긴다 — 나중에 서식 문구가 바뀌어도 낸 문서의 명의는 그대로
      fieldValues: withSealTexts(
        sheetVersion === null ? form?.fields : [],
        isOvertimeAutoFill && overtimeFill
          ? markOvertimeTimes(values, overtimeFill)
          : isSheetHolidayWork && sheetHoliday.fill && sheetHoliday.filledDate === String(values['workDate'] ?? '')
            ? // 시트 휴일근무 — 근무 구분(휴일·연장)과 근태 기록의 시각을 문서에 남긴다(시각 칸이 없는 서식도 대체휴무가 지급되게)
              {
                ...ownNumbers(values),
                workKind: sheetHoliday.fill.workKind,
                // 늘 근태 기록 값 — 문서에 남아 있던 시각(날짜를 바꾸기 전 것)을 쓰지 않는다
                workStart: sheetHoliday.fill.workStart,
                workEnd: sheetHoliday.fill.workEnd,
              }
            : // 시트 문서 — 자동번호는 이 문서가 받은 것만(보관본을 불러와 다른 문서의 번호가 넘어오지 않게)
              sheetVersion !== null
              ? ownNumbers(values)
              : values
      ),
      attachments,
      recipients,
      relatedDocs,
      securityLevel,
      visibility,
      preservationPeriod,
      isPostApproval: isPostApprovalSystemEnabled ? isPostApproval : false,
      postApprovalReason: isPostApprovalSystemEnabled && isPostApproval ? combinedReason : null,
      postApprovalActionTaken: isPostApprovalSystemEnabled && isPostApproval ? postApprovalActionTaken.trim() : null,
      postApprovalNecessity: isPostApprovalSystemEnabled && isPostApproval ? postApprovalNecessity.trim() : null,
      postApprovalCostDetails: isPostApprovalSystemEnabled && isPostApproval ? postApprovalCostDetails.trim() : null,
      postApprovalFollowup: isPostApprovalSystemEnabled && isPostApproval ? postApprovalFollowup.trim() : null,
      postApprovedAt: isPostApprovalSystemEnabled && isPostApproval ? postApprovedAt : null,
      postApprovedById: isPostApprovalSystemEnabled && isPostApproval ? postApprovedById : null,
      postApprovedByName: isPostApprovalSystemEnabled && isPostApproval && postApprovedUser ? postApprovedUser.name : null,
      cancelTargetDocId: editDoc?.cancelTargetDocId ?? cancelTargetDoc?.id ?? null,
      company,
    };
  };

  /** 필수 칸이 비어 상신을 막을 때의 안내 머리말 — 이 안내면 비어 있는 칸으로 화면을 옮긴다 */
  const REQUIRED_MESSAGE = '필수 칸을 채워 주세요';
  const validate = (forSubmit: boolean): string | null => {
    if (!title.trim()) return '제목을 입력하세요.';
    // 기안부서를 모르면 상신하지 않는다 — 문서함·공개범위·결재선 규칙이 부서로 움직인다(임시저장은 된다)
    if (forSubmit && (!me.dept || me.dept === '미지정')) {
      return '기안자 소속 부서를 확인하지 못했습니다. 화면을 새로고침한 뒤 다시 상신해 주세요. 계속되면 관리자에게 인명관리의 소속 부서를 확인해 달라고 해 주세요.';
    }
    // 시트 서식인지 아직 모르면(버전 정보를 읽는 중·읽기 실패) 저장도 상신도 하지 않는다 — 시트 서식이 빈 기존 양식으로 나가지 않게
    if (sheetKindUnknown === 'loading') return '서식을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.';
    if (sheetKindUnknown === 'failed') return '서식 정보를 읽지 못했습니다. 문서 가운데 [다시 읽기]를 누르거나 화면을 새로고침한 뒤 다시 해 주세요. 계속되면 관리자에게 알려 주세요.';
    // 시트 틀을 아직 못 읽었으면 필수·숫자 검사 목록이 비어 있다 — 검사 없이 상신되지 않게 막는다
    if (forSubmit && sheetVersion !== null && !sheetTpl?.sheet && !readOwnSheet(values[SHEET_OWN_KEY])) {
      if (sheetTplLoading) return '서식을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.';
      // 읽기에 실패(네트워크 등) — 다시 시도하면 풀린다. 버전 기록이 아예 없을 때만 관리자에게
      return sheetTplFailed
        ? '서식을 불러오지 못했습니다. 연결을 확인하고 잠시 뒤 다시 눌러 주세요.'
        : `이 문서가 쓴 서식 틀(v${sheetVersion})을 찾지 못해 상신할 수 없습니다. 관리자에게 알려 주세요.`;
    }
    if (forSubmit && sheetVersion !== null && sheetRequiredRef.current.length > 0) {
      return `${REQUIRED_MESSAGE}: ${sheetRequiredRef.current.slice(0, 5).join(', ')}${sheetRequiredRef.current.length > 5 ? ' 외' : ''}
빨간 별표(*)가 붙은 칸입니다.`;
    }
    // 계산이 안 되는 칸(#오류)이 있으면 상신하지 않는다 — 금액이 '#오류'인 채로 결재·매입 결제 대장에 들어가지 않게(임시저장은 된다)
    if (forSubmit && sheetVersion !== null && sheetFormulaErrorsRef.current.length > 0) {
      const list = `${sheetFormulaErrorsRef.current.slice(0, 5).join(', ')}${sheetFormulaErrorsRef.current.length > 5 ? ' 외' : ''}`;
      return `계산이 안 되는 칸이 있습니다: ${list}\n수량·단가처럼 계산에 쓰이는 칸에 숫자가 아닌 글자가 들어갔는지 확인해 주세요.`;
    }
    if (sheetVersion !== null && sheetIssuesRef.current.length > 0) {
      return `숫자 칸에 숫자가 아닌 값이 있습니다: ${sheetIssuesRef.current.slice(0, 5).join(', ')}`;
    }

    if (isPostApprovalSystemEnabled && isPostApproval) {
      if (!postApprovalActionTaken.trim() && !postApprovalReason.trim()) {
        return '후결 사후 승인 요청 시 [1. 선조치(긴급 조치) 내용 및 결과] 항목을 입력해 주세요.';
      }
      if (!postApprovalNecessity.trim() && !postApprovalReason.trim()) {
        return '후결 사후 승인 요청 시 [2. 긴급성 및 불가피성 소명 (Why?)] 항목을 입력해 주세요.';
      }
      const totalLen = (postApprovalActionTaken + postApprovalNecessity + postApprovalCostDetails + postApprovalFollowup + postApprovalReason).trim().length;
      if (totalLen < 50) return '후결 사후 승인 소명 및 선조치 내역은 최소 50자 이상 상세히 작성해 주세요.';
      if (!postApprovedAt) return '선조치 일시를 입력해 주세요.';
      if (new Date(postApprovedAt).getTime() > Date.now()) return '선조치 일시는 현재 시간보다 이전으로 설정해야 합니다.';
      if (!postApprovedById) return '선조치 구두/임시 승인자를 선택해 주세요.';
    }

    if (forSubmit && isHolidayWorkDoc && !isRestDay(String(values['workDate'] ?? ''), new Set(holidayList.map((h) => h.date)))) {
      return '근무 일자는 주말이나 공휴일만 선택할 수 있습니다.';
    }
    // 휴일근무 사전 신청서 — 근무 예정 일자는 주말·공휴일, 오늘부터
    const planDate = form?.fields.some((f) => f.key === HOLIDAY_PLAN_DATE_KEY) ? String(values[HOLIDAY_PLAN_DATE_KEY] ?? '') : '';
    if (forSubmit && planDate) {
      if (!isRestDay(planDate, new Set(holidayList.map((h) => h.date)))) return '근무 예정 일자는 주말이나 공휴일만 선택할 수 있습니다.';
      if (planDate < nowLocalIso().slice(0, 10)) return '사전 신청서는 근무하기 전에 냅니다. 이미 근무한 날은 휴일근무 신청서로 신청해 주세요.';
      const planHours = Number(values[HOLIDAY_PLAN_HOURS_KEY]);
      if (form?.fields.some((f) => f.key === HOLIDAY_PLAN_HOURS_KEY) && !(planHours > 0 && planHours <= 24)) {
        return isPlanHoursAuto ? '예정 출근·퇴근 시각을 확인해 주세요. 예정 근무 시간이 계산되지 않았습니다.' : '예정 근무 시간은 0보다 크고 24 이하인 숫자로 적어 주세요.';
      }
    }
    // 휴일근로는 사후 신청·승인만 — 지난 날(오늘 포함)·근태 기록의 출근·퇴근 시각이 있어야 상신(시각은 기안자가 고칠 수 없음)
    if (forSubmit && isHolidayWorkDoc && String(values['workDate'] ?? '') > nowLocalIso().slice(0, 10)) {
      return '휴일근로는 근무를 마친 뒤(사후)에만 신청할 수 있습니다. 근무 일자를 오늘이나 지난 날로 골라 주세요.';
    }
    // 근태 기록을 아직 받지 못했다(받는 중·끝내 실패) — 기록이 없다는 것과 구분한다
    if (forSubmit && isHolidayWorkDoc && !overtimeFill && /^\d{4}-\d{2}-\d{2}$/.test(String(values['workDate'] ?? ''))) {
      return '근태 기록을 아직 불러오지 못해 신청할 수 없습니다. 근태 안내의 [다시 시도]를 누르거나 잠시 뒤 다시 상신해 주세요.';
    }
    if (
      forSubmit &&
      isHolidayWorkDoc &&
      (!overtimeFill ||
        overtimeFill.marks.workStart ||
        overtimeFill.marks.workEnd ||
        // 시트 서식엔 시각 칸이 없을 수도 있다 — 근태 기록(overtimeFill)으로 판단
        (isSheetHolidayWork
          ? !overtimeFill.workStart || !overtimeFill.workEnd || sheetHoliday.filledDate !== String(values['workDate'] ?? '')
          : !clockOf(values['workStart']) || !clockOf(values['workEnd'])))
    ) {
      return '이 날 근태 기록에 출근·퇴근 시각이 없어 신청할 수 없습니다. 기록이 빠졌으면 근태 정정을 먼저 해 주세요.';
    }

    if (linkCode === '휴가' || form?.code === '휴가') {
      const pStart = values['period'];
      // 시트 서식은 휴가 기간을 날짜 칸 하나로 둘 수 있다 — 끝 날짜가 없으면 그 하루
      const pEnd = values['period__end'] || (sheetVersion !== null ? pStart : '');
      const lType = String(values['leaveType'] || '연차').trim();
      const isPart = isHalfDayLeave(lType) || isQuarterDayLeave(lType);
      const isSubLeave = lType.includes('대체휴무') || lType === 'SUBSTITUTE';

      const effectiveDays = calculateLeaveDays({
        leaveType: lType,
        startDate: pStart as string,
        endDate: pEnd as string,
        rawDays: Number(values['period__days']) || undefined,
        title,
        holidays: holidayList,
      });

      // 대체휴무 잔여일수 검증: 선사용 불가 (휴일근무 실적 사전 존재 필수)
      if (isSubLeave) {
        const subRemaining = Number(bal?.substituteHoliday?.remainingMin ?? 0);
        const requestMin = substituteUseMinutes(effectiveDays);
        if (subRemaining <= 0) {
          return '보유하신 대체휴무 잔여 시간이 없습니다. (잔여: 0시간)\n대체휴무는 결재 완료된 휴일근로가 있어야 신청할 수 있습니다.';
        }
        if (requestMin > subRemaining) {
          return `대체휴무 잔여 ${formatMinutes(subRemaining)}보다 신청 ${formatMinutes(requestMin)}이(가) 많습니다.`;
        }
      }

      if (!pStart || (!isPart && !pEnd) || effectiveDays <= 0) {
        return '휴가 기간을 올바르게 입력하세요.';
      }

      // 연차 및 반차 잔여일수 검증: 선사용(Advance Leave) 정책에 따라 잔여 연차가 0이거나 부족하더라도 신청 허용
      // (초과 사용분은 향후 월별 발생 연차와 자동 상계 처리됨)
    }

    if (linkCode === '외근') {
      const pStart = values['period'];
      const dest = values['destination'];
      if (!pStart) return '외근 일자/기간을 입력하세요.';
      if (!dest || !String(dest).trim()) return '외근지(방문처)를 입력하세요.';
    }

    if (linkCode === '국내출장' || linkCode === '해외출장') {
      const pStart = values['period'];
      const dest = values['destination'];
      if (!pStart) return '출장 기간을 입력하세요.';
      if (!dest || !String(dest).trim()) return '출장지를 입력하세요.';
    }

    if (forSubmit) {
      if (form) {
        const userRank = org.positions.find((p) => p.name === me.position)?.rank ?? 9;
        const userDeptNode = org.depts.find((d) => d.name === me.dept);
        const userDeptId = userDeptNode?.id ?? null;
        const userJobTitle = me.jobTitle || '';

        // 1순위: 개별 예외 사용자 지정 허용 검사
        const isUserExcepted = form.allowedUserIds && form.allowedUserIds.includes(me.id);

        // 2순위: 허용 지정 부서 프리패스 검사
        const isDeptExcepted = form.allowedDeptIds && form.allowedDeptIds.length > 0 && !!userDeptId && form.allowedDeptIds.includes(userDeptId);

        // 3순위: 일반 규칙 (직급 범위 및 직책 범위)
        const hasRankConstraint = form.allowedPositionFromRank != null || form.allowedPositionToRank != null;
        const hasJobConstraint = form.allowedJobTitles && form.allowedJobTitles.length > 0;

        const isRankAllowed = 
          (form.allowedPositionFromRank == null || userRank <= form.allowedPositionFromRank) &&
          (form.allowedPositionToRank == null || userRank >= form.allowedPositionToRank);

        const isJobAllowed = 
          !form.allowedJobTitles || 
          form.allowedJobTitles.length === 0 || 
          form.allowedJobTitles.includes(userJobTitle);

        let isGeneralRuleAllowed = true;
        if (hasRankConstraint && hasJobConstraint) {
          isGeneralRuleAllowed = isRankAllowed || isJobAllowed;
        } else if (hasRankConstraint) {
          isGeneralRuleAllowed = isRankAllowed;
        } else if (hasJobConstraint) {
          isGeneralRuleAllowed = isJobAllowed;
        }

        // 전체 판정: 예외 사원이거나, 부서 프리패스 통과거나, 일반 자격 조건 만족 시 허용
        const isDrafterAllowed = isUserExcepted || isDeptExcepted || isGeneralRuleAllowed;

        if (!isDrafterAllowed) {
          return '본 서식의 기안 권한이 없습니다. (허용 직급/직책/부서 예외 대상 아님)';
        }
      }

      if (!steps.some((s) => s.kind !== '참조')) return '상신하려면 결재자를 1명 이상 지정하세요.';
    }
    return null;
  };

  // 사용자의 직책 권한에 따라 비활성화할 서식(forms) 판정
  const disabledFormCodes = useMemo(() => {
    const userRank = org.positions.find((p) => p.name === me.position)?.rank ?? 9;
    const userDeptNode = org.depts.find((d) => d.name === me.dept);
    const userDeptId = userDeptNode?.id ?? null;
    const userJobTitle = me.jobTitle || '';
    const disabledCodes = new Set<string>();

    for (const f of forms) {
      if (f.code === '기안' || f.code === '전체') continue;

      // 1순위: 개별 예외 사용자 지정 허용 검사
      const isUserExcepted = f.allowedUserIds && f.allowedUserIds.includes(me.id);

      // 2순위: 허용 지정 부서 프리패스 검사
      const isDeptExcepted = f.allowedDeptIds && f.allowedDeptIds.length > 0 && !!userDeptId && f.allowedDeptIds.includes(userDeptId);

      // 3순위: 일반 규칙 (직급 범위 및 직책 범위)
      const hasRankConstraint = f.allowedPositionFromRank != null || f.allowedPositionToRank != null;
      const hasJobConstraint = f.allowedJobTitles && f.allowedJobTitles.length > 0;

      const isRankAllowed = 
        (f.allowedPositionFromRank == null || userRank <= f.allowedPositionFromRank) &&
        (f.allowedPositionToRank == null || userRank >= f.allowedPositionToRank);

      const isJobAllowed = 
        !f.allowedJobTitles || 
        f.allowedJobTitles.length === 0 || 
        f.allowedJobTitles.includes(userJobTitle);

      let isGeneralRuleAllowed = true;
      if (hasRankConstraint && hasJobConstraint) {
        isGeneralRuleAllowed = isRankAllowed || isJobAllowed;
      } else if (hasRankConstraint) {
        isGeneralRuleAllowed = isRankAllowed;
      } else if (hasJobConstraint) {
        isGeneralRuleAllowed = isJobAllowed;
      }

      // 전체 판정: 예외 사원이거나, 부서 프리패스 통과거나, 일반 자격 조건 만족 시 허용
      const isDrafterAllowed = isUserExcepted || isDeptExcepted || isGeneralRuleAllowed;

      if (!isDrafterAllowed) {
        disabledCodes.add(f.code);
      }
    }
    return disabledCodes;
  }, [forms, me.position, me.dept, me.jobTitle, me.id, org]);

  useEffect(() => {
    if (disabledFormCodes.has(code)) {
      const available = forms.find((f) => f.code !== '전체' && f.code !== CANCEL_FORM_CODE && !disabledFormCodes.has(f.code));
      if (available) setCode(available.code);
    }
  }, [disabledFormCodes, code, forms]);



  /**
   * 저장 — 편집 중인 문서가 임시저장·반려·회수면 **그 문서**에 저장한다(재상신도 같은 문서).
   * 예전에는 임시저장만 그 문서에 저장하고 반려·회수는 새 문서를 만들어, 재상신 문서가
   * 결재 완료돼도 원래 반려 문서가 상신함 [반려]에 남았다.
   */
  const persistDraft = async (): Promise<string> => {
    const input = buildInput();
    if (editDoc && isEditableStatus(editDoc.status)) {
      await save.mutateAsync({ id: editDoc.id, patch: input });
      return editDoc.id;
    }
    const created = await create.mutateAsync(input);
    return created.id;
  };

  // 기존 임시저장 문서를 편집 중일 때, 변경사항이 있으면 60초마다 서버(DB)에 백그라운드 자동 저장
  useEffect(() => {
    if (!editDoc || editDoc.status !== '임시저장') return;

    const interval = setInterval(async () => {
      if (hasManuallyEnteredValues() && title.trim() && !busy) {
        try {
          const input = buildInput();
          await save.mutateAsync({ id: editDoc.id, patch: input });
          if (initialStateRef.current) {
            initialStateRef.current = {
              code,
              title,
              values: JSON.parse(JSON.stringify(values)),
              amount,
              attachments: JSON.parse(JSON.stringify(attachments)),
              relatedDocs: JSON.parse(JSON.stringify(relatedDocs)),
              steps: JSON.parse(JSON.stringify(steps)),
              recipients: JSON.parse(JSON.stringify(recipients)),
              securityLevel,
              visibility,
              preservationPeriod,
            };
          }
        } catch {
          // 백그라운드 자동 저장은 실패하더라도 사용자 작업을 방해하지 않음
        }
      }
    }, 60000);

    return () => clearInterval(interval);
  }, [editDoc?.id, editDoc?.status, busy, title, values, amount, attachments, relatedDocs, steps, recipients, code, securityLevel, visibility, preservationPeriod]);

  const onSaveDraft = async () => {
    const err = validate(false);
    if (err) {
      alert(err);
      return setError(err);
    }
    setError('');
    try {
      await persistDraft();
      clearAutosave();
      navigate('/gw/approval?box=임시');
    } catch (e) {
      setError(String(e));
    }
  };

  /** [상신 발송] — 검증을 통과하면 바로 보내지 않고 확인창을 띄운다 */
  const onSubmit = async () => {
    setDupDoc(null);
    const err = validate(true);
    if (err) {
      alert(err);
      // 필수 칸 때문이면 비어 있는 첫 필수 칸(별표)이 보이게 화면을 옮긴다
      if (err.startsWith(REQUIRED_MESSAGE)) document.querySelector(`.${REQUIRED_EMPTY_CLASS}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return setError(err);
    }
    // 휴일근로 — 같은 날 이미 낸 신청서가 있으면 확인창 전에 알린다(상신 때 저장소도 한 번 더 막는다)
    const workDate = holidayWorkDateOf({ docType: code, fieldValues: values });
    if (workDate) {
      try {
        const dup = findHolidayWorkDuplicate({ id: editDoc?.id ?? '', docType: code, drafterId: me.id, status: '임시저장', fieldValues: values }, await approvalDocRepo.list());
        if (dup) {
          const msg = holidayWorkDuplicateMessage(workDate, dup);
          alert(msg);
          setDupDoc({ id: dup.id, docNo: dup.docNo ?? '' });
          return setError(msg);
        }
      } catch {
        /* 목록을 못 읽었으면 상신 단계에서 다시 검사한다 */
      }
    }
    setError('');
    setShowSubmitConfirm(true);
  };

  const confirmSubmit = async () => {
    try {
      const id = await persistDraft();
      await submitM.mutateAsync({ id, userId: me.id });
      clearAutosave();
      setShowSubmitConfirm(false);
      navigate('/gw/approval?box=상신');
    } catch (e) {
      setShowSubmitConfirm(false);
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('휴일근로 신청서를 이미 냈습니다')) alert(msg);
      setError(msg);
    }
  };

  const nameOfUser = (id: string) => org.userById(id)?.name ?? id;
  const posOfUser = (id: string) => org.userById(id)?.position ?? '';





  return (
    <div className="flex w-full flex-col bg-panel">
      {/* 상단 헤더 툴바 — 창(body) 스크롤 기준 고정. 최상단 바도 고정이라 그 바로 아래(--shell-top)에 붙는다 */}
      <header className="sticky top-[var(--shell-top)] z-30 h-[3.3125rem] flex shrink-0 items-center justify-between border-b border-border bg-panel/95 backdrop-blur-md px-6 shadow-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleAttemptClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-[1rem] text-ink3 hover:bg-panel-alt transition-colors"
            title="목록으로 돌아가기"
          >
            ←
          </button>
          <div className="flex items-center gap-2.5">
            <h1 className="text-[0.9375rem] font-extrabold text-ink flex items-center gap-2">
              <span>{cancelTargetDoc ? '취소 결재(취소 기안) 작성' : isResubmit ? '반려 문서 수정·재상신' : editDoc ? '기안 문서 편집' : '기안 작성'}</span>
            </h1>
            {cancelTargetDoc && (
              <span className="flex items-center gap-1 rounded-lg bg-rose-500/10 px-2.5 py-1 text-[0.6875rem] font-extrabold text-rose-600 border border-rose-500/30">
                취소 대상: {cancelTargetDoc.docNo}
              </span>
            )}
            <div className="flex items-center gap-1.5 rounded-lg bg-teal-soft/80 px-2.5 py-1 text-[0.71875rem] font-extrabold text-teal border border-teal/20 shadow-2xs">
              <span>{form?.icon || '📄'}</span>
              <span>{form?.name || code}</span>
            </div>
            {canChangeForm && (
              <button
                type="button"
                onClick={handleClickChangeForm}
                className="flex items-center gap-1.5 rounded-lg border border-teal/40 bg-teal-soft/60 px-3 py-1.5 text-[0.71875rem] font-extrabold text-teal hover:bg-teal hover:text-white transition-all shadow-xs cursor-pointer ml-1"
                title="다른 결재 양식으로 변경합니다"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>양식 변경</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* 결재선 편집 — 문서의 결재란을 눌러도 같은 모달이 열린다 */}
          <button
            type="button"
            onClick={() => setLineModalOpen(true)}
            title="결재선·참조·수신처 편집 (문서의 결재란을 눌러도 열립니다)"
            className="flex items-center gap-1.5 rounded-lg border border-teal/40 bg-teal-soft/50 px-3 py-1.5 text-[0.75rem] font-bold text-teal hover:bg-teal-soft transition-colors"
          >
            <span className="flex items-center gap-1.5">
              <GitFork size={13} />
              <span>결재선</span>
            </span>
            <span className="rounded-full bg-teal px-1.5 py-0.2 text-[0.625rem] font-extrabold text-white">
              {steps.filter((s) => s.kind !== '참조').length}명
            </span>
            <span className="text-[0.65625rem] font-semibold text-teal/80">
              참조 {steps.filter((s) => s.kind === '참조').length} · 수신 {recipients.length}
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            <AutosaveIndicator at={autosavedAt} />
            <button
              type="button"
              onClick={() => setShowBackupHistoryModal(true)}
              className="flex items-center gap-1 rounded-lg border border-border bg-white px-2 py-1 text-[0.6875rem] font-bold text-ink hover:border-teal hover:text-teal transition-all shadow-2xs cursor-pointer"
              title="이 브라우저에 임시 보관된 기안 목록을 조회하고 복구합니다"
            >
              <History className="h-3 w-3 text-teal" />
              <span>보관함</span>
            </button>
          </div>
          {/* 대체휴무 잔여 0일 시 상단 경고 뱃지 */}
          {(() => {
            const currentLType = String(values['leaveType'] || '').trim();
            const isSub = (linkCode === '휴가' || form?.code === '휴가') && (currentLType.includes('대체휴무') || currentLType === 'SUBSTITUTE');
            const subRem = Number(bal?.substituteHoliday?.remainingMin ?? 0);
            if (isSub && subRem <= 0) {
              return (
                <span className="rounded-lg bg-rose-50 px-2.5 py-1 text-[0.6875rem] font-bold text-rose-600 border border-rose-200 shadow-2xs animate-pulse">
                  잔여 대휴 0시간 (상신 불가)
                </span>
              );
            }
            return null;
          })()}
          {hasFormMasterUpdates && (
            <button
              type="button"
              onClick={handleApplyAllMasterUpdates}
              disabled={busy}
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500 hover:text-white px-3.5 py-1.5 text-[0.75rem] font-bold text-amber-700 dark:text-amber-400 transition-all shadow-2xs cursor-pointer animate-in fade-in"
              title="서식 마스터의 최신 변경사항(자동 계산 수식, 셀 병합, 열 구조 등)을 전체 표에 일괄 적용합니다. 이미 작성하신 내용은 안전하게 보존됩니다."
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>최신 서식 반영</span>
            </button>
          )}
          {!isResubmit && (
            <button
              type="button"
              onClick={onSaveDraft}
              disabled={busy || !canCreate}
              className="rounded-lg border border-border px-3.5 py-1.5 text-[0.75rem] font-bold text-ink2 hover:bg-panel-alt transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              임시저장
            </button>
          )}
          {(() => {
            const currentLType = String(values['leaveType'] || '').trim();
            const isSub = (linkCode === '휴가' || form?.code === '휴가') && (currentLType.includes('대체휴무') || currentLType === 'SUBSTITUTE');
            const subRem = Number(bal?.substituteHoliday?.remainingMin ?? 0);
            const isBlockedBySub = isSub && subRem <= 0;

            return (
              <button
                type="button"
                onClick={onSubmit}
                disabled={busy || !canCreate || isBlockedBySub}
                title={isBlockedBySub ? '보유하신 잔여 대체휴무가 없어 상신할 수 없습니다.' : undefined}
                className={`rounded-lg px-4 py-1.5 text-[0.78125rem] font-bold text-white transition-colors shadow-xs ${
                  isBlockedBySub
                    ? 'bg-gray-400 cursor-not-allowed opacity-60'
                    : 'bg-teal hover:bg-teal-dark disabled:opacity-40 disabled:cursor-not-allowed'
                }`}
              >
                {busy ? '상신 중...' : isResubmit ? '재상신' : '상신 발송'}
              </button>
            );
          })()}
        </div>
      </header>

      {/* 에러 메시지 팝업 바 */}
      {error && (
        <div className="flex items-center justify-between bg-rose-500/10 border-b border-rose-500/30 px-6 py-2 text-[0.75rem] font-bold text-rose-600">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
            {dupDoc && (
              <button type="button" onClick={() => setDupPreviewId(dupDoc.id)} className="ml-1 shrink-0 underline underline-offset-2 hover:text-rose-800">
                신청한 문서 보기{dupDoc.docNo ? ` (${dupDoc.docNo})` : ''}
              </button>
            )}
          </span>
          <button type="button" onClick={() => setError('')} className="text-rose-500 hover:text-rose-700">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {dupPreviewId && (
        <RelatedDocDetailModal docId={dupPreviewId} onClose={() => setDupPreviewId(null)} title="같은 날 신청한 문서" closeLabel="닫기" />
      )}
      {/* 기안 워크스페이스 본문 메인 레이아웃 (세로 완전 분리: 좌측 #878d90 공문서 캔버스 + 우측 세로 고정 결재선 사이드바) */}
      <div className="flex flex-1 w-full bg-[#878d90] min-h-[calc(100vh-3.3125rem)]">
        {/* 중앙 A4 문서 캔버스 (배경색 #878d90으로 백색 A4 용지와 완벽한 대비 및 세로 스크롤) */}
        <div className="flex-1 min-w-0 px-4 sm:px-8 py-8 overflow-y-auto flex flex-col items-center bg-[#878d90] transition-colors">
          {cancelTargetDoc && (
            <div className="mx-auto mb-5 w-full max-w-[50rem] rounded-xl border border-rose-500/40 bg-rose-50/95 p-4 text-[0.75rem] text-rose-950 shadow-md backdrop-blur-xs flex items-center justify-between animate-fade-in">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold text-[0.8125rem] text-rose-700 dark:text-rose-400">
                    [결재 취소 신청 모드] 대상 원문서: {cancelTargetDoc.title} ({cancelTargetDoc.docNo})
                  </div>
                  <div className="text-[0.71875rem] text-rose-800/90 dark:text-rose-300 mt-1 leading-relaxed">
                    본 문서는 기결재 완료된 원문서의 효력을 취소하기 위한 취소 기안입니다.
                    최종 결재 완료 시 원문서 상태는 <strong className="font-extrabold text-rose-600 underline">&apos;취소완료&apos;</strong>로 전이되며, 연동된 휴가 차감 일수 환원 및 캘린더 일정/휴가중 상태가 즉시 자동 취소됩니다.
                  </div>
                </div>
              </div>
            </div>
          )}
          {isOvertimeAutoFill && /^\d{4}-\d{2}-\d{2}$/.test(String(values['workDate'] ?? '')) && (
            <OvertimeAutoFill workDate={String(values['workDate'])} values={values} setVals={setVals} onFill={setOvertimeFill} />
          )}
          {sheetHoliday.banner}
          <ApprovalDraftDocumentSheet
            form={docForm}
            titleMode={editDoc ? editDoc.titleMode : TITLE_MODE_JOB_TITLE}
            company={company}
            sheetHasLogo={sheetHasLogo(sheetTpl?.sheet)}
            docCode={code}
            me={me}
            title={title}
            setTitle={setTitle}
            values={values}
            setVals={setVals}
            amount={amount}
            setAmount={setAmount}
            securityLevel={securityLevel}
            setSecurityLevel={setSecurityLevel}
            visibility={visibility}
            setVisibility={setVisibility}
            preservationPeriod={preservationPeriod}
            setPreservationPeriod={setPreservationPeriod}
            isPostApproval={isPostApproval}
            setIsPostApproval={setIsPostApproval}
            isPostApprovalSystemEnabled={isPostApprovalSystemEnabled}
            postApprovedAt={postApprovedAt}
            setPostApprovedAt={setPostApprovedAt}
            postApprovedBy={postApprovedById}
            setPostApprovedBy={setPostApprovedById}
            postApprovalActionTaken={postApprovalActionTaken}
            setPostApprovalActionTaken={setPostApprovalActionTaken}
            postApprovalNecessity={postApprovalNecessity}
            setPostApprovalNecessity={setPostApprovalNecessity}
            steps={steps}
            recipients={recipients}
            attachments={attachments}
            setAttachments={setAttachments}
            attachmentRetention={attachmentRetention}
            setAttachmentRetention={setAttachmentRetention}
            relatedDocs={relatedDocs}
            setRelatedDocs={setRelatedDocs}
            setShowRelatedModal={setShowRelatedModal}
            onFileUpload={handleFilesUpload}
            uploading={uploading}
            leaveBalance={bal}
            holidays={holidayList}
            editDocNo={editDoc?.docNo}
            lastSavedAt={autosavedAt}
            onStampTableClick={() => setLineModalOpen(true)}
            sheetBody={
              sheetKindUnknown ? (
                <div className="py-16 text-center text-[0.8125rem] text-ink3">
                  {sheetKindUnknown === 'loading' ? (
                    '서식을 불러오는 중…'
                  ) : (
                    <>
                      서식 정보를 읽지 못했습니다. 통신이 잠깐 끊겼을 수 있습니다. 계속되면 관리자에게 알려 주세요.
                      <button
                        type="button"
                        onClick={() => {
                          void sheetHeadsQuery.refetch();
                          void sheetSwitchQuery.refetch();
                        }}
                        className="mx-auto mt-3 block rounded-lg border border-border bg-panel px-4 py-1.5 text-[0.75rem] font-semibold text-ink hover:bg-bg"
                      >
                        다시 읽기
                      </button>
                    </>
                  )}
                </div>
              ) : form && sheetVersion !== null ? (
                (slots) => (
                <SheetDraftForm
                  formId={form.id}
                  version={sheetVersion}
                  values={values}
                  onFields={(fields) => {
                    // 시트 휴가원 — 창에서 고른 값(반차 단위·반반차 시작·일수 등)은 시트에 칸이 없어도 문서 값으로 남긴다
                    setVals(leavePicked ? { ...fields, ...leaveDocExtras(leavePicked) } : fields);
                    // 금액키 칸 → 문서 금액(결재선 규칙의 금액 조건이 읽음)
                    if (fields.amount !== undefined) setAmount(fields.amount.replace(/[^0-9.-]/g, ''));
                  }}
                  onIssues={(cells) => (sheetIssuesRef.current = cells)}
                  onRequired={(labels) => (sheetRequiredRef.current = labels)}
                  onFormulaErrors={(labels) => (sheetFormulaErrorsRef.current = labels)}
                  relatedSources={relatedSources}
                  searchSource={searchSource}
                  systemValues={sheetSystemValues}
                  // 휴일근무 — 출근·퇴근 시각·근무 시간은 근태 기록에서만(고칠 수 없음), 받아 오면 칸에 다시 넣는다
                  lockedNames={sheetHoliday.lockedNames}
                  systemKey={sheetSystemKey}
                  pickers={
                    isSheetLeave
                      ? {
                          names: LEAVE_PICKER_NAMES,
                          open: () => setLeavePickerOpen(true),
                          placeholder: '눌러서 사용기간·휴가 구분을 고르세요',
                          // 기존 양식 휴가원과 같은 표시 — 사용기간에 요일과 시각까지
                          labels: values['period']
                            ? { period: `${rangeLabel(String(values['period']), String(values['period__end'] || values['period']))} · ${String(values['startTime'] ?? '')}~${String(values['endTime'] ?? '')}` }
                            : undefined,
                        }
                      : undefined
                  }
                  // 문서 항목 칸(제목·보존연한·공개범위) — 문서 머리와 같은 값을 시트 칸에서 쓴다
                  docFields={{ title, preservationPeriod, visibility }}
                  onDocField={(p) => {
                    if (p.title !== undefined) setTitle(p.title);
                    if (p.preservationPeriod !== undefined) setPreservationPeriod(p.preservationPeriod);
                    if (p.visibility !== undefined) setVisibility(p.visibility === '비공개' ? '비공개' : '부서');
                  }}
                  // 카드 이용내역 엑셀을 올리는 서식(법인카드·개인 경비) — 카드사 열 제목을 표 머리글에 맞춘다
                  xlsxAliases={listXlsxAliasesOf(form)}
                  // 문서 머리를 시트에 넣은 서식 — 결재란(누르면 결재선 편집)·로고·기안자 서명
                  slots={slots}
                  draftInfo={{
                    drafter: [me.name, me.position].filter(Boolean).join(' '),
                    dept: me.dept ?? '',
                    // 문서 머리와 같은 모양·문구
                    date: korDateText(new Date()),
                    docNo: editDoc?.docNo ?? '(작성 완료 시 자동 발번)',
                    completedDate: '',
                    formTitle: form.docTitle || form.name,
                  }}
                />
                )
              ) : undefined
            }
          />
        </div>

      </div>

      {/* 결재선·수신처 편집 모달 */}
      {lineModalOpen && (
        <DraftApprovalLineModal stepCount={steps.length} onClose={() => setLineModalOpen(false)}>
          <ApprovalLineBuilder
            steps={steps}
            onChange={setSteps}
            drafterId={me.id}
            docType={code}
            linkType={linkCode !== code ? linkCode : null}
            amount={amountNum}
            docData={values}
            isAgreementEnabled={isAgreementEnabled}
            bottomSlot={
              <DraftRecipientSection
                recipients={recipients}
                setRecipients={setRecipients}
                org={org}
              />
            }
          />
        </DraftApprovalLineModal>
      )}

      {/* 시트 휴가원 — 사용기간 및 휴가 정보 선택 창 */}
      {leavePickerOpen && (
        <LeavePeriodPicker
          initial={{
            from: String(values['period'] ?? ''),
            to: String(values['period__end'] || values['period'] || ''),
            pick: values['period'] ? pickOfDocValues(values, leaveDay) : null,
          }}
          day={leaveDay}
          holidays={holidayList}
          balance={{
            annualDays: Number(bal?.available ?? bal?.remaining ?? 0),
            annualGranted: Number(bal?.grant ?? 0),
            annualUsed: Number(bal?.used ?? 0),
            substituteMin: Number(bal?.substituteHoliday?.remainingMin ?? 0),
            substituteTotalMin: Number(bal?.substituteHoliday?.totalMin ?? 0),
            substituteUsedMin: Number(bal?.substituteHoliday?.usedMin ?? 0),
          }}
          onClose={() => setLeavePickerOpen(false)}
          onApply={(v) => {
            setVals(leaveDocExtras(v));
            setLeavePickerOpen(false);
          }}
        />
      )}

      {/* 상신 전 확인창 */}
      {showSubmitConfirm && (
        <DraftSubmitConfirmDialog
          docTitle={title}
          formName={form?.name || code}
          steps={steps}
          drafterId={me.id}
          recipients={recipients}
          attachmentCount={attachments.length}
          relatedDocCount={relatedDocs.length}
          visibility={visibility}
          securityLevel={securityLevel}
          isPostApproval={isPostApprovalSystemEnabled && isPostApproval}
          isResubmit={isResubmit}
          busy={busy}
          nameOf={nameOfUser}
          posOf={posOfUser}
          onEditLine={() => { setShowSubmitConfirm(false); setLineModalOpen(true); }}
          onCancel={() => setShowSubmitConfirm(false)}
          onConfirm={() => void confirmSubmit()}
        />
      )}

      {/* 다이얼로그 모달 모음 */}
      {showConfirmClose && (
        <DraftConfirmDialog
          title="작성 취소 확인"
          description={<>입력한 내용이 있습니다.<br />작성 중인 내용을 저장하고 이동하시겠습니까?</>}
          confirmLabel="저장 후 이동"
          onConfirm={async () => {
            /**
             * **저장 조건을 먼저 확인한다.**
             *
             * 임시저장 버튼은 `validate(false)` 를 거쳐 "제목을 입력하세요"를 띄우는데,
             * 이 경로는 그걸 건너뛰고 곧장 저장을 시도했다. 제목이 없으면 저장이 실패하고
             * 아무 안내도 없이 화면만 그대로 있어 **"눌러도 아무 일이 없다"** 로 보였다.
             */
            const err = validate(false);
            if (err) {
              setShowConfirmClose(false);
              setError(err);
              return;
            }
            try {
              await persistDraft();
              clearAutosave();
              setShowConfirmClose(false);
              navigate('/gw/approval');
            } catch (e) {
              // 저장이 실패하면 이동하지 않는다. 원인을 화면에 남긴다.
              setShowConfirmClose(false);
              setError(e instanceof Error ? e.message : String(e));
            }
          }}
          onDiscard={() => {
            clearAutosave();
            navigate('/gw/approval');
          }}
          discardLabel="저장 없이 이동"
          onCancel={() => setShowConfirmClose(false)}
          disabled={busy}
        />
      )}


      {showAutosaveRecoverModal && (
        <DraftConfirmDialog
          title="작성 중이던 문서 복구"
          description={
            <>
              이전에 작성 중이던 임시 저장 문서가 존재합니다.<br />
              <strong>서식: {autosaveFormName}</strong><br /><br />
              작성 중이던 내용을 불러오시겠습니까?
            </>
          }
          confirmLabel="내용 불러오기"
          onConfirm={() => {
            if (pendingAutosaveData) {
              const data = pendingAutosaveData;
              if (!editDoc && data.code) { setCode(data.code); setCompany(parseCompany(data.company)); }
              setTitle(data.title || '');
              setValues(data.values || {});
              setAmount(data.amount || '');
              if (data.securityLevel) setSecurityLevel(data.securityLevel);
              if (data.visibility) setVisibility(data.visibility === '비공개' ? '비공개' : '부서');
              if (data.preservationPeriod) setPreservationPeriod(data.preservationPeriod);
              if (data.attachments) setAttachments(data.attachments);
              if (data.recipients) setRecipients(data.recipients);
              if (data.relatedDocs) setRelatedDocs(data.relatedDocs);
              if (data.steps) setSteps(data.steps);
              if (data.isPostApproval !== undefined) setIsPostApproval(Boolean(data.isPostApproval));
              if (data.postApprovalActionTaken !== undefined) setPostApprovalActionTaken(data.postApprovalActionTaken || '');
              if (data.postApprovalNecessity !== undefined) setPostApprovalNecessity(data.postApprovalNecessity || '');
              if (data.postApprovedAt !== undefined) setPostApprovedAt(data.postApprovedAt || '');
              if (data.postApprovedById !== undefined) setPostApprovedById(data.postApprovedById || '');
              // 닫힌 탭의 보관본을 불러왔으면 이 탭 키로 옮긴다 — 이후 자동보관이 이어지고, 보관함에 중복으로 남지 않는다.
              const source = bootDraftRef.current;
              if (source && source.draftKey !== draftKey) {
                try {
                  localStorage.setItem(draftKey, JSON.stringify(data));
                  localStorage.removeItem(source.draftKey);
                } catch { /* 옮기지 못해도 원본은 보관함에 남는다 */ }
              }
            }
            setShowAutosaveRecoverModal(false);
            setPendingAutosaveData(null);
          }}
          onCancel={() => {
            // 취소 클릭 시 데이터를 절대 삭제하지 않고 모달만 닫음 (우측 상단 [보관함]에 항상 보존)
            setShowAutosaveRecoverModal(false);
            setPendingAutosaveData(null);
          }}
        />
      )}

      {/* 로컬 임시 보관함 기록 조회 및 실시간 미리보기(Preview) 2열 모달 */}
      {showBackupHistoryModal && (() => {
        const activeKey = (selectedBackupKey && backups.some((b) => b.key === selectedBackupKey))
          ? selectedBackupKey
          : (backups[0]?.key ?? null);
        const selectedBackup = backups.find((b) => b.key === activeKey) ?? null;

        const handleDeleteBackup = (e: React.MouseEvent, key: string) => {
          e.stopPropagation();
          if (!window.confirm('이 보관 기록을 삭제하시겠습니까?')) return;
          if (key.startsWith('draft_autosave_')) {
            localStorage.removeItem(key);
            localStorage.removeItem(key.replace('draft_autosave_', 'draft_autosave_active_'));
          } else {
            try {
              const raw = localStorage.getItem(HISTORY_KEY);
              if (raw) {
                const arr = JSON.parse(raw);
                const filtered = arr.filter((x: any) => (x.id || `hist_${x.timestamp}`) !== key);
                localStorage.setItem(HISTORY_KEY, JSON.stringify(filtered));
              }
            } catch {}
          }
          if (selectedBackupKey === key) {
            setSelectedBackupKey(null);
          }
          setBackupHistoryVersion((v) => v + 1);
        };

        const selectedForm = forms.find((f) => f.code === selectedBackup?.code);

        const previewDoc: ApprovalDoc | null = selectedBackup?.data ? {
          id: selectedBackup.key,
          docNo: editDoc?.docNo || '(임시 보관본)',
          docType: selectedBackup.data.code || '기안',
          status: '임시저장',
          title: selectedBackup.data.title || '(제목 없음)',
          drafterId: me.id,
          drafterName: me.name,
          drafterSignType: me.signType,
          drafterSignUrl: me.signUrl,
          drafterSealUrl: me.sealUrl,
          drafterDept: me.dept || '',
          drafterPos: me.position || '',
          securityLevel: selectedBackup.data.securityLevel || '일반',
          visibility: selectedBackup.data.visibility === '비공개' ? '비공개' : '부서',
          preservationPeriod: selectedBackup.data.preservationPeriod || '5년',
          createdAt: new Date(selectedBackup.timestamp).toISOString(),
          updatedAt: new Date(selectedBackup.timestamp).toISOString(),
          steps: (selectedBackup.data.steps || []).map((s: any, idx: number) => ({
            seq: s.seq ?? idx + 1,
            kind: s.kind || s.type || '결재',
            approverId: s.approverId || s.userId || '',
            decision: s.decision || '대기',
            comment: s.comment || '',
            ...s,
          })),
          body: selectedBackup.data.values?.[documentBodyKeyOf(selectedForm?.fields)] || '',
          fieldValues: selectedBackup.data.values || {},
          form: (selectedBackup.data.code === '휴가' || selectedBackup.data.values?.leaveType) ? {
            leaveType: selectedBackup.data.values?.leaveType || '연차',
            startDate: selectedBackup.data.values?.period || '',
            endDate: selectedBackup.data.values?.period__end || '',
            days: Number(selectedBackup.data.values?.['period__days']) || 1,
            substituteId: selectedBackup.data.values?.substituteId || '',
            emergencyContact: selectedBackup.data.values?.emergencyContact || '',
            reason: selectedBackup.data.values?.[documentBodyKeyOf(selectedForm?.fields)] || '',
          } : undefined,
          amount: selectedBackup.data.amount ? Number(selectedBackup.data.amount) : undefined,
          attachments: selectedBackup.data.attachments || [],
          recipients: selectedBackup.data.recipients || [],
          relatedDocs: selectedBackup.data.relatedDocs || [],
          isPostApproval: selectedBackup.data.isPostApproval,
          postApprovalActionTaken: selectedBackup.data.postApprovalActionTaken,
          postApprovalNecessity: selectedBackup.data.postApprovalNecessity,
          postApprovedAt: selectedBackup.data.postApprovedAt,
          postApprovedById: selectedBackup.data.postApprovedById,
        } as unknown as ApprovalDoc : null;

        return (
          // 바깥(어두운 배경)을 누르면 닫는다 — 안에서 끌다 밖에서 놓은 경우는 빼려고 mousedown 대상으로 판단
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-5 animate-in fade-in duration-150"
            onMouseDown={(e) => { if (e.target === e.currentTarget) setShowBackupHistoryModal(false); }}
          >
            <div className="w-full max-w-6xl rounded-2xl bg-white shadow-2xl border border-border flex flex-col h-[90vh] max-h-[56.25rem] overflow-hidden">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-panel shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-soft text-teal">
                    <History className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-[0.9375rem] font-bold text-ink flex items-center gap-2">
                      로컬 임시 보관함
                      <span className="text-[0.6875rem] font-normal px-2 py-0.5 rounded-full bg-teal/10 text-teal">
                        총 {backups.length}개 기록
                      </span>
                    </h3>
                    <p className="text-[0.71875rem] text-ink3">저장된 작업 이력을 실제 결재 문서 양식으로 확인하고 원하는 버전을 복구합니다.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBackupHistoryModal(false)}
                  className="p-1.5 text-ink3 hover:bg-panel-alt rounded-lg cursor-pointer transition-colors"
                  title="닫기"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Modal Body: 2 Columns */}
              {backups.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-12 text-center text-ink3 bg-panel-alt/20">
                  <History className="h-12 w-12 text-ink3/40 mb-3" />
                  <p className="text-[0.875rem] font-bold text-ink">저장된 로컬 보관 기록이 없습니다.</p>
                  <p className="text-[0.75rem] text-ink3 mt-1">기안을 작성하시면 최소 1분 주기 및 변경 시점에 자동으로 안전하게 보관됩니다.</p>
                </div>
              ) : (
                <div className="flex-1 flex min-h-0 overflow-hidden divide-x divide-border">
                  {/* Left Column: Version History List (w-80) */}
                  <div className="w-72 sm:w-80 shrink-0 flex flex-col bg-panel/20 overflow-hidden">
                    <div className="p-3 border-b border-border/80 bg-panel/60 text-[0.71875rem] font-bold text-ink3 flex items-center justify-between">
                      <span>버전 타임라인</span>
                      <span>최근 20개</span>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                      {backups.map((b) => {
                        const isSelected = b.key === activeKey;
                        const formTitle = forms.find((f) => f.code === b.code)?.name || b.code;
                        const stamp = b.timestamp
                          ? new Intl.DateTimeFormat('ko-KR', {
                              timeZone: 'Asia/Seoul',
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            }).format(b.timestamp)
                          : '알 수 없음';

                        return (
                          <div
                            key={b.key}
                            onClick={() => setSelectedBackupKey(b.key)}
                            className={`p-3 rounded-xl border transition-all cursor-pointer text-left relative group ${
                              isSelected
                                ? 'border-teal bg-teal/5 ring-1 ring-teal/30 shadow-xs'
                                : 'border-border bg-white hover:border-border-strong hover:bg-panel-alt/50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`rounded px-1.5 py-0.5 text-[0.625rem] font-bold ${
                                  isSelected ? 'bg-teal text-white' : 'bg-teal/10 text-teal'
                                }`}>
                                  {formTitle}
                                </span>
                                {b.tag && (
                                  <span className={`rounded px-1.5 py-0.5 text-[0.5625rem] font-bold ${
                                    b.tag === '현재 작성중'
                                      ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                                      : b.tag.includes('양식 변경')
                                      ? 'bg-amber-50 text-amber-600 border border-amber-200'
                                      : 'bg-gray-100 text-gray-600 border border-gray-200'
                                  }`}>
                                    {b.tag}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={(e) => handleDeleteBackup(e, b.key)}
                                className="p-1 rounded-md text-ink3 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                title="이 보관 기록 삭제"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className={`text-[0.78125rem] font-bold truncate mb-1 ${isSelected ? 'text-teal-dark' : 'text-ink'}`}>
                              {b.title || '(제목 없음)'}
                            </div>
                            <div className="flex items-center justify-between text-[0.6875rem] text-ink3 tabular-nums">
                              <span>{stamp}</span>
                              {isSelected && <ChevronRight className="h-3.5 w-3.5 text-teal" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Column: Exact Document View Canvas */}
                  {selectedBackup && previewDoc ? (
                    <div className="flex-1 flex flex-col min-w-0 bg-[#878d90] overflow-hidden">
                      {/* Top Action Header */}
                      <div className="px-5 py-3 border-b border-border bg-white flex items-center justify-between gap-3 shrink-0 shadow-xs z-10">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-soft text-teal shrink-0">
                            <Eye className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-[0.84375rem] font-bold text-ink flex items-center gap-2">
                              <span className="truncate">{selectedForm?.name || selectedBackup.code} 문서 미리보기</span>
                              <span className="text-[0.625rem] px-1.5 py-0.5 rounded bg-teal/10 text-teal font-semibold shrink-0">실제 서식 원본</span>
                            </div>
                            <div className="text-[0.6875rem] text-ink3 tabular-nums">
                              보관 시점: {new Intl.DateTimeFormat('ko-KR', {
                                timeZone: 'Asia/Seoul',
                                year: 'numeric',
                                month: '2-digit',
                                day: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              }).format(selectedBackup.timestamp)}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm('이 보관본의 내용을 현재 화면으로 불러오시겠습니까?\n(현재 화면의 입력값이 덮어써집니다)')) {
                              const data = selectedBackup.data;
                              if (data) {
                                if (!editDoc && data.code) { setCode(data.code); setCompany(parseCompany(data.company)); }
                                setTitle(data.title || '');
                                setValues(data.values || {});
                                setAmount(data.amount || '');
                                if (data.securityLevel) setSecurityLevel(data.securityLevel);
                                if (data.visibility) setVisibility(data.visibility === '비공개' ? '비공개' : '부서');
                                if (data.preservationPeriod) setPreservationPeriod(data.preservationPeriod);
                                if (data.attachments) setAttachments(data.attachments);
                                if (data.recipients) setRecipients(data.recipients);
                                if (data.relatedDocs) setRelatedDocs(data.relatedDocs);
                                if (data.steps) setSteps(data.steps);
                                if (data.isPostApproval !== undefined) setIsPostApproval(Boolean(data.isPostApproval));
                                if (data.postApprovalActionTaken !== undefined) setPostApprovalActionTaken(data.postApprovalActionTaken || '');
                                if (data.postApprovalNecessity !== undefined) setPostApprovalNecessity(data.postApprovalNecessity || '');
                                if (data.postApprovedAt !== undefined) setPostApprovedAt(data.postApprovedAt || '');
                                if (data.postApprovedById !== undefined) setPostApprovedById(data.postApprovedById || '');
                              }
                              setShowBackupHistoryModal(false);
                            }
                          }}
                          className="rounded-lg bg-teal hover:bg-teal-dark text-white px-4 py-2 text-[0.75rem] font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          이 버전 불러오기
                        </button>
                      </div>

                      {/* Actual Document View Sheet inside Canvas */}
                      <div className="flex-1 overflow-auto px-4 sm:px-6 py-6 flex">
                        <div className="mx-auto shrink-0 shadow-xl rounded-sm overflow-hidden bg-white border border-black/10 self-start">
                          <ApprovalDocumentView
                            doc={previewDoc}
                            formOverride={selectedForm}
                            currentUser={{ id: me.id, dept: me.dept }}
                            isPreview={true}
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-ink3 bg-panel-alt/30">
                      <FileText className="h-10 w-10 text-ink3/40 mb-2" />
                      <p className="text-[0.8125rem] font-medium">좌측 목록에서 보관 기록을 선택하세요.</p>
                      <p className="text-[0.71875rem] text-ink3/80 mt-0.5">실제 결재 문서와 100% 동일한 양식으로 미리 볼 수 있습니다.</p>
                    </div>
                  )}
                </div>
              )}

              {/* Modal Footer */}
              <div className="px-6 py-3 border-t border-border bg-panel flex items-center justify-between shrink-0">
                <p className="text-[0.71875rem] text-ink3 hidden sm:block">
                  ※ [이 버전 불러오기]를 누르면 현재 화면의 내용이 선택한 보관본으로 교체됩니다.
                </p>
                <button
                  type="button"
                  onClick={() => setShowBackupHistoryModal(false)}
                  className="rounded-lg border border-border px-4 py-1.5 text-[0.75rem] font-bold text-ink hover:bg-panel-alt transition-colors cursor-pointer ml-auto"
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        );
      })()}


      {showRelatedModal && (
        <RelatedDocSearchModal
          userId={me.id}
          userDept={me.dept}
          userDeptId={userDeptId}
          selectedDocIds={relatedDocs.map((x) => x.docId)}
          onSelect={(selectedList) => {
            // 관련 기결재 문서 참조 링크 연동 (중복 저장 방지를 위해 첨부파일 복사는 수행하지 않음)
            setRelatedDocs((prev) => {
              const existingIds = new Set(prev.map((x) => x.docId));
              const newItems = selectedList.filter((x) => !existingIds.has(x.docId));
              return [...prev, ...newItems];
            });
            
            setShowRelatedModal(false);
          }}
          onClose={() => setShowRelatedModal(false)}
        />
      )}

      {/* 문서 찾아 가져오기 — 관련 문서로 걸지 않아도 값을 가져온다. [관련 문서로도 연결]이면 가져오기를 고른 뒤 건다 */}
      {importPick && (
        <RelatedDocSearchModal
          userId={me.id}
          userDept={me.dept}
          userDeptId={userDeptId}
          selectedDocIds={relatedDocs.map((x) => x.docId)}
          onSelect={() => {}}
          onImport={(doc, related, link) =>
            closeImportPick({
              id: doc.id,
              label: `${doc.docNo} ${doc.title}`,
              load: () => sourceValuesOf(doc),
              onImported: link ? () => setRelatedDocs((prev) => (prev.some((x) => x.docId === related.docId) ? prev : [...prev, related])) : undefined,
            })
          }
          onClose={() => closeImportPick(null)}
        />
      )}

      {/* 결재 양식 선택 모달 */}
      <DraftFormSelectModal
        open={showSelectModal && !cancelTargetDoc}
        onClose={() => setShowSelectModal(false)}
        onSelect={handleSelectNewForm}
        currentCode={code}
        currentCompany={company}
      />

      {/* 양식 변경 확인 다이얼로그 (작성 내용 보존 여부 선택) */}
      <FormChangeConfirmDialog
        open={showChangeConfirm}
        currentFormName={form?.name || code}
        onSaveAndChange={handleSaveAndChange}
        onDiscardAndChange={handleDiscardAndChange}
        onCancel={() => setShowChangeConfirm(false)}
        isSaving={isChangingFormSaving}
      />
    </div>
  );
}


