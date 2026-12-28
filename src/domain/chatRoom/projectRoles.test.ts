import test from 'node:test';
import assert from 'node:assert/strict';
import { aboveDivisionIds, divisionHeadIds, mergePls, orderMembers, roomPlRoleList, roomPlRoles, roomRoleTags, roomRoles, plInvitees } from './projectRoles';

const room = { type: 'project' as const, members: ['H', 'A', 'B', 'C'], plId: 'A', midPlId: 'GONE', devPlId: 'B' };

test('이름 옆 역할 — 본부장은 언제나 본부장, 지정 안 된 사람은 팀원, 과제방이 아니면 없다', () => {
  assert.deepEqual(roomRoles(room, new Set(['H'])), { H: 'head', A: 'lead', B: 'dev', C: 'member' });
  assert.deepEqual(roomRoles({ ...room, plId: 'H' }, new Set(['H'])), { H: 'head', A: 'member', B: 'dev', C: 'member' });
  assert.deepEqual(roomRoles({ ...room, type: 'group' }, new Set(['H'])), {});
  assert.deepEqual(roomPlRoles(room), { A: 'lead', B: 'dev' }, '방을 나간 사람은 PL 로 보이지 않는다');
});

test('한 사람이 여러 역할을 맡을 수 있다 — 지정해도 다른 역할은 그대로, 표식은 맡은 만큼', () => {
  const cur = { lead: 'A', mid: 'B', dev: 'C' };
  assert.deepEqual(mergePls(cur, { mid: 'A' }), { lead: 'A', mid: 'A', dev: 'C' });
  assert.deepEqual(mergePls(cur, { dev: '' }), { lead: 'A', mid: 'B', dev: '' });
  const both = { type: 'project' as const, members: ['H', 'A', 'C'], plId: 'A', midPlId: 'A', devPlId: 'GONE' };
  assert.deepEqual(roomPlRoleList(both), { A: ['lead', 'mid'] });
  assert.deepEqual(roomPlRoles(both), { A: 'lead' }, '대표 역할은 가장 앞선 것');
  assert.deepEqual(roomRoleTags(both, new Set(['H'])), { H: ['head'], A: ['lead', 'mid'], C: ['member'] });
  assert.deepEqual(roomRoleTags(both, new Set(['H']), new Set(['C'])), { H: ['head'], A: ['lead', 'mid'] }, '본부보다 위 사람은 표식 없음');
  assert.deepEqual(roomRoleTags({ ...both, type: 'group' }, new Set()), {});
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

test('참여자 순서 — 나 → 본부장·총괄PL·PL·개발PL → 이름 순, 일반 방은 나 → 이름 순', () => {
  const people = [
    { id: 'u1', name: '홍길동' },
    { id: 'u2', name: '가나다' },
    { id: 'u3', name: '본부장' },
    { id: 'me', name: '하하하' },
    { id: 'u4', name: '개발자' },
    { id: 'u5', name: '총괄' },
  ];
  const roles = { u1: 'member', u2: 'member', u3: 'head', me: 'member', u4: 'dev', u5: 'lead' } as const;
  assert.deepEqual(orderMembers(people, 'me', roles).map((p) => p.id), ['me', 'u3', 'u5', 'u4', 'u2', 'u1']);
  assert.deepEqual(orderMembers(people, 'me', {}).map((p) => p.id), ['me', 'u2', 'u4', 'u3', 'u5', 'u1']);
  assert.deepEqual(orderMembers(people, 'nobody', {}).map((p) => p.id)[0], 'u2', '내가 없는 방은 이름 순');
});

test('본부보다 위 조직 사람은 팀원 표식이 없다 — 대표이사·위원회, 본부장과 PL 은 그대로', () => {
  const depts = [
    { id: 'R', name: '대표이사', parentId: null, deptType: '본사' },
    { id: 'C', name: '기술경영전략위원회', parentId: 'R', deptType: '본사' },
    { id: 'P', name: '경영기획팀', parentId: 'C', deptType: '팀' },
    { id: 'D', name: 'AX지능화본부', parentId: 'C', deptType: '본사' },
    { id: 'T', name: '개발팀', parentId: 'D', deptType: '팀' },
    { id: 'dept:임시', name: '임시', parentId: null, deptType: '본사' },
  ];
  const users = [{ id: 'CEO', dept: '대표이사' }, { id: 'VICE', dept: '기술경영전략위원회' }, { id: 'HEAD', dept: '기술경영전략위원회' }, { id: 'PLAN', dept: '경영기획팀' }, { id: 'DEV', dept: '개발팀' }, { id: 'TMP', dept: '임시' }];
  const above = aboveDivisionIds(depts, users, new Set(['HEAD']));
  assert.deepEqual([...above].sort(), ['CEO', 'VICE']);
  const room = { type: 'project' as const, members: ['CEO', 'VICE', 'HEAD', 'PLAN', 'DEV'], plId: '', midPlId: 'DEV', devPlId: '' };
  assert.deepEqual(roomRoles(room, new Set(['HEAD']), above), { HEAD: 'head', PLAN: 'member', DEV: 'mid' });
  assert.equal(roomRoles({ ...room, plId: 'VICE' }, new Set(['HEAD']), above).VICE, 'lead', 'PL 로 지정하면 그 역할은 보인다');
  // 위원회가 본부의 위가 아니라 옆에 있어도(대표이사 아래 나란히) 위원회 사람은 표식이 없다
  const side = [{ id: 'R', name: '대표이사', parentId: null }, { id: 'D', name: 'AX지능화본부', parentId: 'R' }, { id: 'C', name: '기술경영전략위원회', parentId: 'R' }, { id: 'P', name: '경영기획실', parentId: 'C' }];
  assert.deepEqual([...aboveDivisionIds(side, users, new Set(['HEAD']))].sort(), ['CEO', 'VICE']);
  // 본부가 없는 회사 — 아래에 부서를 둔 맨 위 부서 사람만
  assert.deepEqual([...aboveDivisionIds([{ id: 'A', name: '회사', parentId: null }, { id: 'B', name: '개발팀', parentId: 'A' }], [{ id: 'X', dept: '회사' }, { id: 'Y', dept: '개발팀' }], new Set())], ['X']);
  assert.deepEqual([...aboveDivisionIds([{ id: 'A', name: '회사', parentId: null }], [{ id: 'X', dept: '회사' }], new Set())], [], '부서가 하나뿐이면 모두 팀원');
  // 대표이사 부서 없이 본부가 맨 위인 회사 — 본부 소속은 위 조직 사람이 아니다(PL 로 고를 수 있다)
  assert.deepEqual([...aboveDivisionIds([{ id: 'A', name: 'AX본부', parentId: null }, { id: 'B', name: '개발팀', parentId: 'A' }], [{ id: 'X', dept: 'AX본부' }, { id: 'Y', dept: '개발팀' }], new Set())], []);
});

test('담당으로 새로 정한 사람 중 방에 없는 사람만 초대한다 — 여러 역할을 맡겨도 한 번, 해제(빈 값)는 뺀다', () => {
  const members = ['A', 'B'];
  assert.deepEqual(plInvitees({ lead: 'C', mid: 'A', dev: 'C' }, members), ['C']);
  assert.deepEqual(plInvitees({ lead: '', mid: 'D' }, members), ['D']);
  assert.deepEqual(plInvitees({ lead: 'A' }, members), []);
  assert.deepEqual(plInvitees(undefined, members), []);
});
