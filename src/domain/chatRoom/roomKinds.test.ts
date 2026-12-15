import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditRoomPhoto, canToggleProjectRoom, matchesRoomFilter, projectAvatar, unreadByFilter } from './roomKinds';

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

test('과제방 지정은 단체방·과제방에서 관리자나 만든 사람만', () => {
  assert.equal(canToggleProjectRoom({ type: 'group', createdBy: 'me' }, 'me', false), true);
  assert.equal(canToggleProjectRoom({ type: 'group', createdBy: 'x' }, 'me', false), false);
  assert.equal(canToggleProjectRoom({ type: 'project', createdBy: 'x' }, 'me', true), true);
  assert.equal(canToggleProjectRoom({ type: 'dept', createdBy: 'me' }, 'me', true), false);
  assert.equal(canToggleProjectRoom({ type: 'direct', createdBy: 'me' }, 'me', true), false);
});

test('과제방 표시 — 기업명 첫 글자, 정해 둔 사업구분은 정한 색, 나머지는 이름으로 늘 같은 자동 색', () => {
  assert.deepEqual(projectAvatar('다우텔레콤_K방산'), { label: '다', color: '#d64545' });
  assert.equal(projectAvatar('해찬_정부일반').color, '#2e9e5b');
  assert.equal(projectAvatar('부흥_조선해양').color, '#2f7fd1');
  assert.equal(projectAvatar('(주)미르특수강_정부일반').label, '미');
  const a = projectAvatar('가나_제조AI');
  assert.equal(a.color, projectAvatar('다라_제조AI').color, '같은 사업구분은 같은 색');
  assert.ok(!['#2e9e5b', '#d64545', '#2f7fd1'].includes(a.color), '자동 색은 정해 둔 색과 겹치지 않음');
  assert.equal(projectAvatar('에너에버 사업계획서').label, '에');
  assert.equal(projectAvatar('_K방산').label, 'K', '기업명이 비면 _ 뒤 글자');
  assert.equal(projectAvatar('').label, '#');
});

test('방 사진 — 단체방·과제방은 방장·관리자, 부서방은 관리자만, 1:1·나와의 채팅은 없음', () => {
  assert.equal(canEditRoomPhoto({ type: 'group', createdBy: 'A' }, 'A', false), true);
  assert.equal(canEditRoomPhoto({ type: 'project', createdBy: 'A' }, 'B', false), false);
  assert.equal(canEditRoomPhoto({ type: 'project', createdBy: 'A' }, 'B', true), true);
  assert.equal(canEditRoomPhoto({ type: 'dept', createdBy: 'A' }, 'A', false), false);
  assert.equal(canEditRoomPhoto({ type: 'dept', createdBy: '' }, 'B', true), true);
  assert.equal(canEditRoomPhoto({ type: 'direct', createdBy: 'A' }, 'A', true), false);
  assert.equal(canEditRoomPhoto({ type: 'self', createdBy: 'A' }, 'A', true), false);
});
