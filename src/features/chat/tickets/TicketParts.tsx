import { Check } from 'lucide-react';
import { TICKET_STATUS_LABEL, type ChatTicket, type TicketStatus } from '@/domain/chatTicket/schema';
import { doneAtOf, dueLabel, hasDone, isImportant, isOverdue, progressOf, ticketActions, type TicketAction } from '@/domain/chatTicket/rules';
import { useChangeTicketStatus } from './useChatTickets';
import { confirmDialog } from '@/shared/ui/dialog';

/**
 * 업무 화면 공용 조각 — 상태 글자, 기한 표시, 누가 완료했나, 완료·취소 누르기.
 * 말풍선 아래 업무 표시와 업무 창이 같이 쓴다. 색은 남은 업무 노랑·완료 초록·취소 회색.
 */

export const STATUS_STYLE: Record<TicketStatus, { fg: string; bg: string }> = {
  open: { fg: '#b26a00', bg: '#fff3dc' },
  done: { fg: '#2e7d4f', bg: '#e3f4e9' },
  canceled: { fg: '#7a8496', bg: '#eef0f4' },
};
const LATE = '#e0483b';

/** 상태 글자 — 받는 사람이 여럿인 남은 업무는 '2/5 완료'처럼 몇 명이 끝냈는지 */
export function statusText(t: Pick<ChatTicket, 'status' | 'assigneeIds' | 'doneIds'>): string {
  const { done, total } = progressOf(t);
  return t.status === 'open' && total > 1 ? `${done}/${total} 완료` : TICKET_STATUS_LABEL[t.status];
}

/** 기한 — 지났으면 빨갛게 */
export function DueText({ ticket, today }: { ticket: Pick<ChatTicket, 'due' | 'status'>; today: string }) {
  if (!ticket.due) return null;
  const late = isOverdue(ticket, today);
  return (
    <span className="shrink-0 tabular-nums" style={late ? { color: LATE, fontWeight: 700 } : undefined} title={`기한 ${ticket.due}`}>
      {dueLabel(ticket.due, today)}
    </span>
  );
}

/** 'M/D' — 날짜를 못 읽으면 빈 글자 */
export function monthDay(iso: string): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${d.getMonth() + 1}/${d.getDate()}` : '';
}

/**
 * 누가 처리했나 — 받는 사람 이름을 하나씩: 완료한 사람은 초록 체크, 아직인 사람은 회색.
 * 완료한 사람을 앞에 모아, 한눈에 '누가 했고 누가 남았는지' 보이게 한다.
 */
export function PeopleStatus({ ticket, nameOf }: { ticket: Pick<ChatTicket, 'status' | 'assigneeIds' | 'doneIds' | 'doneAts'>; nameOf: (id: string) => string }) {
  const people = ticket.assigneeIds.map((id) => ({ id, name: nameOf(id) || '알 수 없음', done: hasDone(ticket, id), on: monthDay(doneAtOf(ticket, id)) }));
  const ordered = [...people.filter((p) => p.done), ...people.filter((p) => !p.done)];
  return (
    <ul className="flex flex-wrap gap-1" aria-label="받는 사람별 처리">
      {ordered.map((p) => (
        <li
          key={p.id}
          title={p.done ? (p.on ? `${p.on} 완료` : '완료') : '아직'}
          className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[0.65625rem] font-semibold ${
            p.done ? 'bg-[#e3f4e9] text-[#2e7d4f]' : ticket.status === 'canceled' ? 'bg-[#eef0f4] text-ink3' : 'border border-dashed border-border-hi text-ink3'
          }`}
        >
          {p.done && <Check size={11} strokeWidth={3} aria-hidden />}
          {p.name}
          {p.done && p.on && <span className="font-normal tabular-nums opacity-80">{p.on}</span>}
          <span className="sr-only">{p.done ? ' 완료' : ' 아직'}</span>
        </li>
      ))}
    </ul>
  );
}

const ACTION_LABEL: Record<TicketAction, string> = { done: '완료', canceled: '취소' };

/** 완료·취소 누르기 — 되돌릴 수 없어 누르기 전에 묻는다. busy: 처리 중 */
export function useTicketAction(ticket: ChatTicket, me: string, meName: string) {
  const change = useChangeTicketStatus();
  const run = async (to: TicketAction) => {
    const ask = to === 'done' ? '완료하시겠습니까?\n완료하면 되돌릴 수 없습니다.' : '취소하시겠습니까?\n취소하면 되돌릴 수 없습니다.';
    if (!(await confirmDialog(`'${ticket.title}' 업무를 ${ask}`))) return;
    try {
      await change.mutateAsync({ id: ticket.id, to, actor: { id: me, name: meName } });
    } catch (e) {
      window.alert((e as Error)?.message || '처리하지 못했습니다.');
    }
  };
  return { run, busy: change.isPending, can: (to: TicketAction) => ticketActions(ticket, me).includes(to) };
}

/** 대화방 말풍선 아래의 [완료] 단추 — 내가 받는 사람이고 아직 안 눌렀을 때만 */
export function DoneButton({ ticket, me, meName }: { ticket: ChatTicket; me: string; meName: string }) {
  const { run, busy, can } = useTicketAction(ticket, me, meName);
  if (!can('done')) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        void run('done');
      }}
      className="rounded-lg px-2 py-0.5 text-[0.65625rem] font-bold text-white disabled:opacity-50"
      style={{ background: '#2e9e5b' }}
    >
      {ACTION_LABEL.done}
    </button>
  );
}

/** 받는 사람 글자 — 전체에게 보낸 업무는 '전체 N명', 아니면 이름 나열(많으면 '외 N명') */
export function assigneesText(t: Pick<ChatTicket, 'assigneeIds' | 'toAll'>, nameOf: (id: string) => string, max = 2): string {
  if (t.toAll) return `전체 ${t.assigneeIds.length}명`;
  const names = t.assigneeIds.map((id) => nameOf(id) || '알 수 없음');
  return names.length > max ? `${names.slice(0, max).join(', ')} 외 ${names.length - max}명` : names.join(', ');
}

/** 중요 업무 표시 — 빨간 '중요' 글자. 보통 업무는 아무것도 안 그린다 */
export function ImportantMark({ ticket, className = '' }: { ticket: ChatTicket; className?: string }) {
  if (!isImportant(ticket)) return null;
  return <b className={`shrink-0 text-[#e0483b] ${className}`}>중요</b>;
}
