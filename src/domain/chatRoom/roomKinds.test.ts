import test from 'node:test';
import assert from 'node:assert/strict';
import { canKickMembers, describeRoomInfoChange, describeRoomPlChange, matchesRoomFilter, projectAvatar, roomAvatar, roomInfoAccess, roomInfoChangeOf, roomPlId, roomPlRoles, unreadByFilter } from './roomKinds';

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

const all = { name: true, kind: true, photo: true, pl: true };
const none = { name: false, kind: false, photo: false, pl: false };

test('방 정보 — 단체방·과제방은 방장·관리자가 다, 부서방은 사진만 관리자, 1:1·나와의 채팅·공지방은 없음', () => {
  assert.deepEqual(roomInfoAccess({ type: 'group', createdBy: 'A' }, 'A', false), all);
  assert.deepEqual(roomInfoAccess({ type: 'project', createdBy: 'A' }, 'B', false), none);
  assert.deepEqual(roomInfoAccess({ type: 'project', createdBy: 'A' }, 'B', true), all);
  assert.deepEqual(roomInfoAccess({ type: 'group', createdBy: '' }, '', false), none, '만든 사람이 비어 있으면 관리자만');
  assert.deepEqual(roomInfoAccess({ type: 'dept', createdBy: 'A' }, 'A', false), none);
  assert.deepEqual(roomInfoAccess({ type: 'dept', createdBy: '' }, 'B', true), { name: false, kind: false, photo: true, pl: false });
  for (const type of ['direct', 'self', 'notice'] as const) assert.deepEqual(roomInfoAccess({ type, createdBy: 'A' }, 'A', true), none);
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
  const deptAdmin = { name: false, kind: false, photo: true, pl: false };
  assert.deepEqual(roomInfoChangeOf(dept, deptAdmin, { name: '다른 이름', kind: 'project', photo: 'set' }), { photo: 'set' });
});

test('과제방 PL — 과제방이고 아직 방에 있는 사람일 때만 PL 로 보인다', () => {
  assert.equal(roomPlId({ type: 'project', members: ['A', 'B'], plId: 'B' }), 'B');
  assert.equal(roomPlId({ type: 'project', members: ['A'], plId: 'B' }), '', '방을 나간 사람');
  assert.equal(roomPlId({ type: 'group', members: ['A', 'B'], plId: 'B' }), '', '일반 대화방');
  assert.equal(roomPlId({ type: 'project', members: ['A', 'B'], plId: '' }), '');
});

test('방 정보 창 — PL 은 과제방에서만, 바뀌었을 때만 저장하고 일반 대화방이 되면 지운다', () => {
  const room = { type: 'project' as const, name: '해찬_정부일반', photoUrl: '', plId: '' };
  const v = { name: '해찬_정부일반', kind: 'project' as const, photo: 'keep' as const };
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, plId: 'B' }), { pl: 'B' });
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, plId: '' }), {}, '그대로');
  assert.deepEqual(roomInfoChangeOf(room, all, v), {}, 'PL 칸이 없는 창은 건드리지 않음');
  assert.deepEqual(roomInfoChangeOf({ ...room, plId: 'B' }, all, { ...v, plId: '' }), { pl: '' }, '해제');
  assert.deepEqual(roomInfoChangeOf({ ...room, plId: 'B' }, all, { ...v, kind: 'group', plId: 'B' }), { kind: 'group', pl: '' }, '일반 대화방이 되면 PL 도 지움');
  assert.deepEqual(roomInfoChangeOf({ ...room, type: 'group' as const }, all, { ...v, plId: 'B' }), { kind: 'project', pl: 'B' }, '과제방으로 바꾸며 함께 지정');
  assert.deepEqual(roomInfoChangeOf(room, { ...all, pl: false }, { ...v, plId: 'B' }), {}, '권한이 없으면 뺀다');
});

test('PL 안내 — 지정·해제만 알리고, 일반 대화방으로 바꾸며 지워진 것은 알리지 않는다', () => {
  const nameOf = (id: string) => ({ B: '김철수', C: '이영희' })[id] ?? '';
  assert.deepEqual(describeRoomPlChange('홍길동', {}, nameOf), []);
  assert.deepEqual(describeRoomPlChange('홍길동', { pl: 'B' }, nameOf), ['홍길동님이 김철수님을 총괄PL로 지정했습니다']);
  assert.deepEqual(describeRoomPlChange('홍길동', { pl: '', devPls: { add: ['B', 'C'], remove: [] } }, nameOf), [
    '홍길동님이 총괄PL 지정을 해제했습니다',
    '홍길동님이 김철수님, 이영희님을 개발PL로 지정했습니다',
  ]);
  assert.deepEqual(describeRoomPlChange('홍길동', { kind: 'group', pl: '', devPls: { add: [], remove: ['B'] } }, nameOf), []);
  assert.deepEqual(describeRoomPlChange('홍길동', { devPls: { add: [], remove: ['C'] } }, nameOf), ['홍길동님이 이영희님의 개발PL 지정을 해제했습니다']);
  assert.deepEqual(describeRoomPlChange('홍길동', { pl: 'B', devPls: { add: [], remove: ['B'] } }, nameOf), ['홍길동님이 김철수님을 총괄PL로 지정했습니다']);
});

test('개발PL·사업 연도 — 바뀐 것만 저장하고, 총괄PL 은 개발PL 에서 빠지며, 일반 대화방이 되면 지운다', () => {
  const room = { type: 'project' as const, name: '해찬_정부일반', photoUrl: '', plId: 'A', devPlIds: ['B', 'C'], bizYear: '2027' };
  const v = { name: room.name, kind: 'project' as const, photo: 'keep' as const, plId: 'A' };
  assert.deepEqual(roomInfoChangeOf(room, all, v), {}, '안 준 칸은 그대로');
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, devPlIds: ['C', 'B'], bizYear: '2027' }), {}, '순서만 다르면 그대로');
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, devPlIds: ['B'], bizYear: '2026' }), { devPls: { add: [], remove: ['C'] }, year: '2026' });
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, plId: 'B' }), { pl: 'B', devPls: { add: [], remove: ['B'] } });
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, kind: 'group' }), { kind: 'group', pl: '', devPls: { add: [], remove: ['B', 'C'] }, year: '' });
  assert.deepEqual(roomInfoChangeOf(room, { ...all, pl: false }, { ...v, devPlIds: [], bizYear: '' }), {}, '권한이 없으면 뺀다');
});

test('PL — 한 사람은 한 역할만, 역할을 옮기면 지정 한 줄만 알린다', () => {
  const nameOf = (id: string) => ({ B: '김철수', C: '이영희' })[id] ?? '';
  const room = { type: 'project' as const, name: '해찬_정부일반', photoUrl: '', plId: 'A', midPlIds: ['B'], devPlIds: ['C'] };
  const v = { name: room.name, kind: 'project' as const, photo: 'keep' as const, plId: 'A' };
  assert.deepEqual(roomInfoChangeOf(room, all, { ...v, midPlIds: ['B', 'C'], devPlIds: ['C'] }), { midPls: { add: ['C'], remove: [] }, devPls: { add: [], remove: ['C'] } });
  const moved = roomInfoChangeOf(room, all, { ...v, midPlIds: [], devPlIds: ['C', 'B'] });
  assert.deepEqual(describeRoomPlChange('홍길동', moved, nameOf), ['홍길동님이 김철수님을 개발PL로 지정했습니다']);
  assert.deepEqual(describeRoomPlChange('홍길동', { midPls: { add: ['C'], remove: ['B'] } }, nameOf), [
    '홍길동님이 이영희님을 PL로 지정했습니다',
    '홍길동님이 김철수님의 PL 지정을 해제했습니다',
  ]);
});

test('과제방 PL 역할 — 방에 있는 사람만, 총괄PL 이 먼저', () => {
  const room = { type: 'project' as const, members: ['A', 'B', 'C'], plId: 'A', midPlIds: ['C', 'GONE'], devPlIds: ['A', 'B', 'GONE'] };
  assert.deepEqual(roomPlRoles(room), { A: 'lead', B: 'dev', C: 'mid' });
  assert.deepEqual(roomPlRoles({ ...room, type: 'group' }), {});
});

test('방 정보 창 — PL 이 방을 나간 뒤 이름만 고쳐도 저장된 PL 을 지우지 않는다', () => {
  const room = { type: 'project' as const, name: '해찬_정부일반', photoUrl: '', plId: 'GONE' };
  assert.deepEqual(roomInfoChangeOf(room, all, { name: '해찬_K방산', kind: 'project', photo: 'keep', plId: 'GONE' }), { name: '해찬_K방산' });
});

test('내보내기 권한 — 방장·과제방 PL·관리자만', () => {
  const room = { type: 'project' as const, members: ['A', 'B', 'C', 'D', 'E'], plId: 'B', midPlIds: ['E'], devPlIds: ['D'], createdBy: 'A' };
  assert.deepEqual(['A', 'B', 'C', 'D', 'E'].map((id) => canKickMembers(room, id, false)), [true, true, false, true, true]);
  assert.equal(canKickMembers({ ...room, type: 'group' }, 'B', false), false); // 일반 대화방에는 PL 이 없다
  assert.equal(canKickMembers({ ...room, members: ['A', 'C'] }, 'B', false), false); // 방을 나간 PL
  assert.equal(canKickMembers({ ...room, plId: '', createdBy: '' }, '', false), false);
  assert.equal(canKickMembers({ ...room, type: 'direct' }, 'A', false), false);
  assert.equal(canKickMembers({ ...room, type: 'dept', createdBy: '' }, 'C', true), true); // 만든 사람이 없는 방은 관리자가
  assert.equal(canKickMembers({ ...room, type: 'direct' }, 'C', true), false);
});
