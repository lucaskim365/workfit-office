import test from 'node:test';
import assert from 'node:assert/strict';
import { movePinned, shiftPinned, sortPinnedFirst, togglePinned } from './pinnedRooms';

const rooms = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

test('고정한 방은 고정한 순서대로 맨 위, 나머지는 원래 순서', () => {
  assert.deepEqual(sortPinnedFirst(rooms, ['c', 'a']).map((r) => r.id), ['c', 'a', 'b', 'd']);
});

test('고정이 없거나 목록에 없는 방을 고정해 두었어도 원래 순서', () => {
  assert.deepEqual(sortPinnedFirst(rooms, []).map((r) => r.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(sortPinnedFirst(rooms, ['zz']).map((r) => r.id), ['a', 'b', 'c', 'd']);
});

test('새로 고정한 방이 맨 위, 다시 누르면 해제', () => {
  assert.deepEqual(togglePinned(['a', 'b'], 'c'), ['c', 'a', 'b']);
  assert.deepEqual(togglePinned(['c', 'a', 'b'], 'a'), ['c', 'b']);
});

test('끌어 놓기 — 놓은 방 자리로 옮기고, 고정이 아닌 방은 그대로', () => {
  assert.deepEqual(movePinned(['a', 'b', 'c', 'd'], 'a', 'c'), ['b', 'c', 'a', 'd'], '아래로');
  assert.deepEqual(movePinned(['a', 'b', 'c', 'd'], 'd', 'b'), ['a', 'd', 'b', 'c'], '위로');
  assert.deepEqual(movePinned(['a', 'b'], 'a', 'zz'), ['a', 'b']);
  assert.deepEqual(movePinned(['a', 'b'], 'zz', 'a'), ['a', 'b']);
});

test('한 칸 위·아래 — 끝에서는 그대로', () => {
  assert.deepEqual(shiftPinned(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(shiftPinned(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  assert.deepEqual(shiftPinned(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
  assert.deepEqual(shiftPinned(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
});
