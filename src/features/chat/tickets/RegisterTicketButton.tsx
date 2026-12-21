import { ClipboardCheck } from 'lucide-react';
import type { ChatMessage } from '@/domain/chatMessage/schema';
import { registerBlock } from '@/domain/chatTicket/rules';
import { useTicketOfMessage } from './useChatTickets';

/** 말풍선 옆 [업무로 등록] 단추 — 내가 보낸 메시지이고 아직 업무가 아닐 때만 보인다(우클릭 메뉴와 같은 조건) */
export function RegisterTicketButton({ message, me, onClick }: { message: ChatMessage; me: string; onClick: (m: ChatMessage) => void }) {
  const ticket = useTicketOfMessage(message.id);
  if (ticket || registerBlock(message, me)) return null;
  return (
    <button
      type="button"
      onClick={() => onClick(message)}
      title="업무로 등록"
      aria-label="업무로 등록"
      className="grid h-6 w-6 place-items-center rounded-full text-ink3 hover:bg-panel-alt hover:text-[#2279ac]"
    >
      <ClipboardCheck size={13} />
    </button>
  );
}
