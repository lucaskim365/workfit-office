import assert from 'node:assert/strict';
import test from 'node:test';
import { sortRooms } from './roomSort';
import { sortPinnedFirst } from './pinnedRooms';

const rooms = ['A', 'B', 'C', 'D', 'E'].map((id) => ({ id })); // 최근 대화순
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).join('');

test('최신순은 그대로', () => {
  assert.equal(ids(sortRooms(rooms, 'recent', { D: 3 })), 'ABCDE');
});

test('안읽은순 — 안 읽은 방이 앞으로, 각 무리 안은 최근 대화순', () => {
  assert.equal(ids(sortRooms(rooms, 'unread', { D: 3, B: 1, E: 0 })), 'BDACE');
  assert.equal(ids(sortRooms(rooms, 'unread', {})), 'ABCDE', '안 읽은 방이 없으면 최신순과 같다');
});

test('상단 고정한 방은 안읽은순에서도 맨 위', () => {
  assert.equal(ids(sortPinnedFirst(sortRooms(rooms, 'unread', { D: 3 }), ['C'])), 'CDABE');
});
