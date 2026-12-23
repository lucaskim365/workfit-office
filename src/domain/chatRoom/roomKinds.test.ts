import test from 'node:test';
import assert from 'node:assert/strict';
import { chatRoomSchema } from './schema';
import { canKickMember, isEndedProject, matchesRoomFilter, projectAvatar, roomAvatar, roomInfoAccess, roomInfoChangeOf, splitEndedRooms, unreadByFilter } from './roomKinds';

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

test('방 정보 — 단체방·과제방은 참여자 누구나와 관리자가 모두, 부서방은 사진만', () => {
  const R = (over: Record<string, unknown>) => chatRoomSchema.parse({ id: 'r', name: '방', members: ['A', 'B', 'C'], createdBy: 'A', ...over });
  for (const type of ['project', 'group'] as const) {
    assert.deepEqual(roomInfoAccess(R({ type }), 'B', false), all, `${type} 참여자`);
    assert.deepEqual(roomInfoAccess(R({ type }), 'Z', true), all, `${type} 방에 없는 관리자`);
    assert.deepEqual(roomInfoAccess(R({ type }), 'Z', false), none, `${type} 방에 없는 사람`);
    assert.deepEqual(roomInfoAccess(R({ type }), '', false), none);
  }
  assert.deepEqual(roomInfoAccess(R({ type: 'dept' }), 'B', false), { ...none, photo: true }, '부서방 참여자는 사진만');
  assert.deepEqual(roomInfoAccess(R({ type: 'dept' }), 'Z', false), none, '부서방에 없는 사람');
  assert.deepEqual(roomInfoAccess(R({ type: 'dept', createdBy: '' }), 'Z', true), { ...none, photo: true });
  for (const type of ['direct', 'self', 'notice'] as const) assert.deepEqual(roomInfoAccess(R({ type }), 'A', true), none);
});

test('내보내기 — 단체방·과제방은 참여자 누구나와 관리자, 부서방은 관리자만', () => {
  const R = (over: Record<string, unknown>) => chatRoomSchema.parse({ id: 'r', name: '방', members: ['A', 'B', 'C'], createdBy: 'A', ...over });
  const project = R({ type: 'project', plId: 'B' });
  assert.equal(canKickMember(project, 'C', false, 'B'), true, '참여자가 PL 도');
  assert.equal(canKickMember(project, 'C', false, 'A'), true, '만든 사람도');
  assert.equal(canKickMember(project, 'Z', true, 'A'), true, '방에 없는 관리자');
  assert.equal(canKickMember(project, 'Z', false, 'A'), false, '방에 없는 사람');
  assert.equal(canKickMember(project, 'A', false, 'A'), false, '나 자신');
  assert.equal(canKickMember(project, 'A', false, 'Z'), false, '방에 없는 사람을');
  assert.equal(canKickMember(R({ type: 'dept' }), 'A', false, 'B'), false, '부서방 참여자');
  assert.equal(canKickMember(R({ type: 'dept' }), 'Z', true, 'B'), true, '부서방 관리자');
  assert.equal(canKickMember(R({ type: 'direct' }), 'Z', true, 'B'), false);
});

test('기본 표시 — 과제방은 기업명 글자, 다른 단체방은 👥 와 방 색', () => {
  assert.deepEqual(roomAvatar({ type: 'project', name: '다우텔레콤_K방산', color: '#000' }), { label: '다', color: '#d64545' });
  assert.deepEqual(roomAvatar({ type: 'group', name: '다우텔레콤_K방산', color: '#123456' }), { label: '👥', color: '#123456' });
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

test('종료된 과제방 — 과제방이면서 종료 시각이 있는 방, 목록에서는 맨 아래로 모은다(순서는 그대로)', () => {
  const rooms = [
    { id: 'a', type: 'project' as const, endedAt: '2026-12-01T09:00:00' },
    { id: 'b', type: 'group' as const, endedAt: '' },
    { id: 'c', type: 'project' as const, endedAt: '' },
    { id: 'd', type: 'project' as const, endedAt: '2026-12-02T09:00:00' },
    { id: 'e', type: 'group' as const, endedAt: '2026-12-02T09:00:00' }, // 일반 대화방에는 종료가 없다
  ];
  assert.deepEqual(rooms.map((r) => isEndedProject(r)), [true, false, false, true, false]);
  const { active, ended } = splitEndedRooms(rooms);
  assert.deepEqual([active.map((r) => r.id), ended.map((r) => r.id)], [['b', 'c', 'e'], ['a', 'd']]);
});

test('기업명 — 바뀐 것만, 권한이 없으면 빼고, 일반 대화방이 되면 지운다', () => {
  const all = { name: true, kind: true, photo: true, pl: true, info: true };
  const room = { type: 'project' as const, name: '해찬_정부일반', photoUrl: '', companyName: '해찬' };
  const v = { name: room.name, kind: 'project' as const, photo: 'keep' as const };
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, companyName: ' 해찬 ' }), {}, '같은 값');
  assert.deepEqual(roomInfoChangeOf(room, all, v), {}, '안 주면 그대로');
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, companyName: '해찬산업' }), { companyName: '해찬산업' });
  assert.deepEqual(roomInfoChangeOf(room, { ...all, info: false }, { ...v, companyName: '해찬산업' }), {});
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, kind: 'group' }), { kind: 'group', companyName: '' });
});
