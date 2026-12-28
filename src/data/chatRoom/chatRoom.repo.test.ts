import assert from 'node:assert/strict';
import test from 'node:test';
import { chatRoomSchema } from '@/domain/chatRoom/schema';
import { chatRoomRepo } from './chatRoom.repo';
import { chatRoomLogRepo } from './chatRoomLog.repo';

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
  assert.deepEqual(await plsIn(), ['L1', 'L2', 'L2', '2027'], '한 사람이 여러 역할을 맡을 수 있다');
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
  // 기업명 — 앞뒤 빈칸을 빼고 저장, 방 전체 저장으로는 지워지지 않고, 너무 길면 거절
  await chatRoomRepo.updateInfo('RM-NO1', { companyName: ' 다우텔레콤 ' });
  assert.equal((await find('RM-NO1')).companyName, '다우텔레콤');
  await chatRoomRepo.save({ ...(await find('RM-NO1')), companyName: '' });
  assert.equal((await find('RM-NO1')).companyName, '다우텔레콤');
  await assert.rejects(chatRoomRepo.updateInfo('RM-NO1', { companyName: 'x'.repeat(65) }));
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

test('내보내기 — 단체방·과제방은 참여자 누구나, 부서방은 관리자. 방에 없는 사람은 저장 단계에서도 거부된다', async () => {
  await save({ id: 'RM-KICK', type: 'project', members: ['M1', 'M2', 'M3', 'M4'], createdBy: 'M1' });
  await chatRoomRepo.updateInfo('RM-KICK', { pls: { lead: 'M2' } });
  await chatRoomRepo.kick('RM-KICK', { id: 'M3', isAdmin: false }, 'M2');
  await assert.rejects(chatRoomRepo.kick('RM-KICK', { id: 'MX', isAdmin: false }, 'M4'), /내보낼 수 없습니다/, '방에 없는 사람');
  await assert.rejects(chatRoomRepo.kick('RM-KICK', { id: 'M3', isAdmin: false }, 'M2'), /내보낼 수 없습니다/, '이미 나간 사람');
  await chatRoomRepo.kick('RM-KICK', { id: 'MA', isAdmin: true }, 'M1');
  assert.deepEqual((await find('RM-KICK')).members, ['M3', 'M4']);
  await save({ id: 'RM-KICKD', type: 'dept', members: ['D1', 'D2'], createdBy: '' });
  await assert.rejects(chatRoomRepo.kick('RM-KICKD', { id: 'D1', isAdmin: false }, 'D2'), /내보낼 수 없습니다/, '부서방은 관리자만');
});

test('방 정보 저장 — 저장하는 사람을 주면 최신 방으로 권한을 다시 본다', async () => {
  await save({ id: 'RM-ACC', type: 'project', members: ['A1', 'A2', 'A3'], createdBy: 'A1' });
  const by = (id: string, isAdmin = false) => ({ id, isAdmin });
  await chatRoomRepo.updateInfo('RM-ACC', { name: '참여자가 바꾼 이름', bizPart: 'BCT-GOV', bizYear: '2027', pls: { mid: 'A3' } }, by('A2'));
  await assert.rejects(chatRoomRepo.updateInfo('RM-ACC', { name: '나간 사람' }, by('AX')), /권한이 없습니다/, '방에 없는 사람');
  await chatRoomRepo.leave('RM-ACC', 'A1');
  await assert.rejects(chatRoomRepo.updateInfo('RM-ACC', { type: 'group' }, by('A1')), /권한이 없습니다/, '나간 사람(만든 사람이라도)');
  await chatRoomRepo.updateInfo('RM-ACC', { photoUrl: '' }, by('AX', true));
  const r = await find('RM-ACC');
  assert.deepEqual([r.name, r.bizPart, r.bizYear, r.midPlId, r.type], ['참여자가 바꾼 이름', 'BCT-GOV', '2027', 'A3', 'project']);
  await chatRoomRepo.updateInfo('RM-ACC', { type: 'group' }, by('A3'));
  assert.equal((await find('RM-ACC')).type, 'group', '참여자도 종류를 바꾼다');
});

test('방 정보 저장 — pick 을 주면 새로 정한 본부장(과 대표이사·위원회 사람)을 거절, 총괄PL 은 누구나, 있던 담당은 그대로 둔다', async () => {
  await save({ id: 'RM-PICK', type: 'project', members: ['P1', 'P2', 'P3', 'PH'], createdBy: 'P1' });
  await chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'P3' } });
  const by = { id: 'P2', isAdmin: false };
  const pick = { blockedIds: new Set(['PH']) };
  await assert.rejects(chatRoomRepo.updateInfo('RM-PICK', { pls: { mid: 'P2' } }, by, { blockedIds: null }), /조직도를 아직/, '조직도를 못 읽었으면 새 PL 은 거절');
  await assert.rejects(chatRoomRepo.updateInfo('RM-PICK', { pls: { mid: 'PH' } }, by, pick), /본부보다 위 조직/);
  await assert.rejects(chatRoomRepo.updateInfo('RM-PICK', { pls: { dev: 'PH' } }, undefined, pick), /본부보다 위 조직/, '방을 만들 때(by 없음)도 본다');
  await assert.rejects(chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'PX' } }, by, pick), /참여자 중에서/, '방에 없는 사람은 먼저 초대해야 한다');
  await chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'P3', mid: 'P2' } }, by, pick);
  // 함께 초대 — 검사를 통과해야 참여자로 넣는다. 방에서 나간 사람이 저장하면 초대도 되지 않는다
  await assert.rejects(chatRoomRepo.updateInfo('RM-PICK', { pls: { dev: 'PX' } }, { id: 'GONE', isAdmin: false }, pick, ['PX']), /권한이 없습니다/);
  assert.ok(!(await find('RM-PICK')).members.includes('PX'), '거절되면 초대도 없다');
  assert.deepEqual(await chatRoomRepo.updateInfo('RM-PICK', { pls: { dev: 'PX' } }, by, pick, ['PX', 'PY', 'P1']), ['PX'], 'PL 로 정한, 방에 없는 사람만 초대한다');
  const joined = await find('RM-PICK');
  assert.deepEqual([joined.devPlId, joined.members.includes('PX'), joined.members.includes('PY'), !!joined.joinedAt.PX], ['PX', true, false, true]);
  await chatRoomRepo.updateInfo('RM-PICK', { pls: { lead: 'P1' } }, by, pick);
  const r = await find('RM-PICK');
  assert.deepEqual([r.plId, r.midPlId], ['P1', 'P2']);
});

test('방 정보 저장 — 사람이 바꾸면 변경 기록이 남고(옛 것부터), 방을 만들 때·일괄 작업(by 없음)은 남지 않는다', async () => {
  await save({ id: 'RM-LOG', type: 'group', members: ['L1', 'L2'], createdBy: 'L1' });
  await chatRoomRepo.updateInfo('RM-LOG', { type: 'project', bizPart: 'BCT-GOV' });
  assert.deepEqual(await chatRoomLogRepo.listByRoom('RM-LOG'), [], 'by 없음');
  await chatRoomRepo.updateInfo('RM-LOG', { name: '가나_정부일반', bizYear: '2027' }, { id: 'L2', isAdmin: false });
  await chatRoomRepo.updateInfo('RM-LOG', { name: '가나_정부일반', pls: { lead: 'L1' } }, { id: 'L1', isAdmin: false });
  await chatRoomRepo.updateInfo('RM-LOG', { name: '가나_정부일반' }, { id: 'L1', isAdmin: false });
  const logs = await chatRoomLogRepo.listByRoom('RM-LOG');
  assert.deepEqual(logs.map((l) => [l.by, l.changes]), [
    ['L2', [{ field: 'name', from: '방', to: '가나_정부일반' }, { field: 'bizYear', from: '', to: '2027' }]],
    ['L1', [{ field: 'lead', from: '', to: 'L1' }]],
  ], '같은 값만 다시 저장하면 남지 않는다');
  assert.deepEqual(await chatRoomLogRepo.listByRoom('RM-OTHER'), [], '다른 방 기록은 섞이지 않는다');
});

test('과제 종료 — 과제방에서 참여자·관리자가, 변경 기록이 남고 같은 상태로는 다시 바꾸지 않는다. 일반 대화방이 되면 풀린다', async () => {
  await save({ id: 'RM-END1', type: 'project', members: ['E1', 'E2'] });
  await save({ id: 'RM-END2', type: 'group', members: ['E1'] });
  const e1 = { id: 'E1', isAdmin: false };
  await assert.rejects(chatRoomRepo.setProjectEnded('RM-END2', true, e1), /과제방만/);
  await assert.rejects(chatRoomRepo.setProjectEnded('RM-END1', true, { id: 'OUT', isAdmin: false }), /권한/);

  assert.equal(await chatRoomRepo.setProjectEnded('RM-END1', true, e1), true);
  assert.ok((await find('RM-END1')).endedAt);
  assert.equal(await chatRoomRepo.setProjectEnded('RM-END1', true, { id: 'E2', isAdmin: false }), false, '이미 종료');
  // 방 전체 저장(이름 바꾸기 등)이 종료를 지우지 않는다
  await chatRoomRepo.save({ ...(await find('RM-END1')), endedAt: '' });
  assert.ok((await find('RM-END1')).endedAt);

  assert.equal(await chatRoomRepo.setProjectEnded('RM-END1', false, { id: 'ADMIN', isAdmin: true }), true);
  assert.equal((await find('RM-END1')).endedAt, '');
  const logs = await chatRoomLogRepo.listByRoom('RM-END1');
  assert.deepEqual(logs.map((l) => [l.by, l.changes[0].field, !!l.changes[0].to]), [['E1', 'ended', true], ['ADMIN', 'ended', false]]);

  await chatRoomRepo.setProjectEnded('RM-END1', true, e1);
  await chatRoomRepo.updateInfo('RM-END1', { type: 'group' });
  assert.equal((await find('RM-END1')).endedAt, '');
});
