import assert from 'node:assert/strict';
import test from 'node:test';
import { chatMessageSchema, type ChatMessage } from '@/domain/chatMessage/schema';
import { DELETED_MESSAGE_TEXT } from '@/domain/chatMessage/deletion';
import { chatMessageRepo } from './chatMessage.repo';

const me = { id: 'U012', name: '홍채원' };
const nowIso = () => new Date().toISOString();
const msg = (over: Partial<ChatMessage>): ChatMessage =>
  chatMessageSchema.parse({ roomId: 'room-del', senderId: me.id, senderName: me.name, text: '원문', at: nowIso(), ...over });

test('내 메시지를 삭제하면 저장된 내용이 지워지고, 그 메시지를 인용한 답장 미리보기도 지워진다', async () => {
  await chatMessageRepo.append(msg({ id: 'del-1', text: '지울 메시지' }));
  await chatMessageRepo.append(msg({ id: 'del-2', senderId: 'U011', senderName: '김승기', text: '답장', replyTo: { id: 'del-1', senderName: me.name, text: '지울 메시지' } }));

  const deleted = await chatMessageRepo.deleteMessage('del-1', me);
  assert.equal(deleted.text, DELETED_MESSAGE_TEXT);

  const rows = await chatMessageRepo.listByRoom('room-del');
  const stored = rows.find((m) => m.id === 'del-1')!;
  assert.equal(stored.text, DELETED_MESSAGE_TEXT);
  assert.equal(stored.deletedBy, me.id);
  assert.equal(rows.find((m) => m.id === 'del-2')!.replyTo?.text, DELETED_MESSAGE_TEXT);
});

test('남의 메시지는 저장 단계에서도 거부된다', async () => {
  await chatMessageRepo.append(msg({ id: 'del-3', senderId: 'U011', senderName: '김승기' }));
  await assert.rejects(chatMessageRepo.deleteMessage('del-3', me), /내가 보낸 메시지만/);
  const stored = (await chatMessageRepo.listByRoom('room-del')).find((m) => m.id === 'del-3')!;
  assert.equal(stored.text, '원문');
});

test('24시간이 지난 메시지는 저장 단계에서도 거부된다', async () => {
  await chatMessageRepo.append(msg({ id: 'del-4', at: new Date(Date.now() - 25 * 3600 * 1000).toISOString() }));
  await assert.rejects(chatMessageRepo.deleteMessage('del-4', me), /24시간/);
});

test('읽음 처리 중에 새 메시지가 와서 다시 불리면, 끝난 뒤 그 메시지까지 읽음 처리한다', async () => {
  const other = { senderId: 'U011', senderName: '김승기', roomId: 'room-read' };
  await chatMessageRepo.append(msg({ id: 'read-1', ...other }));
  const first = chatMessageRepo.markRead('room-read', me.id);
  await chatMessageRepo.append(msg({ id: 'read-2', ...other }));
  const second = chatMessageRepo.markRead('room-read', me.id);
  await Promise.all([first, second]);
  const rows = await chatMessageRepo.listByRoom('room-read');
  assert.deepEqual(rows.map((m) => m.readBy.includes(me.id)), [true, true]);
});

test('칸을 나중에 만든 DB의 예전 메시지(isEdited 등이 null)도 버리지 않고 읽는다 — 안 그러면 화면에 안 보이고 안 읽음이 영영 남는다', async () => {
  const { parseStoredChatMessage } = await import('./chatMessage.repo');
  const m = parseStoredChatMessage({ id: 'old-1', roomId: 'r', senderId: 'U1', senderName: null, text: '예전', type: 'text', at: '2026-08-13T09:21:29', readBy: ['U2'], isEdited: null, reactions: null });
  assert.ok(m);
  assert.equal(m!.isEdited, false);
  assert.equal(m!.senderName, '');
  // 정말 틀린 문서(시각 없음)는 여전히 건너뛴다
  assert.equal(parseStoredChatMessage({ id: 'bad-1', roomId: 'r', text: 'x' }), null);
});

test('안 읽은 수 — 안내 한 줄과 초대 전 메시지는 세지 않고, 읽음 처리도 초대 뒤 메시지만 한다', async () => {
  const other = { senderId: 'U011', senderName: '김승기', roomId: 'room-join' };
  await chatMessageRepo.append(msg({ id: 'join-1', ...other, at: '2026-12-17T09:00:00' }));
  await chatMessageRepo.append(msg({ id: 'join-2', ...other, senderId: '', type: 'system', at: '2026-12-17T10:00:00' }));
  await chatMessageRepo.append(msg({ id: 'join-3', ...other, at: '2026-12-17T11:00:00' }));
  assert.deepEqual(await chatMessageRepo.unreadByRoom(me.id, [{ id: 'room-join' }]), { 'room-join': 2 });
  const since = '2026-12-17T10:00:00';
  assert.deepEqual(await chatMessageRepo.unreadByRoom(me.id, [{ id: 'room-join', since }]), { 'room-join': 1 });
  await chatMessageRepo.markRead('room-join', me.id, since);
  assert.deepEqual(await chatMessageRepo.unreadByRoom(me.id, [{ id: 'room-join', since }]), {});
  assert.deepEqual((await chatMessageRepo.listByRoom('room-join')).map((m) => m.readBy.includes(me.id)), [false, false, true]);
});
