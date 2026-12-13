import { useEffect, useMemo, useState } from 'react';
import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import {
  actualGrantEntryOf,
  actualGrantNote,
  adjustEntryOf,
  formatMinutes,
  pendingPlanDocs,
  substituteGrantMinutes,
  substituteGrantNoticeText,
  SUBSTITUTE_GRANT_NOTICE_TITLE,
} from '@/domain/leave/substituteLedger';
import { DocumentExistsError } from '@/data/_backend/crudBackend';
import {
  SUBSTITUTE_LEDGER_UPDATED_EVENT,
  substituteLedgerBackend,
  substituteLedgerStore,
} from '@/data/substituteLedger/substituteLedger.repo';
import { notificationRepo } from '@/data/notification/notification.repo';
import { nowLocalIso } from '@/shared/lib/datetime';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

const inputCls = 'h-8 w-14 rounded-md border border-border-hi bg-panel px-2 text-right text-[0.75rem] tabular-nums text-ink outline-none focus:border-teal';

/**
 * 관리자 콘솔 › 연차 관리 — 대체휴무 지급 대기.
 * 결재 완료된 휴일근무 사전 신청서 중 근무일이 지났는데 아직 지급되지 않은 것.
 * 보통은 근무 다음 날 아침 서버가 근태로 지급한다. 근태가 없는 건만 관리자가 실제 근무시간을 넣어 직접 지급한다
 * (같은 규칙: 8시간까지 × 1.5, 지급되면 본인에게 알림).
 */
export function SubstitutePendingPanel({ approvals, canManage, adminName }: { approvals: ApprovalDoc[]; canManage: boolean; adminName: string }) {
  const [ver, setVer] = useState(0);
  useEffect(() => {
    const on = () => setVer((v) => v + 1);
    window.addEventListener(SUBSTITUTE_LEDGER_UPDATED_EVENT, on);
    return () => window.removeEventListener(SUBSTITUTE_LEDGER_UPDATED_EVENT, on);
  }, []);

  const today = nowLocalIso().slice(0, 10);
  const rows = useMemo(
    () => pendingPlanDocs(approvals.filter((d) => !d.cancelTargetDocId), substituteLedgerStore.getAll(), today).filter((p) => p.state === 'WAITING'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [approvals, today, ver],
  );

  const [input, setInput] = useState<Record<string, { h: string; m: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const minutesOf = (docId: string) => {
    const v = input[docId];
    const h = Number(v?.h || 0);
    const m = Number(v?.m || 0);
    return Number.isFinite(h) && Number.isFinite(m) ? Math.max(0, Math.round(h * 60 + m)) : 0;
  };

  const grant = async (doc: ApprovalDoc) => {
    const actual = minutesOf(doc.id);
    if (actual <= 0) {
      setMessage('실제 근무시간을 넣어 주세요.');
      return;
    }
    if (!window.confirm(`${doc.drafterName} · 실제 근무 ${formatMinutes(actual)} → 대체휴무 ${formatMinutes(substituteGrantMinutes(actual))} 지급할까요?`)) return;
    setBusy(doc.id);
    setMessage(null);
    try {
      const now = nowLocalIso();
      const old = substituteLedgerStore.getAll().find((e) => e.id === `SHL-G-${doc.id}`);
      const entry = old
        ? adjustEntryOf(old, actual, now, adminName)
        : actualGrantEntryOf(doc, actual, now, { by: adminName, note: `${actualGrantNote(actual)} · 관리자 입력` });
      if (!entry) throw new Error('지급할 시간이 없습니다.');
      await substituteLedgerBackend.insert(entry);
      if (entry.minutes !== 0) {
        await notificationRepo.create({
          userId: doc.drafterId,
          type: '시스템',
          title: SUBSTITUTE_GRANT_NOTICE_TITLE,
          text: substituteGrantNoticeText(entry),
          senderName: '근태',
          linkUrl: '/gw/commute',
        });
      }
      await substituteLedgerStore.hydrate();
      setInput((s) => {
        const next = { ...s };
        delete next[doc.id];
        return next;
      });
      setMessage(`${doc.drafterName} 대체휴무를 지급했습니다.`);
    } catch (e) {
      if (e instanceof DocumentExistsError) {
        await substituteLedgerStore.hydrate();
        setMessage('이미 지급된 건입니다. 목록을 새로 고쳤습니다.');
      } else {
        setMessage(`지급하지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card title={`대체휴무 지급 대기 (${rows.length})`} bodyClassName="p-0">
      {rows.length === 0 ? (
        <p className="px-4 py-3 text-[0.75rem] text-ink3">지급을 기다리는 휴일근무가 없습니다.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[0.75rem]">
            <thead className="bg-panel-alt/60 text-left text-ink2">
              <tr>
                <th className="px-3 py-2 font-semibold">근무일</th>
                <th className="px-3 py-2 font-semibold">이름</th>
                <th className="px-3 py-2 font-semibold">사전 신청</th>
                <th className="px-3 py-2 font-semibold">상태</th>
                {canManage && <th className="px-3 py-2 text-right font-semibold">실제 근무시간 직접 지급</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map(({ doc, workDate }) => {
                const fv = doc.fieldValues ?? {};
                const passed = daysBetween(workDate, today);
                const actual = minutesOf(doc.id);
                return (
                  <tr key={doc.id}>
                    <td className="px-3 py-2 tabular-nums text-ink">{workDate}</td>
                    <td className="px-3 py-2 font-semibold text-ink">{doc.drafterName}</td>
                    <td className="px-3 py-2 text-ink2">
                      <span className="tabular-nums">{doc.docNo}</span>
                      <span className="ml-2 text-[0.6875rem] text-ink3">
                        예정 {String(fv.planStart ?? '')}~{String(fv.planEnd ?? '')}
                        {fv.planHours ? ` (${String(fv.planHours)}시간)` : ''}
                      </span>
                    </td>
                    {/* 매일 아침 근태가 있으면 자동 지급된다 — 여기 남아 있으면 아직 근태가 안 들어온 것(늦게 결재된 건은 다음 날 아침) */}
                    <td className="px-3 py-2 font-semibold text-amber-600">
                      근태 확인 중<span className="ml-1.5 text-[0.6875rem] font-normal text-ink3">근무일 {passed}일 지남</span>
                    </td>
                    {canManage && (
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1.5">
                          <input
                            className={inputCls}
                            inputMode="numeric"
                            placeholder="0"
                            value={input[doc.id]?.h ?? ''}
                            onChange={(e) => setInput((s) => ({ ...s, [doc.id]: { h: e.target.value.replace(/\D/g, ''), m: s[doc.id]?.m ?? '' } }))}
                          />
                          <span className="text-ink3">시간</span>
                          <input
                            className={inputCls}
                            inputMode="numeric"
                            placeholder="0"
                            value={input[doc.id]?.m ?? ''}
                            onChange={(e) => setInput((s) => ({ ...s, [doc.id]: { h: s[doc.id]?.h ?? '', m: e.target.value.replace(/\D/g, '') } }))}
                          />
                          <span className="text-ink3">분</span>
                          <span className="w-24 text-right text-[0.6875rem] tabular-nums text-ink3">
                            {actual > 0 ? `→ ${formatMinutes(substituteGrantMinutes(actual))}` : ''}
                          </span>
                          <Button size="sm" variant="primary" disabled={busy !== null || actual <= 0} onClick={() => void grant(doc)}>
                            지급
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {message && <p className="border-t border-border px-4 py-2 text-[0.71875rem] text-ink2">{message}</p>}
    </Card>
  );
}
