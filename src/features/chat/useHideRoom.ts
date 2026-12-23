import type { ChatRoom } from '@/domain/chatRoom/schema';
import { hideRoom } from '@/features/chat/hiddenRooms';
import { confirmDialog } from '@/shared/ui/dialog';

/**
 * 대화방 숨기기 — 묻고 나서 숨긴다. PC·휴대폰 목록 공용.
 * 안 읽은 메시지가 있는 방은 숨기지 않는다 — 안 읽은 방은 목록에 다시 나타나는 규칙이라 숨겨도 곧바로 돌아온다. 먼저 읽으라고 알린다.
 */
export function useHideRoom(me: string) {
  return async (room: Pick<ChatRoom, 'id'>, unread: number) => {
    if (unread > 0) {
      window.alert('안 읽은 메시지가 있는 방은 숨길 수 없습니다.\n먼저 [읽음 처리]를 한 뒤 숨겨 주세요.');
      return;
    }
    if (await confirmDialog('이 대화방을 목록에서 숨길까요?\n(새 메시지가 오면 다시 보입니다.)')) hideRoom(me, room.id);
  };
}
