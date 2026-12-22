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

test('과제방 PL·사업 연도 — 참여자 중에서 한 명씩, 다른 저장이 지우지 않으며, 일반 대화방이 되면 함께 지운다', async () => {
  const plsIn = async () => { const r = await find('RM-PL1'); return [r.plId, r.midPlId, r.devPlId, r.bizYear]; };
  await save({ id: 'RM-PL1', type: 'project', members: ['L1', 'L2', 'L3'], createdBy: 'L1' });
  await chatRoomRepo.updateInfo('RM-PL1', { pls: { lead: 'L1', mid: 'L2', dev: 'L3' }, bizYear: '2027' });
  await chatRoomRepo.updateInfo('RM-PL1', { name: '해찬_K방산' });
  await chatRoomRepo.updateLastMessage('RM-PL1', { text: '안녕', at: '2026-12-17T10:00:00', senderId: 'L1' });
  assert.deepEqual(await plsIn(), ['L1', 'L2', 'L3', '2027'], '이름·마지막 메시지 저장이 PL 을 지우지 않는다');
  await chatRoomRepo.updateInfo('RM-PL1', { pls: { dev: '' } });
  assert.deepEqual(await plsIn(), ['L1', 'L2', '', '2027'], '준 역할만 바꾼다');
  await chatRoomRepo.updateInfo('RM-PL1', { pls: { dev: 'L2' } });
  assert.deepEqual(await plsIn(), ['L1', '', 'L2', '2027'], '한 사람은 한 역할만');
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL1', { pls: { mid: 'NOT-MEMBER' } }));
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL1', { bizYear: '27' }));
  await chatRoomRepo.updateInfo('RM-PL1', { type: 'group' });
  assert.deepEqual(await plsIn(), ['', '', '', '']);
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL1', { pls: { lead: 'L2' } }), '일반 대화방에는 지정하지 않는다');
  await assert.rejects(chatRoomRepo.updateInfo('RM-PL1', { bizYear: '2027' }));
  await chatRoomRepo.updateInfo('RM-PL1', { type: 'project', pls: { lead: 'L2' } });
  assert.deepEqual(await plsIn(), ['L2', '', '', ''], '과제방으로 바꾸며 함께 지정');
});

test('과제방 과제번호·사업구분 — 앞뒤 빈칸을 빼고 저장, 다른 저장이 지우지 않으며, 일반 대화방이 되면 함께 지운다', async () => {
  const infoIn = async () => { const r = await find('RM-NO1'); return [r.projectNo, r.bizPart]; };
  await save({ id: 'RM-NO1', type: 'project', members: ['N1', 'N2', 'N3'], createdBy: 'N1' });
  await chatRoomRepo.updateInfo('RM-NO1', { projectNo: ' RS-2027-00123414 ', bizPart: '정부일반' });
  await chatRoomRepo.updateInfo('RM-NO1', { name: '해찬_정부일반' });
  await chatRoomRepo.addMembers('RM-NO1', ['N4']);
  assert.deepEqual(await infoIn(), ['RS-2027-00123414', '정부일반']);
  await assert.rejects(chatRoomRepo.updateInfo('RM-NO1', { projectNo: 'x'.repeat(65) }));
  await chatRoomRepo.updateInfo('RM-NO1', { type: 'group' });
  assert.deepEqual(await infoIn(), ['', '']);
  await assert.rejects(chatRoomRepo.updateInfo('RM-NO1', { bizPart: 'K방산' }), '일반 대화방에는 적지 않는다');
});

test('방 전체 저장(참여자 추가)은 옛 방 값으로 PL 을 덮지 않는다', async () => {
  await save({ id: 'RM-PL2', type: 'project', members: ['M1', 'M2', 'M3'], createdBy: 'M1' });
  await chatRoomRepo.updateInfo('RM-PL2', { pls: { lead: 'M2' } });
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

test('내보내기 — 방장과 관리자만, 다른 참여자·PL 은 저장 단계에서도 거부된다', async () => {
  await save({ id: 'RM-KICK', type: 'project', members: ['M1', 'M2', 'M3', 'M4', 'M5'], createdBy: 'M1' });
  await chatRoomRepo.updateInfo('RM-KICK', { pls: { lead: 'M2' } });
  await assert.rejects(chatRoomRepo.kick('RM-KICK', { id: 'M3', isAdmin: false }, 'M4'), /방장과 관리자만/);
  await assert.rejects(chatRoomRepo.kick('RM-KICK', { id: 'M2', isAdmin: false }, 'M4'), /방장과 관리자만/, 'PL 은 못 내보낸다');
  assert.deepEqual(await chatRoomRepo.kick('RM-KICK', { id: 'M1', isAdmin: false }, 'M2'), { newOwner: '' }, '방장은 PL 도 내보낸다');
  await chatRoomRepo.kick('RM-KICK', { id: 'MA', isAdmin: true }, 'M5');
  assert.deepEqual((await find('RM-KICK')).members, ['M1', 'M3', 'M4']);
  // 관리자가 방장을 내보내면 방장을 이어받는다(가장 오래 있던 사람)
  assert.deepEqual(await chatRoomRepo.kick('RM-KICK', { id: 'MA', isAdmin: true }, 'M1'), { newOwner: 'M3' });
  assert.equal((await find('RM-KICK')).ownerId, 'M3');
});

test('방장이 나가면 다음 사람이 이어받고, 방장이 아닌 사람이 나가면 그대로', async () => {
  await save({ id: 'RM-OWN', type: 'group', members: ['O1', 'O2', 'O3'], createdBy: 'O1' });
  assert.deepEqual(await chatRoomRepo.leave('RM-OWN', 'O3'), { newOwner: '' });
  assert.equal((await find('RM-OWN')).ownerId, '');
  assert.deepEqual(await chatRoomRepo.leave('RM-OWN', 'O1'), { newOwner: 'O2' });
  assert.equal((await find('RM-OWN')).ownerId, 'O2');
  assert.deepEqual(await chatRoomRepo.leave('RM-OWN', 'O2'), { newOwner: '' }, '남는 사람이 없으면 비워 둔다');
  // 부서방에는 방장이 없다
  await save({ id: 'RM-DEPT-OWN', type: 'dept', members: ['O1', 'O2'] });
  assert.deepEqual(await chatRoomRepo.leave('RM-DEPT-OWN', 'O1'), { newOwner: '' });
});

test('방장 넘기기 — 방장 본인과 관리자만, 방에 있는 사람에게', async () => {
  await save({ id: 'RM-PASS', type: 'project', members: ['P1', 'P2', 'P3'], createdBy: 'P1' });
  await assert.rejects(chatRoomRepo.transferOwner('RM-PASS', { id: 'P2', isAdmin: false }, 'P3'), /방장을 넘길 수 없습니다/);
  await assert.rejects(chatRoomRepo.transferOwner('RM-PASS', { id: 'P1', isAdmin: false }, 'PX'), /방장을 넘길 수 없습니다/);
  await chatRoomRepo.transferOwner('RM-PASS', { id: 'P1', isAdmin: false }, 'P2');
  assert.equal((await find('RM-PASS')).ownerId, 'P2');
  await assert.rejects(chatRoomRepo.transferOwner('RM-PASS', { id: 'P1', isAdmin: false }, 'P3'), /방장을 넘길 수 없습니다/, '넘겨준 사람은 더 못 넘긴다');
  await chatRoomRepo.transferOwner('RM-PASS', { id: 'PA', isAdmin: true }, 'P3');
  assert.equal((await find('RM-PASS')).ownerId, 'P3');
  assert.equal((await find('RM-PASS')).createdBy, 'P1', '만든 사람 기록은 그대로');
});

test('퇴사한 방장의 방은 다음 사람이 이어받는다', async () => {
  await save({ id: 'RM-RET', type: 'group', members: ['X1', 'X2', 'X3'], createdBy: 'X1' });
  await save({ id: 'RM-RET2', type: 'group', members: ['X1', 'X2', 'X3'], createdBy: 'X2' });
  await chatRoomRepo.removeMembersFromSharedRooms(['X1']);
  assert.equal((await find('RM-RET')).ownerId, 'X2');
  assert.equal((await find('RM-RET2')).ownerId, '', '방장이 남아 있으면 그대로');
});

test('방장을 넘긴 뒤 초대·나가기를 해도 방장은 그대로 남는다(방 전체 저장이 덮지 않는다)', async () => {
  await save({ id: 'RM-KEEP', type: 'group', members: ['K1', 'K2', 'K3'], createdBy: 'K1' });
  await chatRoomRepo.transferOwner('RM-KEEP', { id: 'K1', isAdmin: false }, 'K2');
  await chatRoomRepo.addMembers('RM-KEEP', ['K4']);
  assert.deepEqual(await chatRoomRepo.leave('RM-KEEP', 'K3'), { newOwner: '' });
  assert.equal((await find('RM-KEEP')).ownerId, 'K2');
  // 넘겨준 만든 사람이 나가도 방장은 그대로
  assert.deepEqual(await chatRoomRepo.leave('RM-KEEP', 'K1'), { newOwner: '' });
  assert.equal((await find('RM-KEEP')).ownerId, 'K2');
});

test('퇴사 정리 — 방장과 다음 차례가 함께 빠지면 그다음 사람, 과제방은 PL 이 이어받는다', async () => {
  await save({ id: 'RM-RET3', type: 'group', members: ['Y1', 'Y2', 'Y3'], createdBy: 'Y1' });
  await save({ id: 'RM-RET4', type: 'project', members: ['Y1', 'Y2', 'Y3', 'Y4'], createdBy: 'Y1' });
  await chatRoomRepo.updateInfo('RM-RET4', { pls: { dev: 'Y4' } });
  await chatRoomRepo.removeMembersFromSharedRooms(['Y1', 'Y2']);
  assert.equal((await find('RM-RET3')).ownerId, 'Y3');
  assert.equal((await find('RM-RET4')).ownerId, 'Y4');
});

test('방 정보 저장 — 저장하는 사람을 주면 최신 방으로 권한을 다시 본다', async () => {
  await save({ id: 'RM-ACC', type: 'project', members: ['A1', 'A2', 'A3'], createdBy: 'A1' });
  const by = (id: string, isAdmin = false) => ({ id, isAdmin });
  await chatRoomRepo.updateInfo('RM-ACC', { name: '참여자가 바꾼 이름', bizPart: 'BCT-GOV', bizYear: '2027', pls: { mid: 'A3' } }, by('A2'));
  await assert.rejects(chatRoomRepo.updateInfo('RM-ACC', { type: 'group' }, by('A2')), /권한이 없습니다/, '참여자는 종류를 못 바꾼다');
  await assert.rejects(chatRoomRepo.updateInfo('RM-ACC', { name: '나간 사람' }, by('AX')), /권한이 없습니다/, '방에 없는 사람');
  await chatRoomRepo.transferOwner('RM-ACC', { id: 'A1', isAdmin: false }, 'A2');
  await assert.rejects(chatRoomRepo.updateInfo('RM-ACC', { type: 'group' }, by('A1')), /권한이 없습니다/, '방장을 넘겨준 사람');
  await chatRoomRepo.updateInfo('RM-ACC', { photoUrl: '' }, by('AX', true));
  const r = await find('RM-ACC');
  assert.deepEqual([r.name, r.bizPart, r.bizYear, r.midPlId, r.type], ['참여자가 바꾼 이름', 'BCT-GOV', '2027', 'A3', 'project']);
});

test('방 정보 저장 — pick 을 주면 새로 정한 본부장·총괄PL 비대상자를 거절, 있던 담당은 그대로 둔다', async () => {
  await save({ id: 'RM-PICK', type: 'project', members: ['P1', 'P2', 'P3', 'PH'], createdBy: 'P1' });
  await chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'P3' } });
  const by = { id: 'P2', isAdmin: false, pick: { headIds: new Set(['PH']), leadIds: new Set(['P1']) } };
  await assert.rejects(chatRoomRepo.updateInfo('RM-PICK', { pls: { mid: 'PH' } }, by), /본부장은/);
  await assert.rejects(chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'P2' } }, by), /총괄PL 권한/);
  await chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'P3', mid: 'P2' } }, by);
  await chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'P1' } }, by);
  const r = await find('RM-PICK');
  assert.deepEqual([r.plId, r.midPlId], ['P1', 'P2']);
});
