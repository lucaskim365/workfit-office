import { useAuthz } from '@/features/authz/useAuthz';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stepTitleOf } from '@/domain/approvalDoc/stampTitle';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { usePermission } from '@/features/auth/usePermission';
import { useApprovalForms } from '@/features/gw/useApprovalForms';
import type { ApprovalDoc, RelatedDoc } from '@/domain/approvalDoc/schema';
import { resolveSignatureSnapshot } from '@/domain/approvalDoc/signatureSnapshot';
import { getEffectiveRecipients } from '@/domain/approvalDoc/engine';
import { staleDocKeys } from '@/domain/approvalDoc/staleValues';
import { RESERVED_BODY_KEY, amountFieldOf, documentBodyKeyOf, type ApprovalForm, type FormField } from '@/domain/approvalForm/schema';
import { fieldText } from '@/modules/gw/approval/formFields';
import { SheetView, hasSealCell, resolveViewSheet } from '@/modules/gw/approval/formFields/SheetView';
import { approvedDateText, withOrderConfirmDate } from '@/modules/gw/approval/formFields/orderConfirm';
import { ApprovalStampTable } from './components/ApprovalStampTable';
import { ApprovalDocMetaTable, MetaRow } from './components/ApprovalDocMetaTable';
import logoImg from '@/assets/logo.png';
import { useUsers } from '@/features/user/useUsers';
import { approvalDocRepo } from '@/data/approvalDoc/approvalDoc.repo';
import { RelatedDocDetailModal } from './RelatedDocDetailModal';
import { ShieldAlert, Lock, AlertTriangle, RotateCcw } from 'lucide-react';
import { downloadFile } from '@/shared/lib/download';
import { useDocPostReads } from '@/features/gw/usePostReadShares';
import { useDocumentNotificationRead } from '@/features/notification/useDocumentNotificationRead';
import { SealFieldRow, SealMarkProvider } from './components/CompanySeal';
import { SheetDocView, isSheetDoc } from './sheetForm/SheetDocView';
import { sealTextOf } from '@/domain/approvalForm/headerItems';
import { isSealForm, sealMarkIdOf, stampTableShown } from '@/domain/approvalForm/seal';
import { docNoOf } from '@/domain/approvalDoc/docNo';
import { DEFAULT_LETTERHEAD, headerShown, stampTableInHeader, titleFieldOf, withBodyHeader } from '@/domain/approvalForm/headerItems';
import { parseVersionKey } from '@/domain/approvalForm/sheetVersion';
import { useFormVersionSheet } from '@/features/gw/useApprovalFormVersions';
import { SHEET_VERSION_KEY, VISIBILITY_LABEL, korDateText, sheetHasSeal, sheetHasSecret, type SheetSlots } from '@/domain/approvalForm/sheet/approvalSheet';
import { sheetHasLogo, sheetHeaderItems } from '@/domain/approvalForm/sheet/sheetHeader';
import { CompanyLetterhead, CompanyLetterheadBlock } from './components/CompanyLetterhead';
import { isLumefabDoc } from '@/domain/approvalDoc/company';
import { CompanyTopMark, SheetTopMark } from './components/CompanyTopMark';
import { DocTitleText } from './components/DocTitleText';
import { ScheduleChangeNotice } from './components/ScheduleChangeNotice';

let cachedLogoDataUrl: string | null = null;

/**
 * 결재 문서 보기 — 전통 기안문서 양식(우상단 결재란 도장 grid + A4 레이아웃).
 * 격식(문서명·맺음말)과 상세 필드는 결재서식(approvalForms) 정의로 동적 생성한다.
 * 인쇄 시 `.approval-print` 만 노출(index.css). 테마 무관 백지·흑자 고정.
 */

/** 서식 미로드/미정의 시 기본 격식 폴백. */
const FALLBACK_TITLE: Record<string, string> = {
  기안: '기 안 서',
  품의: '품 의 서',
  지출결의: '지 출 결 의 서',
  휴가: '휴 가 원',
  취소신청: '취 소 신 청 서',
};
const FALLBACK_CLOSING: Record<string, string> = {
  기안: '위와 같이 기안하오니 재가하여 주시기 바랍니다.',
  품의: '위와 같이 품의하오니 재가하여 주시기 바랍니다.',
  지출결의: '위와 같이 지출을 청구하오니 재가하여 주시기 바랍니다.',
  휴가: '위와 같이 휴가를 신청하오니 재가하여 주시기 바랍니다.',
  취소신청: '위와 같이 결재 취소를 신청하오니 재가하여 주시기 바랍니다.',
};

function korDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}


export function ApprovalDocumentView({
  doc,
  formOverride,
  currentUser,
  isPreview = false,
  external = false,
  viewToggle = !isPreview,
  onExternalViewChange,
  onSheetExportReady,
}: {
  doc: ApprovalDoc;
  formOverride?: ApprovalForm;
  currentUser?: { id: string; dept?: string };
  isPreview?: boolean;
  /** 처음에 거래처용 모양으로 연다 — 발주서 보관함(거래처로 보내는 발주서 화면·PDF) */
  external?: boolean;
  /** 위의 [내부용 | 거래처용] 전환 — 미리보기(관련 문서 창·결재 모니터 등)와 PDF 만들기용으로는 기본으로 끈다 */
  viewToggle?: boolean;
  /** 전환을 바꿨을 때 — 발주서 보관함이 PDF 를 같은 모양으로 만들려고 */
  onExternalViewChange?: (external: boolean) => void;
  /** 시트 서식 문서를 엑셀로 받는 함수(문서를 다 읽으면, 시트 문서가 아니면 null) — 화면의 [엑셀] 단추가 쓴다 */
  onSheetExportReady?: (fn: (() => Promise<void>) | null) => void;
}) {
  const org = useOrgTree();
  const { data: users = [] } = useUsers();
  const { data: forms = [] } = useApprovalForms();
  const [accessibleRelatedDocs, setAccessibleRelatedDocs] = useState<RelatedDoc[]>([]);
  const [activeRelatedDocId, setActiveRelatedDocId] = useState<string | null>(null);
  // 거래처용 모양 — 누구나 언제든(결재 중에도) 바꿔 본다. 다른 문서를 열면 그리기 전에 처음 모양으로
  const [view, setView] = useState({ docId: doc.id, base: external, external });
  if (view.docId !== doc.id || view.base !== external) setView({ docId: doc.id, base: external, external });
  const externalView = view.docId === doc.id && view.base === external ? view.external : external;
  const setExternalView = (on: boolean) => {
    setView({ docId: doc.id, base: external, external: on });
    onExternalViewChange?.(on);
  };

  useEffect(() => {
    if (!doc.relatedDocs || doc.relatedDocs.length === 0) {
      setAccessibleRelatedDocs([]);
      return;
    }
    let active = true;
    const checkPermissions = async () => {
      const results = await Promise.allSettled(
        doc.relatedDocs.map(async (rd) => {
          // B 문서를 get 해봄으로써 실제 열람 권한이 있는지 체크 (에러 시 rejected)
          await approvalDocRepo.get(rd.docId);
          return rd;
        })
      );
      if (!active) return;
      const filtered = results
        .filter((r): r is PromiseFulfilledResult<RelatedDoc> => r.status === 'fulfilled')
        .map((r) => r.value);
      setAccessibleRelatedDocs(filtered);
    };
    checkPermissions();
    return () => {
      active = false;
    };
  }, [doc.relatedDocs]);

  const [processedLogo, setProcessedLogo] = useState<string>(logoImg);

  useEffect(() => {
    if (cachedLogoDataUrl) {
      setProcessedLogo(cachedLogoDataUrl);
      return;
    }
    const img = new Image();
    img.src = logoImg;
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];
        if (r > 200 && g > 200 && b > 200 && a > 10) {
          data[i] = 0;
          data[i + 1] = 0;
          data[i + 2] = 0;
        }
      }
      ctx.putImageData(imgData, 0, 0);
      const dataUrl = canvas.toDataURL();
      cachedLogoDataUrl = dataUrl;
      setProcessedLogo(dataUrl);
    };
  }, []);

  const nameOf = (id: string) => {
    const u = org.userById(id) || users.find((x) => x.id === id);
    if (!u) return id;
    return u.status === '미사용' ? `${u.name}(퇴사)` : u.name;
  };
  const posOf = (id: string) => {
    const u = org.userById(id) || users.find((x) => x.id === id);
    return u?.position ?? '';
  };



  const { isAdmin, isExecutive: hasExecRole } = usePermission();
  // 사용자 정보 조회
  const userObj = currentUser?.id ? org.userById(currentUser.id) : null;
  const userPos = userObj?.position ?? '';
  const authz = useAuthz();
  const isExecutive = authz.active
    ? Boolean(authz.result.grants.get('approval.secure')?.all)
    : isAdmin ||
    hasExecRole ||
    ['대표이사', '상무', '상무이사', '전무', '부사장', '사장'].includes(userPos) ||
    userObj?.dept === '대표이사';

  /*
    후열(공람)로 전달받은 사람은 문서를 열람할 수 있다 — 공개 범위·보안 등급 무관.
    단, 서식의 보안 필드(isSecret)는 그대로 가린다(canViewSecret에 포함하지 않음).
    관리자가 일부러 보여 주려고 전달한 문서인데 "권한 없음"으로 막히던 논리 오류를 고친다.
    전임자 앞으로 전달된 건은 후임자도 본다(결재함 승계와 같은 규칙).
  */
  const postReadQuery = useDocPostReads(isPreview ? '' : doc.id);
  const isPostReadRecipient = Boolean(
    currentUser?.id &&
      (postReadQuery.data ?? []).some(
        (s) => s.toUserId === currentUser.id,
      ),
  );

  // 1단계: 문서 자체의 보안 등급(securityLevel) 및 공개 범위(visibility)에 따른 물리적 접근 차단 판별
  const canAccessDocument = (() => {
    if (isPreview) return true; // 미리보기 시에는 통과
    if (!currentUser?.id) return true; // 미리보기 등 유저 미지정 시 허용

    // 1. 문서 공식 관계자 여부 판별 (최우선순위)
    const isDrafter = doc.drafterId === currentUser.id;
    const isApprover = doc.steps.some((s) => s.approverId === currentUser.id);

    // 수신 부서 ID 혹은 부서명 교차 비교 지원
    const effectiveRecipients = getEffectiveRecipients(doc);
    const isRecipient = effectiveRecipients.some((r) => {
      if (r.id === currentUser.id) return true;
      if (r.id === userObj?.dept) return true;
      const userDeptObj = org.depts.find(d => d.name === userObj?.dept);
      if (userDeptObj && (r.id === userDeptObj.id || r.name === userDeptObj.name)) return true;
      return false;
    });

    // 시행 담당 부서 및 시행 부서원 여부 판별
    const isExecutor = doc.executionDepts?.some((d) => {
      if (d.id === userObj?.dept) return true;
      const userDeptObj = org.depts.find(dept => dept.name === userObj?.dept);
      if (userDeptObj && d.id === userDeptObj.id) return true;
      return false;
    }) || doc.executionsSnapshot?.some((s) => {
      if (s.deptId === userObj?.dept || s.deptName === userObj?.dept) return true;
      const userDeptObj = org.depts.find(dept => dept.name === userObj?.dept);
      if (userDeptObj && s.deptId === userDeptObj.id) return true;
      return false;
    });

    const isOfficialRelated = isDrafter || isApprover || !!isRecipient || !!isExecutor || isPostReadRecipient;

    // 공식 관계자(후열 전달받은 사람 포함) 및 후임자 승계자인 경우 등급/공개범위 무관 무조건 열람 가능 (제1순위)
    if (isOfficialRelated) return true;

    // 대표이사/상무이사 등 마스터 권한 소지 임원 (제2순위)
    if (isExecutive) return true;

    // 공개 범위 판별
    const vis = doc.visibility ?? '부서';
    // 비공개 문서인 경우 관계자/임원이 아니면 열람 불가 (제3순위)
    if (vis === '비공개') return false;

    // 부서공개 문서인 경우 소속 부서가 다르면 열람 불가 (제4순위)
    const myDeptObj = org.depts.find((d) => d.name === userObj?.dept);
    const myDeptId = myDeptObj?.id ?? '';
    const myDeptName = userObj?.dept ?? '';
    const drafterUser = org.userById(doc.drafterId);
    const drafterCurrentDeptName = drafterUser?.dept ?? '';
    const drafterCurrentDeptObj = org.depts.find((dept) => dept.name === drafterCurrentDeptName);
    const drafterCurrentDeptId = drafterCurrentDeptObj?.id ?? '';
    const docDeptId = doc.drafterDeptId || drafterCurrentDeptId;

    const isSameDept = docDeptId
      ? docDeptId === myDeptId
      : doc.drafterDept === myDeptName;
    if (!isSameDept) return false;

    // 물리적 보안등급 체크 (제5순위): 동일 부서원 중 일반 등급 문서만 열람 가능
    const secLevel = doc.securityLevel ?? '일반';
    if (secLevel === '일반') return true;

    return false; // 그 외 대외비/극비 문서는 관계자/임원이 아니므로 열람 불가
  })();



  // 2단계: 필드 단위 보안 마스킹 권한 판별 (canViewSecret)
  const [forceMaskMode, setForceMaskMode] = useState<boolean>(false);
  const canViewSecret = (() => {
    if (isPreview) return false; // 미리보기 모드에서는 기안자도 블러/마스킹된 모습 확인 가능하도록 false 반환
    if (!currentUser?.id) return true; // 권한 미전달 시 디폴트 노출 (미리보기 등)
    if (isExecutive) return true; // 대표이사/상무이사 100% 마스킹 해제 허용
    if (doc.status === '완료' && doc.drafterId === currentUser.id) return true; // 기안자 본인은 완료함 등 완결 상태일 때만 해제
    if (doc.steps.some((s) => s.approverId === currentUser.id && s.kind !== '참조')) return true; // 단순 참조 제외 승인 결재자
    return false;
  })();

  const isMaskingActive = !canViewSecret || forceMaskMode;


  const maskValue = (rawVal: string, isSecret?: boolean) => {
    if (!isSecret || !isMaskingActive) return rawVal;

    if (!rawVal || rawVal === '—') return '—';
    // 주민번호 패턴
    if (/^\d{6}[-s]?\d{7}$/.test(rawVal)) {
      return rawVal.replace(/^(\d{6})[-s]?\d{7}$/, '$1-*******');
    }
    // 금액/숫자 패턴
    if (!isNaN(Number(rawVal.replace(/[^0-9]/g, ''))) && rawVal.length > 2) {
      return '₩ ***,***,*** 원';
    }
    return '[보안 처리된 정보입니다]';
  };

  // 기안자 스냅샷 우선 조회 정의
  const drafterName = doc.drafterName || org.userById(doc.drafterId)?.name || doc.drafterId;
  const drafterPos = doc.drafterPos || org.userById(doc.drafterId)?.position || '';
  const drafterSignature = resolveSignatureSnapshot({
    signType: doc.drafterSignType,
    signUrl: doc.drafterSignUrl,
    sealUrl: doc.drafterSealUrl,
  });
  const drafterSeal = () => drafterSignature.url;
  const isDrafterSignature = () => drafterSignature.isSignature;




  const handlePreview = async (e: any, fileUrl: string, originalFileName: string) => {
    e.preventDefault();
    try {
      const lowercaseUrl = fileUrl.toLowerCase();
      const isPdfOrImage = lowercaseUrl.endsWith('.pdf') ||
        lowercaseUrl.endsWith('.png') ||
        lowercaseUrl.endsWith('.jpg') ||
        lowercaseUrl.endsWith('.jpeg') ||
        lowercaseUrl.endsWith('.gif');

      if (isPdfOrImage) {
        // PDF 또는 이미지의 경우 브라우저 렌더링(미리보기)을 위해 Blob fetch 방식을 활용해 우회
        const response = await fetch(fileUrl);
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

        const blob = await response.blob();
        let mimeType = blob.type;
        if (lowercaseUrl.endsWith('.pdf')) {
          mimeType = 'application/pdf';
        }

        const previewBlob = new Blob([blob], { type: mimeType });
        const previewUrl = window.URL.createObjectURL(previewBlob);
        window.open(previewUrl, '_blank');
      } else {
        // 엑셀 등 브라우저가 화면에 바로 열지 못하는 파일은 한글명 유지를 위해 다운로드 로직으로 우회연동
        await handleDownload(e, fileUrl, originalFileName);
      }
    } catch (err) {
      console.error('Failed to preview file via Blob fetch:', err);
      // 에러 발생 시 기존 window.open 폴백 처리
      window.open(fileUrl, '_blank');
    }
  };

  const handleDownload = async (e: any, fileUrl: string, originalFileName: string) => {
    e.preventDefault();
    await downloadFile(fileUrl, originalFileName);
  };



  // 시트 서식 문서 — 문서가 쓴 서식 버전의 시트에 든 문서 정보 칸(기안자·제목 등)은 머리에서 뺀다(겹치지 않게)
  const sheetVer = parseVersionKey(String(doc.fieldValues?.[SHEET_VERSION_KEY] ?? ''));
  const { data: sheetTpl } = useFormVersionSheet(sheetVer?.formId ?? null, sheetVer?.version ?? null);
  const headForm = withBodyHeader(formOverride ?? forms.find((f) => f.code === doc.docType), sheetHeaderItems(sheetTpl?.sheet));
  // 시트 문서는 기존 양식 항목을 그리지 않는다 — 기존 서식에 시트를 붙여도 항목 목록(옛 문서용)은 남아 있으므로
  const form = headForm && sheetVer ? { ...headForm, fields: [] } : headForm;
  // 서식 칸이 통째로 바뀌기 전에 낸 문서 — 지금 서식의 칸을 끼워 넣지 않고 낸 그대로(본문만) 보여 준다(시트 문서는 해당 없음)
  const oldShape = staleDocKeys(form?.fields, doc).length > 0;
  const docTitle = form?.docTitle || form?.name || FALLBACK_TITLE[doc.docType] || doc.docType;
  // 거래처용 모양 — 상단 바·문서 정보·제목·결재란·첨부·관련 문서·맺음말·기안일·기안자 서명과 '대외 문서에서 숨김' 항목을 뺀다
  const externalDoc = externalView;
  // '문서제목' 칸은 문서 제목을 보여 준다
  const titleField = titleFieldOf(form?.fields);
  const viewValues = titleField ? { ...doc.fieldValues, [titleField.key]: doc.title } : doc.fieldValues;
  const showDocTitle = headerShown(form, 'docTitle');
  /** 문서 머리가 모두 시트 안이고 위에 안내 띠도 없음 — 시트를 띄우지 않아 맨 위 로고 줄이 기존 상단 바 자리에 붙게 */
  const sheetOnlyHead =
    !isLumefabDoc(doc) && !headerShown(form, 'topBar') && !showDocTitle && !stampTableInHeader(form) && !headerShown(form, 'drafter') &&
    !doc.cancelTargetDocId && doc.status !== '취소완료' && doc.status !== '회수' && !doc.isPostApproval;

  const closing = (form?.closing !== undefined && form?.closing !== null)
    ? form.closing
    : (FALLBACK_CLOSING[doc.docType] || '위와 같이 상신하오니 재가하여 주시기 바랍니다.');
  const amountField = form ? amountFieldOf(form) : undefined;
  // 'body' 키를 표 등 다른 종류가 쓰는 서식은 본문이 별도 키에 있다(그 전에 상신된 문서의 doc.body 에 섞여 들어간 표 데이터는 본문으로 보이지 않게 한다)
  const bodyKey = documentBodyKeyOf(form?.fields);
  // 시트 서식 문서 — 본문은 시트 안에 있으므로 따로 그리지 않는다
  const sheetDoc = isSheetDoc(doc.fieldValues);
  const bodyText =
    bodyKey === RESERVED_BODY_KEY
      ? doc.body || (oldShape ? String(doc.fieldValues?.[RESERVED_BODY_KEY] ?? '') : '')
      : String(doc.fieldValues?.[bodyKey] ?? '');
  const amountLabel = amountField?.label ?? '금 액';
  const steps = useMemo(() =>
    [...(doc.steps || [])]
      .filter((s) => s.kind !== '참조')
      .sort((a, b) => a.seq - b.seq),
    [doc.steps]
  );

  interface LayoutBlock {
    type: 'table' | 'longtext' | 'table-field' | 'seal' | 'letterhead';
    section: string;
    fields: FormField[];
  }

  const { blocks, isAmountInDetails, effectiveFieldProps, longTextFields } = useMemo(() => {
    const act = (form?.fields ?? []).filter((f) => {
      if (oldShape || f.type === '안내문' || f.key.endsWith('__days')) return false;
      // 대외 문서에서 숨기기로 한 필드
      if (externalDoc && f.hideOnExternal) return false;
      if (f.visibleIf) {
        const parts = f.visibleIf.split(':');
        if (parts.length === 2) {
          const [condKey, condVal] = parts;
          if (String(doc.fieldValues[condKey] ?? '') !== condVal) {
            return false;
          }
        }
      }
      return true;
    });

    const isAmtIn = amountField ? act.some((f) => f.key === amountField.key) : false;
    const longTexts = act.filter((f) => f.type === '장문');

    const tabSelectorField = form?.fields.find((f) => f.type === '선택' && f.isTabSelector);
    const currentTabValue = tabSelectorField ? String(doc.fieldValues[tabSelectorField.key] ?? '') : '';
    const getEffectiveProps = (f: FormField) => {
      const isCommon = !f.visibleIf;
      const override: { width?: 'full' | 'half'; section?: string } =
        (isCommon && currentTabValue && f.tabOverrides?.[currentTabValue]) || {};
      return {
        width: (override.width ?? f.width) as 'full' | 'half',
        section: override.section ?? f.section,
      };
    };

    const blks: LayoutBlock[] = [];
    act.forEach((f) => {
      const { section: secName, width: fw } = getEffectiveProps(f);
      if (f.type === '직인') {
        blks.push({ type: 'seal', section: secName, fields: [f] });
        return;
      }
      if (f.type === '회사정보') {
        blks.push({ type: 'letterhead', section: secName, fields: [f] });
        return;
      }
      if (f.type === '장문') {
        blks.push({
          type: 'longtext',
          section: secName,
          fields: [f],
        });
      } else if (
        f.type === '표' ||
        (() => {
          const val = doc.fieldValues[f.key];
          return typeof val === 'string' && val.trim().startsWith('{') && val.includes('"cols"') && val.includes('"rows"');
        })()
      ) {
        const lastBlock = blks[blks.length - 1];
        if (
          lastBlock &&
          lastBlock.type === 'table-field' &&
          lastBlock.section === secName &&
          getEffectiveProps(lastBlock.fields[0]).width === 'half' &&
          fw === 'half' &&
          lastBlock.fields.length < 2
        ) {
          lastBlock.fields.push(f);
        } else {
          blks.push({
            type: 'table-field',
            section: secName,
            fields: [f],
          });
        }
      } else {
        const lastBlock = blks[blks.length - 1];
        if (lastBlock && lastBlock.type === 'table' && lastBlock.section === secName) {
          lastBlock.fields.push(f);
        } else {
          blks.push({
            type: 'table',
            section: secName,
            fields: [f],
          });
        }
      }
    });

    return {
      activeFields: act,
      blocks: blks,
      isAmountInDetails: isAmtIn,
      effectiveFieldProps: getEffectiveProps,
      longTextFields: longTexts,
    };
  }, [form, doc.fieldValues, amountField, externalDoc, oldShape]);

  useDocumentNotificationRead(currentUser?.id, !isPreview && canAccessDocument ? doc.id : undefined);

  // 시트 문서 엑셀 받기 — 파일 이름은 문서번호_제목.
  // 훅은 아래 '열람 권한 확인 중'·'열람 불가'로 일찍 돌아가는 줄보다 위에 둔다 — 권한이 뒤늦게 확인되면 훅 개수가 달라져 화면이 죽는다(후열로만 볼 수 있는 사람)
  const exportFileName = [docNoOf(doc), doc.title].filter(Boolean).join('_') || doc.id;
  const exportNameRef = useRef(exportFileName);
  exportNameRef.current = exportFileName;
  const onExportReadyForDoc = useCallback(
    (fn: ((fileName: string) => Promise<void>) | null) => onSheetExportReady?.(fn ? () => fn(exportNameRef.current) : null),
    [onSheetExportReady]
  );

  if (!canAccessDocument && postReadQuery.isLoading) {
    // 후열 전달 여부를 확인하기 전에 "열람 불가"를 잠깐 띄우지 않는다.
    return <div className="py-12 text-center text-[0.75rem] text-ink3">열람 권한 확인 중…</div>;
  }

  if (!canAccessDocument) {
    return (
      <div className="py-12 px-6 text-center space-y-3 bg-panel-alt/30 rounded-xl border border-dashed border-border-hi">
        <ShieldAlert size={36} className="mx-auto text-danger/80" />
        <div className="text-[0.875rem] font-bold text-ink">열람할 수 없는 보안 문서입니다.</div>
        <div className="text-[0.75rem] text-ink3 max-w-sm mx-auto leading-relaxed">
          본 문서는 <span className="font-semibold text-danger">[{doc.securityLevel ?? '대외비'}]</span> 보안 등급 문서로 지정되어 접근 권한이 제한되어 있습니다.
        </div>
      </div>
    );
  }

  let lastRenderedSection = '';

  const hasSecretFields = form?.fields.some(f => f.isSecret) || sheetHasSecret(sheetTpl?.sheet);

  // 직인 서식 — 옛 서식은 직인 항목, 시트 서식은 회사 직인 칸으로 안다(시트는 서식 항목이 비어 있음)
  const sealForm = isSealForm(form?.fields) || sheetHasSeal(sheetTpl?.sheet);
  // 직인 서식은 진행 중에만 결재란(완료되면 회사 직인), 일반 서식은 완료 문서에만 — [[seal]]
  const showStamp = !externalDoc && stampTableShown(doc.status, sealForm);
  const stampNode = (
    <div className="relative">
      <ApprovalStampTable steps={steps} nameOf={nameOf} posOf={posOf} titleOf={(s) => stepTitleOf(doc, s, org.userById(s.approverId) || users.find((x) => x.id === s.approverId))} isPostApproval={doc.isPostApproval} />
      {doc.status === '취소완료' && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="border-4 border-dashed border-red-600/80 text-red-600/90 font-black text-[1.25rem] tracking-[0.2em] px-4 py-1 rounded-xl rotate-[-12deg] bg-white/80 backdrop-blur-2xs shadow-sm">
            취소완료
          </div>
        </div>
      )}
    </div>
  );
  const drafterSignNode = (
    <div className="mt-1 flex items-center justify-center gap-1">
      기안자 <span className="mx-1 text-[0.875rem] font-bold tracking-[0.2em]">{drafterName}</span>
      {isDrafterSignature() ? (
        // 서명 모드
        drafterSeal() ? (
          // (1) 서명 이미지가 있는 경우: 붉은 원형 테두리 없이 글씨 "(인)"만 배치하여 그 위에 서명 이미지를 정중앙 오버레이
          <span className="relative inline-flex h-9 w-9 items-center justify-center select-none bg-white">
            <span className="text-[0.78125rem] font-bold text-[#c0392b] z-30 select-none">(인)</span>
            <img
              src={drafterSeal()}
              alt="서명"
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-full w-[5rem] max-w-none object-contain opacity-90 z-20 pointer-events-none mix-blend-multiply scale-125"
            />
          </span>
        ) : (
          // (2) 서명 이미지가 없는 경우 (폴백): 붉은 원 없이 '서명미등록' 가이드 표시
          <span className="relative inline-flex h-9 w-[3.75rem] items-center justify-center rounded border border-dashed border-danger/40 text-[0.625rem] font-bold text-danger/80 select-none">
            서명미등록
          </span>
        )
      ) : (
        // 도장 모드
        drafterSeal() ? (
          // (3) 도장 이미지가 있는 경우: (인) 표기 위에 등록 도장만 표시
          <span className="relative inline-flex h-[2.75rem] w-[2.75rem] items-center justify-center select-none bg-white">
            <span className="text-[0.78125rem] font-bold text-[#c0392b]/35 z-10 select-none">(인)</span>
            <img
              src={drafterSeal()}
              alt="인감"
              className="absolute inset-0 h-full w-full object-contain z-20 pointer-events-none"
            />
          </span>
        ) : (
          // (4) 도장 이미지가 없는 경우 (폴백): 붉은 원형 링 + 희미한 (인) 글씨 위에 이름을 비스듬히 겹쳐 출력
          <span className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#c0392b] select-none bg-white">
            <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[0.6875rem] font-bold text-[#c0392b]/35 z-10 select-none">(인)</span>
            <span className="absolute inset-0 flex items-center justify-center text-[0.5rem] font-bold text-danger/80 z-20 pointer-events-none rotate-[-15deg] select-none scale-105 bg-transparent">
              {drafterName}
            </span>
          </span>
        )
      )}
    </div>
  );
  // 첨부파일·수신처·관련 문서 — 거래처용 모양엔 수신처만(기존과 같음)
  const recipientsShown = getEffectiveRecipients(doc);
  const attachmentsShown = externalDoc ? [] : doc.attachments ?? [];
  const relatedShown = externalDoc ? [] : accessibleRelatedDocs;
  const hasExtras = attachmentsShown.length > 0 || recipientsShown.length > 0 || relatedShown.length > 0;
  // 수신처 이름 — 사람이면 직위를 붙인다('홍길동 · 개발팀' → '홍길동 과장 · 개발팀')
  const recipientName = (r: (typeof recipientsShown)[number]) => {
    const pos = r.type === 'user' ? org.users.find((x) => x.id === r.id)?.position : undefined;
    if (!pos) return r.name;
    const [name, ...dept] = r.name.split(' · ');
    return dept.length ? `${name} ${pos} · ${dept.join(' · ')}` : `${r.name} ${pos}`;
  };
  const extrasTh = 'w-[5rem] border border-[#bbb] bg-[#f2f2f2] px-2 py-1.5 text-left align-middle text-[0.6875rem] font-bold text-[#444]';
  const extrasTd = 'border border-[#bbb] px-2.5 py-1.5 text-left align-middle text-[#222]';
  // 공문(직인 서식)은 첨부·수신처를 인쇄·PDF 에서 뺀다(첨부는 본문 '붙임', 수신은 문서 머리의 '수신' 줄)
  const sealPrintHidden = sealForm ? ' print:hidden' : '';
  // 그러면 관련 문서도 없을 때 시트 안 자리 줄이 인쇄에서 빈 줄로 남는다 — 줄째 뺀다
  const extrasPrintHidden = sealForm && relatedShown.length === 0;
  const extrasBlock = (
    <>
      {attachmentsShown.length > 0 && (
        <table className={`mt-4 w-full border-collapse text-[0.75rem]${sealPrintHidden}`}>
          <tbody>
            <tr>
              <th className={extrasTh}>첨부파일</th>
              <td className={extrasTd}>
                <div className="space-y-1">
                  {attachmentsShown.map((file, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <a onClick={(e) => handlePreview(e, file.url, file.name)} className="font-semibold hover:underline text-[#222] cursor-pointer">
                        {file.name}
                      </a>
                      <button
                        onClick={(e) => handleDownload(e, file.url, file.name)}
                        className="text-[0.625rem] text-[#666] hover:text-teal underline cursor-pointer print:hidden bg-transparent border-none p-0 inline"
                      >
                        (다운로드)
                      </button>
                    </div>
                  ))}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      )}
      {recipientsShown.length > 0 && (
        <table className={`mt-2 w-full border-collapse text-[0.75rem]${sealPrintHidden}`}>
          <tbody>
            <tr>
              <th className={extrasTh}>수 신 처</th>
              <td className={extrasTd}>
                <div className="flex flex-wrap gap-x-2 gap-y-1">
                  {recipientsShown.map((r, idx) => (
                    <span key={r.id} className="font-semibold">
                      {recipientName(r)}
                      {idx < recipientsShown.length - 1 ? ',' : ''}
                    </span>
                  ))}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      )}
      {relatedShown.length > 0 && (
        <table className="mt-2 w-full border-collapse text-[0.75rem]">
          <tbody>
            <tr>
              <th className={extrasTh}>관련 문서</th>
              <td className={extrasTd}>
                <div className="space-y-1">
                  {relatedShown.map((rd) => (
                    <div key={rd.docId} className="flex items-center gap-2">
                      <span className="font-mono text-[0.6875rem] font-semibold text-[#008080]">[{rd.docNo}]</span>
                      <button
                        type="button"
                        onClick={() => !isPreview && setActiveRelatedDocId(rd.docId)}
                        className={`font-semibold text-ink2 text-left transition-colors ${isPreview ? 'cursor-default' : 'cursor-pointer text-[#008080] hover:underline hover:text-[#4ea8de]'}`}
                      >
                        {rd.title}
                      </button>
                      <span className="text-[0.6875rem] text-[#666]">({rd.docType} | {rd.drafterName})</span>
                    </div>
                  ))}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </>
  );
  // 엑셀로 받을 때 첨부·관련 문서 자리 글자 — 화면처럼 항목마다 한 줄
  const extrasText = [
    attachmentsShown.length ? `첨부파일: ${attachmentsShown.map((f) => f.name).join(', ')}` : '',
    recipientsShown.length ? `수신처: ${recipientsShown.map(recipientName).join(', ')}` : '',
    relatedShown.length ? `관련 문서: ${relatedShown.map((rd) => `[${rd.docNo}] ${rd.title}`).join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  // 문서 머리를 시트에 넣은 시트 서식 — 결재란·로고·기안자 서명 칸에 그릴 것
  const sheetSlots: SheetSlots = {
    approvalLine: showStamp ? stampNode : null,
    // 루미팹 문서는 로고 칸에 '루미팹' — 상단 바에는 그리지 않는다(아래 companyBar)
    logo: isLumefabDoc(doc) ? <CompanyTopMark company="lumefab" external={externalDoc} /> : <SheetTopMark fallbackSrc={processedLogo} external={externalDoc} />,
    letterhead: <CompanyLetterheadBlock config={DEFAULT_LETTERHEAD} />,
    drafterSign: drafterSignNode,
    extras: hasExtras ? extrasBlock : null,
  };

  // 엑셀로 받을 때 문서 머리 부품 칸 글자 — 결재란은 결재자·결과를 한 줄로
  const sheetSlotText = {
    approvalLine: showStamp
      ? steps
          .map((st) => {
            const who = [posOf(st.approverId), st.approverName || nameOf(st.approverId)].filter(Boolean).join(' ');
            const when = st.decidedAt ? ' ' + st.decidedAt.slice(5, 10).replace('-', '.') : '';
            return `${st.kind} ${who} (${st.decision}${when})`;
          })
          .join(' / ')
      : '',
    drafterSign: [drafterName, drafterPos].filter(Boolean).join(' '),
    extras: extrasText,
  };

  return (
    <SealMarkProvider markId={sealMarkIdOf(form?.fields)}>
      {/* 내부용 | 거래처용 — 거래처용은 거래처에 보내는 모양(인쇄·엑셀도 이 모양으로). 화면 전용 */}
      {viewToggle && (
        <div className="mx-auto mb-2 flex max-w-[50rem] flex-wrap items-center justify-end gap-2 print:hidden" onClick={(e) => e.stopPropagation()}>
          {externalView && <span className="rounded-md bg-panel/90 px-2 py-0.5 text-[0.65625rem] text-ink3">외부에 보내는 모양 — 결재란·문서 정보·첨부·맺음말과 '대외 문서에서 숨김' 항목이 빠집니다</span>}
          <div className="flex rounded-lg border border-border bg-panel-alt p-0.5">
            {([false, true] as const).map((on) => (
              <button
                key={String(on)}
                type="button"
                onClick={() => setExternalView(on)}
                className={`rounded-md px-2.5 py-0.5 text-[0.6875rem] font-bold ${externalView === on ? 'bg-panel text-teal shadow-xs' : 'text-ink3 hover:text-ink'}`}
              >
                {on ? '외부용' : '내부용'}
              </button>
            ))}
          </div>
        </div>
      )}
      {/* 보안 필드 안내 및 마스킹 토글 배너 (화면 전용, 인쇄 시 숨김) */}
      {hasSecretFields && (
        <div className="mx-auto mb-4 p-3 bg-amber-50 border border-amber-500/20 rounded-xl max-w-[50rem] flex items-center justify-between text-[0.71875rem] font-bold text-amber-800 print:hidden shadow-2xs">
          <div className="flex items-center gap-2">
            <Lock size={13} className="shrink-0 text-amber-700" />
            <span>
              {canViewSecret
                ? '귀하는 본 보안 문서의 공식 권한자(기안자/결재자)입니다.'
                : '본 문서에는 보안 규정에 의해 블러 처리된 항목이 포함되어 있습니다.'}
            </span>
          </div>
          {canViewSecret ? (
            <div className="flex items-center gap-2">
              <span className="text-[0.625rem] text-amber-700">타인에게 보이는 화면 비교:</span>
              <button
                type="button"
                onClick={() => setForceMaskMode(!forceMaskMode)}
                className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${forceMaskMode ? 'bg-amber-600' : 'bg-gray-300'
                  }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${forceMaskMode ? 'translate-x-4' : 'translate-x-0'
                    }`}
                />
              </button>
              <span className="text-[0.625rem] text-amber-800">{forceMaskMode ? '마스킹 켜짐' : '마스킹 꺼짐'}</span>
            </div>
          ) : (
            <span className="text-[0.625rem] text-amber-600 bg-white px-2 py-0.5 rounded border border-amber-500/20">열람 권한 없음</span>
          )}
        </div>
      )}

      {/* 문서 폭은 원본(800px) 고정 — 화면이 좁으면 줄이지 않고 바깥 칸에서 가로 스크롤 */}
      <div className="approval-print mx-auto bg-white px-8 py-7 text-[#1a1a1a] w-[50rem] shrink-0 shadow-xs box-border">

        {!externalDoc && (headerShown(form, 'topBar') || (isLumefabDoc(doc) && !sheetHasLogo(sheetTpl?.sheet))) && (
        <div className="mb-2 flex h-10 items-center justify-between border-b border-[#eee] pb-2">
          {isLumefabDoc(doc) ? (
            <CompanyTopMark company="lumefab" />
          ) : (
          <div className="flex items-center gap-2 h-full">
            <img src={processedLogo} alt="WorkFit Logo" className="h-6 w-auto object-contain" />
            <span className="text-[0.6875rem] font-semibold tracking-wide text-[#888] self-center">workfit 그룹웨어 · 전자결재</span>
          </div>
          )}
          <div className="text-[0.6875rem] text-[#888] self-center">{doc.docNo ? docNoOf(doc) : ''}</div>
        </div>
        )}

        {/* 결재 후 외근·출장 일정 변경 이력 */}
        <ScheduleChangeNotice docId={doc.id} />

        {/* 취소 기안 문서 안내 배너 */}
        {doc.cancelTargetDocId && (
          <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5 text-[0.75rem] text-rose-900 print:border-rose-300 print:text-black">
            <div className="flex items-center gap-2 font-bold text-rose-700 mb-1">
              <AlertTriangle size={15} className="shrink-0" />
              <span>[결재 취소 신청 문서]</span>
            </div>
            <div className="text-[0.71875rem] leading-relaxed text-[#444]">
              ※ 본 문서는 기결재 완료된 원문서(문서번호: <strong className="font-semibold text-rose-700">{doc.cancelTargetDocId}</strong>)의 결재 취소를 요청하는 취소 기안입니다.
              최종 결재 승인 시 원문서의 효력 및 연동(휴가 차감 일수 환원, 캘린더 일정 삭제, 메신저 상태 등)이 자동으로 취소 처리됩니다.
            </div>
          </div>
        )}

        {/* 취소 완료된 원문서 안내 배너 */}
        {doc.status === '취소완료' && (
          <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-[0.75rem] text-rose-900 print:border-rose-300 print:text-black">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-rose-700">
                <AlertTriangle size={15} className="shrink-0" />
                <span>[취소 완료된 결재 문서]</span>
              </div>
              <span className="text-[0.6875rem] font-semibold text-rose-600">
                취소 승인 일시: {korDate(doc.cancelledAt)}
              </span>
            </div>
            <div className="text-[0.71875rem] leading-relaxed text-[#444] mt-1">
              본 문서는 취소 결재({doc.cancelledByDocId ? `문서번호: ${doc.cancelledByDocId}` : '취소 승인'})를 통해 공식적으로 취소 처리 완료되었습니다.
              연동된 일정 및 휴가 차감 내역은 자동으로 환원/삭제되었습니다.
            </div>
          </div>
        )}

        {/* 회수된 문서 안내 배너 */}
        {doc.status === '회수' && (
          <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-[0.75rem] text-amber-900 print:border-amber-300 print:text-black">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-amber-700">
                <RotateCcw size={15} className="shrink-0" />
                <span>[회수된 결재 문서]</span>
              </div>
              {doc.recalledAt && (
                <span className="text-[0.6875rem] font-semibold text-amber-600">
                  회수 일시: {korDate(doc.recalledAt)}
                </span>
              )}
            </div>
            <div className="text-[0.71875rem] leading-relaxed text-[#444] mt-1">
              본 문서는 기안자에 의해 회수되었습니다. 내용 수정 후 [편집] 및 [재상신]이 가능합니다.
              {doc.recallReason && (
                <div className="mt-1 font-semibold text-amber-800">
                  • 회수 사유: {doc.recallReason}
                </div>
              )}
            </div>
          </div>
        )}

        <div className={`relative mb-5 items-start gap-4 ${showDocTitle ? 'justify-between' : 'justify-end'} ${showDocTitle || (showStamp && stampTableInHeader(form)) ? 'flex' : 'hidden'}`}>
          {showDocTitle && (
            <h1 className="mt-6 flex-1 text-center text-[1.625rem] font-extrabold text-[#111]">
              <DocTitleText title={docTitle} />
            </h1>
          )}
          {/* 직인 서식은 진행 중에만 결재란(완료되면 회사 직인), 일반 서식은 완료 문서에만 — [[seal]] */}
          {showStamp && stampTableInHeader(form) && stampNode}
        </div>

        {/* 긴급 선조치 사후 승인 (후결) 정보 카드 */}
        {doc.isPostApproval && (
          <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-[0.75rem] print-avoid-break">
            <div className="flex items-center justify-between border-b border-rose-500/20 pb-2 mb-2.5">
              <span className="font-extrabold text-rose-700 dark:text-rose-400 flex items-center gap-1.5 text-[0.78125rem]">
                <AlertTriangle size={14} className="shrink-0 text-rose-700" />
                <span>긴급 선조치 내용 (후결 사후 승인 문서)</span>
              </span>
              <span className={`px-2 py-0.5 rounded text-[0.65625rem] font-extrabold ${doc.status === '긴급 조치 사후 검토 반려'
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-500/15 text-rose-700'
                }`}>
                {doc.status === '긴급 조치 사후 검토 반려' ? '사후 검토 반려됨 (감사 영구 보존)' : '사후 감사 대상'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[0.71875rem] mb-2.5">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-[#555] shrink-0">선조치 일시:</span>
                <span className="font-semibold text-rose-700">{doc.postApprovedAt ? korDate(doc.postApprovedAt) + ' ' + new Date(doc.postApprovedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-[#555] shrink-0">구두/임시 승인자:</span>
                <span className="font-semibold text-ink">{doc.postApprovedByName ?? '—'}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-rose-500/15 pt-2 text.11.5px]">
              {doc.postApprovalActionTaken && (
                <div className="flex flex-col gap-0.5">
                  <span className="font-bold text-rose-800 text-[0.6875rem]">1. 선조치(긴급 조치) 내용 및 결과:</span>
                  <div className="whitespace-pre-wrap wrap-anywhere rounded bg-white p-2 border border-rose-500/20 text-[0.71875rem] leading-relaxed text-[#222]">
                    {doc.postApprovalActionTaken}
                  </div>
                </div>
              )}
              {doc.postApprovalNecessity && (
                <div className="flex flex-col gap-0.5">
                  <span className="font-bold text-rose-800 text-[0.6875rem]">2. 긴급성 및 불가피성 소명 (Why?):</span>
                  <div className="whitespace-pre-wrap wrap-anywhere rounded bg-white p-2 border border-rose-500/20 text-[0.71875rem] leading-relaxed text-[#222]">
                    {doc.postApprovalNecessity}
                  </div>
                </div>
              )}
              {(doc.postApprovalCostDetails || doc.postApprovalFollowup) && (
                <div className="grid grid-cols-2 gap-2">
                  {doc.postApprovalCostDetails && (
                    <div className="flex flex-col gap-0.5">
                      <span className="font-bold text-[#555] text-[0.6875rem]">3. 소요 비용 및 집행 내역:</span>
                      <div className="whitespace-pre-wrap wrap-anywhere rounded bg-white p-2 border border-rose-500/20 text-[0.71875rem] leading-relaxed text-[#222]">
                        {doc.postApprovalCostDetails}
                      </div>
                    </div>
                  )}
                  {doc.postApprovalFollowup && (
                    <div className="flex flex-col gap-0.5">
                      <span className="font-bold text-[#555] text-[0.6875rem]">4. 후속 조치 및 재발 방지 대책:</span>
                      <div className="whitespace-pre-wrap wrap-anywhere rounded bg-white p-2 border border-rose-500/20 text-[0.71875rem] leading-relaxed text-[#222]">
                        {doc.postApprovalFollowup}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {!doc.postApprovalActionTaken && !doc.postApprovalNecessity && doc.postApprovalReason && (
                <div className="flex flex-col gap-0.5">
                  <span className="font-bold text-[#555] text-[0.6875rem]">긴급 사유 및 소명 내역:</span>
                  <div className="whitespace-pre-wrap wrap-anywhere rounded bg-white p-2.5 border border-rose-500/20 text-[0.71875rem] leading-relaxed text-[#222]">
                    {doc.postApprovalReason}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <ApprovalDocMetaTable
          doc={doc}
          hidden={externalDoc}
          form={form}
          drafterName={drafterName}
          drafterPos={drafterPos}
          // 시트 문서의 금액은 늘 시트 칸(금액 키)에서 온다 — 본문에 이미 있으므로 머리에 따로 두지 않는다
          isAmountInDetails={sheetDoc || isAmountInDetails}
          amountLabel={amountLabel}
        />

        {sheetDoc && (
          <div className={sheetOnlyHead ? '' : 'mt-3'}>
            <SheetDocView
              fieldValues={doc.fieldValues}
              masked={isMaskingActive}
              stamped={doc.status === '완료'}
              external={externalDoc}
              slots={sheetSlots}
              extrasPrintHidden={extrasPrintHidden}
              slotText={sheetSlotText}
              onExportReady={onExportReadyForDoc}
              // 자동 채우기 '기안 정보'·'문서 항목' 칸 — 문서에 남은 값(상신 뒤 바뀌지 않음)
              docInfo={{
                drafter: [drafterName, drafterPos].filter(Boolean).join(' '),
                dept: doc.drafterDept ?? '',
                // 문서 머리(ApprovalDocMetaTable)와 같은 값·모양
                date: korDateText(doc.submittedAt ?? doc.createdAt),
                docNo: docNoOf(doc),
                completedDate: doc.completedAt ? korDateText(doc.completedAt) : '',
                // 문서 머리 큰 제목과 같은 값(격식 문서명 → 서식명)
                formTitle: docTitle,
                title: doc.title,
                preservation: doc.preservationPeriod || form?.preservationPeriod || '',
                visibility: VISIBILITY_LABEL[doc.visibility ?? ''] ?? doc.visibility ?? '',
              }}
            />
          </div>
        )}

        {/* 서식 동적 상세 블록 렌더링 (순서 보존 및 섹션별 테이블/독립 장문박스 배치) */}
        {blocks.length > 0 && (
          <div className="space-y-3.5 mt-2">
            {blocks.map((block, blockIdx) => {
              const showSectionHeader = block.section && block.section !== lastRenderedSection;
              if (block.section) {
                lastRenderedSection = block.section;
              }

              if (block.type === 'seal') {
                return <SealFieldRow key={blockIdx} label={sealTextOf(block.fields[0], doc.fieldValues)} stamped={doc.status === '완료'} />;
              }

              if (block.type === 'letterhead') {
                return <CompanyLetterhead key={blockIdx} field={block.fields[0]} />;
              }

              if (block.type === 'longtext') {
                const f = block.fields[0];
                const rawVal = fieldText(f, viewValues, org);
                const val = maskValue(rawVal, f.isSecret);
                const isBlurred = f.isSecret && isMaskingActive;
                return (
                  <div key={blockIdx} className="space-y-1">
                    {showSectionHeader && (
                      <div className="text-[0.6875rem] font-bold text-teal mt-2.5">
                        {block.section}
                      </div>
                    )}
                    <div className="text-[0.6875rem] font-semibold text-ink2 mb-0.5 flex items-center gap-1">
                      {f.label}
                      {isBlurred && (
                        <span className="inline-flex items-center gap-0.5 text-[0.5625rem] font-bold text-amber-600 bg-amber-500/10 px-1 py-0.5 rounded">
                          <Lock size={9} />
                          <span>보안</span>
                        </span>
                      )}
                    </div>
                    <div
                      title={isBlurred ? "보안 필드입니다. 열람 권한이 없습니다." : undefined}
                      className={`min-h-[7.5rem] whitespace-pre-wrap wrap-anywhere border border-[#bbb] px-4 py-3 text-[0.78125rem] leading-[1.9] text-[#222] ${isBlurred ? 'blur-sm select-none opacity-70 cursor-help' : ''}`.trim()}
                    >
                      {val || ' '}
                    </div>
                  </div>

                );
              }

              if (block.type === 'table-field') {
                const isHalf = effectiveFieldProps(block.fields[0]).width === 'half';
                const sheets = block.fields.map((f) => withOrderConfirmDate(resolveViewSheet(f.placeholder, doc.fieldValues[f.key], f.options), approvedDateText(doc)));
                // 직인 칸이 있으면 상자가 직인을 자르지 않게 — 직인은 칸 위아래(제목 줄 포함)로 넘쳐 찍힌다
                const sealed = sheets.some(hasSealCell);
                const clip = sealed ? '' : 'overflow-hidden';
                const scrollX = sealed ? '' : 'overflow-x-auto';

                const renderTableOnly = (f: FormField, i: number) => (
                  <SheetView
                    sheet={sheets[i]}
                    allSecret={f.isSecret}
                    isMaskingActive={isMaskingActive}
                    maskValue={maskValue}
                    minWidth={isHalf ? 'auto' : '500px'}
                    sealStamped={doc.status === '완료'}
                  />
                );

                return (
                  <div key={blockIdx} className={`space-y-1 ${isHalf ? 'print-avoid-break' : ''}`}>
                    {showSectionHeader && (
                      <div className="text-[0.6875rem] font-bold text-teal mt-2.5">
                        {block.section}
                      </div>
                    )}
                    {isHalf ? (
                      <div className={`border border-[#bbb] bg-white rounded-lg ${clip} grid grid-cols-2 gap-0 divide-x divide-[#bbb] print-avoid-break`}>
                        {block.fields.map((f, i) => {
                          const hasLabel = !!(f.label && f.label.trim());
                          return (
                            <div key={f.key} className="flex flex-col">
                              {hasLabel && (
                                <div className={`text-[0.6875rem] font-bold text-black bg-[#f5f5f5] py-1.5 px-3 border-b border-[#bbb] text-center ${i === 0 ? 'rounded-tl-lg' : 'rounded-tr-lg'}`}>
                                  {f.label}
                                </div>
                              )}
                              <div className={scrollX}>
                                {renderTableOnly(f, i)}
                              </div>
                            </div>
                          );
                        })}
                        {block.fields.length === 1 && <div />}
                      </div>
                    ) : (
                      <div className={`border border-[#bbb] bg-white rounded-lg ${clip}`}>
                        {(() => {
                          const hasLabel = !!(block.fields[0].label && block.fields[0].label.trim());
                          return (
                            <>
                              {hasLabel && (
                                <div className="text-[0.6875rem] font-bold text-black bg-[#f5f5f5] py-1.5 px-3 border-b border-[#bbb] rounded-t-lg">
                                  {block.fields[0].label}
                                </div>
                              )}
                            </>
                          );
                        })()}
                        <div className={scrollX}>
                          {renderTableOnly(block.fields[0], 0)}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              // table 타입 블록 렌더링
              const tableRows: React.ReactNode[] = [];
              const fields = block.fields;

              for (let i = 0; i < fields.length; i++) {
                const f = fields[i];
                const rawVal = fieldText(f, viewValues, org);
                const val = maskValue(rawVal, f.isSecret);
                const { width: fw } = effectiveFieldProps(f);

                if (fw === 'half') {
                  const next = fields[i + 1];
                  const { width: nw } = next ? effectiveFieldProps(next) : { width: 'full' as const };
                  if (next && nw === 'half') {
                    const rawNextVal = fieldText(next, viewValues, org);
                    const nextVal = maskValue(rawNextVal, next.isSecret);
                    tableRows.push(
                      <MetaRow
                        key={f.key}
                        cells={[
                          [f.label, val, f.isSecret && isMaskingActive],
                          [next.label, nextVal, next.isSecret && isMaskingActive]
                        ]}
                      />
                    );
                    i++;
                  } else {
                    tableRows.push(
                      <MetaRow
                        key={f.key}
                        cells={[[f.label, val, f.isSecret && isMaskingActive], ['', '']]}
                      />
                    );
                  }
                } else {
                  tableRows.push(
                    <MetaRow
                      key={f.key}
                      cells={[[f.label, val, f.isSecret && isMaskingActive]]}
                      full
                    />
                  );
                }

              }

              return (
                <div key={blockIdx} className="space-y-1">
                  {showSectionHeader && (
                    <div className="text-[0.6875rem] font-bold text-teal mt-2.5">
                      {block.section}
                    </div>
                  )}
                  <table className="w-full border-collapse text-[0.75rem]">
                    <tbody>{tableRows}</tbody>
                  </table>
                </div>
              );
            })}
          </div>
        )}

        {/* 본문 (양식에 정의된 장문 필드가 하나도 없고, 본문 내용이 채워져 있는 경우에만 노출) */}
        {!externalDoc && !sheetDoc && longTextFields.length === 0 && bodyText && bodyText.trim() !== '' && bodyText !== '(본문 미리보기)' && (
          <div className="mt-3 min-h-[7.5rem] whitespace-pre-wrap wrap-anywhere border border-[#bbb] px-4 py-3 text-[0.78125rem] leading-[1.9] text-[#222]">
            {bodyText}
          </div>
        )}

        {/* 첨부파일·수신처·관련 문서 — 시트 문서는 시트 안 자리(없으면 시트 아래)에 */}
        {!sheetDoc && extrasBlock}

        {!externalDoc && headerShown(form, 'closing') && (
        <div className="mt-8 text-center text-[0.78125rem] leading-loose text-[#222]">
          {closing.trim() && <div>{closing}</div>}
          <div className="mt-4 font-semibold tracking-wide">{korDate(doc.submittedAt ?? doc.createdAt)}</div>
          {drafterSignNode}
        </div>
        )}
        {activeRelatedDocId && (
          <RelatedDocDetailModal docId={activeRelatedDocId} onClose={() => setActiveRelatedDocId(null)} />
        )}
      </div>
    </SealMarkProvider>
  );
}



