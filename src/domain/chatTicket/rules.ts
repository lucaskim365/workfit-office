import type { ChatMessage } from '@/domain/chatMessage/schema';
import { TICKET_BODY_MAX, TICKET_TITLE_MAX, type ChatTicket, type TicketPrio } from './schema';

/**
 * 메신저 업무 규칙 — 누가 등록하고 무엇을 누를 수 있나, 모아보기에서 어떻게 거르고 늘어놓나.
 * 받는 사람: 저마다 완료를 누른다. 모두 누르면 업무가 완료된다.
 * 등록한 사람: 끝나지 않은 업무를 취소하거나 고친다(기한·받는 사람·중요).
 * 업무는 사람 사이의 약속이라 방을 나가도 남는다 — 나간 사람도 자기 업무를 보고 완료·취소한다. 퇴사하면 정리한다.
 * 완료·취소는 되돌리지 않는다(다시 열기 없음) — 그래서 화면이 누르기 전에 한 번 묻는다.
 */

type SourceMessage = Pick<ChatMessage, 'senderId' | 'type' | 'deletedAt' | 'text' | 'attachment'>;

/**
 * 이 메시지를 업무로 등록할 수 없는 까닭(등록할 수 있으면 null).
 * 메시지를 쓴 사람만 자기 메시지를 등록한다. 안내 줄·결재 알림·지워진 메시지는 안 된다.
 */
export function registerBlock(m: SourceMessage, me: string): string | null {
  if (m.type === 'system' || m.type === 'approval_bot') return '이 메시지는 업무로 등록할 수 없습니다.';
  if (m.deletedAt) return '삭제된 메시지는 업무로 등록할 수 없습니다.';
  if (m.senderId !== me) return '내가 보낸 메시지만 업무로 등록할 수 있습니다.';
  return null;
}

/** 메시지에서 업무 글을 뽑는다 — 제목은 글 앞 200자(글이 없으면 파일 이름), 더 길면 전체 글을 내용에 */
export function ticketTextOf(m: Pick<ChatMessage, 'type' | 'text' | 'attachment' | 'attachments'>): { title: string; body: string } {
  const typed = (m.text ?? '').trim();
  if (!typed) return { title: m.type === 'image' ? '사진' : `파일: ${m.attachment?.name ?? '첨부'}`.slice(0, TICKET_TITLE_MAX), body: '' };
  // 글과 함께 붙인 파일은 글 끝에 이름을 덧붙인다 — 업무 창에서 첨부가 있는 줄 알 수 있게(사진은 글 속 [사진]으로 이미 보인다)
  const files = typed.startsWith('📎') ? [] : (m.attachments ?? []).filter((a) => !a.mime.startsWith('image/')).map((a) => a.name);
  const text = files.length ? `${typed}\n📎 ${files.join(', ')}` : typed;
  const oneLine = text.replace(/\s+/g, ' ');
  if (oneLine.length <= TICKET_TITLE_MAX && !text.includes('\n')) return { title: oneLine, body: '' };
  return { title: oneLine.slice(0, TICKET_TITLE_MAX), body: text.slice(0, TICKET_BODY_MAX) };
}

export const isOpenTicket = (t: Pick<ChatTicket, 'status'>): boolean => t.status === 'open';

/** 기한이 지났는데 끝나지 않음. today = 'YYYY-MM-DD' */
export const isOverdue = (t: Pick<ChatTicket, 'status' | 'due'>, today: string): boolean => isOpenTicket(t) && !!t.due && t.due < today;

/** 이 받는 사람이 완료를 눌렀나 — 업무가 완료됐으면 모두 완료한 것으로 본다 */
export const hasDone = (t: Pick<ChatTicket, 'status' | 'doneIds'>, userId: string): boolean => t.status === 'done' || t.doneIds.includes(userId);

/** doneAts 한 칸 — '사람번호|시각' */
export const doneStamp = (userId: string, at: string): string => `${userId}|${at}`;

/** 이 사람이 완료를 누른 시각 — 안 눌렀거나 기록이 없으면 빈 글자 */
export function doneAtOf(t: Pick<ChatTicket, 'doneAts'>, userId: string): string {
  const hit = t.doneAts.find((x) => x.startsWith(`${userId}|`));
  return hit ? hit.slice(userId.length + 1) : '';
}

/** 몇 명 중 몇 명이 완료했나 */
export function progressOf(t: Pick<ChatTicket, 'status' | 'assigneeIds' | 'doneIds'>): { done: number; total: number } {
  const total = t.assigneeIds.length;
  return { done: t.status === 'done' ? total : t.assigneeIds.filter((id) => t.doneIds.includes(id)).length, total };
}

/** 이 사람이 지금 누를 수 있는 것 — 받는 사람은 아직 안 눌렀으면 완료, 등록한 사람은 끝나기 전이면 취소 */
export type TicketAction = 'done' | 'canceled';
export function ticketActions(t: Pick<ChatTicket, 'status' | 'issuerId' | 'assigneeIds' | 'doneIds'>, me: string): TicketAction[] {
  if (!isOpenTicket(t)) return [];
  const out: TicketAction[] = [];
  if (t.assigneeIds.includes(me) && !t.doneIds.includes(me)) out.push('done');
  if (t.issuerId === me) out.push('canceled');
  return out;
}

/** 업무에서 고칠 수 있는 것 — 글은 메시지를 고치면 따라온다 */
export interface TicketEdit {
  assigneeIds: string[];
  due: string;
  prio: TicketPrio;
}

/**
 * 업무 고치기 — 끝나지 않은 업무만. 무엇을 저장하고 누구에게 알릴지 돌려준다(고칠 수 없으면 error).
 * 받는 사람: 한 명 이상, 나는 안 된다. 이미 완료한 사람은 뺄 수 없다(한 일이 사라지지 않게).
 * 새로 넣는 사람은 지금 그 방 참여자여야 한다(members) — 이미 받는 사람인 사람은 방을 나갔어도 그대로 둘 수 있다.
 * 빼고 남은 사람이 모두 완료했으면 업무는 완료가 된다. 받는 사람이 바뀌면 '전체에게' 표시는 뗀다.
 */
export function editTicket(
  cur: Pick<ChatTicket, 'status' | 'issuerId' | 'assigneeIds' | 'doneIds' | 'due' | 'prio' | 'toAll'>,
  change: TicketEdit,
  members: readonly string[],
): { error: string } | { fields: Partial<ChatTicket>; added: string[]; removed: string[]; dueChanged: boolean } {
  if (!isOpenTicket(cur)) return { error: '끝난 업무는 고칠 수 없습니다.' };
  if (!/^(\d{4}-\d{2}-\d{2})?$/.test(change.due)) return { error: '기한 날짜가 올바르지 않습니다.' };
  const want = [...new Set(change.assigneeIds)];
  if (!want.length) return { error: '받는 사람을 한 명 이상 골라 주세요.' };
  if (want.includes(cur.issuerId)) return { error: '나에게는 업무를 보낼 수 없습니다.' };
  const removed = cur.assigneeIds.filter((id) => !want.includes(id));
  if (removed.some((id) => cur.doneIds.includes(id))) return { error: '이미 완료한 사람은 뺄 수 없습니다.' };
  const added = want.filter((id) => !cur.assigneeIds.includes(id));
  if (added.some((id) => !members.includes(id))) return { error: '새로 받는 사람은 이 방 참여자 중에서 골라 주세요.' };
  // 원래 순서를 지키고 새 사람은 뒤에
  const assigneeIds = [...cur.assigneeIds.filter((id) => want.includes(id)), ...added];
  const fields: Partial<ChatTicket> = {};
  if (added.length || removed.length) {
    fields.assigneeIds = assigneeIds;
    if (cur.toAll) fields.toAll = false;
    if (assigneeIds.every((id) => cur.doneIds.includes(id))) fields.status = 'done';
  }
  const dueChanged = change.due !== cur.due;
  if (dueChanged) fields.due = change.due;
  if (change.prio !== cur.prio) fields.prio = change.prio;
  return { fields, added, removed, dueChanged };
}

/** 모아보기 탭 — 받은 업무 / 보낸 업무 */
export type TicketBox = 'received' | 'issued';

export function inBox(t: Pick<ChatTicket, 'issuerId' | 'assigneeIds'>, box: TicketBox, me: string): boolean {
  return box === 'received' ? t.assigneeIds.includes(me) : t.issuerId === me;
}

/**
 * 이 탭에서 '남은 업무'인가 — 받은 업무는 내가 아직 완료를 안 누른 것, 보낸 업무는 아직 끝나지 않은 것.
 * (내가 완료했으면 다른 사람이 남았어도 내 받은 업무에서는 끝난 것)
 */
export function isPending(t: Pick<ChatTicket, 'status' | 'doneIds'>, box: TicketBox, me: string): boolean {
  return isOpenTicket(t) && (box === 'issued' || !t.doneIds.includes(me));
}

const PRIO_RANK = { urgent: 0, high: 1, normal: 2 } as const;

/** 중요 업무 — 화면에서는 보통·중요 두 가지만 쓴다(예전 '긴급'·'높음'은 모두 중요) */
export function isImportant(t: Pick<ChatTicket, 'prio'>): boolean {
  return t.prio !== 'normal';
}

/**
 * 늘어놓는 순서 — 남은 것 먼저: 기한 지난 것 → 긴급·높음 → 기한 가까운 것(기한 없는 것은 뒤) → 최근 등록.
 * 끝난 것은 최근에 끝난(바뀐) 것부터. pending: 이 목록에서 '남은 업무'로 칠 것(기본은 끝나지 않은 업무)
 */
export function sortTickets<T extends Pick<ChatTicket, 'status' | 'due' | 'prio' | 'createdAt' | 'updatedAt'>>(
  list: readonly T[],
  today: string,
  pending: (t: T) => boolean = isOpenTicket,
): T[] {
  const key = (t: T) => [pending(t) ? 0 : 1, isOverdue(t, today) ? 0 : 1, pending(t) ? PRIO_RANK[t.prio] : 0] as const;
  return [...list].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    if (pending(a)) {
      if (a.due !== b.due) return !a.due ? 1 : !b.due ? -1 : a.due.localeCompare(b.due);
      return b.createdAt.localeCompare(a.createdAt);
    }
    return (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt);
  });
}

/** 기한으로 묶기 — 무엇부터 할지 보이게: 기한 지남 → 오늘 → 이번 주(7일 안) → 나중에(그 뒤·기한 없음) */
export const DUE_GROUPS = ['late', 'today', 'week', 'later'] as const;
export type DueGroup = (typeof DUE_GROUPS)[number];
export const DUE_GROUP_LABEL: Record<DueGroup, string> = { late: '기한 지남', today: '오늘까지', week: '이번 주', later: '나중에' };
export function dueGroupOf(due: string, today: string): DueGroup {
  if (!due) return 'later';
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  return days < 0 ? 'late' : days === 0 ? 'today' : days <= 7 ? 'week' : 'later';
}

/** 재촉할 사람 — 아직 완료를 누르지 않은 받는 사람 */
export const pendingAssignees = (t: Pick<ChatTicket, 'status' | 'assigneeIds' | 'doneIds'>): string[] =>
  isOpenTicket(t) ? t.assigneeIds.filter((id) => !t.doneIds.includes(id)) : [];

/** 기한 글자 — '오늘까지' · '내일까지' · 'D-3' · '2일 지남' · '1/15까지'(일주일 넘게 남음) */
export function dueLabel(due: string, today: string): string {
  if (!due) return '';
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  if (days < 0) return `${-days}일 지남`;
  if (days === 0) return '오늘까지';
  if (days === 1) return '내일까지';
  if (days <= 7) return `D-${days}`;
  const [, m, d] = due.split('-');
  return `${Number(m)}/${Number(d)}까지`;
}
