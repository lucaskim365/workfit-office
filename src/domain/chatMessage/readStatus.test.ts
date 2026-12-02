import assert from 'node:assert/strict';
import test from 'node:test';
import { readStatusOf, sortReaders } from './readStatus';

const msg = (senderId: string, readBy: string[]) => ({ senderId, readBy });

test('보낸 사람을 뺀 방 멤버를 읽은 사람과 안 읽은 사람으로 나눈다', () => {
  const r = readStatusOf(msg('A', ['A', 'B']), ['A', 'B', 'C', 'D']);
  assert.deepEqual(r, { read: ['B'], unread: ['C', 'D'] });
});

test('방을 나간 사람은 읽었어도 명단에 넣지 않는다 (안 읽은 수와 같은 기준)', () => {
  const r = readStatusOf(msg('A', ['A', 'B', 'X']), ['A', 'B', 'C']);
  assert.deepEqual(r, { read: ['B'], unread: ['C'] });
});

test('안 읽은 사람 수는 말풍선 숫자 계산과 같다', () => {
  const members = ['A', 'B', 'C', 'D', 'E'];
  const m = msg('C', ['C', 'E']);
  const bubbleCount = members.filter((uid) => uid !== m.senderId && !m.readBy.includes(uid)).length;
  assert.equal(readStatusOf(m, members).unread.length, bubbleCount);
});

test('보낸 사람이 없는 메시지(시스템)는 모든 멤버를 대상으로 한다', () => {
  assert.deepEqual(readStatusOf(msg('', ['A']), ['A', 'B']), { read: ['A'], unread: ['B'] });
});

test('멤버 id 가 중복돼도 한 번만 센다', () => {
  assert.deepEqual(readStatusOf(msg('A', []), ['A', 'B', 'B']), { read: [], unread: ['B'] });
});

test('명단은 이름 가나다순으로 정렬하고, 모르는 사람은 뒤로 보낸다', () => {
  const names = new Map([['1', '홍길동'], ['2', '김철수'], ['3', '이영희']]);
  assert.deepEqual(sortReaders(['1', 'zz', '2', '3'], (id) => names.get(id)), ['2', '3', '1', 'zz']);
});
