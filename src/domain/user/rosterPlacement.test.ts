import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topPost, type DeptRank } from './rosterPlacement';

const ranks: Record<string, DeptRank> = {
  경영본부: { depth: 0, order: 0 },
  경영지원팀: { depth: 1, order: 1 },
  기술본부: { depth: 0, order: 2 },
  개발1팀: { depth: 1, order: 3 },
  개발1파트: { depth: 2, order: 4 },
};
const rankOf = (d: string) => ranks[d];

test('본직만 있으면 본직', () => {
  assert.equal(topPost([{ dept: '개발1팀', jobTitle: '팀원', primary: true }], rankOf)?.dept, '개발1팀');
});

test('겸직 부서가 조직도에서 더 위면 겸직 부서·그 직책으로', () => {
  const top = topPost(
    [
      { dept: '개발1팀', jobTitle: '', primary: true },
      { dept: '기술본부', jobTitle: '본부장', primary: false },
    ],
    rankOf,
  );
  assert.deepEqual(top, { dept: '기술본부', jobTitle: '본부장', primary: false });
});

test('깊이가 먼저 — 부서 관리 순서가 앞서도 더 깊으면 밀린다', () => {
  const top = topPost(
    [
      { dept: '경영지원팀', jobTitle: '', primary: true },
      { dept: '기술본부', jobTitle: '', primary: false },
    ],
    rankOf,
  );
  assert.equal(top?.dept, '기술본부');
});

test('같은 깊이면 부서 관리 순서가 앞인 부서', () => {
  const top = topPost(
    [
      { dept: '개발1팀', jobTitle: '', primary: true },
      { dept: '경영지원팀', jobTitle: '팀장', primary: false },
    ],
    rankOf,
  );
  assert.equal(top?.dept, '경영지원팀');
});

test('조직도에 없는 부서는 맨 뒤 — 본직이 모르는 부서면 아는 겸직 부서로', () => {
  assert.equal(
    topPost(
      [
        { dept: '없는부서', jobTitle: '', primary: true },
        { dept: '개발1파트', jobTitle: '', primary: false },
      ],
      rankOf,
    )?.dept,
    '개발1파트',
  );
  assert.equal(topPost([{ dept: '없는부서', jobTitle: '', primary: true }], rankOf)?.dept, '없는부서');
});
