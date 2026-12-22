import test from 'node:test';
import assert from 'node:assert/strict';
import { chatRoomSchema } from './schema';
import { canKickMember, canTransferOwner, nextOwner, ownerOf } from './roomOwner';

const R = (over: Record<string, unknown> = {}) => chatRoomSchema.parse({ id: 'r', name: '방', type: 'group', members: ['A', 'B', 'C', 'D'], createdBy: 'A', ...over });

test('방장 — 넘겨받은 사람, 없으면 만든 사람. 방장이 없는 방 종류는 빈 값', () => {
  assert.equal(ownerOf(R()), 'A');
  assert.equal(ownerOf(R({ ownerId: 'C' })), 'C');
  for (const type of ['dept', 'direct', 'self', 'notice']) assert.equal(ownerOf(R({ type })), '', type);
  assert.equal(ownerOf(R({ members: [] })), '');
});

test('방장이 방에 없으면 이어받는다 — 과제방은 총괄PL → PL → 개발PL, 그다음 가장 오래 있던 사람', () => {
  const left = { members: ['B', 'C', 'D'] };
  assert.equal(ownerOf(R(left)), 'B', '일반 대화방은 가장 오래 있던 사람');
  assert.equal(ownerOf(R({ ...left, joinedAt: { B: '2026-12-01T09:00:00', C: '2026-11-01T09:00:00' } })), 'D', '초대 시각이 없는 사람이 처음부터 있던 사람');
  assert.equal(ownerOf(R({ members: ['B', 'C'], joinedAt: { B: '2026-12-01T09:00:00', C: '2026-11-01T09:00:00' } })), 'C');
  const project = { ...left, type: 'project' };
  assert.equal(ownerOf(R({ ...project, devPlId: 'D', midPlId: 'C' })), 'C');
  assert.equal(ownerOf(R({ ...project, devPlId: 'D', midPlId: 'C', plId: 'B' })), 'B');
  assert.equal(ownerOf(R({ ...project, plId: 'Z', devPlId: 'D' })), 'D', '방에 없는 PL 은 건너뛴다');
  assert.equal(ownerOf(R(project)), 'B', 'PL 이 없으면 가장 오래 있던 사람');
  assert.equal(ownerOf(R({ ...left, type: 'group', plId: 'D' })), 'B', '일반 대화방은 PL 칸을 보지 않는다');
  assert.equal(ownerOf(R({ createdBy: '' })), 'A', '만든 사람 기록이 없는 옛 방도 같은 순서');
  assert.equal(ownerOf(R({ ownerId: 'Z' })), 'A', '넘겨받은 사람이 나갔으면 순서대로');
});

test('나가는 사람을 빼고 다음 방장을 고른다', () => {
  assert.equal(nextOwner(R(), 'A'), 'B');
  assert.equal(nextOwner(R({ type: 'project', plId: 'A', midPlId: 'D' }), 'A'), 'D');
  assert.equal(nextOwner(R({ members: ['A'] }), 'A'), '', '남는 사람이 없으면 빈 값');
  assert.equal(nextOwner(R({ type: 'dept' }), 'A'), '');
});

test('방장 넘기기 — 방장 본인과 관리자가, 방에 있는 다른 사람에게', () => {
  assert.equal(canTransferOwner(R(), 'A', false, 'B'), true);
  assert.equal(canTransferOwner(R(), 'B', false, 'C'), false, '방장이 아닌 사람');
  assert.equal(canTransferOwner(R(), 'B', true, 'C'), true, '관리자');
  assert.equal(canTransferOwner(R(), 'A', false, 'A'), false, '이미 방장');
  assert.equal(canTransferOwner(R(), 'A', false, 'Z'), false, '방에 없는 사람');
  assert.equal(canTransferOwner(R({ type: 'project', plId: 'B' }), 'B', false, 'C'), false, 'PL 이라도 방장이 아니면');
  assert.equal(canTransferOwner(R({ type: 'dept' }), 'A', true, 'B'), false, '부서방에는 방장이 없다');
  assert.equal(canTransferOwner(R(), '', false, 'B'), false);
});

test('내보내기 — 방장과 관리자가 누구든, 부서방은 관리자만', () => {
  const room = R({ type: 'project', members: ['A', 'B', 'C', 'D', 'E'], plId: 'B', midPlId: 'E', devPlId: 'D' });
  const can = (me: string, target: string, isAdmin = false) => canKickMember(room, me, isAdmin, target);
  assert.deepEqual(['B', 'C', 'D', 'E'].map((t) => can('A', t)), [true, true, true, true], '방장은 PL 도 내보낸다');
  assert.deepEqual(['A', 'C'].map((t) => can('B', t)), [false, false], 'PL 은 못 내보낸다');
  assert.equal(can('C', 'D'), false, '참여자');
  assert.equal(can('Z', 'A', true), true, '관리자는 방장도');
  assert.equal(can('A', 'A', true), false, '나 자신');
  assert.equal(can('A', 'Z'), false, '방에 없는 사람');
  assert.equal(canKickMember(R({ createdBy: '' }), 'A', false, 'B'), true, '만든 사람 기록이 없는 옛 방은 정해진 순서의 방장');
  assert.equal(canKickMember(R({ type: 'dept', createdBy: '' }), 'C', true, 'A'), true, '부서방은 관리자가');
  assert.equal(canKickMember(R({ type: 'dept' }), 'A', false, 'B'), false, '부서방은 만든 사람이라도');
  assert.equal(canKickMember(R({ type: 'direct' }), 'C', true, 'A'), false);
  assert.equal(canKickMember(R(), '', false, 'B'), false);
});

test('나갔던 방장이 다시 들어오면 다시 방장', () => {
  assert.equal(ownerOf(R({ members: ['B', 'C'] })), 'B');
  assert.equal(ownerOf(R({ members: ['B', 'C', 'A'] })), 'A');
});
