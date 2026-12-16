import type { ChatRoom } from '@/domain/chatRoom/schema';
import { roomAvatar } from '@/domain/chatRoom/roomKinds';
import { isSelfRoom } from '@/domain/chatRoom/selfRoom';

/**
 * 사용자 ID에 따른 다채로운 파스텔톤 아바타 스타일 매핑 — 웹·모바일 메신저 공용
 * (같은 사람은 어느 화면에서나 같은 색).
 */
export function getAvatarStyle(userId: string): { bg: string; text: string } {
  const PASTEL_PALETTE = [
    { bg: '#e0f2fe', text: '#0369a1' }, // 파스텔 스카이 블루
    { bg: '#fce7f3', text: '#be185d' }, // 파스텔 핑크
    { bg: '#dcfce7', text: '#15803d' }, // 파스텔 민트/그린
    { bg: '#fef9c3', text: '#a16207' }, // 파스텔 옐로우
    { bg: '#f3e8ff', text: '#6b21a8' }, // 파스텔 퍼플
    { bg: '#ffedd5', text: '#c2410c' }, // 파스텔 오렌지
    { bg: '#e0e7ff', text: '#3730a3' }, // 파스텔 인디고
  ];
  if (!userId) return PASTEL_PALETTE[0];
  let sum = 0;
  for (let i = 0; i < userId.length; i++) {
    sum += userId.charCodeAt(i);
  }
  return PASTEL_PALETTE[sum % PASTEL_PALETTE.length];
}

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
