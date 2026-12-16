import assert from 'node:assert/strict';
import test from 'node:test';
import { clampPage, pageCount, pageOfIndex, pageSlice, pageWindow } from './paging';

test('쪽 수 — 비어 있어도 1쪽, 남는 항목은 한 쪽 더', () => {
  assert.equal(pageCount(0, 20), 1);
  assert.equal(pageCount(20, 20), 1);
  assert.equal(pageCount(21, 20), 2);
});

test('쪽 번호 보정 — 지우거나 걸러 목록이 줄면 마지막 쪽으로', () => {
  assert.equal(clampPage(5, 30, 10), 3);
  assert.equal(clampPage(0, 30, 10), 1);
  assert.equal(clampPage(2, 0, 10), 1);
});

test('쪽 항목 — 그 쪽 것만, 넘친 쪽 번호는 마지막 쪽', () => {
  const list = Array.from({ length: 25 }, (_, i) => i);
  assert.deepEqual(pageSlice(list, 3, 10), [20, 21, 22, 23, 24]);
  assert.deepEqual(pageSlice(list, 9, 10), [20, 21, 22, 23, 24]);
  assert.deepEqual(pageSlice(list, 1, 10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('몇 번째 항목이 든 쪽', () => {
  assert.equal(pageOfIndex(0, 20), 1);
  assert.equal(pageOfIndex(19, 20), 1);
  assert.equal(pageOfIndex(20, 20), 2);
});

test('쪽 번호 묶음 — 10개씩, 앞뒤 묶음 이동', () => {
  assert.deepEqual(pageWindow(1, 50, 10), { pages: [1, 2, 3, 4, 5], prevBlock: null, nextBlock: null });
  const w = pageWindow(12, 300, 10);
  assert.deepEqual(w.pages, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  assert.equal(w.prevBlock, 10);
  assert.equal(w.nextBlock, 21);
  assert.deepEqual(pageWindow(30, 300, 10).pages, [21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
  assert.equal(pageWindow(30, 300, 10).nextBlock, null);
});
