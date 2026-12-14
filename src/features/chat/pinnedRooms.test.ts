import test from 'node:test';
import assert from 'node:assert/strict';
import { sortPinnedFirst } from './pinnedRooms';

const rooms = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

test('고정한 방은 고정한 순서대로 맨 위, 나머지는 원래 순서', () => {
  assert.deepEqual(sortPinnedFirst(rooms, ['c', 'a']).map((r) => r.id), ['c', 'a', 'b', 'd']);
});

test('고정이 없거나 목록에 없는 방을 고정해 두었어도 원래 순서', () => {
  assert.deepEqual(sortPinnedFirst(rooms, []).map((r) => r.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(sortPinnedFirst(rooms, ['zz']).map((r) => r.id), ['a', 'b', 'c', 'd']);
});

test('나와의 채팅은 처음 한 번만 맨 위에 고정하고, 풀면 다시 고정하지 않는다', async () => {
  const store = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  g.window = { dispatchEvent: () => true };
  const { pinRoomOnce, readPinnedRooms, togglePinnedRoom } = await import('./pinnedRooms');
  try {
    togglePinnedRoom('me', 'other');
    assert.equal(pinRoomOnce('me', 'self'), true);
    assert.deepEqual(readPinnedRooms('me'), ['self', 'other']);
    togglePinnedRoom('me', 'self'); // 사용자가 풂
    assert.equal(pinRoomOnce('me', 'self'), false);
    assert.deepEqual(readPinnedRooms('me'), ['other']);
  } finally {
    delete g.localStorage;
    delete g.window;
  }
});
