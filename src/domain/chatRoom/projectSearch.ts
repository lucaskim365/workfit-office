import type { ChatRoom } from './schema';
import { isProjectRoom } from './roomKinds';
import { bizShortName, isBizCategoryId, sortMasters, type BizCategory } from '../company/masters';
import { PL_ROLES, ROOM_ROLES, plsOf, roomPlRoleList, roomRoleTags, roomRoles, type RoomRole } from './projectRoles';

/**
 * 과제방 찾기 — 검색창(방 이름·참여자 이름·과제번호)과 상세 검색(사업구분·PL 미지정·사람 : 역할).
 * 기본 필터(사업 연도·내 역할)는 projectFilter. 화면은 features/chat/ProjectSearch(필터 창)·ProjectFilterBar(저장해 두는 기본 필터).
 */

type SearchRoom = Pick<ChatRoom, 'type' | 'members' | 'projectNo'> & Partial<Pick<ChatRoom, 'companyName'>>;

/** 검색어를 빈칸으로 나눈 낱말 — 낱말마다 모두 맞아야 한다(두 사람 이름을 넣으면 둘 다 있는 방) */
export const searchTokens = (q: string): string[] => q.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** 과제번호 비교 — 대소문자·빈칸·'-' 를 가리지 않는다('rs2027' 로도 찾게) */
const compactNo = (s: string) => s.toLowerCase().replace(/[\s-]/g, '');

/**
 * 검색창에 맞는 방 — 낱말마다 방 이름(목록에 보이는 이름)에 있거나,
 * 과제방이면 기업명·과제번호(일부만 적어도)나 참여자 이름에 있어야 한다. 낱말이 없으면 모두.
 * nameOf: users.id → 이름(모르면 빈 문자열)
 */
export function matchesRoomSearch(room: SearchRoom, tokens: string[], displayName: string, nameOf: (id: string) => string): boolean {
  const title = displayName.toLowerCase();
  const project = isProjectRoom(room);
  const no = project ? compactNo(room.projectNo) : '';
  const company = project ? (room.companyName ?? '').toLowerCase() : '';
  return tokens.every((t) => {
    if (title.includes(t)) return true;
    if (!project) return false;
    if (company.includes(t)) return true;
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
  /** '' = 전체, NO_BIZ_PART = 사업구분을 안 적은 방, 그 밖은 사업구분 번호(상위면 그 하위까지) */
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

/** headIds: 본부장(역할을 볼 때). cats: 사업구분 기준정보(상위로 거를 때 하위까지 맞추려고). 과제방이 아니면 맞지 않는다 */
export function matchesProjectDetail(room: DetailRoom, d: ProjectDetail, headIds: ReadonlySet<string> = new Set(), cats: readonly BizCat[] = []): boolean {
  if (!isProjectRoom(room)) return false;
  if (d.bizPart && !matchesBizPart(room.bizPart, d.bizPart, cats)) return false;
  if (d.plMissing && missingPlRoles(room).length === 0) return false;
  if (d.person) {
    if (!room.members.includes(d.person)) return false;
    if (d.personRole && !(roomRoleTags(room, headIds)[d.person] ?? []).includes(d.personRole)) return false;
  }
  return true;
}

const byKo = (a: string, b: string) => a.localeCompare(b, 'ko');

/**
 * 사업구분 — 기준정보(bizCategories)를 쓴다. 방의 bizPart 한 칸에 사업구분 번호 하나를 적는다.
 * 사업구분은 두 단계라(부처협업 › K방산) 하위가 있으면 하위 번호를, 하위를 아직 모르면 상위 번호를 적는다.
 * 이름은 기준정보에서 읽으므로 기준정보에서 이름을 고치면 방에도 바로 반영된다.
 */
export type BizCat = Pick<BizCategory, 'id' | 'name' | 'use' | 'order' | 'parentId'> & Partial<Pick<BizCategory, 'shortName'>>;
const catOf = (cats: readonly BizCat[], id: string) => cats.find((c) => c.id === id);
/** 사업구분 이름 — 기준정보에 없으면: 번호 모양이면 빈 글자(아직 못 읽음), 아니면 적힌 글자 그대로(예전에 글자로 적은 값) */
export const bizCatName = (cats: readonly BizCat[], id: string): string => catOf(cats, id)?.name ?? (isBizCategoryId(id) ? '' : id);
/** 좁은 자리에 쓰는 짧은 이름(4글자까지) — 하위면 하위 것(K방산), 아니면 자기 것. 기준정보에 없는 번호는 빈 글자, 예전에 글자로 적은 값은 앞 4글자 */
export const bizPartShort = (id: string, cats: readonly BizCat[]): string => {
  if (!id) return '';
  const cat = catOf(cats, id);
  return cat ? bizShortName(cat) : isBizCategoryId(id) ? '' : bizShortName({ name: id });
};
/** 맨 위 사업구분 번호 — 하위면 그 상위, 아니면 자기 */
export const bizTopOf = (cats: readonly BizCat[], id: string): string => catOf(cats, id)?.parentId || id;
/** 화면 글 — '부처협업 · K방산'(하위), '정부일반'(상위) */
export const bizPartLabel = (id: string, cats: readonly BizCat[]): string => {
  const top = bizTopOf(cats, id);
  return (top === id ? [bizCatName(cats, id)] : [bizCatName(cats, top), bizCatName(cats, id)]).filter(Boolean).join(' · ');
};
/** 필터 값과 맞는지 — 상위를 고르면 그 하위 모두, 하위를 고르면 그것만. NO_BIZ_PART 는 안 적은 방 */
export function matchesBizPart(roomValue: string, want: string, cats: readonly BizCat[]): boolean {
  if (want === NO_BIZ_PART) return !roomValue;
  return roomValue === want || (!!roomValue && bizTopOf(cats, roomValue) === want);
}

/** 고를 수 있는 번호들 — 그 상위 아래(parentId, '' = 맨 위) 사용 중인 것을 기준정보 순서로. keep: 지금 값이 그 안에 없어도(사용 안 함·예전 값) 끝에 남긴다 */
export function bizCatChoices(cats: readonly BizCat[], parentId = '', keep = ''): string[] {
  const ids = sortMasters(cats.filter((c) => c.use && c.parentId === parentId)).map((c) => c.id);
  return keep && !ids.includes(keep) ? [...ids, keep] : ids;
}

const usedBizParts = (rooms: Pick<ChatRoom, 'type' | 'bizPart'>[]) => [...new Set(rooms.filter(isProjectRoom).map((r) => r.bizPart).filter(Boolean))];

/**
 * 필터에서 고를 맨 위 사업구분 — 사용 중인 것(기준정보 순서) 다음에, 그 밖에 방에 쓰인 것(사용 안 함·예전 값, 이름 순).
 * 안 적은 방이 있으면 NO_BIZ_PART 를 끝에
 */
export function bizPartChoices(rooms: Pick<ChatRoom, 'type' | 'bizPart'>[], cats: readonly BizCat[]): string[] {
  const base = bizCatChoices(cats);
  const used = [...new Set(usedBizParts(rooms).map((v) => bizTopOf(cats, v)))];
  const rest = used.filter((u) => !base.includes(u)).sort((x, y) => byKo(bizCatName(cats, x), bizCatName(cats, y)));
  const parts = [...base, ...rest];
  if (rooms.some((r) => isProjectRoom(r) && !r.bizPart)) parts.push(NO_BIZ_PART);
  return parts;
}

/** 필터에서 고를 하위 사업구분 — 그 상위 아래 사용 중인 것 다음에, 사용 안 함이지만 방에 쓰인 것 */
export function bizSubChoices(rooms: Pick<ChatRoom, 'type' | 'bizPart'>[], cats: readonly BizCat[], top: string): string[] {
  const base = bizCatChoices(cats, top);
  const rest = usedBizParts(rooms).filter((v) => v !== top && bizTopOf(cats, v) === top && !base.includes(v));
  return [...base, ...rest];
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
  // 한 사람이 여러 역할을 맡았으면 맡은 역할마다 이름이 나온다. 본부장·방을 나간 사람은 비운다
  const plRoles = roomPlRoleList(room);
  const line: PeopleEntry[] = PL_ROLES.map((r) => ({ role: r, id: pls[r] && roles[pls[r]] !== 'head' && plRoles[pls[r]]?.includes(r) ? pls[r] : '' }));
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
 * 과제방 이름 채우기 — '기업명_사업구분'. 하위 사업구분을 골랐으면 그 이름으로('코닉스_K방산'), 상위까지만 골랐으면 상위 이름으로('코닉스_부처협업').
 * 사업구분을 안 골랐으면 기업명만.
 */
export function projectRoomName(company: string, bizPart: string, cats: readonly BizCat[]): string {
  return [company.trim(), bizCatName(cats, bizPart)].filter(Boolean).join('_');
}
