import assert from 'node:assert/strict';
import test from 'node:test';
import { audienceOf, isUnreadFor } from './unread';

const m = (over: object = {}) => ({ type: 'text' as const, senderId: 'A', readBy: ['A'], at: '2026-12-17T10:00:00', ...over });

test('남이 보냈고 내가 안 읽은 메시지만 안 읽음으로 센다', () => {
  assert.equal(isUnreadFor(m(), 'B'), true);
  assert.equal(isUnreadFor(m(), 'A'), false);
  assert.equal(isUnreadFor(m({ readBy: ['A', 'B'] }), 'B'), false);
});

test('안내 한 줄(초대·나감·내보냄 등 system)은 세지 않는다', () => {
  assert.equal(isUnreadFor(m({ type: 'system', senderId: '', readBy: [] }), 'B'), false);
});

test('초대받은 사람은 초대 이후 메시지만 센다', () => {
  assert.equal(isUnreadFor(m(), 'B', '2026-12-17T10:00:01'), false);
  assert.equal(isUnreadFor(m(), 'B', '2026-12-17T10:00:00'), true);
});

test('말풍선 옆 숫자 — 메시지 뒤에 초대된 사람은 빼고, 이미 읽은 사람은 남긴다', () => {
  const room = { members: ['A', 'B', 'C', 'D'], joinedAt: { C: '2026-12-17T11:00:00', D: '2026-12-17T11:00:00' } };
  assert.deepEqual(audienceOf(room, m({ readBy: ['A', 'D'] })), ['A', 'B', 'D']);
  assert.deepEqual(audienceOf(room, m({ at: '2026-12-17T12:00:00' })), ['A', 'B', 'C', 'D']);
  assert.deepEqual(audienceOf(undefined, m()), []);
});
