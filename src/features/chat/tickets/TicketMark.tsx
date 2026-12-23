import type { ReactNode } from 'react';
import { useAuth } from '@/app/auth/AuthProvider';
import type { TicketStatus } from '@/domain/chatTicket/schema';
import { isOpenTicket } from '@/domain/chatTicket/rules';
import { useUsers } from '@/features/user/useUsers';
import { DoneButton, DueText, ImportantMark, STATUS_STYLE, assigneesText, statusText } from './TicketParts';
import { ticketToday, useTicketOfMessage } from './useChatTickets';

/** 말풍선 색 — 남은 업무는 노랑, 완료는 초록, 취소는 원래 색 */
const BUBBLE: Record<TicketStatus, string> = {
  open: '[&_[data-bubble]]:!border-[#f1cd7c] [&_[data-bubble]]:!bg-[#ffecb8] [&_[data-ticket-frame]]:!border-2 [&_[data-ticket-frame]]:!border-[#f1cd7c]',
  done: '[&_[data-bubble]]:!border-[#a9dcbc] [&_[data-bubble]]:!bg-[#d9f2e2] [&_[data-ticket-frame]]:!border-2 [&_[data-ticket-frame]]:!border-[#a9dcbc]',
  canceled: '',
};

/**
 * 업무로 등록된 메시지 표시 — 말풍선 줄(children)을 감싼다.
 * 말풍선(data-bubble) 색으로 업무임을 알리고(남은 업무 노랑·완료 초록), 바로 아래에 글자 한 줄만 붙인다:
 * 상태(여럿이면 '2/5 완료') · 받는 사람 · 기한. 내가 받는 사람이고 아직 안 눌렀으면 그 줄 끝에 [완료].
 * 그 줄은 말풍선에 바짝 붙이고 다음 메시지와는 띄워서, 어느 메시지의 업무인지 한눈에 보이게 한다.
 * 취소는 업무 창에서 한다. 등록되지 않은 메시지는 그대로 그린다.
 */
export function TicketMark({ messageId, me, mine, locked = false, children }: { messageId: string; me: string; mine: boolean; /** 읽을 수만 있는 방 — [완료] 단추를 숨긴다 */ locked?: boolean; children: ReactNode }) {
  const ticket = useTicketOfMessage(messageId);
  const meName = useAuth().user?.name ?? '';
  const { data: users = [] } = useUsers();
  if (!ticket) return <>{children}</>;
  const nameOf = (id: string) => (id === me ? '나' : users.find((u) => u.id === id)?.name || '알 수 없음');
  const live = isOpenTicket(ticket);
  return (
    <div data-ticket-mark className={`mb-3 [&:has(+[data-reactions])]:mb-0 ${BUBBLE[ticket.status]}`}>
      {children}
      <div
        className={`mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-1 px-1 text-[0.65625rem] text-ink3 ${mine ? 'justify-end' : 'justify-start'}`}
        aria-label={`업무: ${ticket.title}`}
      >
        {live && <ImportantMark ticket={ticket} className="mr-0.5" />}
        <b style={{ color: STATUS_STYLE[ticket.status].fg }}>{statusText(ticket)}</b>
        <span className="max-w-[10rem] truncate" title="받는 사람">· {assigneesText(ticket, nameOf)}</span>
        {live && ticket.due && <>· <DueText ticket={ticket} today={ticketToday()} /></>}
        {live && !locked && <span className="ml-1"><DoneButton ticket={ticket} me={me} meName={meName} /></span>}
      </div>
    </div>
  );
}
