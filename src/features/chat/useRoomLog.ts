import { useQuery } from '@tanstack/react-query';
import { chatRoomLogRepo } from '@/data/chatRoom/chatRoomLog.repo';

export const ROOM_LOG_KEY = 'chatRoomLog';

/** 한 방의 변경 기록 — 방 정보 창에서 [변경 기록]을 눌렀을 때만 읽는다(enabled) */
export function useRoomLog(roomId: string, enabled: boolean) {
  return useQuery({
    queryKey: [ROOM_LOG_KEY, roomId],
    queryFn: () => chatRoomLogRepo.listByRoom(roomId),
    enabled: enabled && !!roomId,
    staleTime: 10_000,
  });
}
