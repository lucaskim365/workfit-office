import assert from 'node:assert/strict';
import test from 'node:test';
import { chatRoomSchema } from '@/domain/chatRoom/schema';
import { chatRoomRepo } from './chatRoom.repo';

const save = (over: Record<string, unknown>) => chatRoomRepo.save(chatRoomSchema.parse({ name: '방', ...over }));
const find = async (id: string) => (await chatRoomRepo.list(undefined, { includeDeleted: true })).find((r) => r.id === id)!;

test('퇴직자는 살아있는 부서방·단체방·공지방에서 빠지고, 1:1 방·지운 방은 그대로', async () => {
  await save({ id: 'RM-DEPT-T1', type: 'dept', members: ['R1', 'R2'] });
  await save({ id: 'RM-DEPT-T2', type: 'dept', members: ['R1'], deletedAt: '2026-10-01T00:00:00' });
  await save({ id: 'RM-T3', type: 'group', members: ['R1', 'R2', 'R3'] });
  await save({ id: 'RM-T4', type: 'notice', members: ['R1', 'R2'] });
  await save({ id: 'RM-DIR-R1-R2', type: 'direct', members: ['R1', 'R2'] });

  const result = await chatRoomRepo.removeMembersFromSharedRooms(['R1']);

  assert.deepEqual(result.map((r) => r.roomId).sort(), ['RM-DEPT-T1', 'RM-T3', 'RM-T4']);
  assert.deepEqual((await find('RM-DEPT-T1')).members, ['R2']);
  assert.deepEqual((await find('RM-T3')).members, ['R2', 'R3']);
  assert.deepEqual((await find('RM-T4')).members, ['R2']);
  assert.deepEqual((await find('RM-DEPT-T2')).members, ['R1']);
  assert.deepEqual((await find('RM-DIR-R1-R2')).members, ['R1', 'R2']);
});

test('여러 퇴사자를 한 번에 빼면 방마다 한 번만 저장하고, 뺀 사람을 방별로 돌려준다', async () => {
  await save({ id: 'RM-T6', type: 'group', members: ['Q1', 'Q2', 'Q3', 'Q4'] });
  await save({ id: 'RM-T7', type: 'group', members: ['Q3', 'Q4', 'Q5'] });

  const result = await chatRoomRepo.removeMembersFromSharedRooms(['Q1', 'Q2', 'Q9']);

  assert.deepEqual(result, [{ roomId: 'RM-T6', removed: ['Q1', 'Q2'] }]);
  assert.deepEqual((await find('RM-T6')).members, ['Q3', 'Q4']);
  assert.deepEqual((await find('RM-T7')).members, ['Q3', 'Q4', 'Q5']);
  assert.deepEqual(await chatRoomRepo.removeMembersFromSharedRooms(['Q1', 'Q2']), []);
});

test('부서 삭제 시 그 부서방은 이름·참여자를 유지한 채 일반 단체방이 된다', async () => {
  await save({ id: 'RM-DEPT-T9', type: 'dept', name: '[폐지팀] 부서 단체방', members: ['A', 'B'] });

  const ids = await chatRoomRepo.detachDeptRoom('T9');

  assert.deepEqual(ids, ['RM-DEPT-T9']);
  const r = await find('RM-DEPT-T9');
  assert.equal(r.type, 'group');
  assert.equal(r.deptId, null);
  assert.equal(r.name, '[폐지팀] 부서 단체방');
  assert.deepEqual(r.members, ['A', 'B']);
  assert.deepEqual(await chatRoomRepo.detachDeptRoom('T9'), []);
});

test('부서명 변경 적용은 최신 방을 다시 읽어, 이미 바뀌었으면 건너뛰고 그사이 바뀐 참여자를 지킨다', async () => {
  await save({ id: 'RM-DEPT-T5', type: 'dept', name: '[옛팀] 부서 단체방', members: ['A'] });
  // 다른 브라우저가 그사이 초대한 상황
  await save({ id: 'RM-DEPT-T5', type: 'dept', name: '[옛팀] 부서 단체방', members: ['A', 'B'] });

  assert.equal(await chatRoomRepo.applyDeptRoomRename('RM-DEPT-T5', '[새팀] 부서 단체방'), true);
  const r = await find('RM-DEPT-T5');
  assert.equal(r.name, '[새팀] 부서 단체방');
  assert.deepEqual(r.members, ['A', 'B']);

  // 다른 브라우저가 같은 이름 변경을 또 시도 → 건너뜀(메시지 중복 방지)
  assert.equal(await chatRoomRepo.applyDeptRoomRename('RM-DEPT-T5', '[새팀] 부서 단체방'), false);
});

test('부서 발령 시 새 부서방에만 들어가고, 이전 부서방·지운 방은 그대로', async () => {
  await save({ id: 'RM-DEPT-T6', type: 'dept', name: '[옛팀] 부서 단체방', members: ['M', 'X'] });
  await save({ id: 'RM-DEPT-T7', type: 'dept', name: '[새팀] 부서 단체방', members: ['Y'] });
  await save({ id: 'RM-DEPT-T8', type: 'dept', name: '[지운팀] 부서 단체방', members: ['Y'], deletedAt: '2026-10-01T00:00:00' });

  assert.equal(await chatRoomRepo.addMemberToDeptRoom('T7', 'M'), 'RM-DEPT-T7');
  assert.deepEqual((await find('RM-DEPT-T7')).members, ['Y', 'M']);
  assert.deepEqual((await find('RM-DEPT-T6')).members, ['M', 'X']);

  // 이미 있으면 다시 넣지 않는다(시스템 메시지 중복 방지), 지운 방·없는 방은 건드리지 않는다
  assert.equal(await chatRoomRepo.addMemberToDeptRoom('T7', 'M'), null);
  assert.equal(await chatRoomRepo.addMemberToDeptRoom('T8', 'M'), null);
  assert.deepEqual((await find('RM-DEPT-T8')).members, ['Y']);
  assert.equal(await chatRoomRepo.addMemberToDeptRoom('T404', 'M'), null);
});

test('미리 보기(dryRun)는 뺄 방과 사람만 알려 주고 저장하지 않는다', async () => {
  await save({ id: 'RM-T8', type: 'group', members: ['P1', 'P2', 'P3'] });

  const preview = await chatRoomRepo.removeMembersFromSharedRooms(['P1'], { dryRun: true });

  assert.deepEqual(preview, [{ roomId: 'RM-T8', removed: ['P1'] }]);
  assert.deepEqual((await find('RM-T8')).members, ['P1', 'P2', 'P3']);
});

test('방 목록만 봐서는 나와의 채팅방이 생기지 않고, [나와의 채팅]을 누르면 하나만 생긴다', async () => {
  assert.equal((await chatRoomRepo.list('SELF-A')).filter((r) => r.type === 'self').length, 0);
  assert.equal(await chatRoomRepo.openSelfRoom('SELF-A'), 'RM-SELF-SELF-A');
  assert.equal(await chatRoomRepo.openSelfRoom('SELF-A'), 'RM-SELF-SELF-A');
  const mine = (await chatRoomRepo.list('SELF-A')).filter((r) => r.type === 'self');
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0].members, ['SELF-A']);
  // 남의 나와의 채팅방은 내 목록에 없다
  assert.equal((await chatRoomRepo.list('SELF-B')).filter((r) => r.id === 'RM-SELF-SELF-A').length, 0);
});

test('나와의 채팅방은 퇴직 정리에서 건드리지 않는다', async () => {
  await chatRoomRepo.openSelfRoom('SELF-D');
  assert.deepEqual(await chatRoomRepo.removeMembersFromSharedRooms(['SELF-D']), []);
  assert.deepEqual((await find('RM-SELF-SELF-D')).members, ['SELF-D']);
});

test('이미 있는 나와의 채팅방을 다시 열어도 덮어쓰지 않는다', async () => {
  const last = { text: '보낸 파일', at: '2026-12-14T10:00:00', senderId: 'SELF-E' };
  await save({ id: 'RM-SELF-SELF-E', type: 'self', members: ['SELF-E'], lastMessage: last });
  await chatRoomRepo.openSelfRoom('SELF-E');
  assert.deepEqual((await find('RM-SELF-SELF-E')).lastMessage, last);
});

test('과제방 지정은 종류만 바꾸고, 마지막 메시지 저장은 과제방 지정을 되돌리지 않는다', async () => {
  await save({ id: 'RM-P1', type: 'group', members: ['P1', 'P2', 'P3'] });
  await chatRoomRepo.updateInfo('RM-P1', { type: 'project' });
  await chatRoomRepo.updateLastMessage('RM-P1', { text: '안녕', at: '2026-12-14T10:00:00', senderId: 'P1' });
  const room = await find('RM-P1');
  assert.equal(room.type, 'project');
  assert.deepEqual(room.members, ['P1', 'P2', 'P3']);
  assert.equal(room.lastMessage?.text, '안녕');
  await chatRoomRepo.updateInfo('RM-P1', { type: 'group' });
  assert.equal((await find('RM-P1')).type, 'group');
  await assert.rejects(chatRoomRepo.updateInfo('RM-DIR-R1-R2', { type: 'project' }));
});

test('방 사진은 사진 칸만 바꾸고, 이름 바꾸기가 사진을 지우지 않는다. 1:1 방에는 넣지 않는다', async () => {
  await save({ id: 'RM-PH1', type: 'group', members: ['P1', 'P2'], createdBy: 'P1' });
  await chatRoomRepo.updateInfo('RM-PH1', { photoUrl: 'https://files/room-photos/RM-PH1/1.jpg' });
  await chatRoomRepo.updateInfo('RM-PH1', { name: '  새 이름 ' });
  const room = await find('RM-PH1');
  assert.equal(room.photoUrl, 'https://files/room-photos/RM-PH1/1.jpg');
  assert.equal(room.name, '새 이름');
  // 사진을 넣기 전에 읽어 둔 옛 방으로 전체 저장해도 사진이 지워지지 않는다
  const stale = { ...room, photoUrl: '' };
  await chatRoomRepo.save(stale);
  assert.equal((await find('RM-PH1')).photoUrl, 'https://files/room-photos/RM-PH1/1.jpg');
  await chatRoomRepo.updateInfo('RM-PH1', { photoUrl: '' });
  assert.equal((await find('RM-PH1')).photoUrl, '');
  await save({ id: 'RM-DIR-P1-P2', type: 'direct', members: ['P1', 'P2'] });
  await assert.rejects(chatRoomRepo.updateInfo('RM-DIR-P1-P2', { photoUrl: 'x' }));
  await save({ id: 'RM-SELF-P1', type: 'self', members: ['P1'] });
  await assert.rejects(chatRoomRepo.updateInfo('RM-SELF-P1', { photoUrl: 'x' }));
});

test('방 정보는 이름·종류·사진을 한 번에 저장하고, 빈 이름은 막는다. 부서방 종류는 못 바꾼다', async () => {
  await save({ id: 'RM-INFO1', type: 'group', members: ['I1', 'I2', 'I3'], createdBy: 'I1' });
  await chatRoomRepo.updateInfo('RM-INFO1', { name: '해찬_정부일반', type: 'project', photoUrl: 'https://files/chat/RM-INFO1/p.jpg' });
  const room = await find('RM-INFO1');
  assert.equal(room.name, '해찬_정부일반');
  assert.equal(room.type, 'project');
  assert.equal(room.photoUrl, 'https://files/chat/RM-INFO1/p.jpg');
  assert.deepEqual(room.members, ['I1', 'I2', 'I3']);
  await assert.rejects(chatRoomRepo.updateInfo('RM-INFO1', { name: '   ' }));
  assert.equal((await find('RM-INFO1')).name, '해찬_정부일반');
  await save({ id: 'RM-INFO-D', type: 'dept', members: ['I1'] });
  await assert.rejects(chatRoomRepo.updateInfo('RM-INFO-D', { type: 'project' }));
  await chatRoomRepo.updateInfo('RM-INFO-D', { photoUrl: 'https://files/chat/RM-INFO-D/p.jpg' });
  assert.equal((await find('RM-INFO-D')).photoUrl, 'https://files/chat/RM-INFO-D/p.jpg');
});

test('과제방 PL — 참여자 중에서만 지정하고, 다른 저장이 지우지 않으며, 일반 대화방이 되면 함께 지운다', async () => {
  await save({ id: 'RM-PL1', type: 'project', members: ['L1', 'L2', 'L3'], createdBy: 'L1' });
  await chatRoomRepo.updateInfo('RM-PL1', { plId: 'L2' });
  assert.equal((await find('RM-PL1')).plId, 'L2');
  await chatRoomRepo.updateInfo('RM-PL1', { name: '해찬_K방산' });
  await chatRoomRepo.updateLastMessage('RM-PL1', { text: '안녕', at: '2026-12-17T10:00:00', senderId: 'L1' });
  assert.equal((await find('RM-PL1')).plId, 'L2', '이름·마지막 메시지 저장이 PL 을 지우지 않는다');
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL1', { plId: 'NOT-MEMBER' }));
  await chatRoomRepo.updateInfo('RM-PL1', { plId: '' });
  assert.equal((await find('RM-PL1')).plId, '');
  await chatRoomRepo.updateInfo('RM-PL1', { plId: 'L3' });
  await chatRoomRepo.updateInfo('RM-PL1', { type: 'group' });
  assert.equal((await find('RM-PL1')).plId, '', '일반 대화방이 되면 PL 도 지운다');
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL1', { plId: 'L2' }), '일반 대화방에는 지정하지 않는다');
  await chatRoomRepo.updateInfo('RM-PL1', { type: 'project', plId: 'L2' });
  const room = await find('RM-PL1');
  assert.equal(room.type, 'project');
  assert.equal(room.plId, 'L2', '과제방으로 바꾸며 함께 지정');
});

test('방 전체 저장(참여자 추가)은 옛 방 값으로 PL 을 덮지 않는다', async () => {
  await save({ id: 'RM-PL2', type: 'project', members: ['M1', 'M2', 'M3'], createdBy: 'M1' });
  await chatRoomRepo.updateInfo('RM-PL2', { plId: 'M2' });
  await chatRoomRepo.addMembers('RM-PL2', ['M4']);
  const room = await find('RM-PL2');
  assert.deepEqual(room.members, ['M1', 'M2', 'M3', 'M4']);
  assert.equal(room.plId, 'M2');
});

test('초대하면 새로 들어온 사람만 초대 시각이 적히고, 다시 초대하면 새 시각으로 바뀐다', async () => {
  await save({ id: 'RM-JOIN', type: 'group', members: ['M1', 'M2'], createdBy: 'M1' });
  await chatRoomRepo.addMembers('RM-JOIN', ['M2', 'M3']);
  const first = await find('RM-JOIN');
  assert.deepEqual(Object.keys(first.joinedAt), ['M3']);
  assert.match(first.joinedAt.M3, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);
  await chatRoomRepo.leave('RM-JOIN', 'M3');
  await chatRoomRepo.addMembers('RM-JOIN', ['M4']);
  assert.deepEqual(Object.keys((await find('RM-JOIN')).joinedAt), ['M4']); // 나간 사람 기록은 치운다
});

test('개발PL·사업 연도 — 참여자 중에서만, 다른 저장이 지우지 않으며, 일반 대화방이 되면 함께 지운다', async () => {
  await save({ id: 'RM-PL3', type: 'project', members: ['N1', 'N2', 'N3'], createdBy: 'N1' });
  await chatRoomRepo.updateInfo('RM-PL3', { plId: 'N1', devPls: { add: ['N1', 'N2', 'N3'], remove: [] }, bizYear: '2027' });
  await chatRoomRepo.addMembers('RM-PL3', ['N4']);
  let room = await find('RM-PL3');
  assert.deepEqual([room.plId, room.devPlIds, room.bizYear], ['N1', ['N2', 'N3'], '2027']);
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL3', { devPls: { add: ['NOT-MEMBER'], remove: [] } }));
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL3', { bizYear: '27' }));
  await chatRoomRepo.leave('RM-PL3', 'N3');
  await chatRoomRepo.updateInfo('RM-PL3', { devPls: { add: ['N4'], remove: ['N2'] } }); // 바뀐 사람만 — 방을 나간 N3 은 그대로
  assert.deepEqual((await find('RM-PL3')).devPlIds, ['N3', 'N4']);
  await chatRoomRepo.updateInfo('RM-PL3', { type: 'group' });
  room = await find('RM-PL3');
  assert.deepEqual([room.plId, room.devPlIds, room.bizYear], ['', [], '']);
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL3', { bizYear: '2027' }));
});

test('PL — 총괄PL·개발PL 과 겹치지 않게 저장하고, 다른 저장이 지우지 않으며, 일반 대화방이 되면 지운다', async () => {
  await save({ id: 'RM-PL4', type: 'project', members: ['Q1', 'Q2', 'Q3'], createdBy: 'Q1' });
  await chatRoomRepo.updateInfo('RM-PL4', { plId: 'Q1', midPls: { add: ['Q1', 'Q2'], remove: [] }, devPls: { add: ['Q2', 'Q3'], remove: [] } });
  await chatRoomRepo.addMembers('RM-PL4', ['Q4']);
  let room = await find('RM-PL4');
  assert.deepEqual([room.plId, room.midPlIds, room.devPlIds], ['Q1', ['Q2'], ['Q3']]);
  await chatRoomRepo.updateInfo('RM-PL4', { midPls: { add: [], remove: ['Q2'] }, devPls: { add: ['Q2'], remove: [] } });
  room = await find('RM-PL4');
  assert.deepEqual([room.midPlIds, room.devPlIds], [[], ['Q3', 'Q2']]);
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL4', { midPls: { add: ['NOT-MEMBER'], remove: [] } }));
  await chatRoomRepo.updateInfo('RM-PL4', { midPls: { add: ['Q4'], remove: [] } });
  await chatRoomRepo.updateInfo('RM-PL4', { type: 'group' });
  assert.deepEqual((await find('RM-PL4')).midPlIds, []);
});

test('내보내기 — 방장·PL·관리자만, 다른 참여자는 저장 단계에서도 거부된다', async () => {
  await save({ id: 'RM-KICK', type: 'project', members: ['M1', 'M2', 'M3', 'M4', 'M5'], createdBy: 'M1' });
  await chatRoomRepo.updateInfo('RM-KICK', { plId: 'M2' });
  await assert.rejects(chatRoomRepo.kick('RM-KICK', { id: 'M3', isAdmin: false }, 'M4'), /방장·PL·관리자만/);
  await chatRoomRepo.kick('RM-KICK', { id: 'M1', isAdmin: false }, 'M4');
  await chatRoomRepo.kick('RM-KICK', { id: 'M2', isAdmin: false }, 'M5');
  assert.deepEqual((await find('RM-KICK')).members, ['M1', 'M2', 'M3']);
});
