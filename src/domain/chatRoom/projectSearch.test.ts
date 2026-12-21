import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bizCatChoices,
  bizCatName,
  bizHasField,
  NO_BIZ_PART,
  projectRoomName,
  PROJECT_DETAIL_ALL,
  bizPartChoices,
  bizPartLabel,
  bizSubChoices,
  joinBizPart,
  matchesBizPart,
  splitBizPart,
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
  { id: 'BCT-MIN', name: '부처협업', use: true, order: 20, withField: true },
  { id: 'BCT-GOV', name: '정부일반', use: true, order: 10, withField: false },
  { id: 'BCT-OFF', name: '옛사업', use: false, order: 5, withField: false },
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

test('고를 사업구분 — 사용 중인 것을 기준정보 순서로, 그 밖에 방에 쓰인 것은 뒤에', () => {
  const rooms = [project(), project({ bizPart: 'B-OLD' }), project({ bizPart: '' }), { ...project({ bizPart: '기타' }), type: 'group' as const }];
  assert.deepEqual(bizPartChoices(rooms, CATS), ['BCT-GOV', 'BCT-MIN', 'BCT-OFF', 'B-OLD', NO_BIZ_PART].filter((x) => x !== 'BCT-OFF'), '사용 안 함은 방에 쓰였을 때만');
  assert.deepEqual(bizPartChoices([project({ bizPart: 'BCT-OFF' })], CATS), ['BCT-GOV', 'BCT-MIN', 'BCT-OFF'], '사용 안 함이어도 쓰인 방이 있으면 고를 수 있다');
  assert.deepEqual(bizPartChoices([project({ bizPart: '' })], CATS), ['BCT-GOV', 'BCT-MIN', NO_BIZ_PART], '적은 방이 없어도 사용 중인 것은 고를 수 있다');
  assert.deepEqual(bizCatChoices(CATS), ['BCT-GOV', 'BCT-MIN']);
  assert.deepEqual(bizCatChoices(CATS, 'BCT-OFF'), ['BCT-GOV', 'BCT-MIN', 'BCT-OFF'], '지금 값은 사용 안 함이어도 남긴다');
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

test('사업구분 — 번호/협업 분야. 사업구분으로 거르면 분야 모두, 분야까지 고르면 그것만', () => {
  assert.deepEqual(splitBizPart('BCT-MIN/K방산'), { top: 'BCT-MIN', sub: 'K방산' });
  assert.equal(joinBizPart('BCT-MIN', ' 조선/해양 ', CATS), 'BCT-MIN/조선 해양', '구분자는 분야에 못 들어간다');
  assert.equal(joinBizPart('BCT-GOV', 'K방산', CATS), 'BCT-GOV', '협업 분야는 분야를 함께 적는 사업구분에만');
  assert.equal(joinBizPart('BCT-MIN', 'K방산', []), 'BCT-MIN/K방산', '기준정보를 아직 못 읽었으면 적힌 분야를 지우지 않는다');
  assert.equal(joinBizPart('', 'K방산', CATS), '');
  assert.equal(bizPartLabel('BCT-MIN/K방산', CATS), '부처협업 · K방산');
  assert.equal(bizPartLabel('BCT-MIN/K방산', []), 'K방산', '못 읽은 동안 번호를 보이지 않는다');
  assert.equal(bizCatName(CATS, '옛구분'), '옛구분', '예전에 글자로 적은 값은 그대로');
  assert.ok(bizHasField(CATS, 'BCT-MIN') && !bizHasField(CATS, 'BCT-GOV'));
  assert.ok(matchesBizPart('BCT-MIN/K방산', 'BCT-MIN'));
  assert.ok(matchesBizPart('BCT-MIN/K방산', 'BCT-MIN/K방산'));
  assert.ok(!matchesBizPart('BCT-MIN/조선해양', 'BCT-MIN/K방산'));
  assert.ok(!matchesBizPart('BCT-GOV', 'BCT-MIN'));
  const rooms = [project({ bizPart: 'BCT-MIN/K방산' }), project({ bizPart: 'BCT-MIN/조선해양' }), project({ bizPart: '옛구분' }), project({ bizPart: '' })];
  assert.deepEqual(bizSubChoices(rooms, 'BCT-MIN'), ['조선해양', 'K방산'], '가나다 순(한글 먼저)');
  assert.deepEqual(bizPartChoices(rooms, CATS), ['BCT-GOV', 'BCT-MIN', '옛구분', NO_BIZ_PART]);
});

test('과제방 이름 채우기 — 기업명_사업구분 이름, 분야를 함께 적으면 협업 분야로', () => {
  assert.equal(projectRoomName(' 해찬 ', 'BCT-GOV', CATS), '해찬_정부일반');
  assert.equal(projectRoomName('코닉스', 'BCT-MIN/K방산', CATS), '코닉스_K방산');
  assert.equal(projectRoomName('코닉스', 'BCT-MIN', CATS), '코닉스_부처협업');
  assert.equal(projectRoomName('영보공업', '', CATS), '영보공업', '사업구분을 모르면 기업명만');
  assert.equal(projectRoomName('', 'BCT-GOV', CATS), '정부일반');
});
