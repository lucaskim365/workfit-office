import type { ChatRoom } from './schema';
import { PL_ROLES, plsOf } from './projectRoles';

/**
 * 방장 — 단체방·과제방에서 방 종류를 바꾸고 참여자를 내보내고 방장을 넘기는 사람. 한 방에 한 명.
 * 방을 만든 사람이 방장이 되고, 넘겨줄 수 있다(ownerId). 방장이 방에 없으면 정해진 순서로 이어받는다.
 * 부서방·1:1·나와의 채팅·공지방에는 방장이 없다.
 */
type OwnerRoom = Pick<ChatRoom, 'type' | 'members' | 'createdBy' | 'ownerId' | 'joinedAt' | 'plId' | 'midPlId' | 'devPlId'>;

const hasOwner = (room: Pick<ChatRoom, 'type'>): boolean => room.type === 'group' || room.type === 'project';

/**
 * 방장이 없을 때 이어받을 사람 — 과제방은 총괄PL → PL → 개발PL, 그다음(일반 단체방은 처음부터) 방에 가장 오래 있던 사람.
 * except 는 지금 나가는 사람. 남는 사람이 없으면 빈 문자열.
 */
export function nextOwner(room: OwnerRoom, except = ''): string {
  if (!hasOwner(room)) return '';
  const members = room.members.filter((m) => m !== except);
  if (room.type === 'project') {
    const pls = plsOf(room);
    for (const r of PL_ROLES) if (pls[r] && members.includes(pls[r])) return pls[r];
  }
  // 초대 시각이 없는 사람은 처음부터 있던 사람이다. 같으면 참여자 목록 순서(들어온 순서)
  const since = (id: string) => room.joinedAt[id] ?? '';
  return [...members].sort((a, b) => since(a).localeCompare(since(b)))[0] ?? '';
}

/**
 * 지금 방장(users.id) — 넘겨받은 사람, 없으면 만든 사람. 그 사람이 방에 없으면 이어받을 사람. 방장이 없는 방은 빈 문자열.
 * 만든 사람 기록이 없거나 만든 사람이 예전에 나간 옛 방은 적힌 방장이 없어 읽을 때마다 이 순서로 정한다
 * (PL 을 지정하면 그 PL 이 방장이 된다). 적힌 방장이 방에 다시 들어오면 다시 방장이다(PL 과 같은 규칙).
 */
export function ownerOf(room: OwnerRoom): string {
  if (!hasOwner(room)) return '';
  const stored = room.ownerId || room.createdBy;
  return stored && room.members.includes(stored) ? stored : nextOwner(room);
}

/** 방장을 넘길 수 있는지 — 방장 본인과 관리자가, 방에 있는 다른 사람에게 */
export function canTransferOwner(room: OwnerRoom, me: string, isAdmin: boolean, targetId: string): boolean {
  if (!hasOwner(room) || !targetId || !room.members.includes(targetId)) return false;
  const owner = ownerOf(room);
  return targetId !== owner && (isAdmin || (!!me && owner === me));
}

/** 그 사람을 내보낼 수 있는지 — 단체방·과제방은 방장과 관리자, 부서방은 관리자. 나 자신과 방에 없는 사람은 아니다 */
export function canKickMember(room: OwnerRoom, me: string, isAdmin: boolean, targetId: string): boolean {
  if (!me || targetId === me || !room.members.includes(targetId)) return false;
  if (room.type === 'dept') return isAdmin;
  return hasOwner(room) && (isAdmin || ownerOf(room) === me);
}

/** 방장이 바뀌었을 때 대화방에 남기는 글 */
export const ownerNotice = {
  passed: (fromName: string, toName: string) => `${fromName}님이 방장을 ${toName}님에게 넘겼습니다`,
  /** 관리자가 스스로 방장을 맡았을 때 */
  taken: (name: string) => `${name}님이 방장을 맡았습니다`,
  succeeded: (toName: string) => `방장이 ${toName}님으로 바뀌었습니다`,
};
