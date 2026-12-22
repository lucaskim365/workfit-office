import { createCrudBackend, DocumentExistsError } from '@/data/_backend/crudBackend';
import { Query } from '@/shared/lib/appwrite';
import { chatMessageRepo } from '@/data/chatMessage/chatMessage.repo';
import { chatRoomRepo } from '@/data/chatRoom/chatRoom.repo';
import { notificationRepo } from '@/data/notification/notification.repo';
import { TICKET_NOTICE_PREFIX } from '@/domain/liveNotification/schema';
import { serverNowLocalIso, serverNowMs } from '@/shared/lib/serverClock';
import { chatTicketSchema, type ChatTicket, type TicketPrio } from '@/domain/chatTicket/schema';
import { doneStamp, editTicket, pendingAssignees, registerBlock, ticketActions, ticketTextOf, type TicketAction, type TicketEdit } from '@/domain/chatTicket/rules';

/**
 * 메신저 업무 저장소 — `chatTickets`. 등록은 업무 문서 한 건(메시지는 그대로 두고 messageId 로 가리킨다),
 * 완료·취소는 업무 문서의 상태 칸만 고친다(대화방에 말을 올리지 않고 알림으로 알린다).
 * 업무는 방을 나가도 남는다 — 내가 보냈거나 받은 업무는 나간 방 것도 읽고 누를 수 있다. 퇴사하면 정리한다(dropRetired).
 */
const backend = createCrudBackend<ChatTicket>({
  coll: 'chatTickets',
  parse: (raw) => {
    const p = chatTicketSchema.safeParse(raw);
    return p.success ? p.data : null;
  },
  idOf: (x) => x.id,
  seed: [],
});

export interface RegisterTicketInput {
  /** 업무로 등록할 메시지 — 등록하는 사람이 쓴 메시지여야 한다 */
  messageId: string;
  /** 받는 사람 — 전체(toAll)여도 화면이 고른 사람(재직 중인 참여자)을 그대로 넘긴다 */
  assigneeIds: string[];
  /** 대화방 전체에게 보낸 업무라는 표시. assigneeIds 가 비었으면 그 방 참여자 모두(나 빼고) */
  toAll?: boolean;
  due: string;
  prio: TicketPrio;
  issuer: { id: string; name: string };
}

/** 그 방에 지금 있는 사람들 — 지운 방이거나 없는 방이면 아무도 없는 것으로 본다 */
async function membersOf(roomId: string): Promise<readonly string[]> {
  const room = await chatRoomRepo.get(roomId).catch(() => undefined);
  return room && !room.deletedAt ? room.members : [];
}

/**
 * 업무 알림 한 건 — 메신저 알림으로 보내되(누르면 그 대화방이 열린다) 머리말을 붙여 내용이 그대로 보이게 한다.
 * what: '업무를 요청했습니다' 같은 한마디. 실패해도 업무 처리는 이어 간다.
 * members: 그 방에 지금 있는 사람들 — 받는 사람이 방을 나갔으면 방이 아니라 메신저를 연다(나간 방의 대화를 열지 않게).
 */
async function notify(userId: string, what: string, taskTitle: string, senderName: string, roomId: string, members: readonly string[]) {
  try {
    await notificationRepo.create({
      userId,
      type: '메신저',
      title: `${senderName}님이 ${what}`,
      text: `${TICKET_NOTICE_PREFIX}${what} · ${taskTitle}`.slice(0, 160),
      senderName,
      linkUrl: members.includes(userId) ? `/?openChat=${encodeURIComponent(roomId)}` : '/?view=messenger',
    });
  } catch (e) {
    console.warn('[chat] 업무 알림 실패', e);
  }
}

/**
 * 쓴 뒤 맞추기 — 받는 사람이 모두 완료했는데 열려 있으면 완료로 바꾼다.
 * 완료 누르기와 받는 사람 고치기가 같은 순간에 겹치면 서로 옛 값으로 상태를 계산해 이렇게 남을 수 있다.
 */
async function settle(id: string, at: string, by: string): Promise<ChatTicket | undefined> {
  const now = await fresh(id);
  if (!now || now.status !== 'open' || !now.assigneeIds.length || !now.assigneeIds.every((x) => now.doneIds.includes(x))) return now;
  const fields = { status: 'done' as const, doneAt: at, updatedAt: at, updatedBy: by };
  await backend.patch(id, fields);
  return { ...now, ...fields };
}

/** 한 건을 새로 읽는다 — 목록 캐시(몇 초 나눠 쓰는 것)를 거치지 않아 방금 바뀐 것까지 본다 */
async function fresh(id: string): Promise<ChatTicket | undefined> {
  return (await backend.loadWithQueries([Query.equal('id', id), Query.limit(1)])).find((x) => x.id === id);
}

export const chatTicketRepo = {
  /**
   * 내가 볼 업무 — 내가 들어 있는 방들의 업무(말풍선 아래 표시에 쓴다)에 더해, 내가 보냈거나 받은 업무는 나간 방 것까지.
   * 남의 방의 남의 업무(메시지 글)는 받아 오지 않는다.
   */
  async listMine(userId: string, roomIds: readonly string[]): Promise<ChatTicket[]> {
    const ids = [...new Set(roomIds)];
    const out = new Map<string, ChatTicket>();
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      for (const t of await backend.loadWithQueries([Query.equal('roomId', chunk)])) if (chunk.includes(t.roomId)) out.set(t.id, t);
    }
    if (userId) {
      for (const t of await backend.loadWithQueries([Query.equal('issuerId', userId)])) if (t.issuerId === userId) out.set(t.id, t);
      for (const t of await backend.loadWithQueries([Query.contains('assigneeIds', [userId])])) if (t.assigneeIds.includes(userId)) out.set(t.id, t);
    }
    return [...out.values()];
  },

  /**
   * 메시지를 업무로 등록 — 메시지를 쓴 사람만, 한 메시지에 한 번. 받는 사람은 그 방 참여자여야 한다.
   * 업무 글은 등록할 때의 메시지 글을 옮겨 둔다. 받는 사람에게 알림을 보낸다(나에게 준 것은 빼고).
   */
  async register(input: RegisterTicketInput): Promise<ChatTicket> {
    const message = await chatMessageRepo.get(input.messageId);
    if (!message) throw new Error('메시지를 찾을 수 없습니다.');
    const blocked = registerBlock(message, input.issuer.id);
    if (blocked) throw new Error(blocked);
    const room = await chatRoomRepo.get(message.roomId);
    if (!room) throw new Error('대화방을 찾을 수 없습니다.');
    const assigneeIds = input.toAll && !input.assigneeIds.length ? room.members.filter((id) => id !== input.issuer.id) : [...new Set(input.assigneeIds)];
    if (!assigneeIds.length) throw new Error('받는 사람을 한 명 이상 골라 주세요.');
    if (assigneeIds.includes(input.issuer.id)) throw new Error('나에게는 업무를 보낼 수 없습니다.');
    if (assigneeIds.some((id) => !room.members.includes(id))) throw new Error('받는 사람은 이 방 참여자 중에서 골라 주세요.');
    if ((await backend.loadWithQueries([Query.equal('messageId', message.id)])).some((t) => t.messageId === message.id)) throw new Error('이미 업무로 등록된 메시지입니다.');

    const at = serverNowLocalIso();
    let ticket: ChatTicket = chatTicketSchema.parse({
      id: `TK-${serverNowMs().toString(36)}`,
      roomId: message.roomId,
      messageId: message.id,
      ...ticketTextOf(message),
      issuerId: input.issuer.id,
      assigneeIds,
      toAll: !!input.toAll,
      due: input.due,
      prio: input.prio,
      status: 'open',
      createdAt: at,
    });
    // 같은 순간 두 사람이 등록해 번호가 겹치면 끝에 글자를 붙여 다시
    for (let i = 0; ; i++) {
      try {
        await backend.insert(ticket);
        break;
      } catch (e) {
        if (!(e instanceof DocumentExistsError) || i >= 3) throw e;
        ticket = { ...ticket, id: `${ticket.id}${Math.random().toString(36).slice(2, 4)}` };
      }
    }
    for (const userId of assigneeIds) {
      if (userId !== input.issuer.id) await notify(userId, '업무를 요청했습니다', ticket.title, input.issuer.name, ticket.roomId, room.members);
    }
    return ticket;
  },

  /**
   * 메시지를 고친 뒤 — 그 메시지로 등록한 업무가 있으면 업무 글도 고친 글로 맞춘다(업무 창은 등록할 때 옮겨 둔 글을 보인다).
   * 업무가 없거나 글이 같으면 아무것도 하지 않는다. 고쳤으면 true.
   */
  async syncText(messageId: string): Promise<boolean> {
    const message = await chatMessageRepo.get(messageId);
    if (!message) return false;
    const ticket = (await backend.loadWithQueries([Query.equal('messageId', messageId)])).find((t) => t.messageId === messageId);
    if (!ticket) return false;
    const text = ticketTextOf(message);
    if (text.title === ticket.title && text.body === ticket.body) return false;
    await backend.patch(ticket.id, text);
    return true;
  },

  /**
   * 재촉 — 등록한 사람이 아직 완료하지 않은 받는 사람에게만 알림을 다시 보낸다(대화방에는 아무것도 올리지 않는다).
   * 알림을 받은 사람 수를 돌려준다.
   */
  async remind(id: string, actor: { id: string; name: string }): Promise<number> {
    const cur = await fresh(id);
    if (!cur) throw new Error('업무를 찾을 수 없습니다.');
    if (cur.issuerId !== actor.id) throw new Error('내가 보낸 업무만 재촉할 수 있습니다.');
    const targets = pendingAssignees(cur);
    const members = await membersOf(cur.roomId);
    for (const userId of targets) await notify(userId, '업무 처리를 기다리고 있습니다', cur.title, actor.name, cur.roomId, members);
    return targets.length;
  },

  /**
   * 완료·취소 — 최신 업무로 다시 확인한다(그사이 다른 사람이 눌렀을 수 있다).
   * 완료는 누른 사람을 doneIds 에 넣고, 받는 사람이 모두 들어오면 업무를 완료로 바꾼다. 취소는 등록한 사람만.
   * 대화방에는 말을 남기지 않고, 완료는 등록한 사람에게·취소는 아직 안 한 받는 사람에게 알린다.
   * 방을 나간 사람도, 지운 방의 업무도 누를 수 있다(대화방에 말을 올리지 않으니 막을 까닭이 없고, 막으면 영영 남은 업무가 된다).
   * 취소는 상태 칸만 고쳐, 그사이 완료한 사람 기록을 옛 값으로 덮지 않는다.
   * (두 사람이 같은 순간에 누르면 한쪽 기록이 덮일 수 있다 — 그 사람 화면에 단추가 다시 보여 한 번 더 누르면 된다)
   */
  async changeStatus(id: string, to: TicketAction, actor: { id: string; name: string }): Promise<ChatTicket> {
    const cur = await fresh(id);
    if (!cur) throw new Error('업무를 찾을 수 없습니다.');
    if (!ticketActions(cur, actor.id).includes(to)) throw new Error('지금은 누를 수 없는 업무입니다. 화면을 새로 고쳐 주세요.');
    const members = await membersOf(cur.roomId);
    const at = serverNowLocalIso();
    let fields: Partial<ChatTicket>;
    if (to === 'canceled') {
      fields = { status: 'canceled', updatedAt: at, updatedBy: actor.id };
    } else {
      const doneIds = [...cur.doneIds, actor.id];
      const allDone = cur.assigneeIds.every((x) => doneIds.includes(x));
      fields = { status: allDone ? 'done' : 'open', doneIds, doneAts: [...cur.doneAts, doneStamp(actor.id, at)], updatedAt: at, updatedBy: actor.id, doneAt: allDone ? at : '', doneBy: actor.id };
    }
    await backend.patch(id, fields);
    // 대화방에는 아무것도 올리지 않는다(방이 완료·취소 말로 어지러워진다) — 말풍선 색·아래 줄과 알림으로 알린다.
    // 취소는 아직 안 한 받는 사람에게 알린다(말풍선이 없으니 알림이 없으면 취소된 줄 모른다)
    if (to === 'canceled') {
      for (const userId of pendingAssignees(cur)) await notify(userId, '업무를 취소했습니다', cur.title, actor.name, cur.roomId, members);
    }
    if (to === 'done' && cur.issuerId !== actor.id) await notify(cur.issuerId, '업무를 완료했습니다', cur.title, actor.name, cur.roomId, members);
    // 그사이 받는 사람이 바뀌었으면(보낸 사람이 고침) 지금 받는 사람 기준으로 다시 본다
    const settled = to === 'done' ? await settle(id, at, actor.id) : undefined;
    return settled ?? { ...cur, ...fields };
  },

  /**
   * 메시지를 지운 뒤 — 그 메시지로 등록한 끝나지 않은 업무를 취소한다(말을 거뒀으니 요청도 거둔다).
   * 이미 끝난 업무(완료·취소)는 그대로 둔다. 아직 안 한 받는 사람에게 알린다. 취소한 건수를 돌려준다.
   */
  async cancelForMessages(messageIds: readonly string[], actor: { id: string; name: string }): Promise<number> {
    const ids = [...new Set(messageIds)].filter(Boolean);
    if (!ids.length) return 0;
    const open = (await backend.loadWithQueries([Query.equal('messageId', ids)])).filter((t) => ids.includes(t.messageId) && t.status === 'open');
    const at = serverNowLocalIso();
    for (const t of open) {
      await backend.patch(t.id, { status: 'canceled', updatedAt: at, updatedBy: actor.id });
      const members = await membersOf(t.roomId);
      for (const userId of pendingAssignees(t)) await notify(userId, '업무를 취소했습니다', t.title, actor.name, t.roomId, members);
    }
    return open.length;
  },

  /**
   * 업무 고치기 — 등록한 사람이 끝나지 않은 업무의 기한·받는 사람·중요 표시를 바꾼다. 최신 업무로 다시 확인한다.
   * 새로 받는 사람에게는 요청 알림, 빠진 사람에게는 취소 알림, 기한이 바뀌면 아직 안 한 사람에게 알린다.
   * 바뀐 것이 없으면 아무것도 쓰지 않는다.
   */
  async edit(id: string, change: TicketEdit, actor: { id: string; name: string }): Promise<ChatTicket> {
    const cur = await fresh(id);
    if (!cur) throw new Error('업무를 찾을 수 없습니다.');
    if (cur.issuerId !== actor.id) throw new Error('내가 보낸 업무만 고칠 수 있습니다.');
    const members = await membersOf(cur.roomId);
    const got = editTicket(cur, change, members);
    if ('error' in got) throw new Error(got.error);
    if (!Object.keys(got.fields).length) return cur;
    const at = serverNowLocalIso();
    const fields: Partial<ChatTicket> = { ...got.fields, updatedAt: at, updatedBy: actor.id, ...(got.fields.status === 'done' ? { doneAt: at } : {}) };
    await backend.patch(id, fields);
    // 그사이 누가 완료를 눌렀으면(받는 사람을 고치는 순간) 지금 기록으로 다시 본다
    const next = (await settle(id, at, actor.id)) ?? { ...cur, ...fields };
    for (const userId of got.added) await notify(userId, '업무를 요청했습니다', cur.title, actor.name, cur.roomId, members);
    for (const userId of got.removed) await notify(userId, '업무를 취소했습니다', cur.title, actor.name, cur.roomId, members);
    if (got.dueChanged) {
      for (const userId of pendingAssignees(next)) if (!got.added.includes(userId)) await notify(userId, '업무 기한을 바꿨습니다', cur.title, actor.name, cur.roomId, members);
    }
    return next;
  },

  /**
   * 퇴사한 사람의 업무 정리 — 방을 나가도 업무는 남지만, 퇴사한 사람은 업무를 할 수 없다.
   * 받은 업무(아직 안 한 것): 받는 사람에서 빼고, 남은 사람이 모두 했으면 완료·아무도 안 남으면 취소.
   * 보낸 업무(끝나지 않은 것): 취소하고 아직 안 한 받는 사람에게 알린다. 정리한 건수를 돌려준다.
   */
  async dropRetired(userId: string, userName: string): Promise<number> {
    const open = (await backend.loadWithQueries([Query.equal('status', 'open')])).filter((t) => t.status === 'open');
    const at = serverNowLocalIso();
    let n = 0;
    for (const t of open) {
      const sent = t.issuerId === userId;
      if (!sent && !(t.assigneeIds.includes(userId) && !t.doneIds.includes(userId))) continue;
      // 한 건이 실패해도 나머지는 이어서 정리한다
      try {
        const members = await membersOf(t.roomId);
        if (sent) {
          await backend.patch(t.id, { status: 'canceled', updatedAt: at, updatedBy: userId });
          for (const to of pendingAssignees(t)) if (to !== userId) await notify(to, '퇴사해 보낸 업무가 취소되었습니다', t.title, userName, t.roomId, members);
        } else {
          const assigneeIds = t.assigneeIds.filter((x) => x !== userId);
          const allDone = assigneeIds.length > 0 && assigneeIds.every((x) => t.doneIds.includes(x));
          await backend.patch(t.id, {
            assigneeIds: assigneeIds.length ? assigneeIds : t.assigneeIds,
            status: !assigneeIds.length ? 'canceled' : allDone ? 'done' : 'open',
            ...(t.toAll ? { toAll: false } : {}),
            updatedAt: at,
            updatedBy: userId,
            ...(allDone ? { doneAt: at } : {}),
          });
          // 보낸 사람이 모르고 기다리지 않게
          await notify(t.issuerId, '퇴사해 받은 업무에서 빠졌습니다', t.title, userName, t.roomId, members);
        }
        n++;
      } catch (e) {
        console.warn('[chat] 퇴사자 업무 정리 실패', t.id, e);
      }
    }
    return n;
  },
};
