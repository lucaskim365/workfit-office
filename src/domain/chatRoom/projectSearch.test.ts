import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bizCatChoices,
  bizCatName,
  bizTopOf,
  NO_BIZ_PART,
  projectRoomName,
  PROJECT_DETAIL_ALL,
  bizPartChoices,
  bizPartLabel,
  bizSubChoices,
  matchesBizPart,
  matchedMemberIds,
  matchesProjectDetail,
  matchesRoomSearch,
  missingPlRoles,
  personChoices,
  personRoleCounts,
  projectPeopleLine,
  searchTokens,
} from './projectSearch';

const CATS = [
  { id: 'BCT-MIN', name: '부처협업', use: true, order: 20, parentId: '' },
  { id: 'BCT-GOV', name: '정부일반', use: true, order: 10, parentId: '' },
  { id: 'BCT-OFF', name: '옛사업', use: false, order: 5, parentId: '' },
  { id: 'BCT-SHIP', name: '조선해양', use: true, order: 20, parentId: 'BCT-MIN' },
  { id: 'BCT-KD', name: 'K방산', use: true, order: 10, parentId: 'BCT-MIN' },
  { id: 'BCT-OLDSUB', name: '옛하위', use: false, order: 30, parentId: 'BCT-MIN' },
];
const names: Record<string, string> = { H: '홍길동', K: '김철수', P: '박준호', L: '이민수', B: '봉본부' };
const nameOf = (id: string) => names[id] ?? '';

const project = (over: Partial<{ members: string[]; plId: string; midPlId: string; devPlId: string; projectNo: string; bizPart: string }> = {}) => ({
  type: 'project' as const,
  members: ['H', 'K', 'P', 'L'],
  plId: 'H',
  midPlId: 'K',
  devPlId: 'P',
  projectNo: 'RS-2027-00123414',
  bizPart: 'BCT-GOV',
  ...over,
});

test('검색 낱말 — 빈칸으로 나누고 소문자로', () => {
  assert.deepEqual(searchTokens('  홍길동   RS '), ['홍길동', 'rs']);
  assert.deepEqual(searchTokens('   '), []);
});

test('검색 — 과제방은 방 이름·과제번호(일부, 빈칸·- 무시)·참여자 이름, 낱말은 모두 맞아야', () => {
  const r = project();
  const hit = (q: string, room: Parameters<typeof matchesRoomSearch>[0] = r) => matchesRoomSearch(room, searchTokens(q), '가나산업_정부일반', nameOf);
  assert.ok(hit('가나'));
  assert.ok(hit('00123414'));
  assert.ok(hit('rs2027'), '- 를 빼고 적어도');
  assert.ok(hit('길동'));
  assert.ok(hit('홍길동 박준호'), '두 사람 모두 있는 방');
  assert.ok(!hit('홍길동 최유진'), '한 사람이 없으면 빠진다');
  assert.ok(!hit('-'), "'-' 하나로는 과제번호를 찾지 않는다");
  assert.ok(hit(''), '검색어가 없으면 모두');
  const group = { ...r, type: 'group' as const };
  assert.ok(!hit('홍길동', group), '일반 방은 지금처럼 방 이름만');
  assert.ok(!hit('00123414', group));
});

test('검색에 이름이 걸린 참여자', () => {
  assert.deepEqual([...matchedMemberIds(project(), searchTokens('홍길동 준호'), nameOf)], ['H', 'P']);
  assert.equal(matchedMemberIds(project(), [], nameOf).size, 0);
});

test('PL 미지정 — 비었거나 지정한 사람이 방을 나간 역할', () => {
  assert.deepEqual(missingPlRoles(project()), []);
  assert.deepEqual(missingPlRoles(project({ midPlId: '', members: ['H', 'K'] })), ['mid', 'dev']);
});

test('상세 검색 — 사업구분·PL 미지정을 함께', () => {
  const r = project();
  assert.ok(matchesProjectDetail(r, PROJECT_DETAIL_ALL));
  assert.ok(matchesProjectDetail(r, { ...PROJECT_DETAIL_ALL, bizPart: 'BCT-GOV' }));
  assert.ok(!matchesProjectDetail(r, { ...PROJECT_DETAIL_ALL, bizPart: 'BCT-MIN' }));
  assert.ok(matchesProjectDetail(project({ bizPart: '' }), { ...PROJECT_DETAIL_ALL, bizPart: NO_BIZ_PART }));
  assert.ok(!matchesProjectDetail(r, { ...PROJECT_DETAIL_ALL, bizPart: NO_BIZ_PART }));
  assert.ok(!matchesProjectDetail(r, { ...PROJECT_DETAIL_ALL, plMissing: true }));
  assert.ok(matchesProjectDetail(project({ devPlId: '' }), { ...PROJECT_DETAIL_ALL, bizPart: 'BCT-GOV', plMissing: true }));
  assert.ok(!matchesProjectDetail({ ...r, type: 'group' }, PROJECT_DETAIL_ALL), '과제방만');
});

test('고를 사업구분 — 맨 위 것만, 사용 중인 것을 기준정보 순서로. 그 밖에 방에 쓰인 것은 뒤에', () => {
  const rooms = [project(), project({ bizPart: '옛글자' }), project({ bizPart: '' }), { ...project({ bizPart: '기타' }), type: 'group' as const }];
  assert.deepEqual(bizPartChoices(rooms, CATS), ['BCT-GOV', 'BCT-MIN', '옛글자', NO_BIZ_PART], '사용 안 함은 방에 쓰였을 때만');
  assert.deepEqual(bizPartChoices([project({ bizPart: 'BCT-OFF' })], CATS), ['BCT-GOV', 'BCT-MIN', 'BCT-OFF'], '사용 안 함이어도 쓰인 방이 있으면 고를 수 있다');
  assert.deepEqual(bizPartChoices([project({ bizPart: 'BCT-KD' })], CATS), ['BCT-GOV', 'BCT-MIN'], '하위를 적은 방은 그 상위로 센다');
  assert.deepEqual(bizPartChoices([project({ bizPart: '' })], CATS), ['BCT-GOV', 'BCT-MIN', NO_BIZ_PART], '적은 방이 없어도 사용 중인 것은 고를 수 있다');
  assert.deepEqual(bizCatChoices(CATS), ['BCT-GOV', 'BCT-MIN']);
  assert.deepEqual(bizCatChoices(CATS, '', 'BCT-OFF'), ['BCT-GOV', 'BCT-MIN', 'BCT-OFF'], '지금 값은 사용 안 함이어도 남긴다');
  assert.deepEqual(bizCatChoices(CATS, 'BCT-MIN'), ['BCT-KD', 'BCT-SHIP'], '하위는 그 상위 아래에서 순서대로');
  assert.deepEqual(bizCatChoices(CATS, 'BCT-GOV'), [], '하위가 없는 사업구분');
});

test('담당자 줄 — PL 셋은 늘, 검색에 걸린 팀원·본부장은 끝에', () => {
  const heads = new Set(['B']);
  const r = project({ members: ['H', 'K', 'P', 'L', 'B'], devPlId: '' });
  assert.deepEqual(projectPeopleLine(r, heads, new Set()), [
    { role: 'lead', id: 'H' },
    { role: 'mid', id: 'K' },
    { role: 'dev', id: '' },
  ]);
  assert.deepEqual(projectPeopleLine(r, heads, new Set(['L', 'B', 'H'])).slice(3), [
    { role: 'head', id: 'B' },
    { role: 'member', id: 'L' },
  ], 'PL 인 사람은 덧붙이지 않는다');
  assert.equal(projectPeopleLine(project({ members: ['K', 'P'] }), heads, new Set())[0].id, '', '방을 나간 총괄PL 은 미지정');
});

test('사람 검색 한 줄 — 역할별 과제방 수', () => {
  const rooms = [project(), project({ plId: 'K', midPlId: 'H' }), project({ plId: '' }), project({ members: ['K'] }), { ...project(), type: 'group' as const }];
  assert.deepEqual(personRoleCounts(rooms, 'H', new Set()), { total: 3, byRole: { lead: 1, mid: 1, member: 1 } });
});

test('상세 검색 — 특정 사람이 특정 역할인 방(예: 박준호가 개발PL 인 방)', () => {
  const heads = new Set(['B']);
  const asDev = { ...PROJECT_DETAIL_ALL, person: 'P', personRole: 'dev' as const };
  assert.ok(matchesProjectDetail(project(), asDev, heads));
  assert.ok(!matchesProjectDetail(project({ devPlId: 'L', midPlId: 'P' }), asDev, heads), 'PL 이면 빠진다');
  assert.ok(matchesProjectDetail(project({ devPlId: 'L' }), { ...asDev, personRole: 'member' }, heads), '팀원으로');
  assert.ok(matchesProjectDetail(project({ devPlId: 'L' }), { ...asDev, personRole: '' }, heads), '역할을 안 고르면 있기만 하면');
  assert.ok(!matchesProjectDetail(project({ members: ['H'] }), { ...asDev, personRole: '' }, heads), '없는 방');
  assert.ok(matchesProjectDetail(project({ members: ['H', 'B'] }), { ...PROJECT_DETAIL_ALL, person: 'B', personRole: 'head' }, heads), '본부장');
  assert.deepEqual(personChoices([project({ members: ['P', 'H', 'X'] })], nameOf), ['P', 'H'], '이름 순, 모르는 사람 빼고');
});

test('사업구분 두 단계 — 상위로 거르면 하위 모두, 하위를 고르면 그것만', () => {
  assert.equal(bizTopOf(CATS, 'BCT-KD'), 'BCT-MIN');
  assert.equal(bizTopOf(CATS, 'BCT-MIN'), 'BCT-MIN');
  assert.equal(bizTopOf([], 'BCT-KD'), 'BCT-KD', '기준정보를 못 읽은 동안은 자기 번호');
  assert.equal(bizPartLabel('BCT-KD', CATS), '부처협업 · K방산');
  assert.equal(bizPartLabel('BCT-MIN', CATS), '부처협업');
  assert.equal(bizPartLabel('BCT-KD', []), '', '못 읽은 동안 번호를 보이지 않는다');
  assert.equal(bizCatName(CATS, '옛구분'), '옛구분', '예전에 글자로 적은 값은 그대로');
  assert.ok(matchesBizPart('BCT-KD', 'BCT-MIN', CATS));
  assert.ok(matchesBizPart('BCT-MIN', 'BCT-MIN', CATS), '상위까지만 적은 방');
  assert.ok(matchesBizPart('BCT-KD', 'BCT-KD', CATS));
  assert.ok(!matchesBizPart('BCT-SHIP', 'BCT-KD', CATS));
  assert.ok(!matchesBizPart('BCT-MIN', 'BCT-KD', CATS), '상위까지만 적은 방은 하위 필터에 안 걸린다');
  assert.ok(!matchesBizPart('BCT-GOV', 'BCT-MIN', CATS));
  assert.ok(!matchesBizPart('', 'BCT-MIN', CATS));
  assert.ok(matchesProjectDetail(project({ bizPart: 'BCT-KD' }), { ...PROJECT_DETAIL_ALL, bizPart: 'BCT-MIN' }, new Set(), CATS));
  const rooms = [project({ bizPart: 'BCT-KD' }), project({ bizPart: 'BCT-OLDSUB' }), project({ bizPart: 'BCT-MIN' }), project({ bizPart: '' })];
  assert.deepEqual(bizSubChoices(rooms, CATS, 'BCT-MIN'), ['BCT-KD', 'BCT-SHIP', 'BCT-OLDSUB'], '사용 중인 하위 다음에, 사용 안 함이지만 방에 쓰인 하위');
  assert.deepEqual(bizSubChoices(rooms, CATS, 'BCT-GOV'), []);
});

test('과제방 이름 채우기 — 기업명_사업구분 이름. 하위를 골랐으면 하위 이름으로', () => {
  assert.equal(projectRoomName(' 해찬 ', 'BCT-GOV', CATS), '해찬_정부일반');
  assert.equal(projectRoomName('코닉스', 'BCT-KD', CATS), '코닉스_K방산');
  assert.equal(projectRoomName('코닉스', 'BCT-MIN', CATS), '코닉스_부처협업');
  assert.equal(projectRoomName('영보공업', '', CATS), '영보공업', '사업구분을 모르면 기업명만');
  assert.equal(projectRoomName('', 'BCT-GOV', CATS), '정부일반');
});
