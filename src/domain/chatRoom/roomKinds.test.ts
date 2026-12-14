import test from 'node:test';
import assert from 'node:assert/strict';
import { canToggleProjectRoom, matchesRoomFilter, unreadByFilter } from './roomKinds';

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
