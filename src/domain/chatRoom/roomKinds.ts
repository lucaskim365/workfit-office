import type { ChatRoom, ChatRoomType } from './schema';
import { NO_PLS, PL_ROLES, mergePls, plsOf, type RoomPls } from './projectRoles';

/**
 * 대화방 종류 묶음 — 과제방('project')은 단체방과 똑같이 쓰고(초대·나가기·내보내기·이름 변경),
 * 목록에서만 따로 걸러 본다. 과제방은 제목이 아니라 방에 붙은 종류로 가린다(그 방 참여자 누구나 바꾼다).
 */
export const isProjectRoom = (room: Pick<ChatRoom, 'type'>): boolean => room.type === 'project';

/**
 * 종료된 과제방 — 과제가 끝나 읽을 수만 있다. 참여자 누구나(와 관리자) 종료하고 다시 진행 중으로 되돌린다.
 * 목록에서는 맨 아래 '종료된 과제'에 모이고 새 메시지를 보낼 수 없다(초대·나가기·업무 완료는 된다).
 */
export const isEndedProject = (room: Pick<ChatRoom, 'type' | 'endedAt'>): boolean => room.type === 'project' && !!room.endedAt;

/** 목록 순서 — 종료된 과제방을 맨 아래로(그 안의 순서는 그대로) */
export function splitEndedRooms<T extends Pick<ChatRoom, 'type' | 'endedAt'>>(rooms: readonly T[]): { active: T[]; ended: T[] } {
  return { active: rooms.filter((r) => !isEndedProject(r)), ended: rooms.filter(isEndedProject) };
}

/** 여럿이 쓰는 일반 단체방처럼 다루는 방 — 단체방·과제방 */
export const isGroupLike = (type: ChatRoomType | string | undefined): boolean => type === 'group' || type === 'project';

/** 목록 위 거르기 칩 */
export const ROOM_FILTERS = [
  { key: 'all', label: '전체' },
  { key: 'talk', label: '대화' },
  { key: 'project', label: '과제' },
] as const;
export type RoomFilter = (typeof ROOM_FILTERS)[number]['key'];

/**
 * 지금 보기 — 메신저를 열면 누구나 [대화]부터 본다(고른 뒤에는 고른 것).
 * 과제방이 하나도 없으면 탭이 보이지 않으므로 [전체](대화방이 곧 전부다).
 */
export const DEFAULT_ROOM_FILTER: RoomFilter = 'talk';
export const roomFilterOf = (picked: RoomFilter | null, hasProjectRooms: boolean): RoomFilter => (hasProjectRooms ? picked ?? DEFAULT_ROOM_FILTER : 'all');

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

/** 방 정보 창에서 바꿀 수 있는 칸 */
export interface RoomInfoAccess {
  name: boolean;
  kind: boolean;
  photo: boolean;
  /** 과제방 총괄PL·PL·개발PL·사업 연도 지정 */
  pl: boolean;
  /** 과제방 과제번호·사업구분 입력 */
  info: boolean;
}

/**
 * 방 정보(이름·종류·사진·PL)를 누가 바꾸나 — 한 규칙으로 맞춘다(방장은 따로 두지 않는다).
 * 단체방·과제방: 그 방 참여자 누구나와 관리자가 모두(이름·종류·사진, 과제방의 PL·사업 연도·과제번호·사업구분).
 *   PL 은 조직도에서 고르고(본부장·대표이사·위원회 소속 빼고), 방에 없는 사람이면 저장할 때 함께 초대한다. 바꾼 것은 방의 변경 기록에 남고 대화방에는 알리지 않는다.
 * 부서방: 이름·종류는 부서 정보를 따라가서 잠그고, 사진은 그 방 참여자 누구나와 관리자.
 * 1:1·나와의 채팅·공지방: 없음.
 */
type AccessRoom = Pick<ChatRoom, 'type' | 'members'>;
export function roomInfoAccess(room: AccessRoom, me: string, isAdmin: boolean): RoomInfoAccess {
  const anyone = isAdmin || (!!me && room.members.includes(me));
  if (room.type === 'dept') return { name: false, kind: false, photo: anyone, pl: false, info: false };
  if (!isGroupLike(room.type)) return { name: false, kind: false, photo: false, pl: false, info: false };
  return { name: anyone, kind: anyone, photo: anyone, pl: anyone, info: anyone };
}

/**
 * 그 사람을 내보낼 수 있는지 — 단체방·과제방은 참여자 누구나와 관리자, 부서방은 관리자(참여자가 조직도를 따라가서).
 * 나 자신과 방에 없는 사람은 아니다. 내보내면 대화방에 남는다(누가 누구를).
 */
export function canKickMember(room: AccessRoom, me: string, isAdmin: boolean, targetId: string): boolean {
  if (!me || targetId === me || !room.members.includes(targetId)) return false;
  if (room.type === 'dept') return isAdmin;
  return isGroupLike(room.type) && (isAdmin || room.members.includes(me));
}

/** 메뉴의 종류 전환 글 — 종류를 바꿀 수 있는 방(단체방·과제방, 종료된 과제방은 빼고)만. 없으면 null */
export function kindSwitchLabel(room: Pick<ChatRoom, 'type' | 'members' | 'endedAt'>, me: string, isAdmin: boolean): string | null {
  if (!roomInfoAccess(room, me, isAdmin).kind || isEndedProject(room)) return null;
  return isProjectRoom(room) ? '일반 대화방으로 전환' : '과제방으로 전환';
}

/** 방 정보 창을 여는 방 — 단체방·과제방·부서방(권한이 없으면 보기만) */
export const hasRoomInfo = (room: Pick<ChatRoom, 'type'>): boolean => isGroupLike(room.type) || room.type === 'dept';

export const canEditRoomInfo = (a: RoomInfoAccess): boolean => a.name || a.kind || a.photo || a.pl || a.info;

/** 새 방을 만들 때 — 만드는 사람이 다 정할 수 있다 */
export const newRoomAccess = (): RoomInfoAccess => ({ name: true, kind: true, photo: true, pl: true, info: true });

/** 목록·방 머리에 그리는 기본 표시(사진이 없을 때) — 과제방은 기업명 첫 글자, 다른 단체방은 👥. 색은 roomAvatarPaint */
export function roomAvatar(room: Pick<ChatRoom, 'type' | 'name' | 'color'>): { label: string; color: string } {
  return isProjectRoom(room) ? projectAvatar(room.name) : { label: '👥', color: room.color };
}

/** 방 정보 저장에서 바뀐 것 — 안 바뀐 칸은 비운다 */
export interface RoomInfoChange {
  name?: string;
  kind?: 'group' | 'project';
  /** set=새 사진, cleared=지움 */
  photo?: 'set' | 'cleared';
  /** 바뀐 역할만 새 담당(users.id). 빈 문자열 = 지정 해제 */
  pls?: Partial<RoomPls>;
  /** 새 사업 연도. 빈 문자열 = 지정 해제 */
  year?: string;
  /** 새 과제번호. 빈 문자열 = 지움 */
  projectNo?: string;
  /** 새 기업명. 빈 문자열 = 지움 */
  companyName?: string;
  /** 새 사업구분. 빈 문자열 = 지움 */
  bizPart?: string;
}

/**
 * 방 정보 창에서 고친 값 중 바뀐 것만 — 권한 없는 칸과 안 바뀐 칸은 뺀다.
 * photo: keep=그대로, set=새 사진, clear=지움(사진이 있을 때만 바뀐 것)
 * pls·bizYear·projectNo·companyName·bizPart: 고른 값(비었으면 없음, 안 주면 그대로). 일반 대화방이 되면 지운다(과제방에만 있다).
 */
export function roomInfoChangeOf(
  room: Pick<ChatRoom, 'type' | 'name' | 'photoUrl'> & Partial<Pick<ChatRoom, 'plId' | 'midPlId' | 'devPlId' | 'bizYear' | 'projectNo' | 'companyName' | 'bizPart'>>,
  access: RoomInfoAccess,
  v: { name: string; kind: 'group' | 'project'; photo: 'keep' | 'set' | 'clear'; pls?: RoomPls; bizYear?: string; projectNo?: string; companyName?: string; bizPart?: string },
): RoomInfoChange {
  const change: RoomInfoChange = {};
  const name = v.name.trim();
  if (access.name && name && name !== room.name) change.name = name;
  if (access.kind && isGroupLike(room.type) && room.type !== v.kind) change.kind = v.kind;
  if (access.photo && v.photo === 'set') change.photo = 'set';
  else if (access.photo && v.photo === 'clear' && room.photoUrl) change.photo = 'cleared';
  const project = (change.kind ?? room.type) === 'project';
  const curPls = plsOf(room);
  const wantPls = project ? mergePls(curPls, v.pls ?? {}) : NO_PLS;
  // 바뀐 역할만 보낸다 — 한 사람이 여러 역할을 맡을 수 있어 다른 역할은 건드리지 않는다
  const changed = PL_ROLES.filter((r) => wantPls[r] !== curPls[r]);
  if (access.pl && changed.length) change.pls = Object.fromEntries(changed.map((r) => [r, wantPls[r]]));
  const curYear = room.bizYear ?? '';
  const wantYear = project ? v.bizYear ?? curYear : '';
  if (access.pl && wantYear !== curYear) change.year = wantYear;
  // 과제번호·기업명·사업구분 — 앞뒤 빈칸은 뺀다. 일반 대화방이 되면 권한과 상관없이 지운다(종류를 바꾼 사람이 지우는 것)
  for (const key of ['projectNo', 'companyName', 'bizPart'] as const) {
    const cur = room[key] ?? '';
    const want = project ? (v[key] ?? cur).trim() : '';
    if (want !== cur && (access.info || !project)) change[key] = want;
  }
  return change;
}

/**
 * 과제방 표시 — 제목 '기업명_사업구분'에서 기업명 첫 글자를 보인다. '_'가 없으면 제목 첫 글자.
 * 색은 과제방 모두 하나다 — 사업구분이 늘면 색이 겹쳐서 색으로는 가리지 않고, 사업구분은 이름 앞 표식(RoomTag)의 글자로 알린다.
 * 차분한 청회색 하나 — 사람 색(하늘·분홍·초록·노랑·보라·주황·남색 파스텔)에 없는 색이고, 사람 얼굴과 한눈에 갈리게 테두리를 두른다(roomAvatarPaint).
 */
export const PROJECT_COLOR = '#3d5a80';

export function projectAvatar(name: string): { label: string; color: string } {
  const title = name.trim();
  const cut = title.indexOf('_');
  // 앞에 붙은 (주)·㈜·주식회사는 건너뛴다
  const company = (cut >= 0 ? title.slice(0, cut) : title).replace(/^(\(주\)|㈜|주식회사)\s*/, '').trim();
  const label = [...(company || title.replace(/^[_\s]+/, ''))][0] ?? '#';
  return { label, color: PROJECT_COLOR };
}

/** 기본 표시의 바탕·글자색 — 과제방은 옅은 청회색 바탕에 테두리(ring), 다른 방은 방 색을 옅은 바탕에 */
export function roomAvatarPaint(room: Pick<ChatRoom, 'type' | 'name' | 'color'>): { bg: string; text: string; ring?: string } {
  if (isProjectRoom(room)) return { bg: '#e9eef5', text: PROJECT_COLOR, ring: PROJECT_COLOR + '99' };
  const color = room.color || '#101830';
  return { bg: color + '22', text: color };
}
