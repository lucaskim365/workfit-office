import type { ChatRoom } from './schema';
import type { RoomInfoChange } from './roomKinds';

/**
 * 과제방에서 맡은 일 — 본부장(조직도에서 자동) · 총괄PL · PL · 개발PL(과제마다 한 명씩 지정) · 팀원(나머지).
 * 한 사람은 한 역할만 맡는다. 지정은 본부장과 '과제방 총괄PL' 권한을 받은 사람이 한다(features/chat/useProjectRoles).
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

/** 바꿀 역할만 덮어쓴다 — 새로 지정한 사람이 다른 역할을 맡고 있었으면 그 역할은 비운다 */
export function mergePls(cur: RoomPls, change: Partial<RoomPls>): RoomPls {
  const next = { ...cur, ...change };
  for (const r of PL_ROLES) {
    if (!change[r] || !next[r]) continue;
    for (const other of PL_ROLES) if (other !== r && next[other] === next[r]) next[other] = '';
  }
  return next;
}

type RoleRoom = Pick<ChatRoom, 'type' | 'members'> & PlFields;

/** 지금 PL 인 사람들(users.id → 역할) — 과제방에 아직 있는 사람만. 방을 나가도 저장된 값은 두어서, 다시 들어오면 그대로 PL */
export function roomPlRoles(room: RoleRoom): Record<string, PlRole> {
  const out: Record<string, PlRole> = {};
  if (room.type !== 'project') return out;
  const pls = plsOf(room);
  for (const r of PL_ROLES) if (pls[r] && room.members.includes(pls[r])) out[pls[r]] ??= r;
  return out;
}

/** 참여자마다 이름 옆에 보일 역할 — 과제방이 아니면 빈 값. 본부장은 언제나 본부장 */
export function roomRoles(room: RoleRoom, headIds: ReadonlySet<string>): Record<string, RoomRole> {
  if (room.type !== 'project') return {};
  const pls = roomPlRoles(room);
  return Object.fromEntries(room.members.map((id) => [id, headIds.has(id) ? 'head' : pls[id] ?? 'member']));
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
 * PL 을 바꿨을 때 대화방에 남기는 글(역할마다 한 줄씩) — 방 종류를 일반 대화방으로 바꿔 함께 지워진 PL 은 따로 알리지 않는다.
 * nameOf: users.id → 이름
 */
export function describeRoomPlChange(userName: string, c: RoomInfoChange, nameOf: (id: string) => string): string[] {
  if (c.kind === 'group' || !c.pls) return [];
  const out: string[] = [];
  for (const r of PL_ROLES) {
    const id = c.pls[r];
    if (id) out.push(`${userName}님이 ${nameOf(id) || '담당자'}님을 ${ROOM_ROLE_LABEL[r]}로 지정했습니다`);
    else if (id === '') out.push(`${userName}님이 ${ROOM_ROLE_LABEL[r]} 지정을 해제했습니다`);
  }
  return out;
}
