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

test('방을 나간 사람 — 남은 업무에서 빠지고, 남은 사람이 모두 했으면 완료. 혼자 받은 업무는 취소. 나간 방 업무는 누를 수 없다', async () => {
  await say('m-6', '자료 취합해 주세요');
  const two = await chatTicketRepo.register({ ...base, messageId: 'm-6', assigneeIds: ['TA', 'TC'] });
  await say('m-7', '혼자 받은 일');
  const one = await chatTicketRepo.register({ ...base, messageId: 'm-7', assigneeIds: ['TC'] });
  await chatTicketRepo.changeStatus(two.id, 'done', { id: 'TA', name: '받은 사람' });

  await chatRoomRepo.leave('RM-TK1', 'TC');
  await assert.rejects(chatTicketRepo.changeStatus(one.id, 'done', { id: 'TC', name: '나간 사람' }), /나간 대화방/);
  await chatTicketRepo.dropMember('RM-TK1', 'TC');

  const mine = await chatTicketRepo.listForRooms(['RM-TK1']);
  const after = (id: string) => mine.find((t) => t.id === id)!;
  assert.equal(after(two.id).status, 'done', '남은 사람(TA)은 이미 했다');
  assert.deepEqual(after(two.id).assigneeIds, ['TA']);
  assert.equal(after(one.id).status, 'canceled', '받는 사람이 아무도 안 남았다');
  assert.deepEqual(await chatTicketRepo.listForRooms(['RM-OTHER']), [], '남의 방 업무는 받아 오지 않는다');
});

test('메시지를 고치면 업무 글도 맞춘다 — 업무가 없는 메시지는 그대로', async () => {
  await chatRoomRepo.save(chatRoomSchema.parse({ id: 'RM-TK1', name: '과제', type: 'project', members: ['TB', 'TA', 'TC'] }));
  await say('m-8', '보고서 초안 보내 주세요');
  const t = await chatTicketRepo.register({ ...base, messageId: 'm-8' });
  await chatMessageRepo.updateText('m-8', '보고서 최종본 보내 주세요');
  assert.equal(await chatTicketRepo.syncText('m-8'), true);
  assert.equal((await chatTicketRepo.listForRooms(['RM-TK1'])).find((x) => x.id === t.id)?.title, '보고서 최종본 보내 주세요');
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
  const all = await chatTicketRepo.listForRooms(['RM-TK1']);
  const after = (id: string) => all.find((t) => t.id === id)!;
  assert.equal(after(open.id).status, 'canceled');
  assert.deepEqual(after(open.id).doneIds, ['TA'], '그사이 완료한 사람 기록은 남긴다');
  assert.equal(after(done.id).status, 'done', '이미 완료한 업무는 그대로');
  assert.equal(after(keep.id).status, 'open', '다른 메시지의 업무는 그대로');
  assert.equal(await chatTicketRepo.cancelForMessages(['m-20'], boss), 0, '다시 불러도 또 취소하지 않는다');
  assert.equal(await chatTicketRepo.cancelForMessages([], boss), 0);
});
