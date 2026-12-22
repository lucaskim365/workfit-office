import { appendSystemMessage } from '@/data/chatMessage/systemMessage';
import { chatRoomRepo } from './chatRoom.repo';

/**
 * 방 안내 한 줄(초대·나가기·내보내기 — 방 정보 변경은 남기지 않고 변경 기록에) — 대화방에 남기고 목록 미리보기에도 보인다.
 * 안 읽은 수에는 들어가지 않는다(domain/chatMessage/unread).
 */
export async function postRoomNotice(roomId: string, text: string): Promise<void> {
  const at = await appendSystemMessage(roomId, text);
  try {
    await chatRoomRepo.updateLastMessage(roomId, { text, at, senderId: '' });
  } catch (e) {
    console.warn('[chat] 방 미리보기 갱신 실패', e);
  }
}
