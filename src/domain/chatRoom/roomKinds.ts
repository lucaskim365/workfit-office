import type { ChatRoom, ChatRoomType } from './schema';
import { NO_PLS, PL_ROLES, mergePls, plsOf, roomPlRoles, type RoomPls } from './projectRoles';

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
 * 방 정보(이름·종류·사진·PL)를 누가 바꾸나 — 한 규칙으로 맞춘다.
 * 단체방·과제방: 이름·종류·사진은 방장(만든 사람)과 관리자.
 * 과제방 PL·사업 연도: 본부장과 총괄PL 대상자만(canAssignPl — features/chat/useProjectRoles). 방장·관리자라도 이것은 못 바꾼다.
 * 과제방 과제번호·사업구분: 방장·관리자와 본부장·총괄PL 대상자 — 방을 만드는 사람이 바로 적을 수 있게(역할 지정이 아니라 방의 정보라서).
 * 부서방: 이름·종류는 부서 정보를 따라가서 잠그고, 사진만 관리자.
 * 1:1·나와의 채팅·공지방: 없음.
 */
export function roomInfoAccess(room: Pick<ChatRoom, 'type' | 'createdBy'>, me: string, isAdmin: boolean, canAssignPl: boolean): RoomInfoAccess {
  if (room.type === 'dept') return { name: false, kind: false, photo: isAdmin, pl: false, info: false };
  const ok = isGroupLike(room.type) && (isAdmin || (!!room.createdBy && room.createdBy === me));
  const pl = canAssignPl && (isProjectRoom(room) || ok);
  return { name: ok, kind: ok, photo: ok, pl, info: ok || pl };
}

/**
 * 다른 참여자를 내보낼 수 있는지 — 방장(만든 사람)·과제방 PL(총괄PL·PL·개발PL)·관리자. 단체방·과제방·부서방에서.
 * 부서방과 옛 방은 만든 사람 기록이 없어 관리자만 할 수 있다.
 */
export function canKickMembers(room: Pick<ChatRoom, 'type' | 'members' | 'plId' | 'midPlId' | 'devPlId' | 'createdBy'>, me: string, isAdmin: boolean): boolean {
  if (!me || !(isGroupLike(room.type) || room.type === 'dept')) return false;
  return isAdmin || room.createdBy === me || !!roomPlRoles(room)[me];
}

/** 방 정보 창을 여는 방 — 단체방·과제방·부서방(권한이 없으면 보기만) */
export const hasRoomInfo = (room: Pick<ChatRoom, 'type'>): boolean => isGroupLike(room.type) || room.type === 'dept';

export const canEditRoomInfo = (a: RoomInfoAccess): boolean => a.name || a.kind || a.photo || a.pl || a.info;

/** 새 방을 만들 때 — PL·사업 연도는 지정할 수 있는 사람만, 과제번호·사업구분은 만드는 사람 누구나 */
export const newRoomAccess = (canAssignPl: boolean): RoomInfoAccess => ({ name: true, kind: true, photo: true, pl: canAssignPl, info: true });

/** 목록·방 머리에 그리는 기본 표시(사진이 없을 때) — 과제방은 기업명 첫 글자 + 사업구분 색, 다른 단체방은 👥 */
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
  /** 새 사업구분. 빈 문자열 = 지움 */
  bizPart?: string;
}

/**
 * 방 정보 창에서 고친 값 중 바뀐 것만 — 권한 없는 칸과 안 바뀐 칸은 뺀다.
 * photo: keep=그대로, set=새 사진, clear=지움(사진이 있을 때만 바뀐 것)
 * pls·bizYear·projectNo·bizPart: 고른 값(비었으면 없음, 안 주면 그대로). 일반 대화방이 되면 지운다(과제방에만 있다).
 */
export function roomInfoChangeOf(
  room: Pick<ChatRoom, 'type' | 'name' | 'photoUrl'> & Partial<Pick<ChatRoom, 'plId' | 'midPlId' | 'devPlId' | 'bizYear' | 'projectNo' | 'bizPart'>>,
  access: RoomInfoAccess,
  v: { name: string; kind: 'group' | 'project'; photo: 'keep' | 'set' | 'clear'; pls?: RoomPls; bizYear?: string; projectNo?: string; bizPart?: string },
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
  // 역할을 옮겨서 빈 칸은 보내지 않는다 — 저장할 때 mergePls 가 비운다. 보내면 그사이 다른 사람이 그 역할에 지정한 사람을 지운다
  const moved = (id: string) => !!id && PL_ROLES.some((r) => wantPls[r] === id);
  const changed = PL_ROLES.filter((r) => wantPls[r] !== curPls[r] && !(wantPls[r] === '' && moved(curPls[r])));
  if (access.pl && changed.length) change.pls = Object.fromEntries(changed.map((r) => [r, wantPls[r]]));
  const curYear = room.bizYear ?? '';
  const wantYear = project ? v.bizYear ?? curYear : '';
  if (access.pl && wantYear !== curYear) change.year = wantYear;
  // 과제번호·사업구분 — 앞뒤 빈칸은 뺀다. 일반 대화방이 되면 권한과 상관없이 지운다(종류를 바꾼 사람이 지우는 것)
  for (const key of ['projectNo', 'bizPart'] as const) {
    const cur = room[key] ?? '';
    const want = project ? (v[key] ?? cur).trim() : '';
    if (want !== cur && (access.info || !project)) change[key] = want;
  }
  return change;
}

/**
 * 방 정보 저장 뒤 대화방에 남기는 한 줄 — 이름·종류만 알린다(다른 참여자가 헷갈리는 것).
 * 사진은 목록에서 바로 보여 남기지 않는다. 알릴 게 없으면 null.
 */
export function describeRoomInfoChange(userName: string, c: RoomInfoChange): string | null {
  const kindText = c.kind ? (c.kind === 'project' ? '과제방으로' : '일반 대화방으로') : '';
  if (c.name !== undefined && kindText) return `${userName}님이 방 정보를 바꿨습니다 (이름 '${c.name}' · ${kindText})`;
  if (c.name !== undefined) return `${userName}님이 대화방 이름을 '${c.name}'(으)로 변경했습니다`;
  if (kindText) return `${userName}님이 이 방을 ${kindText} 바꿨습니다`;
  return null;
}

/**
 * 과제방 표시 — 제목 '기업명_사업구분'에서 기업명 첫 글자를 보이고, 사업구분으로 색을 정한다.
 * 지금 쓰는 사업구분 3개만 색을 정해 두고, 나머지는 이름으로 자동(같은 이름은 늘 같은 색).
 * 사업 목록(사업관리)이 생기면 그 목록에서 색을 정한다.
 * '_'가 없거나 사업구분이 빈 제목은 제목 첫 글자 + 회색.
 */
const BIZ_COLORS: Record<string, string> = {
  정부일반: '#2e9e5b',
  K방산: '#d64545',
  조선해양: '#2f7fd1',
};
/** 자동 색 — 위 3색·회색과 겹치지 않는 색만(자리를 바꾸면 이미 있는 방 색이 바뀐다) */
const AUTO_COLORS = ['#e6960c', '#8b5cf6', '#0d9488', '#db2777', '#a16207', '#4f46e5', '#0891b2', '#65a30d'];
/** 제목이 '기업명_사업구분' 모양이 아닌 과제방 — 회색으로 보여 제목 규칙을 알린다 */
export const PROJECT_NO_BIZ_COLOR = '#8a94a6';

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
  const color = biz ? (BIZ_COLORS[biz] ?? autoColor(biz)) : PROJECT_NO_BIZ_COLOR;
  return { label, color };
}
