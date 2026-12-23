import type { ChatRoom } from '@/domain/chatRoom/schema';
import { roomAvatarPaint } from '@/domain/chatRoom/roomKinds';
import { isSelfRoom } from '@/domain/chatRoom/selfRoom';
import { getAvatarStyle } from '@/features/user/avatarStyle';

/** 사람 색은 features/user/avatarStyle — 메신저 화면은 여기서 같이 가져다 쓴다 */
export { getAvatarStyle };

/**
 * 방 썸네일 색(사진이 없을 때) — 1:1 방은 상대, 나와의 채팅은 나의 사람 색이라 명함·말풍선 옆 얼굴과 같다.
 * 단체방·부서방은 방 색을 옅은 바탕에, 과제방은 청회색 바탕에 테두리(roomAvatarPaint).
 */
export function roomThumbStyle(
  room: Pick<ChatRoom, 'type' | 'name' | 'color' | 'members'>,
  me: string,
): { bg: string; text: string; ring?: string } {
  if (room.type === 'direct') return getAvatarStyle(room.members.find((m) => m !== me) ?? '');
  if (isSelfRoom(room)) return getAvatarStyle(me);
  return roomAvatarPaint(room);
}

/** 썸네일 칸에 입히는 스타일 — 테두리(ring)는 칸 크기가 달라지지 않게 안쪽 그림자로. 사진을 넣으면 사진이 덮는다 */
export const thumbCss = (p: { bg: string; text: string; ring?: string }) => ({
  background: p.bg,
  color: p.text,
  ...(p.ring ? { boxShadow: `inset 0 0 0 1.5px ${p.ring}` } : {}),
});
