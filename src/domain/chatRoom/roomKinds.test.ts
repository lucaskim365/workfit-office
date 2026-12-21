import test from 'node:test';
import assert from 'node:assert/strict';
import { canKickMembers, describeRoomInfoChange, matchesRoomFilter, projectAvatar, roomAvatar, roomInfoAccess, roomInfoChangeOf, unreadByFilter } from './roomKinds';

const rooms = [
  { id: 'a', type: 'group' as const },
  { id: 'b', type: 'project' as const },
  { id: 'c', type: 'direct' as const },
  { id: 'd', type: 'project' as const },
];

test('칩: 전체는 다, 대화는 과제방 빼고, 과제는 과제방만', () => {
  assert.deepEqual(rooms.filter((r) => matchesRoomFilter(r, 'all')).map((r) => r.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(rooms.filter((r) => matchesRoomFilter(r, 'talk')).map((r) => r.id), ['a', 'c']);
  assert.deepEqual(rooms.filter((r) => matchesRoomFilter(r, 'project')).map((r) => r.id), ['b', 'd']);
});

test('칩마다 안 읽은 수를 나눠 센다', () => {
  assert.deepEqual(unreadByFilter(rooms, { a: 2, b: 1, d: 3 }), { all: 6, talk: 2, project: 4 });
});

test('과제방 표시 — 기업명 첫 글자, 정해 둔 사업구분은 정한 색, 나머지는 이름으로 늘 같은 자동 색', () => {
  assert.deepEqual(projectAvatar('다우텔레콤_K방산'), { label: '다', color: '#d64545' });
  assert.equal(projectAvatar('해찬_정부일반').color, '#2e9e5b');
  assert.equal(projectAvatar('부흥_조선해양').color, '#2f7fd1');
  assert.equal(projectAvatar('(주)미르특수강_정부일반').label, '미');
  const a = projectAvatar('가나_제조AI');
  assert.equal(a.color, projectAvatar('다라_제조AI').color, '같은 사업구분은 같은 색');
  assert.ok(!['#2e9e5b', '#d64545', '#2f7fd1'].includes(a.color), '자동 색은 정해 둔 색과 겹치지 않음');
  assert.deepEqual(projectAvatar('에너에버 사업계획서'), { label: '에', color: '#8a94a6' }, '사업구분이 없으면 회색');
  assert.equal(projectAvatar('다우텔레콤_').color, '#8a94a6', '_ 뒤가 비어도 회색');
  assert.equal(projectAvatar('_K방산').label, 'K', '기업명이 비면 _ 뒤 글자');
  assert.equal(projectAvatar('').label, '#');
});

const all = { name: true, kind: true, photo: true, pl: true, info: true };
const none = { name: false, kind: false, photo: false, pl: false, info: false };

test('방 정보 — 이름·종류·사진은 방장·관리자, PL·연도는 지정할 수 있는 사람만, 과제번호·사업구분은 둘 다', () => {
  const basic = { ...all, pl: false };
  const group = { type: 'group' as const, createdBy: 'A' };
  const project = { type: 'project' as const, createdBy: 'A' };
  assert.deepEqual(roomInfoAccess(project, 'A', false, false), basic, '방장');
  assert.deepEqual(roomInfoAccess(project, 'B', true, false), basic, '관리자');
  assert.deepEqual(roomInfoAccess(project, 'B', false, true), { ...none, pl: true, info: true }, '본부장·총괄PL 대상자');
  assert.deepEqual(roomInfoAccess(project, 'B', false, false), none);
  assert.deepEqual(roomInfoAccess(group, 'A', false, true), all, '과제방으로 바꾸며 함께 지정');
  assert.deepEqual(roomInfoAccess(group, 'B', false, true), none, '과제방이 아니면 PL 도 없다');
  assert.deepEqual(roomInfoAccess({ type: 'group', createdBy: '' }, '', false, false), none, '만든 사람이 비어 있으면 관리자만');
  assert.deepEqual(roomInfoAccess({ type: 'dept', createdBy: 'A' }, 'A', false, true), none);
  assert.deepEqual(roomInfoAccess({ type: 'dept', createdBy: '' }, 'B', true, true), { ...none, photo: true });
  for (const type of ['direct', 'self', 'notice'] as const) assert.deepEqual(roomInfoAccess({ type, createdBy: 'A' }, 'A', true, true), none);
});

test('기본 표시 — 과제방은 기업명 글자, 다른 단체방은 👥 와 방 색', () => {
  assert.deepEqual(roomAvatar({ type: 'project', name: '다우텔레콤_K방산', color: '#000' }), { label: '다', color: '#d64545' });
  assert.deepEqual(roomAvatar({ type: 'group', name: '다우텔레콤_K방산', color: '#123456' }), { label: '👥', color: '#123456' });
});

test('방 정보 저장 안내 — 이름·종류만 알리고 사진은 남기지 않는다', () => {
  assert.equal(describeRoomInfoChange('홍길동', {}), null);
  assert.equal(describeRoomInfoChange('홍길동', { photo: 'set' }), null);
  assert.equal(describeRoomInfoChange('홍길동', { photo: 'cleared' }), null);
  assert.equal(describeRoomInfoChange('홍길동', { name: '새방' }), "홍길동님이 대화방 이름을 '새방'(으)로 변경했습니다");
  assert.equal(describeRoomInfoChange('홍길동', { name: 'B', photo: 'cleared' }), "홍길동님이 대화방 이름을 'B'(으)로 변경했습니다");
  assert.equal(describeRoomInfoChange('홍길동', { kind: 'project' }), '홍길동님이 이 방을 과제방으로 바꿨습니다');
  assert.equal(describeRoomInfoChange('홍길동', { kind: 'group', photo: 'set' }), '홍길동님이 이 방을 일반 대화방으로 바꿨습니다');
  assert.equal(
    describeRoomInfoChange('홍길동', { name: 'A_K방산', kind: 'project', photo: 'set' }),
    "홍길동님이 방 정보를 바꿨습니다 (이름 'A_K방산' · 과제방으로)",
  );
});

test('방 정보 창 — 바뀐 칸만, 권한 없는 칸은 빼고 저장한다', () => {
  const room = { type: 'group' as const, name: '기획', photoUrl: '' };
  assert.deepEqual(roomInfoChangeOf(room, all, { name: ' 기획 ', kind: 'group', photo: 'keep' }), {}, '그대로면 빈 값');
  assert.deepEqual(roomInfoChangeOf(room, all, { name: '해찬_정부일반', kind: 'project', photo: 'set' }), { name: '해찬_정부일반', kind: 'project', photo: 'set' });
  assert.deepEqual(roomInfoChangeOf(room, all, { name: '기획', kind: 'group', photo: 'clear' }), {}, '사진이 없으면 지울 것도 없음');
  assert.deepEqual(roomInfoChangeOf({ ...room, photoUrl: 'u' }, all, { name: '기획', kind: 'group', photo: 'clear' }), { photo: 'cleared' });
  assert.deepEqual(roomInfoChangeOf(room, all, { name: '   ', kind: 'group', photo: 'keep' }), {}, '빈 이름은 바꾸지 않음');
  const dept = { type: 'dept' as const, name: '경영지원팀', photoUrl: '' };
  const deptAdmin = { ...none, photo: true };
  assert.deepEqual(roomInfoChangeOf(dept, deptAdmin, { name: '다른 이름', kind: 'project', photo: 'set' }), { photo: 'set' });
});

test('방 정보 창 — PL 은 바뀐 역할만 저장하고, 일반 대화방이 되면 PL·연도를 지운다', () => {
  const room = { type: 'project' as const, name: '해찬_정부일반', photoUrl: '', plId: 'A', midPlId: 'B', devPlId: '', bizYear: '2027' };
  const pls = { lead: 'A', mid: 'B', dev: '' };
  const v = { name: room.name, kind: 'project' as const, photo: 'keep' as const, pls, bizYear: '2027' };
  assert.deepEqual(roomInfoChangeOf(room, all, v), {}, '그대로');
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, pls: { lead: '', mid: 'B', dev: 'C' }, bizYear: '2026' }), { pls: { lead: '', dev: 'C' }, year: '2026' });
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, kind: 'group' }), { kind: 'group', pls: { lead: '', mid: '' }, year: '' });
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, pls: { lead: 'A', mid: '', dev: 'B' } }), { pls: { dev: 'B' } }, '옮겨서 빈 역할은 보내지 않는다');
  assert.deepEqual(roomInfoChangeOf({ ...room, type: 'group', plId: '', midPlId: '', bizYear: '' }, all, v), { kind: 'project', pls: { lead: 'A', mid: 'B' }, year: '2027' }, '과제방으로 바꾸며 함께 지정');
  assert.deepEqual(roomInfoChangeOf(room, { ...all, pl: false }, { ...v, pls: { lead: '', mid: '', dev: '' }, bizYear: '' }), {}, '권한이 없으면 뺀다');
  assert.deepEqual(roomInfoChangeOf({ ...room, plId: 'GONE' }, all, { ...v, name: '새 이름', pls: { ...pls, lead: 'GONE' } }), { name: '새 이름' }, '방을 나간 PL 도 그대로 둔다');
});

test('방 정보 창 — 과제번호·사업구분은 바뀐 것만, 일반 대화방이 되면 권한과 상관없이 지운다', () => {
  const room = { type: 'project' as const, name: '해찬_정부일반', photoUrl: '', projectNo: 'RS-1', bizPart: '정부일반' };
  const v = { name: room.name, kind: 'project' as const, photo: 'keep' as const, projectNo: ' RS-1 ', bizPart: '정부일반' };
  assert.deepEqual(roomInfoChangeOf(room, all, v), {}, '앞뒤 빈칸만 다르면 그대로');
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, projectNo: 'RS-2', bizPart: '' }), { projectNo: 'RS-2', bizPart: '' });
  assert.deepEqual(roomInfoChangeOf(room, { ...all, info: false }, { ...v, projectNo: 'RS-2' }), {}, '권한이 없으면 뺀다');
  assert.deepEqual(roomInfoChangeOf(room, { ...none, kind: true }, { ...v, kind: 'group' }), { kind: 'group', projectNo: '', bizPart: '' });
  assert.deepEqual(roomInfoChangeOf({ ...room, projectNo: '', bizPart: '' }, all, { ...v, name: room.name }), { projectNo: 'RS-1', bizPart: '정부일반' }, '처음 적기');
});

test('내보내기 권한 — 방장·과제방 PL·관리자만', () => {
  const room = { type: 'project' as const, members: ['A', 'B', 'C', 'D', 'E'], plId: 'B', midPlId: 'E', devPlId: 'D', createdBy: 'A' };
  assert.deepEqual(['A', 'B', 'C', 'D', 'E'].map((id) => canKickMembers(room, id, false)), [true, true, false, true, true]);
  assert.equal(canKickMembers({ ...room, type: 'group' }, 'B', false), false); // 일반 대화방에는 PL 이 없다
  assert.equal(canKickMembers({ ...room, members: ['A', 'C'] }, 'B', false), false); // 방을 나간 PL
  assert.equal(canKickMembers({ ...room, plId: '', createdBy: '' }, '', false), false);
  assert.equal(canKickMembers({ ...room, type: 'direct' }, 'A', false), false);
  assert.equal(canKickMembers({ ...room, type: 'dept', createdBy: '' }, 'C', true), true); // 만든 사람이 없는 방은 관리자가
  assert.equal(canKickMembers({ ...room, type: 'direct' }, 'C', true), false);
});
