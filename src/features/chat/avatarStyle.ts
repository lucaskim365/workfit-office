import type { ChatRoom } from '@/domain/chatRoom/schema';
import { roomAvatar } from '@/domain/chatRoom/roomKinds';
import { isSelfRoom } from '@/domain/chatRoom/selfRoom';
import { getAvatarStyle } from '@/features/user/avatarStyle';

/** 사람 색은 features/user/avatarStyle — 메신저 화면은 여기서 같이 가져다 쓴다 */
export { getAvatarStyle };

/**
 * 방 썸네일 색(사진이 없을 때) — 1:1 방은 상대, 나와의 채팅은 나의 사람 색이라 명함·말풍선 옆 얼굴과 같다.
 * 단체방·과제방·부서방은 방 색(과제방은 사업구분 색)을 옅은 바탕에 쓴다.
 */
export function roomThumbStyle(
  room: Pick<ChatRoom, 'type' | 'name' | 'color' | 'members'>,
  me: string,
): { bg: string; text: string } {
  if (room.type === 'direct') return getAvatarStyle(room.members.find((m) => m !== me) ?? '');
  if (isSelfRoom(room)) return getAvatarStyle(me);
  const color = roomAvatar(room).color || '#101830';
  return { bg: color + '22', text: color };
}
