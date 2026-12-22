import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/app/auth/AuthProvider';
import { chatRoomRepo } from '@/data/chatRoom/chatRoom.repo';
import { chatTicketRepo, type RegisterTicketInput } from '@/data/chatTicket/chatTicket.repo';
import type { ChatTicket } from '@/domain/chatTicket/schema';
import type { TicketAction, TicketEdit } from '@/domain/chatTicket/rules';
import { serverNowLocalIso } from '@/shared/lib/serverClock';
import { chatPollInterval, useChatRealtime } from '../chatRealtime';
import { CHAT_ROOMS_KEY } from '../useChatRooms';

/** chatRealtime 의 TICKETS_KEY 와 같다 — 업무 문서가 바뀌면 다시 읽는다 */
export const CHAT_TICKETS_KEY = 'chatTickets';

/** 업무를 받아 오는 방법 — 내가 들어 있는 방들의 업무와, 나간 방이라도 내가 보냈거나 받은 업무(방 목록은 같은 화면이 받아 둔 캐시를 쓴다) */
function ticketsQuery(qc: QueryClient, me: string) {
  return {
    queryKey: [CHAT_TICKETS_KEY, me],
    queryFn: async () => {
      const rooms = await qc.ensureQueryData({ queryKey: [CHAT_ROOMS_KEY, me], queryFn: () => chatRoomRepo.list(me) });
      return chatTicketRepo.listMine(me, rooms.map((r) => r.id));
    },
    enabled: !!me,
  };
}

/**
 * 내 방들의 업무 — 화면이 방·사람·메시지로 거른다. 실시간 구독·다시 읽기 주기를 건다(목록·업무 창·대화방에서 한 번씩).
 */
export function useChatTickets(enabled = true) {
  useChatRealtime();
  const qc = useQueryClient();
  const me = useAuth().user?.id ?? '';
  const q = ticketsQuery(qc, me);
  return useQuery({ ...q, enabled: enabled && q.enabled, refetchInterval: chatPollInterval });
}

/** 목록 하나에 메시지 번호 → 업무 표를 한 번만 만든다(말풍선마다 다시 훑지 않게) */
const byMessageCache = new WeakMap<readonly ChatTicket[], Map<string, ChatTicket>>();
function byMessage(tickets: readonly ChatTicket[]): Map<string, ChatTicket> {
  let map = byMessageCache.get(tickets);
  if (!map) {
    map = new Map(tickets.filter((t) => t.messageId).map((t) => [t.messageId, t]));
    byMessageCache.set(tickets, map);
  }
  return map;
}

/**
 * 이 메시지에 등록된 업무(없으면 undefined) — 말풍선마다 부르므로 캐시만 읽는다
 * (실시간 구독·다시 읽기 주기는 대화방 화면의 useChatTickets 한 곳이 맡는다).
 */
export function useTicketOfMessage(messageId: string): ChatTicket | undefined {
  const qc = useQueryClient();
  const me = useAuth().user?.id ?? '';
  const { data } = useQuery({ ...ticketsQuery(qc, me), staleTime: Infinity });
  return data ? byMessage(data).get(messageId) : undefined;
}

/**
 * 메시지를 지우기 전에 물어볼 글 — 지울 메시지 중에 끝나지 않은 업무로 등록된 것이 있으면 업무도 취소된다고 알린다.
 * 캐시만 읽는다(대화방 화면이 이미 업무를 읽고 있다).
 */
export function useDeleteMessageConfirm(): (messageIds: readonly string[]) => string {
  const qc = useQueryClient();
  const me = useAuth().user?.id ?? '';
  const { data } = useQuery({ ...ticketsQuery(qc, me), staleTime: Infinity });
  return (messageIds) => {
    const map = data ? byMessage(data) : undefined;
    const open = messageIds.some((id) => map?.get(id)?.status === 'open');
    return open
      ? '업무로 등록된 메시지입니다.\n삭제하면 이 업무도 함께 취소되고, 받는 사람에게 취소 알림이 갑니다.\n\n모든 참여자의 화면에서 삭제할까요? 삭제하면 되돌릴 수 없습니다.'
      : '이 메시지를 모든 참여자의 화면에서 삭제할까요?\n삭제하면 되돌릴 수 없습니다.';
  };
}

/** 오늘('YYYY-MM-DD') — 서버 시각 기준(기한 지남 판단) */
export const ticketToday = (): string => serverNowLocalIso().slice(0, 10);

const refresh = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: [CHAT_TICKETS_KEY] }),
    qc.invalidateQueries({ queryKey: ['chatThread'] }),
    qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] }),
  ]);

export function useRegisterTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RegisterTicketInput) => chatTicketRepo.register(input),
    onSuccess: () => refresh(qc),
  });
}

/** 업무 고치기 — 등록한 사람이 기한·받는 사람·중요 표시를 바꾼다 */
export function useEditTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, change, actor }: { id: string; change: TicketEdit; actor: { id: string; name: string } }) => chatTicketRepo.edit(id, change, actor),
    onSettled: () => refresh(qc),
  });
}

export function useChangeTicketStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, to, actor }: { id: string; to: TicketAction; actor: { id: string; name: string } }) => chatTicketRepo.changeStatus(id, to, actor),
    onSettled: () => refresh(qc),
  });
}
