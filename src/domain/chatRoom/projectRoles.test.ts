import test from 'node:test';
import assert from 'node:assert/strict';
import { describeRoomPlChange, divisionHeadIds, mergePls, roomPlRoles, roomRoles } from './projectRoles';

const room = { type: 'project' as const, members: ['H', 'A', 'B', 'C'], plId: 'A', midPlId: 'GONE', devPlId: 'B' };

test('이름 옆 역할 — 본부장은 언제나 본부장, 지정 안 된 사람은 팀원, 과제방이 아니면 없다', () => {
  assert.deepEqual(roomRoles(room, new Set(['H'])), { H: 'head', A: 'lead', B: 'dev', C: 'member' });
  assert.deepEqual(roomRoles({ ...room, plId: 'H' }, new Set(['H'])), { H: 'head', A: 'member', B: 'dev', C: 'member' });
  assert.deepEqual(roomRoles({ ...room, type: 'group' }, new Set(['H'])), {});
  assert.deepEqual(roomPlRoles(room), { A: 'lead', B: 'dev' }, '방을 나간 사람은 PL 로 보이지 않는다');
});

test('한 사람은 한 역할만 — 다른 역할로 옮기면 앞 역할은 비운다', () => {
  const cur = { lead: 'A', mid: 'B', dev: 'C' };
  assert.deepEqual(mergePls(cur, { mid: 'A' }), { lead: '', mid: 'A', dev: 'C' });
  assert.deepEqual(mergePls(cur, { lead: 'B', mid: 'A' }), { lead: 'B', mid: 'A', dev: 'C' }, '서로 맞바꾸기');
  assert.deepEqual(mergePls(cur, { dev: '' }), { lead: 'A', mid: 'B', dev: '' });
});

test('본부장 — 본부의 부서장이거나 직책이 본부장', () => {
  const depts = [
    { id: 'D1', name: 'AX지능화본부', deptType: '본사', headUserId: 'H1' },
    { id: 'D2', name: '영업부문', deptType: '본부', headUserId: 'H2' },
    { id: 'D3', name: '개발팀', deptType: '팀', headUserId: 'T' },
    { id: 'D4', name: '경영본부', deptType: '본부', headUserId: null },
    { id: 'dept:옛본부', name: '옛본부', deptType: '본부', headUserId: 'GUESS' },
  ];
  assert.deepEqual([...divisionHeadIds(depts, [{ id: 'J', jobTitle: '본부장' }, { id: 'X', jobTitle: '팀장' }])].sort(), ['H1', 'H2', 'J']);
});

test('PL 안내 — 역할마다 한 줄, 일반 대화방으로 바꾸며 지워진 것은 알리지 않는다', () => {
  const nameOf = (id: string) => ({ B: '김철수' })[id] ?? '';
  assert.deepEqual(describeRoomPlChange('홍길동', {}, nameOf), []);
  assert.deepEqual(describeRoomPlChange('홍길동', { pls: { lead: '', mid: 'B' } }, nameOf), [
    '홍길동님이 총괄PL 지정을 해제했습니다',
    '홍길동님이 김철수님을 PL로 지정했습니다',
  ]);
  assert.deepEqual(describeRoomPlChange('홍길동', { kind: 'group', pls: { lead: '' } }, nameOf), []);
});
