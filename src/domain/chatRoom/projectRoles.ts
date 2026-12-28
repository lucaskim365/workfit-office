import type { ChatRoom } from './schema';

/**
 * 과제방에서 맡은 일 — 본부장(조직도에서 자동) · 총괄PL · PL · 개발PL(과제마다 한 명씩 지정) · 팀원(나머지).
 * 한 사람이 여러 역할을 함께 맡을 수 있다(총괄PL 이면서 PL). 지정은 그 방 참여자 누구나 한다(roomKinds.roomInfoAccess).
 * 담당은 조직도에서 누구나 고르고(방에 없으면 저장할 때 함께 초대, plInvitees), 본부장과 본부보다 위 조직 사람(대표이사·위원회)은 PL 로 고르지 않는다(features/chat/useProjectRoles).
 */

/** 지정하는 역할 — lead=총괄PL, mid=PL, dev=개발PL. 보여 주는 순서 */
export const PL_ROLES = ['lead', 'mid', 'dev'] as const;
export type PlRole = (typeof PL_ROLES)[number];

/** 이름 옆에 보이는 역할 전부 — 앞선 것이 먼저 보인다 */
export const ROOM_ROLES = ['head', ...PL_ROLES, 'member'] as const;
export type RoomRole = (typeof ROOM_ROLES)[number];
export const ROOM_ROLE_LABEL: Record<RoomRole, string> = { head: '본부장', lead: '총괄PL', mid: 'PL', dev: '개발PL', member: '팀원' };

/** 역할마다 맡은 사람(users.id). 빈 문자열 = 지정 안 함 */
export type RoomPls = Record<PlRole, string>;
export const NO_PLS: RoomPls = { lead: '', mid: '', dev: '' };

/** 역할마다 저장하는 칸 */
const PL_FIELD = { lead: 'plId', mid: 'midPlId', dev: 'devPlId' } as const;
type PlFields = Pick<ChatRoom, (typeof PL_FIELD)[PlRole]>;

export const plsOf = (room: Partial<PlFields>): RoomPls => ({ lead: room.plId ?? '', mid: room.midPlId ?? '', dev: room.devPlId ?? '' });

/** 두 값에서 달라진 역할만(저장할 칸 이름으로) */
export function changedPlFields(cur: RoomPls, next: RoomPls): Partial<PlFields> {
  const out: Partial<PlFields> = {};
  for (const r of PL_ROLES) if (cur[r] !== next[r]) out[PL_FIELD[r]] = next[r];
  return out;
}

/** 바꿀 역할만 덮어쓴다 — 한 사람이 여러 역할을 맡아도 된다(다른 역할은 건드리지 않는다) */
export function mergePls(cur: RoomPls, change: Partial<RoomPls>): RoomPls {
  return { ...cur, ...change };
}

/** 새로 정한 담당 중 이 방에 없는 사람 — 저장할 때 함께 초대한다(여러 역할을 맡겨도 한 번만) */
export function plInvitees(pls: Partial<RoomPls> | undefined, members: readonly string[]): string[] {
  return [...new Set(Object.values(pls ?? {}).filter((id) => !!id && !members.includes(id)))];
}

type RoleRoom = Pick<ChatRoom, 'type' | 'members'> & PlFields;

/** 지금 PL 인 사람들이 맡은 역할 전부(users.id → 역할들, 총괄PL·PL·개발PL 순) — 과제방에 아직 있는 사람만. 방을 나가도 저장된 값은 두어서, 다시 들어오면 그대로 PL */
export function roomPlRoleList(room: RoleRoom): Record<string, PlRole[]> {
  const out: Record<string, PlRole[]> = {};
  if (room.type !== 'project') return out;
  const pls = plsOf(room);
  for (const r of PL_ROLES) if (pls[r] && room.members.includes(pls[r])) (out[pls[r]] ??= []).push(r);
  return out;
}

/** 지금 PL 인 사람들의 대표 역할(users.id → 맡은 것 중 가장 앞선 역할) — 순서를 매기거나 한 가지로 셀 때 */
export function roomPlRoles(room: RoleRoom): Record<string, PlRole> {
  return Object.fromEntries(Object.entries(roomPlRoleList(room)).map(([id, list]) => [id, list[0]]));
}

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * 참여자마다 이름 옆에 보일 표식 전부 — 여러 역할을 맡은 사람은 맡은 만큼(총괄PL·PL). 본부장은 본부장만, 지정 안 된 사람은 팀원,
 * aboveIds(본부보다 위 조직 사람)는 없다. 과제방이 아니면 빈 값.
 */
export function roomRoleTags(room: RoleRoom, headIds: ReadonlySet<string>, aboveIds: ReadonlySet<string> = NO_IDS): Record<string, RoomRole[]> {
  if (room.type !== 'project') return {};
  const pls = roomPlRoleList(room);
  const out: Record<string, RoomRole[]> = {};
  for (const id of room.members) {
    if (headIds.has(id)) out[id] = ['head'];
    else if (pls[id]) out[id] = pls[id];
    else if (!aboveIds.has(id)) out[id] = ['member'];
  }
  return out;
}

/**
 * 참여자마다 이름 옆에 보일 역할 — 과제방이 아니면 빈 값. 본부장은 언제나 본부장.
 * aboveIds(본부보다 위 조직 사람 — 대표이사 등, aboveDivisionIds)는 역할을 붙이지 않는다 — '팀원'으로 보이면 안 되는 사람들.
 */
export function roomRoles(room: RoleRoom, headIds: ReadonlySet<string>, aboveIds: ReadonlySet<string> = NO_IDS): Record<string, RoomRole> {
  if (room.type !== 'project') return {};
  const pls = roomPlRoles(room);
  return Object.fromEntries(
    room.members.filter((id) => headIds.has(id) || pls[id] || !aboveIds.has(id)).map((id) => [id, headIds.has(id) ? 'head' : pls[id] ?? 'member']),
  );
}

/**
 * 참여자 목록 순서 — 나를 맨 앞에, 그다음 본부장·총괄PL·PL·개발PL, 나머지는 이름 순.
 * 방 명함·대화방 위 참여자 목록·휴대폰 참여자 창이 모두 이 순서를 쓴다. 일반 방은 역할이 없어 나 → 이름 순.
 */
export function orderMembers<T extends { id: string; name: string }>(people: readonly T[], me: string, roles: Readonly<Record<string, RoomRole>>): T[] {
  const rank = (p: T) => (p.id === me ? -1 : ROOM_ROLES.indexOf(roles[p.id] ?? 'member'));
  return [...people].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ko'));
}

/**
 * 본부장 — 본부의 부서장, 또는 직책이 본부장인 사람.
 * 부서 종류를 '본부'로 정하지 않고 이름만 '○○본부'로 쓰는 회사도 있어 이름도 본다.
 * 부서 목록에 없는 이름이라 조직도가 임시로 만든 부서(번호가 'dept:'로 시작)는 부서장이 짐작이라 뺀다.
 */
export function divisionHeadIds(
  depts: { id: string; name: string; deptType?: string | null; headUserId?: string | null }[],
  users: { id: string; jobTitle?: string | null }[],
): Set<string> {
  const out = new Set(users.filter((u) => u.jobTitle === '본부장').map((u) => u.id));
  for (const d of depts) if (d.headUserId && !d.id.startsWith('dept:') && (d.deptType === '본부' || d.name.trim().endsWith('본부'))) out.add(d.headUserId);
  return out;
}

/**
 * 본부보다 위 조직에 속한 사람(대표이사·위원회 등) — 과제방에서 '팀원' 표식을 붙이지 않는다.
 * 위 조직 = 본부의 상위 부서들, 아래에 다른 부서를 둔 맨 위 부서(본부가 맨 위인 회사의 본부는 빼고), 그리고 위원회(종류가 위원회이거나 이름에 '위원회').
 * PL 로 고르지 않는 사람을 가릴 때도 쓴다(useProjectRoles.plBlockedIds).
 * 사람의 소속은 인사정보의 부서 이름으로 찾는다.
 * 본부장은 본부장으로 보이니 여기서 뺀다. 조직도가 임시로 만든 부서('dept:')는 보지 않는다.
 */
export function aboveDivisionIds(
  depts: { id: string; name: string; parentId?: string | null; deptType?: string | null }[],
  users: { id: string; dept?: string | null }[],
  headIds: ReadonlySet<string>,
): Set<string> {
  const real = depts.filter((d) => !d.id.startsWith('dept:'));
  const byId = new Map(real.map((d) => [d.id, d]));
  const isDivision = (d: (typeof real)[number]) => d.deptType === '본부' || d.name.trim().endsWith('본부');
  const above = new Set<string>();
  for (const d of real) {
    if (!isDivision(d)) continue;
    // 본부의 상위 부서를 맨 위까지(돌고 도는 잘못된 자료에 멈추게 본 것은 다시 안 본다)
    for (let p = d.parentId ? byId.get(d.parentId) : undefined; p && !above.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) above.add(p.id);
  }
  for (const d of real) if (!d.parentId && !isDivision(d) && real.some((c) => c.parentId === d.id)) above.add(d.id);
  for (const d of real) if (d.deptType === '위원회' || d.name.includes('위원회')) above.add(d.id);
  const aboveNames = new Set(real.filter((d) => above.has(d.id)).map((d) => d.name.trim()));
  return new Set(users.filter((u) => !headIds.has(u.id) && aboveNames.has((u.dept ?? '').trim())).map((u) => u.id));
}
