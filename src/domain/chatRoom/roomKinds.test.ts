import test from 'node:test';
import assert from 'node:assert/strict';
import { chatRoomSchema } from './schema';
import { PROJECT_COLOR, canKickMember, kindSwitchLabel, isEndedProject, matchesRoomFilter, projectAvatar, roomAvatar, roomAvatarPaint, roomInfoAccess, roomFilterOf, roomInfoChangeOf, splitEndedRooms, unreadByFilter } from './roomKinds';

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

test('과제방 표시 — 기업명 첫 글자, 색은 과제방 모두 하나', () => {
  assert.deepEqual(projectAvatar('다우텔레콤_K방산'), { label: '다', color: PROJECT_COLOR });
  assert.equal(projectAvatar('해찬_정부일반').color, projectAvatar('가나_제조AI').color, '사업구분이 달라도 같은 색');
  assert.equal(projectAvatar('(주)미르특수강_정부일반').label, '미');
  assert.equal(projectAvatar('에너에버 사업계획서').label, '에', "'_'가 없으면 제목 첫 글자");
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
  assert.deepEqual(roomAvatar({ type: 'project', name: '다우텔레콤_K방산', color: '#000' }), { label: '다', color: PROJECT_COLOR });
  assert.deepEqual(roomAvatarPaint({ type: 'project', name: '다우텔레콤_K방산', color: '#000' }), { bg: '#e9eef5', text: PROJECT_COLOR, ring: PROJECT_COLOR + '99' }, '과제방은 옅은 바탕에 테두리');
  assert.deepEqual(roomAvatarPaint({ type: 'group', name: '모임', color: '#123456' }), { bg: '#12345622', text: '#123456' });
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
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, pls: { lead: 'A', mid: '', dev: 'B' } }), { pls: { mid: '', dev: 'B' } }, '비운 역할과 새로 지정한 역할을 그대로 보낸다');
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, pls: { lead: 'A', mid: 'A', dev: '' } }), { pls: { mid: 'A' } }, '한 사람을 두 역할에 — 앞 역할은 건드리지 않는다');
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

test('메뉴의 종류 전환 — 단체방·과제방 참여자와 관리자만, 종료된 과제방·부서방·1:1은 없음', () => {
  const room = (type: string, endedAt = '') => ({ type, members: ['A', 'B'], endedAt }) as Parameters<typeof kindSwitchLabel>[0];
  assert.equal(kindSwitchLabel(room('group'), 'A', false), '과제방으로 전환');
  assert.equal(kindSwitchLabel(room('project'), 'A', false), '일반 대화방으로 전환');
  assert.equal(kindSwitchLabel(room('project', '2026-12-01T00:00:00.000Z'), 'A', false), null, '종료된 과제방');
  assert.equal(kindSwitchLabel(room('group'), 'Z', false), null, '방에 없는 사람');
  assert.equal(kindSwitchLabel(room('group'), 'Z', true), '과제방으로 전환', '관리자');
  assert.equal(kindSwitchLabel(room('dept'), 'A', true), null);
  assert.equal(kindSwitchLabel(room('direct'), 'A', true), null);
});

test('메신저를 열면 [대화]부터 — 고른 뒤에는 고른 보기, 과제방이 없으면 [전체]', () => {
  assert.equal(roomFilterOf(null, true), 'talk');
  assert.equal(roomFilterOf('all', true), 'all');
  assert.equal(roomFilterOf('project', true), 'project');
  assert.equal(roomFilterOf(null, false), 'all');
  assert.equal(roomFilterOf('project', false), 'all');
});
