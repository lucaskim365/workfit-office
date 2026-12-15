import test from 'node:test';
import assert from 'node:assert/strict';
import { describeRoomInfoChange, matchesRoomFilter, projectAvatar, roomAvatar, roomInfoAccess, roomInfoChangeOf, unreadByFilter } from './roomKinds';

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

const all = { name: true, kind: true, photo: true };
const none = { name: false, kind: false, photo: false };

test('방 정보 — 단체방·과제방은 방장·관리자가 다, 부서방은 사진만 관리자, 1:1·나와의 채팅·공지방은 없음', () => {
  assert.deepEqual(roomInfoAccess({ type: 'group', createdBy: 'A' }, 'A', false), all);
  assert.deepEqual(roomInfoAccess({ type: 'project', createdBy: 'A' }, 'B', false), none);
  assert.deepEqual(roomInfoAccess({ type: 'project', createdBy: 'A' }, 'B', true), all);
  assert.deepEqual(roomInfoAccess({ type: 'group', createdBy: '' }, '', false), none, '만든 사람이 비어 있으면 관리자만');
  assert.deepEqual(roomInfoAccess({ type: 'dept', createdBy: 'A' }, 'A', false), none);
  assert.deepEqual(roomInfoAccess({ type: 'dept', createdBy: '' }, 'B', true), { name: false, kind: false, photo: true });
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
  const deptAdmin = { name: false, kind: false, photo: true };
  assert.deepEqual(roomInfoChangeOf(dept, deptAdmin, { name: '다른 이름', kind: 'project', photo: 'set' }), { photo: 'set' });
});
