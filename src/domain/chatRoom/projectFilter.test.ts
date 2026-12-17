import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_YEAR, bizYearChoices, matchesProjectFilter, projectYearsOf } from './projectFilter';

const room = (over: object = {}) => ({ type: 'project' as const, members: ['A', 'B', 'C', 'D'], plId: 'A', midPlIds: ['D'], devPlIds: ['B'], bizYear: '2027', ...over });

test('내가 PL — 총괄PL·PL·개발PL 인 방만, 연도와 함께 쓸 수 있다', () => {
  assert.deepEqual(['A', 'B', 'C', 'D'].map((me) => matchesProjectFilter(room(), { mine: true, year: '' }, me)), [true, true, false, true]);
  assert.equal(matchesProjectFilter(room(), { mine: true, year: '2026' }, 'A'), false);
  assert.equal(matchesProjectFilter(room(), { mine: false, year: '2027' }, 'C'), true);
  assert.equal(matchesProjectFilter(room({ bizYear: '' }), { mine: false, year: NO_YEAR }, 'C'), true);
  assert.equal(matchesProjectFilter(room(), { mine: false, year: NO_YEAR }, 'C'), false);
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
