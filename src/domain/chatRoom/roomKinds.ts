import type { ChatRoom, ChatRoomType } from './schema';

/**
 * 대화방 종류 묶음 — 과제방('project')은 단체방과 똑같이 쓰고(초대·나가기·내보내기·이름 변경),
 * 목록에서만 따로 걸러 본다. 과제방은 제목이 아니라 방에 붙은 종류로 가린다(관리자·만든 사람이 지정).
 */
export const isProjectRoom = (room: Pick<ChatRoom, 'type'>): boolean => room.type === 'project';

/** 여럿이 쓰는 일반 단체방처럼 다루는 방 — 단체방·과제방 */
export const isGroupLike = (type: ChatRoomType | string | undefined): boolean => type === 'group' || type === 'project';

/** 목록 위 거르기 칩 */
export const ROOM_FILTERS = [
  { key: 'all', label: '전체' },
  { key: 'talk', label: '대화' },
  { key: 'project', label: '과제' },
] as const;
export type RoomFilter = (typeof ROOM_FILTERS)[number]['key'];

export function matchesRoomFilter(room: Pick<ChatRoom, 'type'>, filter: RoomFilter): boolean {
  if (filter === 'project') return isProjectRoom(room);
  if (filter === 'talk') return !isProjectRoom(room);
  return true;
}

/** 칩마다 안 읽은 메시지 수 — 칩 옆 빨간 숫자 */
export function unreadByFilter(rooms: Pick<ChatRoom, 'id' | 'type'>[], unread: Record<string, number>): Record<RoomFilter, number> {
  const out: Record<RoomFilter, number> = { all: 0, talk: 0, project: 0 };
  for (const r of rooms) {
    const n = unread[r.id] ?? 0;
    if (!n) continue;
    out.all += n;
    out[isProjectRoom(r) ? 'project' : 'talk'] += n;
  }
  return out;
}

/** 과제방 지정·해제 — 단체방·과제방만, 관리자나 방을 만든 사람 */
export function canToggleProjectRoom(room: Pick<ChatRoom, 'type' | 'createdBy'>, me: string, isAdmin: boolean): boolean {
  return isGroupLike(room.type) && (isAdmin || room.createdBy === me);
}
