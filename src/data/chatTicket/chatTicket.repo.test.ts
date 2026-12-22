import assert from 'node:assert/strict';
import test from 'node:test';
import { chatRoomSchema } from '@/domain/chatRoom/schema';
import { chatMessageSchema } from '@/domain/chatMessage/schema';
import { chatRoomRepo } from '@/data/chatRoom/chatRoom.repo';
import { chatMessageRepo } from '@/data/chatMessage/chatMessage.repo';
import { chatTicketRepo } from './chatTicket.repo';

const boss = { id: 'TB', name: '상무' };
const say = (id: string, text: string, senderId = 'TB') =>
  chatMessageRepo.append(chatMessageSchema.parse({ id, roomId: 'RM-TK1', senderId, senderName: senderId === 'TB' ? '상무' : '팀원', text, type: 'text', at: '2026-12-18T10:00:00' }));
const base = { assigneeIds: ['TA'], due: '2026-12-20', prio: 'high' as const, issuer: boss };

test('등록 — 내가 쓴 메시지만, 한 번만, 받는 사람은 방 참여자만. 메시지는 그대로 둔다', async () => {
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC'] }));
  await say('m-1', ' 견적 정리해서 공유해 주세요 ');
  await say('m-2', '제가 할게요', 'TA');
  const before = (await chatMessageRepo.listByRoom('RM-TK1')).length;

  const t = await chatTicketRepo.register({ ...base, messageId: 'm-1' });
  assert.equal(t.title, '견적 정리해서 공유해 주세요');
  assert.equal(t.messageId, 'm-1');
  assert.equal(t.roomId, 'RM-TK1');
  assert.equal(t.status, 'open');
  assert.equal((await chatMessageRepo.listByRoom('RM-TK1')).length, before, '메시지를 새로 올리지 않는다');

  await assert.rejects(chatTicketRepo.register({ ...base, messageId: 'm-1' }), /이미 업무로 등록/);
  await assert.rejects(chatTicketRepo.register({ ...base, messageId: 'm-2' }), /내가 보낸 메시지만/);
  await say('m-3', '다른 일');
  await assert.rejects(chatTicketRepo.register({ ...base, messageId: 'm-3', assigneeIds: ['NOT-MEMBER'] }));
  await assert.rejects(chatTicketRepo.register({ ...base, messageId: 'm-3', assigneeIds: [] }));
  await assert.rejects(chatTicketRepo.register({ ...base, messageId: 'm-3', assigneeIds: ['TA', boss.id] }), /나에게는/);
  await assert.rejects(chatTicketRepo.register({ ...base, messageId: 'no-such' }));
});

test('완료 — 받는 사람마다 따로, 모두 누르면 업무 완료. 등록한 사람은 취소, 남이 누르면 거절. 대화방에는 아무 말도 올리지 않는다', async () => {
  await say('m-4', '시험 성적서 올려 주세요');
  const t = await chatTicketRepo.register({ ...base, messageId: 'm-4', assigneeIds: ['TA', 'TC'] });
  await assert.rejects(chatTicketRepo.changeStatus(t.id, 'done', boss), '받는 사람이 아니다');
  await assert.rejects(chatTicketRepo.changeStatus(t.id, 'canceled', { id: 'TA', name: '받은 사람' }));
  const first = await chatTicketRepo.changeStatus(t.id, 'done', { id: 'TA', name: '받은 사람' });
  assert.equal(first.status, 'open', '아직 한 명이 남았다');
  assert.deepEqual(first.doneIds, ['TA']);
  await assert.rejects(chatTicketRepo.changeStatus(t.id, 'done', { id: 'TA', name: '받은 사람' }), '두 번 누를 수 없다');
  assert.equal((await chatMessageRepo.listByRoom('RM-TK1')).some((m) => m.replyTo?.id === 'm-4'), false, '대화방에는 완료 말을 올리지 않는다');
  const all = await chatTicketRepo.changeStatus(t.id, 'done', { id: 'TC', name: '다른 사람' });
  assert.equal(all.status, 'done');
  assert.deepEqual(all.doneIds, ['TA', 'TC']);
  await assert.rejects(chatTicketRepo.changeStatus(t.id, 'canceled', boss), '완료한 업무는 취소할 수 없다');
});

test('전체에게 — 받는 사람은 그 방 참여자 모두(나 빼고). 끝나기 전에는 등록한 사람이 취소', async () => {
  await say('m-5', '내일 9시 전체 회의 참석해 주세요');
  const t = await chatTicketRepo.register({ ...base, messageId: 'm-5', assigneeIds: [], toAll: true });
  assert.deepEqual([...t.assigneeIds].sort(), ['TA', 'TC']);
  assert.equal(t.toAll, true);
  await chatTicketRepo.changeStatus(t.id, 'done', { id: 'TA', name: '받은 사람' });
  assert.equal(await chatTicketRepo.remind(t.id, boss), 1, '아직 안 한 사람(TC)에게만');
  await assert.rejects(chatTicketRepo.remind(t.id, { id: 'TA', name: '받은 사람' }), /내가 보낸 업무만/);
  const canceled = await chatTicketRepo.changeStatus(t.id, 'canceled', boss);
  assert.equal(canceled.status, 'canceled');
  assert.equal(await chatTicketRepo.remind(t.id, boss), 0, '끝난 업무는 재촉할 사람이 없다');
});

test('방을 나가도 업무는 남는다 — 나간 사람도 자기 업무를 보고 누른다. 남의 방의 남의 업무는 받아 오지 않는다', async () => {
  await say('m-6', '자료 취합해 주세요');
  const two = await chatTicketRepo.register({ ...base, messageId: 'm-6', assigneeIds: ['TA', 'TC'] });
  await say('m-7', '혼자 받은 일');
  const one = await chatTicketRepo.register({ ...base, messageId: 'm-7', assigneeIds: ['TC'] });
  await chatTicketRepo.changeStatus(two.id, 'done', { id: 'TA', name: '받은 사람' });

  await chatRoomRepo.leave('RM-TK1', 'TC');
  // 나간 사람(TC) — 방 목록에 그 방이 없어도 받은 업무는 보인다
  const left = (await chatTicketRepo.listMine('TC', [])).filter((t) => t.id === one.id || t.id === two.id);
  assert.equal(left.length, 2);
  assert.ok(left.every((t) => t.status === 'open' && t.assigneeIds.includes('TC')), '나갔다고 빠지거나 취소되지 않는다');
  // 나간 방의 업무도 완료할 수 있다 — 모두 했으니 업무 완료
  assert.equal((await chatTicketRepo.changeStatus(two.id, 'done', { id: 'TC', name: '나간 사람' })).status, 'done');
  assert.equal((await chatTicketRepo.changeStatus(one.id, 'done', { id: 'TC', name: '나간 사람' })).status, 'done');

  // 보낸 사람이 나가도 보낸 업무는 보이고 취소할 수 있다
  await say('m-7b', '보낸 사람이 나갈 일');
  const mine = await chatTicketRepo.register({ ...base, messageId: 'm-7b' });
  await chatRoomRepo.leave('RM-TK1', 'TB');
  assert.ok((await chatTicketRepo.listMine('TB', [])).some((t) => t.id === mine.id));
  assert.equal((await chatTicketRepo.changeStatus(mine.id, 'canceled', boss)).status, 'canceled');

  assert.deepEqual(await chatTicketRepo.listMine('TZ', ['RM-OTHER']), [], '남의 방·남의 업무는 받아 오지 않는다');
  assert.ok((await chatTicketRepo.listMine('TZ', ['RM-TK1'])).length > 0, '내가 든 방의 업무는 내 것이 아니어도 본다(말풍선 표시)');
});

test('메시지를 고치면 업무 글도 맞춘다 — 업무가 없는 메시지는 그대로', async () => {
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC'] }));
  await say('m-8', '보고서 초안 보내 주세요');
  const t = await chatTicketRepo.register({ ...base, messageId: 'm-8' });
  await chatMessageRepo.updateText('m-8', '보고서 최종본 보내 주세요');
  assert.equal(await chatTicketRepo.syncText('m-8'), true);
  assert.equal((await chatTicketRepo.listMine('', ['RM-TK1'])).find((x) => x.id === t.id)?.title, '보고서 최종본 보내 주세요');
  assert.equal(await chatTicketRepo.syncText('m-8'), false, '글이 같으면 다시 쓰지 않는다');
  await say('m-9', '업무 아님');
  assert.equal(await chatTicketRepo.syncText('m-9'), false);
});

test('메시지를 지우면 그 메시지의 끝나지 않은 업무를 취소한다 — 끝난 업무와 다른 메시지의 업무는 그대로', async () => {
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC'] }));
  await say('m-20', '지울 요청');
  await say('m-21', '이미 끝난 요청');
  await say('m-22', '남길 요청');
  const open = await chatTicketRepo.register({ ...base, messageId: 'm-20', assigneeIds: ['TA', 'TC'] });
  const done = await chatTicketRepo.register({ ...base, messageId: 'm-21' });
  const keep = await chatTicketRepo.register({ ...base, messageId: 'm-22' });
  await chatTicketRepo.changeStatus(open.id, 'done', { id: 'TA', name: '사원' });
  await chatTicketRepo.changeStatus(done.id, 'done', { id: 'TA', name: '사원' });

  assert.equal(await chatTicketRepo.cancelForMessages(['m-20', 'm-21', '없는 메시지'], boss), 1);
  const all = await chatTicketRepo.listMine('', ['RM-TK1']);
  const after = (id: string) => all.find((t) => t.id === id)!;
  assert.equal(after(open.id).status, 'canceled');
  assert.deepEqual(after(open.id).doneIds, ['TA'], '그사이 완료한 사람 기록은 남긴다');
  assert.equal(after(done.id).status, 'done', '이미 완료한 업무는 그대로');
  assert.equal(after(keep.id).status, 'open', '다른 메시지의 업무는 그대로');
  assert.equal(await chatTicketRepo.cancelForMessages(['m-20'], boss), 0, '다시 불러도 또 취소하지 않는다');
  assert.equal(await chatTicketRepo.cancelForMessages([], boss), 0);
});

test('업무 고치기 — 등록한 사람만, 끝나지 않은 업무만. 기한·받는 사람을 바꾸고, 완료한 사람은 못 뺀다', async () => {
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC', 'TD'] }));
  await say('m-30', '고칠 요청');
  const t = await chatTicketRepo.register({ ...base, messageId: 'm-30', assigneeIds: ['TA', 'TC'], toAll: true });
  const edit = (change: Partial<{ assigneeIds: string[]; due: string; prio: 'normal' | 'high' }>, actor = boss) =>
    chatTicketRepo.edit(t.id, { assigneeIds: ['TA', 'TC'], due: '2026-12-20', prio: 'high', ...change }, actor);

  await assert.rejects(edit({ due: '2026-12-25' }, { id: 'TA', name: '받은 사람' }), /내가 보낸 업무만/);
  await assert.rejects(edit({ assigneeIds: [] }), /한 명 이상/);
  await assert.rejects(edit({ assigneeIds: ['TA', 'TB'] }), /나에게는/);
  await assert.rejects(edit({ assigneeIds: ['TA', 'TC', '방에 없는 사람'] }), /이 방 참여자/);

  const same = await edit({});
  assert.equal(same.updatedAt, '', '바뀐 것이 없으면 쓰지 않는다');

  const moved = await edit({ due: '2026-12-25', prio: 'normal' });
  assert.equal(moved.due, '2026-12-25');
  assert.equal(moved.prio, 'normal');
  assert.equal(moved.toAll, true, '받는 사람이 그대로면 전체 표시도 그대로');

  await chatTicketRepo.changeStatus(t.id, 'done', { id: 'TA', name: '받은 사람' });
  await assert.rejects(edit({ assigneeIds: ['TC'], due: '2026-12-25', prio: 'normal' }), /이미 완료한 사람/);
  const added = await edit({ assigneeIds: ['TA', 'TC', 'TD'], due: '2026-12-25', prio: 'normal' });
  assert.deepEqual(added.assigneeIds, ['TA', 'TC', 'TD']);
  assert.equal(added.toAll, false, '받는 사람이 바뀌면 전체 표시를 뗀다');
  assert.equal(added.status, 'open');

  // 아직 안 한 사람을 모두 빼면 — 남은 사람(TA)은 이미 했으니 업무 완료
  const closed = await edit({ assigneeIds: ['TA'], due: '2026-12-25', prio: 'normal' });
  assert.equal(closed.status, 'done');
  assert.ok(closed.doneAt);
  await assert.rejects(edit({ due: '' }), /끝난 업무/);
});

test('퇴사한 사람 — 받은 업무에서 빠지고(남은 사람이 다 했으면 완료, 아무도 없으면 취소), 보낸 업무는 취소', async () => {
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC', 'TR'] }));
  await say('m-40', '둘이 받은 일');
  const two = await chatTicketRepo.register({ ...base, messageId: 'm-40', assigneeIds: ['TA', 'TR'] });
  await say('m-41', '혼자 받은 일');
  const one = await chatTicketRepo.register({ ...base, messageId: 'm-41', assigneeIds: ['TR'] });
  await say('m-42', '셋이 받은 일');
  const three = await chatTicketRepo.register({ ...base, messageId: 'm-42', assigneeIds: ['TA', 'TC', 'TR'] });
  await say('m-43', '퇴사자가 보낸 일', 'TR');
  const sent = await chatTicketRepo.register({ ...base, messageId: 'm-43', assigneeIds: ['TA'], issuer: { id: 'TR', name: '퇴사자' } });
  await say('m-44', '퇴사자가 이미 한 일');
  const did = await chatTicketRepo.register({ ...base, messageId: 'm-44', assigneeIds: ['TA', 'TR'] });
  await chatTicketRepo.changeStatus(two.id, 'done', { id: 'TA', name: '받은 사람' });
  await chatTicketRepo.changeStatus(did.id, 'done', { id: 'TR', name: '퇴사자' });

  assert.equal(await chatTicketRepo.dropRetired('TR', '퇴사자'), 4);
  const all = await chatTicketRepo.listMine('', ['RM-TK1']);
  const after = (id: string) => all.find((t) => t.id === id)!;
  assert.equal(after(two.id).status, 'done', '남은 사람(TA)은 이미 했다');
  assert.deepEqual(after(two.id).assigneeIds, ['TA']);
  assert.equal(after(one.id).status, 'canceled', '받는 사람이 아무도 안 남았다');
  assert.equal(after(three.id).status, 'open');
  assert.deepEqual(after(three.id).assigneeIds, ['TA', 'TC']);
  assert.equal(after(sent.id).status, 'canceled', '퇴사자가 보낸 업무');
  assert.deepEqual(after(did.id).assigneeIds, ['TA', 'TR'], '이미 완료한 것은 기록을 남긴다');
  assert.equal(after(did.id).status, 'open');
  assert.equal(await chatTicketRepo.dropRetired('TR', '퇴사자'), 0, '다시 불러도 더 바꾸지 않는다');
});

test('지운 방의 업무도 끝낼 수 있다 · 받는 사람을 고치는 사이 완료가 겹쳐도 모두 했으면 완료로 맞춘다', async () => {
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC'] }));
  await say('m-50', '지워질 방의 일');
  const t = await chatTicketRepo.register({ ...base, messageId: 'm-50' });
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC'], deletedAt: '2026-12-22T10:00:00', deletedBy: 'TB' }));
  assert.equal((await chatTicketRepo.changeStatus(t.id, 'done', { id: 'TA', name: '받은 사람' })).status, 'done', '지운 방이어도 영영 남지 않게');

  // 받는 사람 고치기 — 기한만 바꿔도, 완료한 사람만 남아 있으면 완료로 맞춘다
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC'] }));
  await say('m-51', '겹친 일');
  const two = await chatTicketRepo.register({ ...base, messageId: 'm-51', assigneeIds: ['TA', 'TC'] });
  await chatTicketRepo.changeStatus(two.id, 'done', { id: 'TA', name: '받은 사람' });
  const after = await chatTicketRepo.edit(two.id, { assigneeIds: ['TA'], due: '2026-12-31', prio: 'high' }, boss);
  assert.equal(after.status, 'done');
  assert.equal(after.due, '2026-12-31');
});
