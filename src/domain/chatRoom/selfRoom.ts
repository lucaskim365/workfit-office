import type { ChatRoom } from './schema';

/**
 * 나와의 채팅 — 사람마다 하나씩 있는, 나만 들어 있는 방(카카오톡 "나와의 채팅"과 같은 쓰임).
 * 파일·메모를 내 PC와 휴대폰 사이에서 옮기는 용도. 방 번호를 사람마다 정해 두어 두 번 생기지 않는다.
 * 목록에 저절로 생기지 않고, [나와의 채팅]을 처음 누를 때 만든다.
 * 나 혼자라 안 읽음 숫자·푸시 알림은 저절로 생기지 않는다(보낸 사람은 세지 않으므로).
 */
export const SELF_ROOM_NAME = '나와의 채팅';

export const selfRoomIdOf = (userId: string): string => `RM-SELF-${userId}`;

export const isSelfRoom = (room: Pick<ChatRoom, 'type'>): boolean => room.type === 'self';

