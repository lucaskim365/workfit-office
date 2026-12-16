import type { CommutePersonRow } from '../types';
import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import { FileText, CalendarCheck2 } from 'lucide-react';
import { useScopedMonthLeaves } from '@/features/commute/useScopedMonthLeaves';
import { useSecurityContext } from '@/features/auth/useSecurityContext';
import { commutePolicy } from '@/domain/security/policy/commutePolicy';
import { leaveChip } from '@/domain/commute/statusDisplay';
import { StatusBadge } from '@/features/commute/StatusBadge';

interface CommuteLeaveViewProps {
  month: string;
  approvals: ApprovalDoc[];
  personMap: Map<number, CommutePersonRow>;
  onSelectPerson: (person: CommutePersonRow) => void;
}

export function CommuteLeaveView({ month, approvals, personMap, onSelectPerson }: CommuteLeaveViewProps) {
  // 당월에 걸쳐있는 승인 완료 휴가 중 볼 수 있는 것 — 팀장은 자기 부서만(PWA 근태 관제와 같은 훅).
  // 예전에는 팀장에게도 전사 휴가가 다 보였다
  const leaveDocs = useScopedMonthLeaves(approvals, month);
  const scopeLabel = commutePolicy.getScope(useSecurityContext()) === 'ALL' ? '전사' : '부서';

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-panel shadow-2xs">
      <div className="flex flex-wrap items-center justify-between border-b border-border bg-panel-alt/50 px-4 py-3">
        <div className="flex items-center gap-2">
          <CalendarCheck2 size={16} className="text-teal" />
          <h3 className="text-xs font-extrabold text-ink">
            {scopeLabel} 승인 휴가 현황 ({month.slice(0, 4)}년 {Number(month.slice(5))}월 총 {leaveDocs.length}건)
          </h3>
        </div>
        <div className="text-[0.6875rem] text-ink3">
          전자결재를 통해 최종 승인된 공식 휴가 내역입니다.
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[0.71875rem]">
          <thead>
            <tr className="border-b border-border bg-panel-alt/80 text-[0.65625rem] font-bold text-ink2">
              <th className="p-3">휴가 기간</th>
              <th className="p-3">신청자</th>
              <th className="p-3">소속 부서</th>
              <th className="p-3 text-center">휴가 구분</th>
              <th className="p-3 text-center">사용 일수</th>
              <th className="p-3">결재 문서명</th>
              <th className="p-3 text-center">상세 기록</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {leaveDocs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-16 text-center text-xs text-ink3">
                  해당 월에 승인된 휴가 내역이 없습니다.
                </td>
              </tr>
            ) : (
              leaveDocs.map(({ doc, startDate, endDate, leaveType, days: daysCount }) => {
                const drafterName = (doc.drafterName || '').trim();
                let matchedPerson: CommutePersonRow | undefined;
                for (const p of personMap.values()) {
                  if (p.name.trim() === drafterName) {
                    matchedPerson = p;
                    break;
                  }
                }

                return (
                  <tr
                    key={doc.id}
                    onClick={() => matchedPerson && onSelectPerson(matchedPerson)}
                    className="hover:bg-panel-alt/60 cursor-pointer transition-colors"
                  >
                    <td className="p-3 font-extrabold text-ink tabular-nums">
                      {startDate === endDate ? startDate : `${startDate} ~ ${endDate}`}
                    </td>
                    <td className="p-3 font-bold text-ink">
                      <span className="hover:text-teal transition-colors">{drafterName}</span>
                    </td>
                    <td className="p-3 text-ink2">{doc.drafterDept || matchedPerson?.dept || '—'}</td>
                    <td className="p-3 text-center">
                      <StatusBadge chip={leaveChip(leaveType, doc.title)} />
                    </td>
                    <td className="p-3 text-center tabular-nums font-bold text-ink">
                      {daysCount}일
                    </td>
                    <td className="p-3 text-ink2 truncate max-w-xs" title={doc.title}>
                      <span className="flex items-center gap-1.5">
                        <FileText size={12} className="text-ink3 shrink-0" />
                        <span className="truncate">{doc.title}</span>
                      </span>
                    </td>
                    <td className="p-3 text-center">
                      {matchedPerson && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectPerson(matchedPerson!);
                          }}
                          className="rounded-md bg-panel-alt hover:bg-teal hover:text-white px-2 py-1 text-[0.625rem] font-bold text-ink2 border border-border transition-colors"
                        >
                          개인 근태
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
