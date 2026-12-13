import { lazy, Suspense, useState, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { LeaveLedgerEntry } from '@/domain/leave/ledger';
import type { AdjustmentType } from '@/domain/leave/adjustmentStore';
import { formatMinutes, substituteUseMinutes, type SubstituteDetail } from '@/domain/leave/substituteLedger';
import { substitutePendingHint, substitutePendingLabel } from '@/domain/leave/userLeaveBalance';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';

const ADJUSTMENT_LABEL: Record<AdjustmentType, string> = {
  REWARD: '포상휴가',
  SPECIAL: '특별휴가',
  MANUAL: '기타 가감',
  PENALTY: '공제',
  CARRYOVER: '이월 조정',
};

// 결재 문서 보기는 문서 번호를 처음 누를 때만 내려받는다(원장 화면을 여는 속도에 영향 없음)
const DocPreviewModal = lazy(() =>
  import('@/modules/gw/approval/RelatedDocDetailModal').then((m) => ({ default: m.RelatedDocDetailModal })),
);

const SUBSTITUTE_STATUS: Record<SubstituteDetail['status'], { label: string; tone: string }> = {
  AVAILABLE: { label: '사용 가능', tone: 'text-emerald-600' },
  USED: { label: '사용 완료', tone: 'text-ink3' },
  EXPIRED: { label: '기간 만료', tone: 'text-rose-500' },
  REVOKED: { label: '취소됨', tone: 'text-ink3' },
};

const days = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}일`;
const signed = (n: number) => (n > 0 ? `+${days(n)}` : days(n));

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-[0.71875rem] font-extrabold text-ink2">{title}</h3>
      {children}
    </section>
  );
}

function Stat({ label, value, tone = 'text-ink' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-border bg-panel-alt/40 px-2.5 py-2">
      <div className="text-[0.625rem] font-bold text-ink3">{label}</div>
      <div className={`mt-0.5 text-[0.875rem] font-extrabold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}

/** 문서 번호 — 누르면 그 문서를 창으로 띄운다 */
function DocLink({ docId, docNo, onOpen }: { docId: string; docNo: string; onOpen: (docId: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(docId)} title="문서 보기" className="font-semibold text-teal underline-offset-2 hover:underline">
      {docNo || docId}
    </button>
  );
}

const th = 'px-2 py-1.5 text-left text-[0.65625rem] font-bold text-ink3';
const td = 'px-2 py-1.5 text-[0.71875rem] tabular-nums';

/**
 * 직원 한 명의 연차 상세 — 지금 연차 기간 숫자, 지난 기간별 발생·사용·소멸, 대체휴무 발생·잔여, 사용·조정 내역.
 * 내역의 문서 번호를 누르면 그 결재 문서를 창으로 띄운다 — 이 원장을 볼 수 있는 사람(본인, 근태 열람 권한자)은 근거 문서도 본다.
 * 업무 화면(보기 전용)과 관리자 콘솔(onAdjust 가 있으면 '연차 조정' 단추)이 같이 쓴다.
 */
export function LeavePersonDetailModal({
  entry,
  onClose,
  onAdjust,
}: {
  entry: LeaveLedgerEntry | null;
  onClose: () => void;
  onAdjust?: (entry: LeaveLedgerEntry) => void;
}) {
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  if (!entry) return null;
  const e = entry;
  const sub = e.substituteHoliday;
  // 문서 창이 떠 있을 때의 닫기(Esc 포함)는 문서 창만 닫는다
  const close = () => (previewDocId ? setPreviewDocId(null) : onClose());
  const inYear = (date: string) => !date || (date >= e.leaveYear.start && date <= e.leaveYear.end);
  const service = e.isUnderOneYear ? `1년 미만 (${e.serviceMonths}개월)` : `${e.serviceYears}년 ${e.serviceMonths % 12}개월`;

  return (
    <>
    <Modal
      open
      onClose={close}
      width={720}
      title={
        <span>
          {e.name} <span className="text-[0.75rem] font-semibold text-ink3">{e.dept} · {e.position}</span>
        </span>
      }
      footer={
        <div className="flex justify-end gap-2">
          {onAdjust && (
            <Button size="sm" variant="primary" onClick={() => onAdjust(e)}>
              <SlidersHorizontal size={12} />
              <span>연차 조정</span>
            </Button>
          )}
          <Button size="sm" onClick={onClose}>닫기</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[0.71875rem] text-ink2">
          <span>입사일 <strong className="tabular-nums text-ink">{e.hireDate}</strong></span>
          <span>근속 <strong className="text-ink">{service}</strong></span>
          <span>연차 기간 <strong className="tabular-nums text-ink">{e.leaveYear.start} ~ {e.leaveYear.end}</strong></span>
        </div>

        <Section title="지금 연차 기간">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            <Stat label={e.isUnderOneYear ? '월별 발생' : '법정 발생'} value={days(e.entitledDays)} />
            <Stat label="조정" value={e.adjustedDays ? signed(e.adjustedDays) : '—'} tone={e.adjustedDays < 0 ? 'text-rose-500' : 'text-ink'} />
            <Stat label="총 부여" value={days(e.totalGrantedDays)} />
            <Stat label="사용" value={days(e.usedDays)} tone="text-emerald-600" />
            <Stat label="신청중" value={e.pendingDays ? days(e.pendingDays) : '—'} tone="text-amber-600" />
            <Stat label="잔여" value={days(e.remainingDays)} tone={e.remainingDays < 0 ? 'text-rose-500' : 'text-teal'} />
          </div>
          {e.advanceStatus.isAdvanceUsed && (
            <p className="text-[0.6875rem] font-semibold text-amber-600">
              선사용 {days(e.advanceStatus.offsetRemainingDays)} — 매월 개근으로 생기는 연차에서 차례로 상계
              {e.advanceStatus.estimatedFullOffsetDate ? ` (${e.advanceStatus.estimatedFullOffsetDate} 정상화 예상)` : ''}
            </p>
          )}
        </Section>

        <Section title="지난 연차 기간">
          {e.pastYears.length === 0 ? (
            <p className="text-[0.71875rem] text-ink3">지난 연차 기간이 없습니다.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse">
                <thead className="bg-panel-alt/60">
                  <tr>
                    <th className={th}>기간</th>
                    <th className={`${th} text-right`}>부여</th>
                    <th className={`${th} text-right`}>사용</th>
                    <th className={`${th} text-right`}>소멸</th>
                    <th className={`${th} text-right`}>초과 사용</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {e.pastYears.map((p) => (
                    <tr key={p.start}>
                      <td className={td}>
                        {p.start} ~ {p.end}
                        {p.beforeRecords && (
                          <span className="ml-1.5 rounded border border-amber-500/30 px-1 py-0.5 text-[0.59375rem] font-bold text-amber-600" title="그룹웨어 휴가 기록이 시작되기 전 기간이 섞여 있어, 기록 밖 사용분은 빠져 있을 수 있습니다">
                            기록 이전 포함
                          </span>
                        )}
                      </td>
                      <td className={`${td} text-right`}>
                        {days(p.grantedDays)}
                        {p.adjustedDays !== 0 && <span className="ml-1 text-[0.625rem] text-ink3">(조정 {signed(p.adjustedDays)})</span>}
                      </td>
                      <td className={`${td} text-right`}>{days(p.usedDays)}</td>
                      <td className={`${td} text-right font-bold ${p.expiredDays > 0 && !p.beforeRecords ? 'text-rose-500' : 'text-ink3'}`}>
                        {p.expiredDays > 0 ? (p.beforeRecords ? `최대 ${days(p.expiredDays)}` : days(p.expiredDays)) : '—'}
                      </td>
                      <td className={`${td} text-right ${p.overUsedDays > 0 ? 'text-amber-600 font-bold' : 'text-ink3'}`}>{p.overUsedDays > 0 ? days(p.overUsedDays) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title={`대체휴무 (${sub.detailList.length})`}>
          {e.substitutePending.length > 0 && (
            <ul className="space-y-1">
              {e.substitutePending.map((p) => (
                <li key={p.docId} className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-[0.71875rem]">
                  <span className="font-semibold text-ink2">
                    {substitutePendingLabel(p)}
                    <span className="ml-2 text-[0.65625rem] font-normal text-ink3">{substitutePendingHint(p)}</span>
                  </span>
                  <DocLink docId={p.docId} docNo={p.docNo} onOpen={setPreviewDocId} />
                </li>
              ))}
            </ul>
          )}
          {sub.detailList.length === 0 ? (
            <p className="text-[0.71875rem] text-ink3">지급된 대체휴무가 없습니다. 휴일근로 결재가 끝나면 근로 시간(8시간까지)의 1.5배가 지급됩니다.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="총 지급" value={formatMinutes(sub.totalMin)} />
                <Stat label="사용" value={formatMinutes(sub.usedMin)} tone="text-emerald-600" />
                <Stat label="신청중" value={sub.pendingMin ? formatMinutes(sub.pendingMin) : '—'} tone="text-amber-600" />
                <Stat label="잔여" value={formatMinutes(sub.remainingMin)} tone="text-teal" />
              </div>
              {sub.expiringSoonCount > 0 && (
                <p className="text-[0.6875rem] font-semibold text-amber-600">30일 안에 만료되는 대체휴무가 {sub.expiringSoonCount}건 있습니다.</p>
              )}
              <div className="max-h-56 overflow-auto rounded-lg border border-border">
                <table className="w-full border-collapse">
                  <thead className="bg-panel-alt/60">
                    <tr>
                      <th className={th}>근무일</th>
                      <th className={`${th} text-right`}>휴일근로</th>
                      <th className={`${th} text-right`}>지급 (1.5배·8시간까지)</th>
                      <th className={`${th} text-right`}>사용</th>
                      <th className={`${th} text-right`}>남음</th>
                      <th className={th}>만료일</th>
                      <th className={th}>상태</th>
                      <th className={`${th} text-right`}>근거 문서</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {sub.detailList.map((d) => {
                      const live = d.status === 'AVAILABLE' || d.status === 'USED';
                      const status = SUBSTITUTE_STATUS[d.status];
                      return (
                        <tr key={d.entry.id} className={live ? '' : 'opacity-55'}>
                          <td className={td}>{d.entry.workDate}</td>
                          <td className={`${td} text-right`}>{formatMinutes(d.workMin)}</td>
                          <td className={`${td} text-right font-bold`}>+{formatMinutes(d.grantedMin)}</td>
                          <td className={`${td} text-right`}>
                            {live && d.usedMin > 0 ? formatMinutes(d.usedMin) : '—'}
                            {live && d.pendingMin > 0 && <span className="ml-1 text-[0.625rem] text-amber-600">(신청중 {formatMinutes(d.pendingMin)})</span>}
                          </td>
                          <td className={`${td} text-right font-bold text-teal`}>{live ? formatMinutes(d.netMin - d.usedMin - d.pendingMin) : '—'}</td>
                          <td className={td}>{d.entry.expiresOn}</td>
                          <td className={`${td} font-semibold ${status.tone}`}>{status.label}</td>
                          <td className={`${td} text-right`}>
                            <DocLink docId={d.entry.sourceDocId} docNo={d.entry.sourceDocNo} onOpen={setPreviewDocId} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[0.65625rem] text-ink3">오래된 근무일의 대체휴무부터 차례로 씁니다. 사용한 날짜는 아래 휴가 사용 내역의 [대체휴무] 줄에 있습니다.</p>
            </>
          )}
        </Section>

        <Section title={`휴가 사용 내역 (${e.leaveHistory.length})`}>
          {e.leaveHistory.length === 0 ? (
            <p className="text-[0.71875rem] text-ink3">사용 내역이 없습니다.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-lg border border-border">
              <table className="w-full border-collapse">
                <tbody className="divide-y divide-border/60">
                  {e.leaveHistory.map((h) => {
                    const other = !inYear(h.startDate);
                    return (
                      <tr key={h.docId} className={other ? 'opacity-55' : ''}>
                        <td className={td}>{h.startDate === h.endDate ? h.startDate : `${h.startDate} ~ ${h.endDate}`}</td>
                        <td className={td}>
                          <span className="font-semibold">{h.leaveType}</span>
                          {other && <span className="ml-1.5 rounded border border-border px-1 py-0.5 text-[0.59375rem] font-bold text-ink3">다른 연차 기간</span>}
                        </td>
                        <td className={`${td} text-right font-bold`}>
                          {days(h.daysCount)}
                          {h.leaveType === '대체휴무' && <span className="ml-1 text-[0.625rem] font-semibold text-ink3">({formatMinutes(substituteUseMinutes(h.daysCount))})</span>}
                        </td>
                        <td className={`${td} text-right`}>
                          <span className={h.status === '완료' ? 'text-emerald-600' : 'text-amber-600'}>{h.status === '완료' ? '승인' : '결재 중'}</span>
                        </td>
                        <td className={`${td} text-right`}>
                          <DocLink docId={h.docId} docNo={h.docNo} onOpen={setPreviewDocId} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title={`수동 조정 내역 (${e.adjustmentHistory.length})`}>
          {e.adjustmentHistory.length === 0 ? (
            <p className="text-[0.71875rem] text-ink3">조정 내역이 없습니다.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse">
                <tbody className="divide-y divide-border/60">
                  {e.adjustmentHistory.map((a) => (
                    <tr key={a.id} className={inYear(a.grantedAt) ? '' : 'opacity-55'}>
                      <td className={td}>{a.grantedAt}</td>
                      <td className={td}>{ADJUSTMENT_LABEL[a.type] ?? a.type}</td>
                      <td className={`${td} text-right font-bold ${a.deltaDays < 0 ? 'text-rose-500' : 'text-emerald-600'}`}>{signed(a.deltaDays)}</td>
                      <td className={`${td} text-ink2`}>{a.reason}</td>
                      <td className={`${td} text-right text-ink3`}>{a.grantedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </Modal>
    {/* 상세 창 밖에 둔다 — 안에 두면 상세 창 크기에 잘린다 */}
    {previewDocId && (
      <Suspense fallback={null}>
        <DocPreviewModal docId={previewDocId} onClose={() => setPreviewDocId(null)} title="문서 보기" closeLabel="닫기" />
      </Suspense>
    )}
    </>
  );
}
