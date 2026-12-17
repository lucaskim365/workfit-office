import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MY_ROLES, NO_YEAR, bizYearChoices, matchesProjectFilter, projectYearsOf, type MyRole } from './projectFilter';

const room = (over: object = {}) => ({ type: 'project' as const, members: ['A', 'B', 'C', 'D'], plId: 'A', midPlId: 'D', devPlId: 'B', bizYear: '2027', ...over });

const shown = (roles: MyRole[], me: string, year = '', over: object = {}) => matchesProjectFilter(room(over), { roles, year }, me);
const all = ['A', 'B', 'C', 'D'];

test('내 역할 칩 — 켠 역할 중 하나라도 맞으면 보이고, 아무것도 안 켜면 모두', () => {
  assert.deepEqual(MY_ROLES.map((r) => all.filter((me) => shown([r], me))), [['A'], ['D'], ['B'], ['C']]);
  assert.deepEqual(all.filter((me) => shown(['lead', 'dev'], me)), ['A', 'B']);
  assert.deepEqual(all.filter((me) => shown([], me)), all);
});

test('연도는 역할과 함께 걸린다', () => {
  assert.equal(shown(['lead'], 'A', '2027'), true);
  assert.equal(shown(['lead'], 'A', '2026'), false);
  assert.equal(shown([], 'C', NO_YEAR), false);
  assert.equal(shown([], 'C', NO_YEAR, { bizYear: '' }), true);
});

test('고를 수 있는 연도 — 최근부터, 안 정한 과제방이 섞여 있으면 미지정도. 정한 방이 없으면 빈 목록', () => {
  assert.deepEqual(projectYearsOf([room({ bizYear: '2026' }), room(), room()]), ['2027', '2026']);
  assert.deepEqual(projectYearsOf([room(), room({ bizYear: '' })]), ['2027', NO_YEAR]);
  assert.deepEqual(projectYearsOf([room({ bizYear: '' }), room({ type: 'group' })]), []);
});

test('방 정보에서 고를 연도 — 이미 정한 옛 연도도 남는다', () => {
  assert.deepEqual(bizYearChoices(2026), ['2028', '2027', '2026', '2025', '2024', '2023']);
  assert.equal(bizYearChoices(2026, '2019').at(-1), '2019');
});
