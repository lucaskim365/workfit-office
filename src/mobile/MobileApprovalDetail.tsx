import { useAuthz } from '@/features/authz/useAuthz';
import { useEffect, useRef, useState } from 'react';
import { SheetDocView, isSheetDoc } from '@/modules/gw/approval/sheetForm/SheetDocView';
import { SHEET_VERSION_KEY, VISIBILITY_LABEL, korDateText } from '@/domain/approvalForm/sheet/approvalSheet';
import { isFullHeaderSheet } from '@/domain/approvalForm/sheet/sheetHeader';
import { CompanyLetterheadBlock, CompanyLogo } from '@/modules/gw/approval/components/CompanyLetterhead';
import { DEFAULT_LETTERHEAD } from '@/domain/approvalForm/headerItems';
import { useFormVersionSheet } from '@/features/gw/useApprovalFormVersions';
import { parseVersionKey } from '@/domain/approvalForm/sheetVersion';
import { stepTitleOf } from '@/domain/approvalDoc/stampTitle';
import { Smartphone, ZoomIn, Paperclip, AlertTriangle, CheckCircle2, X, Info } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/app/auth/AuthProvider';
import { usePermission } from '@/features/auth/usePermission';
import { useUsers } from '@/features/user/useUsers';
import { useApprovalDoc, useDecideStep, useRecallApproval } from '@/features/gw/useApprovals';
import { useAutoMarkPostRead, useDocPostReads } from '@/features/gw/usePostReadShares';
import { useMarkApprovalReadOnOpen } from '@/features/gw/useApprovalUnread';
import { useApprovalForms } from '@/features/gw/useApprovalForms';
import { activeSteps, isActiveApprover } from '@/domain/approvalDoc/engine';
import type { ApprovalDoc, ApprovalStep } from '@/domain/approvalDoc/schema';
import type { ApprovalForm, FormField, FieldValue } from '@/domain/approvalForm/schema';
import { RESERVED_BODY_KEY, documentBodyKeyOf } from '@/domain/approvalForm/schema';
import { staleDocKeys } from '@/domain/approvalDoc/staleValues';
import { fieldText, type OrgLite } from '@/modules/gw/approval/formFields';
import { ScheduleChangeNotice } from '@/modules/gw/approval/components/ScheduleChangeNotice';
import { SheetView, hasSealCell, resolveViewSheet } from '@/modules/gw/approval/formFields/SheetView';
import { approvedDateText, withOrderConfirmDate } from '@/modules/gw/approval/formFields/orderConfirm';
import { SealFieldRow, SealMarkProvider } from '@/modules/gw/approval/components/CompanySeal';
import { sealMarkIdOf } from '@/domain/approvalForm/seal';
import { sealTextOf } from '@/domain/approvalForm/headerItems';
import { RecallConfirmModal, type ApprovedApproverInfo } from '@/modules/gw/approval/components/RecallConfirmModal';
import { fmtDocDate, statusColor } from './MobileApprovalList';
import { ApprovalDocumentView } from '@/modules/gw/approval/ApprovalDocumentView';
import { downloadFile } from '@/shared/lib/download';
import { useDocumentNotificationRead } from '@/features/notification/useDocumentNotificationRead';
import { useMobileBack } from './useMobileBack';
import { docNoOf } from '@/domain/approvalDoc/docNo';
import { titleFieldOf } from '@/domain/approvalForm/headerItems';
import { CompanyLetterhead } from '@/modules/gw/approval/components/CompanyLetterhead';
import { docLinkType } from '@/domain/approvalDoc/linkType';

const FALLBACK_CLOSING: Record<string, string> = {
  기안: '위와 같이 기안하오니 재가하여 주시기 바랍니다.',
  품의: '위와 같이 품의하오니 재가하여 주시기 바랍니다.',
  지출결의: '위와 같이 지출을 청구하오니 재가하여 주시기 바랍니다.',
  휴가: '위와 같이 휴가를 신청하오니 재가하여 주시기 바랍니다.',
};

/**
 * 모바일 PWA 전자결재 상세 — 문서 열람 + 승인/반려(반려 시 의견 필수).
 * Flutter approval_detail_screen 과 동일 UX. 웹 useDecideStep/엔진 재사용.
 */
export default function MobileApprovalDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const me = user!.id;
  // 문서를 열면 읽음으로 기록(안읽음 표시 해제) — 알림으로 바로 들어온 경우 포함
  const doc = useApprovalDoc(id);
  useMarkApprovalReadOnOpen(me, id, doc);
  useAutoMarkPostRead(doc?.id ?? '', me);
  // 후열(공람)로 전달받은 사람은 문서를 열람할 수 있다. 보안 필드는 그대로 가린다(웹 ApprovalDocumentView와 같은 규칙).
  const postReadQuery = useDocPostReads(doc?.id ?? '');
  const isPostReadRecipient = (postReadQuery.data ?? []).some((s) => s.toUserId === me);
  const { data: users = [] } = useUsers();
  const { data: forms = [] } = useApprovalForms();
  const legacyForm = forms.find((f) => f.code === doc?.docType);
  // 시트 문서는 기존 양식 항목을 그리지 않는다(기존 서식에 시트를 붙여도 항목 목록은 남아 있음)
  const form = legacyForm && isSheetDoc(doc?.fieldValues) ? { ...legacyForm, fields: [] } : legacyForm;
  // 시트 문서가 쓴 서식 버전 — 문서 머리 전체(맺음말 포함)가 시트 안에 있으면 아래 맺음말을 따로 그리지 않는다
  const sheetVer = parseVersionKey(String(doc?.fieldValues?.[SHEET_VERSION_KEY] ?? ''));
  const { data: sheetTpl } = useFormVersionSheet(sheetVer?.formId ?? null, sheetVer?.version ?? null);
  const sheetFullHeader = isFullHeaderSheet(sheetTpl?.sheet);
  const decide = useDecideStep();
  const [modalDecision, setModalDecision] = useState<'승인' | '반려' | null>(null);
  const [modalComment, setModalComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewMode, setViewMode] = useState<'compact' | 'original'>('compact');
  const [zoomIn, setZoomIn] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(360);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width) {
          setContainerWidth(entry.contentRect.width);
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [viewMode]);

  const back = useMobileBack('/m/approval');

  const nameOf = (approverId: string, snapshot?: string | null) =>
    snapshot || users.find((u) => u.id === approverId)?.name || approverId;

  const openDecisionModal = (decision: '승인' | '반려') => {
    setModalDecision(decision);
    setModalComment('');
  };

  const closeDecisionModal = () => {
    if (busy) return;
    setModalDecision(null);
    setModalComment('');
  };

  const confirmDecision = async () => {
    if (!doc || !modalDecision) return;
    const myStep = activeSteps(doc).find((s) => s.approverId === me);
    if (!myStep) return;
    if (modalDecision === '반려' && !modalComment.trim()) {
      window.alert('반려 사유(의견)를 입력하세요.');
      return;
    }
    setBusy(true);
    try {
      await decide.mutateAsync({
        id: doc.id,
        seq: myStep.seq,
        userId: me,
        decision: modalDecision,
        comment: modalComment.trim(),
      });
      setModalDecision(null);
      back();
    } catch (e) {
      window.alert(`처리 실패: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const myTurn = !!doc && isActiveApprover(doc, me);

  // 회수 — 웹 ApprovalScreen과 같은 조건(기안자 + 진행중). 이미 승인한 사람이 있으면 사유 필수·알림 발송(repo가 처리).
  const recallM = useRecallApproval();
  const [showRecallModal, setShowRecallModal] = useState(false);
  const canRecall = !!doc && doc.drafterId === me && doc.status === '진행중' && !myTurn;
  const approvedApprovers: ApprovedApproverInfo[] = [];
  if (doc) {
    const seen = new Set<string>();
    for (const s of doc.steps) {
      if (s.kind === '참조' || s.decision !== '승인' || seen.has(s.approverId)) continue;
      seen.add(s.approverId);
      const u = users.find((x) => x.id === s.approverId);
      approvedApprovers.push({ name: s.approverName || u?.name || s.approverId, position: s.approverPos || u?.position || null, dept: s.approverDept || u?.dept || null });
    }
  }

  const confirmRecall = async (reason: string) => {
    if (!doc) return;
    setBusy(true);
    try {
      await recallM.mutateAsync({ id: doc.id, userId: me, reason });
      setShowRecallModal(false);
    } catch (e) {
      window.alert(`회수 실패: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const { isAdmin, isExecutive: hasExecRole } = usePermission();
  const userObj = users.find((u) => u.id === me);
  const userPos = userObj?.position ?? '';
  const authz = useAuthz();
  const isExecutive = authz.active
    ? Boolean(authz.result.grants.get('approval.secure')?.all)
    : isAdmin ||
    hasExecRole ||
    ['대표이사', '상무', '상무이사', '전무', '부사장', '사장'].includes(userPos) ||
    userObj?.dept === '대표이사';

  const canAccessDocument = (() => {
    if (!doc) return true;
    const isDrafter = doc.drafterId === me;
    const isApprover = doc.steps.some((s) => s.approverId === me);
    const isRecipient = doc.recipients?.some((r) => r.id === me || r.id === userObj?.dept);
    const isExecutor = doc.executionDepts?.some((d) => d.id === userObj?.dept) || doc.executionsSnapshot?.some((s) => s.deptId === userObj?.dept || s.deptName === userObj?.dept);
    const isOfficialRelated = isDrafter || isApprover || !!isRecipient || !!isExecutor || isPostReadRecipient;

    if (isOfficialRelated || isExecutive) return true;

    const vis = doc.visibility ?? '부서';
    if (vis === '비공개') return false;

    const isSameDept = doc.drafterDept === userObj?.dept;
    if (vis === '부서' && !isSameDept) return false;

    const secLevel = doc.securityLevel ?? '일반';
    if (secLevel === '일반') return true;

    return false;
  })();

  const canViewSecret = (() => {
    if (!doc) return false;
    if (isExecutive) return true;
    if (doc.status === '완료' && doc.drafterId === me) return true;
    if (doc.steps.some((s) => s.approverId === me && s.kind !== '참조')) return true;
    return false;
  })();

  useDocumentNotificationRead(me, viewMode === 'compact' && canAccessDocument ? doc?.id : undefined);

  const isMaskingActive = !canViewSecret;

  const maskValue = (rawVal: string, isSecret?: boolean) => {
    if (!isSecret || !isMaskingActive) return rawVal;
    if (!rawVal || rawVal === '—') return '—';
    if (/^\d{6}[-s]?\d{7}$/.test(rawVal)) {
      return rawVal.replace(/^(\d{6})[-s]?\d{7}$/, '$1-*******');
    }
    if (!isNaN(Number(rawVal.replace(/[^0-9]/g, ''))) && rawVal.length > 2) {
      return '₩ ***,***,*** 원';
    }
    return '[보안 처리된 정보입니다]';
  };

  return (
    <div className="flex h-full flex-col" style={{ background: '#f0f4f8' }}>
      <header className="m-header flex shrink-0 items-center justify-between px-3 py-3 text-white">
        <div className="flex items-center gap-2">
          <button onClick={back} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[1.125rem] hover:bg-white/10">←</button>
          <span className="text-[0.9375rem] font-bold">전자결재 상세</span>
        </div>
        {doc && (
          <button
            onClick={() => setViewMode((m) => (m === 'compact' ? 'original' : 'compact'))}
            className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[0.6875rem] font-bold hover:bg-white/20 transition-all select-none active:scale-95"
          >
            {viewMode === 'compact' ? '📄 원본문서 보기' : '📱 컴팩트 보기'}
          </button>
        )}
      </header>

      {!doc ? (
        <div className="grid flex-1 place-items-center text-[0.75rem] text-ink3">문서를 불러오는 중…</div>
      ) : !canAccessDocument && postReadQuery.isLoading ? (
        <div className="grid flex-1 place-items-center text-[0.75rem] text-ink3">열람 권한 확인 중…</div>
      ) : !canAccessDocument ? (
        <div className="flex-1 p-6 flex flex-col items-center justify-center text-center space-y-3 bg-white m-4 rounded-xl border border-black/10">
          <div className="text-[2rem]">🛡️</div>
          <div className="text-[0.875rem] font-bold text-ink" style={{ color: '#101830' }}>열람할 수 없는 보안 문서입니다.</div>
          <div className="text-[0.71875rem] text-ink3 max-w-xs leading-relaxed">
            본 문서는 <span className="font-semibold text-danger">[{doc.securityLevel ?? '대외비'}]</span> 보안 등급 문서로 지정되어 모바일 PWA에서의 접근 권한이 제한되어 있습니다.
          </div>
          <button onClick={back} className="mt-2 rounded-lg bg-[#2563eb] px-4 py-2 text-[0.78125rem] font-semibold text-white">뒤로가기</button>
        </div>
      ) : (
        <>
          {viewMode === 'original' ? (
            <div ref={containerRef} className="min-h-0 flex-1 overflow-auto bg-white p-3 shadow-inner relative select-none">
              <div
                style={{
                  zoom: zoomIn ? 1 : Math.max(0.1, (containerWidth - 24) / 800),
                  width: '800px',
                  cursor: zoomIn ? 'zoom-out' : 'zoom-in',
                }}
                onClick={() => setZoomIn((z) => !z)}
                title={zoomIn ? "클릭 시 화면에 맞춤" : "클릭 시 100% 크기로 확대"}
              >
                <ApprovalDocumentView doc={doc} currentUser={{ id: me }} />
              </div>

              {/* 줌 제어 플로팅 버튼 */}
              <div className="absolute bottom-4 right-4 z-10">
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setZoomIn((z) => !z); }}
                  className="rounded-full bg-[#2563eb] px-3 py-2 text-[0.65625rem] font-extrabold text-white shadow-xl active:scale-95 transition-all select-none border border-white/10 flex items-center gap-1"
                >
                  {zoomIn ? (
                    <>
                      <Smartphone size={13} /> 화면맞춤
                    </>
                  ) : (
                    <>
                      <ZoomIn size={13} /> 100% 확대
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              {/* 문서 헤더 카드 */}
              <Card>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md px-1.5 py-0.5 text-[0.625rem] font-bold" style={{ background: '#dbeafe', color: '#1e40af' }}>{doc.docType}</span>
                  <span className="rounded-md px-1.5 py-0.5 text-[0.625rem] font-bold" style={{ background: `${statusColor(doc.status)}1f`, color: statusColor(doc.status) }}>{doc.status}</span>
                  <span className="ml-auto text-[0.6875rem] tabular-nums text-ink3">{docNoOf(doc)}</span>
                </div>
                <div className="mt-2.5 text-[1.0625rem] font-bold" style={{ color: '#101830' }}>{doc.title}</div>
                <div className="my-3 h-px bg-black/10" />
                <InfoRow label="기안자" value={`${doc.drafterName || nameOf(doc.drafterId)}${doc.drafterDept ? ` (${doc.drafterDept})` : ''}`} />
                <InfoRow label="기안일시" value={fmtDocDate(doc.submittedAt ?? doc.createdAt)} />
                {doc.amount != null && <InfoRow label="금액" value={`${fmtAmount(doc.amount)} 원`} />}
                {docLinkType(doc) === '휴가' && doc.form && (
                  <>
                    <InfoRow label="휴가종류" value={doc.form.leaveType} />
                    <InfoRow label="기간" value={`${doc.form.startDate} ~ ${doc.form.endDate}${doc.form.days ? ` (${doc.form.days}일)` : ''}`} />
                  </>
                )}
              </Card>

              {/* 결재 후 외근·출장 일정 변경 이력 */}
              <ScheduleChangeNotice docId={doc.id} />

              {/* 선조치 결재(사후 감사 대상) 카드 */}
              {doc.isPostApproval && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/30 p-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[0.8125rem] font-bold text-rose-800">
                    <span>🚨 사후 감사 대상 (선조치 결재)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[0.71875rem] border-b border-rose-100 pb-2">
                    <div>
                      <span className="text-rose-700/80">선조치 일시: </span>
                      <span className="font-semibold text-rose-900">{doc.postApprovedAt ? fmtDocDate(doc.postApprovedAt) : '—'}</span>
                    </div>
                    <div>
                      <span className="text-rose-700/80">임시 승인자: </span>
                      <span className="font-semibold text-rose-900">{doc.postApprovedByName ?? '—'}</span>
                    </div>
                  </div>
                  {doc.postApprovalActionTaken && (
                    <div className="text-[0.71875rem]">
                      <div className="font-bold text-rose-800">1. 선조치 내용 및 결과</div>
                      <div className="mt-0.5 rounded bg-white p-2 border border-rose-100/70 whitespace-pre-wrap wrap-anywhere text-ink leading-relaxed">{doc.postApprovalActionTaken}</div>
                    </div>
                  )}
                  {doc.postApprovalNecessity && (
                    <div className="text-[0.71875rem]">
                      <div className="font-bold text-rose-800">2. 긴급성 및 불가피성 소명</div>
                      <div className="mt-0.5 rounded bg-white p-2 border border-rose-100/70 whitespace-pre-wrap wrap-anywhere text-ink leading-relaxed">{doc.postApprovalNecessity}</div>
                    </div>
                  )}
                </div>
              )}

              {/* 결재선 타임라인 */}
              <div>
                <div className="mb-2 text-[0.875rem] font-bold" style={{ color: '#101830' }}>결재선</div>
                <Card>
                  <div className="flex flex-col gap-2">
                    {(() => {
                      interface StepGroup {
                        key: string;
                        parallelGroup: string | number | null;
                        steps: ApprovalStep[];
                      }
                      const groups: StepGroup[] = [];
                      doc.steps.forEach((s) => {
                        if (s.parallelGroup) {
                          const last = groups[groups.length - 1];
                          if (last && last.parallelGroup === s.parallelGroup) {
                            last.steps.push(s);
                          } else {
                            groups.push({ key: `p-${s.parallelGroup}`, parallelGroup: s.parallelGroup, steps: [s] });
                          }
                        } else {
                          groups.push({ key: `s-${s.seq}`, parallelGroup: null, steps: [s] });
                        }
                      });

                      return groups.map((g) => {
                        if (g.steps.length > 1) {
                          return (
                            <div key={g.key} className="flex items-start gap-2.5 py-0.5">
                              {/* 박스 바깥 좌측에 위치할 단일 대표 순번 원 */}
                              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold text-white mt-3" style={{ background: '#8b5cf6' }}>
                                {g.steps[0].seq}
                              </span>
                              {/* 병렬 묶음 박스 */}
                              <div className="flex-1 min-w-0 rounded-2xl border border-[#d0e6f7] bg-[#f8fbfe]/60 p-3 space-y-1 shadow-[0_0.125rem_0.5rem_rgba(30,50,90,0.015)]">
                                {g.steps.map((s) => (
                                  <StepRow key={s.seq} doc={doc} step={s} name={nameOf(s.approverId, s.approverName)} hideSeq={true} users={users} />
                                ))}
                              </div>
                            </div>
                          );
                        }
                        const s = g.steps[0];
                        return <StepRow key={s.seq} doc={doc} step={s} name={nameOf(s.approverId, s.approverName)} users={users} />;
                      });
                    })()}
                  </div>
                </Card>
              </div>

              {/* 본문 */}
              <div>
                <div className="mb-2 text-[0.875rem] font-bold" style={{ color: '#101830' }}>본문</div>
                <Card>
                  {isSheetDoc(doc.fieldValues) ? (
                    // 시트 서식 문서 — PC 문서 보기와 같은 부품을 휴대폰 폭에 맞춰 줄여 그린다
                    <MobileSheetBody doc={doc} form={legacyForm} masked={isMaskingActive} drafterName={doc.drafterName || nameOf(doc.drafterId)} drafterPos={doc.drafterPos || users.find((u) => u.id === doc.drafterId)?.position || ''} />
                  ) : (
                    <ApprovalBody doc={doc} form={form} users={users} isMaskingActive={isMaskingActive} maskValue={maskValue} />
                  )}

                  {/* 맺음말 격식 보완 — 문서 머리 전체(맺음말 포함)가 든 시트 문서는 시트 안에 있으므로 뺀다 */}
                  <div className={`mt-4 pt-3 border-t border-black/5 text-center ${isSheetDoc(doc.fieldValues) && sheetFullHeader ? 'hidden' : ''}`}>
                    <div className="text-[0.71875rem] italic text-ink3 leading-relaxed">
                      {form?.closing || FALLBACK_CLOSING[doc.docType] || '위와 같이 신청하오니 재가하여 주시기 바랍니다.'}
                    </div>
                    <div className="mt-3.5 text-[0.6875rem] font-bold text-ink2 tabular-nums">
                      {fmtDocDate(doc.submittedAt ?? doc.createdAt)}
                    </div>
                    <div className="mt-1 text-[0.75rem] font-bold text-ink" style={{ color: '#101830' }}>
                      기안자: {doc.drafterName || nameOf(doc.drafterId)}
                    </div>
                  </div>
                </Card>
              </div>

              {/* 첨부파일 */}
              {doc.attachments && doc.attachments.length > 0 && (
                <div>
                  <div className="mb-2 text-[0.875rem] font-bold" style={{ color: '#101830' }}>첨부파일</div>
                  <Card>
                    <div className="flex flex-col gap-2">
                      {doc.attachments.map((file, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => void downloadFile(file.url, file.name)}
                          className="flex items-center justify-between rounded-lg border border-black/5 bg-black/[0.02] px-3 py-2 text-[0.78125rem] hover:bg-black/[0.04] active:scale-[0.99] transition-all text-left w-full cursor-pointer"
                        >
                          <span className="font-semibold text-ink truncate mr-2 flex items-center gap-1">
                            <Paperclip size={12} className="shrink-0 text-ink3" /> {file.name}
                          </span>
                          <span className="shrink-0 text-[0.6875rem] font-bold text-amber-600 bg-amber-500/10 px-2 py-0.5 rounded">다운로드</span>
                        </button>
                      ))}
                    </div>
                  </Card>
                </div>
              )}
            </div>
          )}

          {/* 액션바 — 내 결재 차례일 때만 */}
          {myTurn && (
            <div className="shrink-0 border-t border-black/10 bg-white p-3 shadow-lg" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => openDecisionModal('반려')}
                  disabled={busy}
                  className="flex-1 rounded-xl border border-[#e0483b]/40 bg-red-50/40 py-3 text-[0.9375rem] font-bold text-[#e0483b] active:scale-[0.98] transition-all disabled:opacity-50 shadow-xs"
                >
                  반려
                </button>
                <button
                  type="button"
                  onClick={() => openDecisionModal('승인')}
                  disabled={busy}
                  className="flex-1 rounded-xl py-3 text-[0.9375rem] font-bold text-white active:scale-[0.98] transition-all disabled:opacity-50 shadow-sm"
                  style={{ background: '#16a34a' }}
                >
                  승인
                </button>
              </div>
            </div>
          )}

          {/* 회수 — 내가 올린 진행중 문서 */}
          {canRecall && (
            <div className="shrink-0 border-t border-black/10 bg-white p-3 shadow-lg" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
              <button
                type="button"
                onClick={() => setShowRecallModal(true)}
                disabled={busy}
                className="w-full rounded-xl border border-amber-500/40 bg-amber-50 py-3 text-[0.9375rem] font-bold text-amber-700 active:scale-[0.98] transition-all disabled:opacity-50 shadow-xs"
              >
                {approvedApprovers.length > 0 ? '결재 회수' : '회수'}
              </button>
            </div>
          )}

          {/* 반려·회수 문서인 경우 하단 안내바 */}
          {!myTurn && (doc.status === '반려' || doc.status === '긴급 조치 사후 검토 반려' || doc.status === '시행반송' || doc.status === '회수') && (
            <div className="shrink-0 border-t border-slate-200/80 bg-slate-50/90 p-3.5 text-center shadow-xs" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
              <p className="text-[0.75rem] text-slate-600 flex items-center justify-center gap-1.5 font-medium">
                <Info size={15} className="text-blue-500 shrink-0" strokeWidth={2.2} />
                <span>{doc.status === '회수' ? '회수' : '반려'} 문서의 <strong className="text-slate-800 font-bold">편집 및 재상신</strong>은 <strong className="text-blue-600 font-bold">PC 웹</strong>에서 진행해 주시기 바랍니다.</span>
              </p>
            </div>
          )}
        </>
      )}

      {showRecallModal && doc && (
        <RecallConfirmModal
          open
          docTitle={doc.title}
          approvedApprovers={approvedApprovers}
          busy={busy}
          onConfirm={confirmRecall}
          onClose={() => setShowRecallModal(false)}
        />
      )}

      {/* 승인/반려 확인 및 의견 입력 모달 */}
      {modalDecision && doc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={closeDecisionModal}
        >
          <div
            className="flex w-full max-w-sm flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 헤더 */}
            <div
              className={`flex items-center justify-between border-b px-5 py-3.5 ${
                modalDecision === '반려' ? 'border-red-100 bg-red-50/70' : 'border-emerald-100 bg-emerald-50/70'
              }`}
            >
              <div className="flex items-center gap-2">
                {modalDecision === '반려' ? (
                  <AlertTriangle size={18} className="text-[#e0483b]" />
                ) : (
                  <CheckCircle2 size={18} className="text-[#16a34a]" />
                )}
                <span
                  className="text-[0.9375rem] font-extrabold"
                  style={{ color: modalDecision === '반려' ? '#b91c1c' : '#15803d' }}
                >
                  {modalDecision === '반려'
                    ? (activeSteps(doc).find((s) => s.approverId === me)?.kind === '합의' ? '합의 반려 확인' : '결재 반려 확인')
                    : (activeSteps(doc).find((s) => s.approverId === me)?.kind === '합의' ? '합의 승인 확인' : '결재 승인 확인')}
                </span>
              </div>
              <button
                type="button"
                onClick={closeDecisionModal}
                disabled={busy}
                className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-black/5 active:scale-95"
              >
                <X size={18} />
              </button>
            </div>

            {/* 본문 */}
            <div className="p-5 space-y-3.5">
              <div className="rounded-xl bg-slate-50 p-3 border border-slate-100">
                <div className="text-[0.6875rem] font-semibold text-slate-500">문서 제목</div>
                <div className="text-[0.8125rem] font-bold text-[#101830] truncate mt-0.5">{doc.title}</div>
              </div>

              <p className="text-[0.75rem] text-slate-600 leading-relaxed">
                {modalDecision === '반려'
                  ? '이 결재 문서를 반려하시겠습니까? 기안자가 확인할 수 있도록 사유를 반드시 입력해 주세요.'
                  : '이 결재 문서를 승인하시겠습니까? 필요한 경우 의견을 남기실 수 있습니다.'}
              </p>

              <div>
                <label className="block text-[0.71875rem] font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                  <span>{modalDecision === '반려' ? '반려 사유' : '결재 의견'}</span>
                  <span
                    className={`text-[0.65625rem] font-medium ${
                      modalDecision === '반려' ? 'text-red-500 font-bold' : 'text-slate-400'
                    }`}
                  >
                    {modalDecision === '반려' ? '(필수 입력)' : '(선택 사항)'}
                  </span>
                </label>
                <textarea
                  value={modalComment}
                  onChange={(e) => setModalComment(e.target.value)}
                  placeholder={
                    modalDecision === '반려'
                      ? '반려 사유를 구체적으로 입력해 주세요 (필수)'
                      : '승인 의견이나 전달사항을 입력하세요 (선택)'
                  }
                  rows={3}
                  autoFocus
                  className={`w-full resize-none rounded-xl border p-3 text-[0.8125rem] text-[#101830] outline-none transition-all placeholder:text-slate-400 ${
                    modalDecision === '반려'
                      ? 'border-red-200 focus:border-red-500 focus:ring-2 focus:ring-red-100'
                      : 'border-slate-200 focus:border-blue-500 focus:ring-2 focus:ring-blue-100'
                  }`}
                />
              </div>
            </div>

            {/* 하단 버튼 */}
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/50 px-5 py-3">
              <button
                type="button"
                onClick={closeDecisionModal}
                disabled={busy}
                className="flex-1 rounded-xl bg-slate-200/80 py-2.5 text-[0.84375rem] font-bold text-slate-700 hover:bg-slate-300 active:scale-95 transition-all disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={confirmDecision}
                disabled={busy || (modalDecision === '반려' && !modalComment.trim())}
                className={`flex-1 rounded-xl py-2.5 text-[0.84375rem] font-bold text-white active:scale-95 transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed ${
                  modalDecision === '반려'
                    ? 'bg-[#e0483b] hover:bg-red-600'
                    : 'bg-[#16a34a] hover:bg-green-700'
                }`}
              >
                {busy
                  ? '처리 중…'
                  : modalDecision === '반려'
                  ? '반려 확정'
                  : activeSteps(doc).find((s) => s.approverId === me)?.kind === '합의'
                  ? '합의 승인'
                  : '승인 확정'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-[0_0.25rem_1.25rem_rgba(30,50,90,0.03)]">{children}</div>;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-2 py-0.5">
      <span className="w-16 shrink-0 text-[0.78125rem] text-ink3">{label}</span>
      <span className="flex-1 text-[0.78125rem] font-semibold text-ink">{value}</span>
    </div>
  );
}

function StepRow({ doc, step, name, hideSeq, users }: { doc: ApprovalDoc; step: ApprovalStep; name: string; hideSeq?: boolean; users?: any[] }) {
  const isApproved = step.decision === '승인';
  const isRejected = step.decision === '반려';
  const isPending = step.decision === '대기';
  const isHold = step.decision === '보류';
  const isActive = activeSteps(doc).some((s) => s.seq === step.seq);

  const position = stepTitleOf(doc, step, users?.find((u) => u.id === step.approverId));

  const color = (() => {
    if (isRejected) return '#e0483b'; // 반려 (레드)
    if (isApproved) return '#1890ff'; // 승인 (하늘색/연파랑)
    if (isHold) return '#e6960c';     // 보류 (오렌지/골드)
    
    // 합의 대기 또는 합의 요청 중일 때 보라색 적용
    if (step.kind === '합의' && isPending) {
      return '#8b5cf6'; // 보라색
    }
    
    // 일반 결재대기인 경우 주황색
    if (isActive && isPending && step.kind === '결재') {
      return '#e6960c'; // 주황색
    }
    
    if (isActive) return '#2563eb';   // 일반 진행중 (블루)
    return '#8a8f98';                 // 미지정/대기 (그레이)
  })();

  const badgeText = (() => {
    if (isApproved) return '승인';
    if (isRejected) return '반려';
    if (isHold) return '보류';
    if (step.kind === '합의') {
      if (isActive && isPending) return '합의대기';
      if (isPending) return '합의요청';
      return step.decision;
    }
    if (isActive && isPending) return '결재대기';
    return step.decision;
  })();

  return (
    <div className="flex items-center gap-2.5 py-1.5">
      {!hideSeq && (
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold text-white transition-colors" style={{ background: color }}>
          {step.seq}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 text-[0.625rem] font-bold text-ink3" style={{ color: step.kind === '합의' ? '#8b5cf6' : undefined }}>{step.kind}</span>
          <span className="truncate text-[0.78125rem] font-bold text-ink">
            {name}
            {position ? ` ${position}` : ''}
          </span>
        </div>
        {step.comment && <div className="mt-0.5 truncate text-[0.6875rem] italic text-ink3">“{step.comment}”</div>}
      </div>
      <span
        className="shrink-0 rounded-md px-2 py-0.5 text-[0.65625rem] font-bold transition-all"
        style={{ background: `${color}1a`, color: color }}
      >
        {badgeText}
      </span>
    </div>
  );
}

function fmtAmount(n: number): string {
  return n.toLocaleString('ko-KR');
}

/**
 * 본문 렌더 — 결재서식 동적 필드(fieldValues)를 라벨·순서·섹션·타입대로 표시.
 * 서식 미로드 시 freeform body 폴백, 전부 비면 '(본문 없음)'.
 * (데스크톱 ApprovalDocumentView 와 동일한 fieldText 규칙 및 마스킹/보안 정책 재사용)
 */
/**
 * 시트 서식 문서 본문(휴대폰) — PC 와 같은 SheetDocView 를 칸 폭에 맞춰 줄인다(작은 글씨는 손가락으로 확대).
 * 결재란 칸은 휴대폰에선 위 '결재선' 카드가 대신하므로 비워 둔다.
 */
function MobileSheetBody({
  doc,
  form,
  masked,
  drafterName,
  drafterPos,
}: {
  doc: ApprovalDoc;
  form?: ApprovalForm;
  masked: boolean;
  drafterName: string;
  drafterPos: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(240, el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={boxRef} className="w-full overflow-hidden bg-white">
      <SheetDocView
        fieldValues={doc.fieldValues}
        masked={masked}
        stamped={doc.status === '완료'}
        // 테두리 2px 만큼 덜 — 꽉 채우면 감싼 상자(overflow-hidden)가 맨 오른쪽 선을 잘라 먹는다
        fitWidth={width - 2}
        docInfo={{
          drafter: [drafterName, drafterPos].filter(Boolean).join(' '),
          dept: doc.drafterDept ?? '',
          date: korDateText(doc.submittedAt ?? doc.createdAt),
          docNo: docNoOf(doc),
          completedDate: doc.completedAt ? korDateText(doc.completedAt) : '',
          // 문서 이름(큰 제목) — 격식 문서명 → 서식명(PC 문서 보기와 같음)
          formTitle: form?.docTitle || form?.name || doc.docType,
          title: doc.title,
          preservation: doc.preservationPeriod || form?.preservationPeriod || '',
          visibility: VISIBILITY_LABEL[doc.visibility ?? ''] ?? doc.visibility ?? '',
        }}
        slots={{
          logo: <CompanyLogo height={22} />,
          letterhead: <CompanyLetterheadBlock config={DEFAULT_LETTERHEAD} />,
          drafterSign: <span className="font-bold">기안자 {drafterName}</span>,
        }}
      />
    </div>
  );
}

function ApprovalBody({
  doc,
  form,
  users,
  isMaskingActive,
  maskValue,
}: {
  doc: ApprovalDoc;
  form?: ApprovalForm;
  users: OrgLite['users'];
  isMaskingActive: boolean;
  maskValue: (rawVal: string, isSecret?: boolean) => string;
}) {
  const org: OrgLite = { users, depts: [] };
  const values: Record<string, FieldValue> = { ...doc.fieldValues };
  // 컬럼 body 를 본문 키 값으로 우선 — 'body' 키를 표 등 다른 종류가 쓰면 본문은 별도 키라 덮어쓰지 않는다
  const bodyKey = documentBodyKeyOf(form?.fields);
  if (doc.body) values[bodyKey] = doc.body;
  // '문서제목' 칸 = 문서 제목
  const titleField = titleFieldOf(form?.fields);
  if (titleField) values[titleField.key] = doc.title;

  const rows: React.ReactNode[] = [];

  // 서식 칸이 통째로 바뀌기 전에 낸 문서 — 지금 서식의 칸 대신 낸 그대로(본문만) 보여 준다
  const oldShape = staleDocKeys(form?.fields, doc).length > 0;
  const plainBody = doc.body || (oldShape ? String(doc.fieldValues?.[RESERVED_BODY_KEY] ?? '') : '');

  if (form && form.fields.length > 0 && !oldShape) {
    let lastSection = '';
    const isVisible = (f: FormField) => {
      if (!f.visibleIf) return true;
      const parts = f.visibleIf.split(':');
      if (parts.length !== 2) return true;
      return String(values[parts[0]] ?? '') === parts[1];
    };
    for (const f of form.fields) {
      if (f.type === '안내문') continue;
      if (!isVisible(f)) continue;

      const pushSection = () => {
        if (f.section && f.section !== lastSection) {
          rows.push(
            <div key={`sec-${f.key}`} className="pb-1.5 pt-2.5 text-[0.78125rem] font-bold" style={{ color: '#101830' }}>
              {f.section}
            </div>,
          );
          lastSection = f.section;
        }
      };

      if (f.type === '직인') {
        pushSection();
        rows.push(<SealFieldRow key={f.key} label={sealTextOf(f, doc.fieldValues)} stamped={doc.status === '완료'} />);
        continue;
      }

      if (f.type === '회사정보') {
        pushSection();
        rows.push(<div key={f.key} className="py-1.5"><CompanyLetterhead field={f} /></div>);
        continue;
      }

      if (f.type === '표') {
        const tbl = renderTable(f, values, isMaskingActive, maskValue, doc.status === '완료', approvedDateText(doc));
        if (!tbl) continue;
        pushSection();
        rows.push(
          <div key={f.key} className="py-1.5">
            {f.label && <div className="mb-1 text-[0.71875rem] text-ink3">{f.label}</div>}
            {tbl}
          </div>,
        );
        continue;
      }

      const rawText = fieldText(f, values, org);
      const text = maskValue(rawText, f.isSecret);
      const isBlurred = f.isSecret && isMaskingActive;
      if (!rawText || rawText === '—') continue;
      pushSection();

      if (f.type === '장문' || f.key === bodyKey) {
        rows.push(
          <div key={f.key} className="py-1.5">
            <div className="mb-1 text-[0.71875rem] text-ink3 flex items-center gap-1">
              {f.label}
              {isBlurred && <span className="text-[0.5625rem] font-bold text-amber-600 bg-amber-500/10 px-1 py-0.2 rounded">🔒 보안</span>}
            </div>
            <div className={`whitespace-pre-line break-words text-[0.8125rem] leading-relaxed text-ink ${isBlurred ? 'blur-xs select-none opacity-60' : ''}`} style={{ overflowWrap: 'anywhere' }}>
              {text}
            </div>
          </div>,
        );
      } else {
        rows.push(
          <div key={f.key} className="flex items-start gap-2 py-1">
            <span className="w-20 shrink-0 text-[0.78125rem] text-ink3">{f.label}</span>
            <span className={`min-w-0 flex-1 whitespace-pre-line break-words text-[0.78125rem] font-semibold text-ink ${isBlurred ? 'blur-xs select-none opacity-60' : ''}`} style={{ overflowWrap: 'anywhere' }}>
              {text}
            </span>
            {isBlurred && <span className="shrink-0 text-[0.5625rem] font-bold text-amber-600 bg-amber-500/10 px-1.5 py-0.5 rounded">🔒 보안</span>}
          </div>,
        );
      }
    }
  } else if (plainBody) {
    rows.push(
      <div key="body" className="whitespace-pre-line break-words text-[0.8125rem] leading-relaxed text-ink" style={{ overflowWrap: 'anywhere' }}>
        {plainBody}
      </div>,
    );
  }

  if (rows.length === 0) return <div className="text-[0.8125rem] text-ink">(본문 없음)</div>;
  return (
    <SealMarkProvider markId={sealMarkIdOf(form?.fields)}>
      <div className="flex flex-col">{rows}</div>
    </SealMarkProvider>
  );
}

/** 표(表) 필드 렌더 — { cols, rows, headerValues } 구조. 병합 및 셀 단위 마스킹 처리 완벽 이식. */
function renderTable(
  f: FormField,
  values: Record<string, FieldValue>,
  isMaskingActive: boolean,
  maskValue: (rawVal: string, isSecret?: boolean) => string,
  sealStamped = false,
  /** 결재가 끝난 날 — 발주서 확인란 날짜에 쓴다 */
  approvedDate = ''
): React.ReactNode | null {
  const raw = values[f.key];
  if (typeof raw !== 'string' || !raw) return null;

  const sheet = withOrderConfirmDate(resolveViewSheet(f.placeholder, raw, f.options), approvedDate);
  if (sheet.cols.length === 0) return null;

  return (
    // 가로 스크롤 상자는 위아래로 넘친 직인도 잘라 내므로, 직인 칸이 있으면 상자 안 위아래에 직인이 넘칠 자리를 둔다
    <div className={`overflow-x-auto my-1.5 rounded-lg border border-black/10 ${hasSealCell(sheet) ? 'py-3' : ''}`}>
      <SheetView
        sheet={sheet}
        allSecret={f.isSecret}
        isMaskingActive={isMaskingActive}
        maskValue={maskValue}
        tone="theme"
        sealStamped={sealStamped}
      />
    </div>
  );
}
