import assert from 'node:assert/strict';
import test from 'node:test';
import { countDistinct, countOpenSurveysToAnswer, gwNewTotal, formatBadgeCount } from './gwNew';

test('결재 새 항목은 여러 결재함에 겹친 문서를 한 번만 센다', () => {
  assert.equal(countDistinct([new Set(['a', 'b']), new Set(['b', 'c']), ['c', 'd']]), 4);
  assert.equal(countDistinct([]), 0);
});

test('설문 새 항목은 진행 중이면서 아직 참여하지 않은 설문 수', () => {
  const surveys = [
    { id: 's1', status: 'ACTIVE' },
    { id: 's2', status: 'ACTIVE' },
    { id: 's3', status: 'CLOSED' },
    { id: 's4', status: 'DRAFT' },
  ];
  assert.equal(countOpenSurveysToAnswer(surveys, ['s2']), 1);
  assert.equal(countOpenSurveysToAnswer(surveys, []), 2);
});

test('그룹웨어 N 표시는 모듈별 새 항목 합계가 하나라도 있으면 켠다', () => {
  assert.equal(gwNewTotal({ approval: 0, mail: 0, survey: 0 }), 0);
  assert.equal(gwNewTotal({ approval: 2, mail: 0, survey: 1 }), 3);
});

test('타일 숫자는 99를 넘으면 99+, 0이면 표시하지 않는다', () => {
  assert.equal(formatBadgeCount(0), undefined);
  assert.equal(formatBadgeCount(7), '7');
  assert.equal(formatBadgeCount(120), '99+');
});
