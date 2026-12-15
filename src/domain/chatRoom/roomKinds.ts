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

/** 방 사진 바꾸기 — 단체방·과제방은 방장(만든 사람)·관리자, 부서방은 관리자만 */
export function canEditRoomPhoto(room: Pick<ChatRoom, 'type' | 'createdBy'>, me: string, isAdmin: boolean): boolean {
  if (room.type === 'dept') return isAdmin;
  return isGroupLike(room.type) && (isAdmin || room.createdBy === me);
}

/** 과제방 지정·해제 — 단체방·과제방만, 관리자나 방을 만든 사람 */
export function canToggleProjectRoom(room: Pick<ChatRoom, 'type' | 'createdBy'>, me: string, isAdmin: boolean): boolean {
  return isGroupLike(room.type) && (isAdmin || room.createdBy === me);
}

/**
 * 과제방 표시 — 제목 '기업명_사업구분'에서 기업명 첫 글자를 보이고, 사업구분으로 색을 정한다.
 * 지금 쓰는 사업구분 3개만 색을 정해 두고, 나머지는 이름으로 자동(같은 이름은 늘 같은 색).
 * 사업 목록(사업관리)이 생기면 그 목록에서 색을 정한다.
 * '_'가 없는 제목은 제목 첫 글자 + 제목으로 자동 색.
 */
const BIZ_COLORS: Record<string, string> = {
  정부일반: '#2e9e5b',
  K방산: '#d64545',
  조선해양: '#2f7fd1',
};
/** 자동 색 — 위 3색과 겹치지 않는 색만 */
const AUTO_COLORS = ['#e6960c', '#8b5cf6', '#0d9488', '#db2777', '#a16207', '#4f46e5', '#475569', '#65a30d'];

function autoColor(key: string): string {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return AUTO_COLORS[h % AUTO_COLORS.length];
}

export function projectAvatar(name: string): { label: string; color: string } {
  const title = name.trim();
  const cut = title.indexOf('_');
  // 앞에 붙은 (주)·㈜·주식회사는 건너뛴다
  const company = (cut >= 0 ? title.slice(0, cut) : title).replace(/^(\(주\)|㈜|주식회사)\s*/, '').trim();
  const biz = cut >= 0 ? title.slice(cut + 1).trim() : '';
  const label = [...(company || title.replace(/^[_\s]+/, ''))][0] ?? '#';
  const color = biz ? (BIZ_COLORS[biz] ?? autoColor(biz)) : autoColor(title || '#');
  return { label, color };
}
