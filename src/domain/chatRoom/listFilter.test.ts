import assert from 'node:assert/strict';
import test from 'node:test';
import { LIST_FILTER_ALL, matchesListBase, matchesListPerson, memberChoices, kindAfterProject, projectConditionsOn, withKind, withTab, type ListFilter } from './listFilter';

const base = { members: ['ME', 'KIM'], plId: '', midPlId: '', devPlId: '', bizYear: '', bizPart: '' };
const rooms = {
  dm: { ...base, type: 'direct' as const },
  group: { ...base, type: 'group' as const, members: ['ME', 'LEE'] },
  dept: { ...base, type: 'dept' as const },
  p27: { ...base, type: 'project' as const, bizYear: '2027', plId: 'KIM' },
  p26: { ...base, type: 'project' as const, bizYear: '2026', midPlId: 'ME', members: ['ME', 'LEE'] },
};
const names = (f: ListFilter, person = false) =>
  Object.entries(rooms).filter(([, r]) => matchesListBase(r, f, 'ME') && (!person || matchesListPerson(r, f))).map(([k]) => k).join(',');
const f = (over: Partial<ListFilter>): ListFilter => ({ ...LIST_FILTER_ALL, ...over });

test('보기 — 전체·대화·과제', () => {
  assert.equal(names(f({})), 'dm,group,dept,p27,p26');
  assert.equal(names(f({ tab: 'talk' })), 'dm,group,dept');
  assert.equal(names(f({ tab: 'project' })), 'p27,p26');
});

test('종류 — 그 종류의 대화방만(전체에서도)', () => {
  assert.equal(names(f({ kind: 'direct' })), 'dm');
  assert.equal(names(f({ tab: 'talk', kind: 'group' })), 'group');
});

test('과제 구역을 고르면 맞는 과제방만(전체에서도)', () => {
  assert.equal(names(f({ project: { roles: [], year: '2027' } })), 'p27');
  assert.equal(names(f({ project: { roles: ['mid'], year: '' } })), 'p26');
  assert.equal(names(f({ detail: { ...LIST_FILTER_ALL.detail, plMissing: true } })), 'p27,p26');
});

test('사람 — 그 사람이 있는 모든 방, 역할까지 고르면 그 역할인 과제방', () => {
  const kim = f({ detail: { ...LIST_FILTER_ALL.detail, person: 'KIM' } });
  assert.equal(names(kim, true), 'dm,dept,p27');
  assert.equal(projectConditionsOn(kim), false, '사람만 고르면 과제 조건이 아니다');
  const kimLead = f({ detail: { ...LIST_FILTER_ALL.detail, person: 'KIM', personRole: 'lead' } });
  assert.equal(names(kimLead, true), 'p27');
  assert.equal(projectConditionsOn(kimLead), true);
});

test('보기를 바꾸면 못 쓰는 구역은 지운다 — 사람은 둔다', () => {
  const on = f({ kind: 'direct', project: { roles: ['mid'], year: '2027' }, detail: { bizPart: 'X', plMissing: true, person: 'KIM', personRole: 'lead' } });
  const talk = withTab(on, 'talk');
  assert.deepEqual(talk.project, { roles: [], year: '' });
  assert.deepEqual(talk.detail, { bizPart: '', plMissing: false, person: 'KIM', personRole: '' });
  assert.equal(talk.kind, 'direct');
  const project = withTab(on, 'project');
  assert.equal(project.kind, '');
  assert.equal(project.project.year, '2027');
  assert.equal(withTab(on, 'all').kind, 'direct');
});

test('사람 고르기 — 내 방들의 다른 참여자, 이름순, 이름 모르는 사람 빼고', () => {
  const nameOf = (id: string) => ({ KIM: '김', LEE: '이', ME: '나' })[id] ?? '';
  assert.deepEqual(memberChoices([{ members: ['ME', 'LEE', 'X'] }, { members: ['ME', 'KIM', 'LEE'] }], 'ME', nameOf), ['KIM', 'LEE']);
});

test('종류와 과제 조건은 같이 걸지 않는다 — 나중에 고른 쪽이 남는다', () => {
  // 과제 조건을 켜 둔 채 종류를 고르면 과제 조건이 지워진다(사람은 남는다)
  const picked = withKind(f({ project: { roles: ['mid'], year: '2027' }, detail: { ...LIST_FILTER_ALL.detail, person: 'KIM', personRole: 'lead', bizPart: 'B1', plMissing: true } }), 'direct');
  assert.equal(picked.kind, 'direct');
  assert.equal(projectConditionsOn(picked), false);
  assert.equal(picked.detail.person, 'KIM');
  assert.equal(names(picked, true), 'dm');
  // 과제 조건이 없으면 그대로 두고, 종류를 끌 때(전체)는 과제 조건을 건드리지 않는다
  const plain = f({ detail: { ...LIST_FILTER_ALL.detail, person: 'KIM' } });
  assert.equal(withKind(plain, 'group').detail, plain.detail);
  assert.equal(withKind(f({ project: { roles: [], year: '2027' } }), '').project.year, '2027');
  // 종류를 켜 둔 채 과제 조건을 고르면 종류가 지워진다
  assert.equal(kindAfterProject(f({ kind: 'direct', project: { roles: [], year: '2027' } })), '');
  assert.equal(kindAfterProject(f({ kind: 'direct', detail: { ...LIST_FILTER_ALL.detail, person: 'KIM' } })), 'direct');
});
