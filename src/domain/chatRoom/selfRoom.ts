import type { ChatRoom } from './schema';

/**
 * 나와의 채팅 — 사람마다 하나씩 있는, 나만 들어 있는 방(카카오톡 "나와의 채팅"과 같은 쓰임).
 * 파일·메모를 내 PC와 휴대폰 사이에서 옮기는 용도. 방 번호를 사람마다 정해 두어 두 번 생기지 않는다.
 * 나 혼자라 안 읽음 숫자·푸시 알림은 저절로 생기지 않는다(보낸 사람은 세지 않으므로).
 */
export const SELF_ROOM_NAME = '나와의 채팅';

export const selfRoomIdOf = (userId: string): string => `RM-SELF-${userId}`;

export const isSelfRoom = (room: Pick<ChatRoom, 'type'>): boolean => room.type === 'self';

/** 그 사람의 나와의 채팅방이 (지운 것 포함) 이미 있는지 — 없을 때만 새로 만든다. */
export function hasSelfRoom(rooms: Pick<ChatRoom, 'id'>[], userId: string): boolean {
  const id = selfRoomIdOf(userId);
  return rooms.some((r) => r.id === id);
}
