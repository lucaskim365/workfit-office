import type { ChatRoom } from './schema';
import { isProjectRoom } from './roomKinds';
import { PL_ROLES, ROOM_ROLES, plsOf, roomRoles, type RoomRole } from './projectRoles';

/**
 * 과제방 찾기 — 검색창(방 이름·참여자 이름·과제번호)과 상세 검색(사업구분·PL 미지정·사람 : 역할).
 * 기본 필터(사업 연도·내 역할)는 projectFilter. 화면은 features/chat/ProjectSearch(필터 창)·ProjectFilterBar(저장해 두는 기본 필터).
 */

type SearchRoom = Pick<ChatRoom, 'type' | 'members' | 'projectNo'>;

/** 검색어를 빈칸으로 나눈 낱말 — 낱말마다 모두 맞아야 한다(두 사람 이름을 넣으면 둘 다 있는 방) */
export const searchTokens = (q: string): string[] => q.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** 과제번호 비교 — 대소문자·빈칸·'-' 를 가리지 않는다('rs2027' 로도 찾게) */
const compactNo = (s: string) => s.toLowerCase().replace(/[\s-]/g, '');

/**
 * 검색창에 맞는 방 — 낱말마다 방 이름(목록에 보이는 이름)에 있거나,
 * 과제방이면 과제번호(일부만 적어도)나 참여자 이름에 있어야 한다. 낱말이 없으면 모두.
 * nameOf: users.id → 이름(모르면 빈 문자열)
 */
export function matchesRoomSearch(room: SearchRoom, tokens: string[], displayName: string, nameOf: (id: string) => string): boolean {
  const title = displayName.toLowerCase();
  const project = isProjectRoom(room);
  const no = project ? compactNo(room.projectNo) : '';
  return tokens.every((t) => {
    if (title.includes(t)) return true;
    if (!project) return false;
    const c = compactNo(t);
    if (c && no.includes(c)) return true;
    return room.members.some((id) => nameOf(id).toLowerCase().includes(t));
  });
}

/** 검색어에 이름이 걸린 참여자(users.id) — 목록의 담당자 줄에서 강조한다 */
export function matchedMemberIds(room: Pick<ChatRoom, 'members'>, tokens: string[], nameOf: (id: string) => string): Set<string> {
  const out = new Set<string>();
  if (!tokens.length) return out;
  for (const id of room.members) {
    const name = nameOf(id).toLowerCase();
    if (name && tokens.some((t) => name.includes(t))) out.add(id);
  }
  return out;
}

/** 상세 검색 — 비운 칸은 따지지 않는다 */
export interface ProjectDetail {
  /** '' = 전체, NO_BIZ_PART = 사업구분을 안 적은 방, 그 밖은 사업구분 */
  bizPart: string;
  /** 총괄PL·PL·개발PL 중 하나라도 비어 있는 방만 */
  plMissing: boolean;
  /** '' = 전체, 그 밖은 users.id — 이 사람이 있는 방 */
  person: string;
  /** '' = 아무 역할, 그 밖은 person 이 그 역할인 방(예: 홍길동이 개발PL 인 방). person 이 없으면 따지지 않는다 */
  personRole: RoomRole | '';
}
export const NO_BIZ_PART = 'none';
export const PROJECT_DETAIL_ALL: ProjectDetail = { bizPart: '', plMissing: false, person: '', personRole: '' };
export const isDetailActive = (d: ProjectDetail): boolean => !!(d.bizPart || d.plMissing || d.person);

type DetailRoom = Pick<ChatRoom, 'type' | 'members' | 'plId' | 'midPlId' | 'devPlId' | 'bizPart'>;

/** 비어 있는 PL 역할 — 지정하지 않았거나, 지정한 사람이 방을 나갔으면 빈 것으로 본다 */
export function missingPlRoles(room: Pick<ChatRoom, 'members' | 'plId' | 'midPlId' | 'devPlId'>) {
  const pls = plsOf(room);
  return PL_ROLES.filter((r) => !pls[r] || !room.members.includes(pls[r]));
}

/** headIds: 본부장(역할을 볼 때). 과제방이 아니면 맞지 않는다 */
export function matchesProjectDetail(room: DetailRoom, d: ProjectDetail, headIds: ReadonlySet<string> = new Set()): boolean {
  if (!isProjectRoom(room)) return false;
  if (d.bizPart && !matchesBizPart(room.bizPart, d.bizPart)) return false;
  if (d.plMissing && missingPlRoles(room).length === 0) return false;
  if (d.person) {
    if (!room.members.includes(d.person)) return false;
    if (d.personRole && roomRoles(room, headIds)[d.person] !== d.personRole) return false;
  }
  return true;
}

const byKo = (a: string, b: string) => a.localeCompare(b, 'ko');

/**
 * 사업구분 — 큰 틀(BIZ_PARTS)과, 부처협업이면 그 아래 협업 분야(K방산·조선해양처럼 사업마다 바뀐다)를
 * 방의 bizPart 한 칸에 '부처협업/K방산'으로 적는다.
 * 큰 틀은 지금 여기 고정 — 나중에 사업관리 기준정보(사업구분)와 같은 목록을 쓰려면 같은 이름으로 넣는다.
 */
/** '자체구축' = 정부 사업 없이 회사가 스스로 구축하는 과제 */
export const BIZ_PARTS = ['정부일반', '부처협업', '구매조건부', '제조AI', '자체구축'] as const;
/** 협업 분야를 적는 큰 틀 */
export const BIZ_PART_WITH_FIELD = '부처협업';
export const BIZ_SUB_SEP = '/';
export function splitBizPart(v: string): { top: string; sub: string } {
  const i = v.indexOf(BIZ_SUB_SEP);
  return i < 0 ? { top: v.trim(), sub: '' } : { top: v.slice(0, i).trim(), sub: v.slice(i + 1).trim() };
}
/** 큰 틀 + 협업 분야 → 저장 값. 협업 분야는 부처협업일 때만 붙는다 */
export function joinBizPart(top: string, sub: string): string {
  const t = top.trim();
  const s = t === BIZ_PART_WITH_FIELD ? sub.trim().replaceAll(BIZ_SUB_SEP, ' ') : '';
  return t ? (s ? `${t}${BIZ_SUB_SEP}${s}` : t) : '';
}
/** 화면 글 — '부처협업 · K방산' */
export const bizPartLabel = (v: string): string => {
  const { top, sub } = splitBizPart(v);
  return [top, sub].filter(Boolean).join(' · ');
};
/** 필터 값과 맞는지 — 큰 틀만 고르면 그 아래 협업 분야 모두, '부처협업/K방산'을 고르면 그것만. NO_BIZ_PART 는 안 적은 방 */
export function matchesBizPart(roomValue: string, want: string): boolean {
  if (want === NO_BIZ_PART) return !roomValue;
  const r = splitBizPart(roomValue);
  const w = splitBizPart(want);
  return r.top === w.top && (!w.sub || r.sub === w.sub);
}

/** 방들에 쓰인 큰 틀(가나다 순) */
export function knownBizParts(rooms: Pick<ChatRoom, 'type' | 'bizPart'>[]): string[] {
  return [...new Set(rooms.filter(isProjectRoom).map((r) => splitBizPart(r.bizPart).top).filter(Boolean))].sort(byKo);
}

/** 그 큰 틀 아래 쓰인 협업 분야(가나다 순) — 방 정보 창 추천·필터 */
export function bizSubChoices(rooms: Pick<ChatRoom, 'type' | 'bizPart'>[], top: string): string[] {
  const subs = rooms.filter(isProjectRoom).map((r) => splitBizPart(r.bizPart)).filter((x) => x.top === top && x.sub).map((x) => x.sub);
  return [...new Set(subs)].sort(byKo);
}

/**
 * 필터에서 고를 큰 틀 — BIZ_PARTS(순서 그대로) 다음에 목록에 없지만 방에 쓰인 것(예전 값).
 * 안 적은 방이 있으면 NO_BIZ_PART 를 끝에
 */
export function bizPartChoices(rooms: Pick<ChatRoom, 'type' | 'bizPart'>[]): string[] {
  const base: string[] = [...BIZ_PARTS];
  const parts = [...base, ...knownBizParts(rooms).filter((u) => !base.includes(u))];
  if (rooms.some((r) => isProjectRoom(r) && !r.bizPart)) parts.push(NO_BIZ_PART);
  return parts;
}

/** 상세 검색에서 고를 사람 — 과제방 참여자(users.id), 이름 순. 이름을 모르는 사람은 뺀다 */
export function personChoices(rooms: Pick<ChatRoom, 'type' | 'members'>[], nameOf: (id: string) => string): string[] {
  const ids = new Set<string>();
  for (const r of rooms) if (isProjectRoom(r)) for (const id of r.members) if (nameOf(id)) ids.add(id);
  return [...ids].sort((a, b) => byKo(nameOf(a), nameOf(b)));
}

/** 목록 방 이름 아래 담당자 줄의 한 칸 — id 가 비면 '미지정' */
export interface PeopleEntry {
  role: RoomRole;
  id: string;
}

/**
 * 담당자 줄 — 총괄PL·PL·개발PL(빈 역할은 미지정)을 늘 보이고, 검색에 걸린 사람이 그 밖의 역할(본부장·팀원)이면 끝에 덧붙인다.
 * 그래서 사람을 찾으면 어느 방에서든 그 사람의 역할이 보인다.
 */
export function projectPeopleLine(
  room: Pick<ChatRoom, 'type' | 'members' | 'plId' | 'midPlId' | 'devPlId'>,
  headIds: ReadonlySet<string>,
  highlighted: ReadonlySet<string>,
): PeopleEntry[] {
  const roles = roomRoles(room, headIds);
  const pls = plsOf(room);
  const line: PeopleEntry[] = PL_ROLES.map((r) => ({ role: r, id: pls[r] && roles[pls[r]] === r ? pls[r] : '' }));
  const extra = room.members
    .filter((id) => highlighted.has(id) && (roles[id] === 'head' || roles[id] === 'member'))
    .map((id) => ({ role: roles[id], id }))
    .sort((a, b) => ROOM_ROLES.indexOf(a.role) - ROOM_ROLES.indexOf(b.role));
  return [...line, ...extra];
}

/** 사람 검색 맨 위 한 줄 — 그 사람이 있는 과제방 수를 역할별로(목록에 보이는 방만) */
export function personRoleCounts(
  rooms: Pick<ChatRoom, 'type' | 'members' | 'plId' | 'midPlId' | 'devPlId'>[],
  personId: string,
  headIds: ReadonlySet<string>,
): { total: number; byRole: Partial<Record<RoomRole, number>> } {
  const byRole: Partial<Record<RoomRole, number>> = {};
  let total = 0;
  for (const r of rooms) {
    if (!isProjectRoom(r) || !r.members.includes(personId)) continue;
    const role = roomRoles(r, headIds)[personId] ?? 'member';
    byRole[role] = (byRole[role] ?? 0) + 1;
    total += 1;
  }
  return { total, byRole };
}

/**
 * 과제방 이름 채우기 — '기업명_사업구분'. 부처협업은 협업 분야를 붙인다('코닉스_K방산', 분야를 아직 안 적었으면 '코닉스_부처협업').
 * 사업구분을 안 골랐으면 기업명만.
 */
export function projectRoomName(company: string, bizPart: string): string {
  const { top, sub } = splitBizPart(bizPart);
  return [company.trim(), sub || top].filter(Boolean).join('_');
}
