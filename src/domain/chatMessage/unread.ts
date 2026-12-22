import type { ChatRoom } from '@/domain/chatRoom/schema';
import type { ChatMessage } from './schema';

/**
 * 안 읽음 판정 — 목록의 빨간 숫자·읽음 처리·말풍선 옆 숫자가 모두 이 규칙을 쓴다.
 * 안내 한 줄(초대·나감·내보냄·부서명 변경 등 system)은 세지 않고, 초대받은 사람은 초대 이후 메시지만 센다.
 */

/** 내가 안 읽은 메시지인지 — since: 내가 이 방에 초대된 시각(처음부터 있었으면 빈 값) */
export function isUnreadFor(m: Pick<ChatMessage, 'type' | 'senderId' | 'readBy' | 'at'>, userId: string, since = ''): boolean {
  return m.type !== 'system' && m.senderId !== userId && !m.readBy.includes(userId) && m.at >= since;
}

/**
 * 이 메시지를 읽을 사람들 — 지금 방에 있는 사람 중, 메시지가 온 뒤에 초대된 사람은 뺀다
 * (안 그러면 누가 초대될 때마다 옛 메시지에 '1'이 다시 붙는다). 이미 읽은 사람은 남긴다.
 */
export function audienceOf(room: Pick<ChatRoom, 'members' | 'joinedAt'> | null | undefined, m: Pick<ChatMessage, 'at' | 'readBy'>): string[] {
  if (!room) return [];
  return room.members.filter((uid) => m.at >= (room.joinedAt[uid] ?? '') || m.readBy.includes(uid));
}
