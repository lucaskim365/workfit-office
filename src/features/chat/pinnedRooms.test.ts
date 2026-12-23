import test from 'node:test';
import assert from 'node:assert/strict';
import { movePinned, pinDragTarget, sortPinnedFirst, togglePinned } from './pinnedRooms';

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

test('손잡이로 끌기 — 이웃 고정방의 가운데를 넘어야 그 자리로, 아니면 그대로', () => {
  const rows = [{ id: 'a', top: 0, height: 60 }, { id: 'b', top: 60, height: 60 }, { id: 'c', top: 120, height: 60 }];
  assert.equal(pinDragTarget(rows, 'b', 90), null, '제자리');
  assert.equal(pinDragTarget(rows, 'b', 35), null, '위 방의 가운데(30)를 아직 안 넘음');
  assert.equal(pinDragTarget(rows, 'b', 29), 'a');
  assert.equal(pinDragTarget(rows, 'b', 151), 'c');
  assert.equal(pinDragTarget(rows, 'a', -50), null, '맨 위에서 더 위로');
  assert.equal(pinDragTarget(rows, 'c', 999), null, '맨 아래에서 더 아래로');
  assert.equal(pinDragTarget(rows, 'x', 10), null, '고정방이 아님');
});
