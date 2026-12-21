import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_BIZ_CATEGORIES,
  INITIAL_COMPANY_CLASSES,
  bizCategorySchema,
  isBizCategoryId,
  newBizCategoryId,
  newCompanyClassId,
  moveMaster,
  nextOrder,
  sortMasters,
  validateMasterName,
} from './masters';

const row = (id: string, name: string, use = true, order = 10) => ({ id, name, use, order });

test('이름 검사 — 필수, 공백·대소문자 무시 중복(사용 안 함 포함), 자기 자신 제외', () => {
  assert.deepEqual(validateMasterName('  ', [], '기업분류'), ['기업분류 이름을 입력하세요.']);
  assert.deepEqual(validateMasterName('제조 AI', [row('A', '제조AI')], '사업구분'), ['이미 있는 사업구분입니다(제조AI).']);
  assert.deepEqual(validateMasterName('제조ai', [row('A', '제조AI', false)], '사업구분'), ['이미 있는 사업구분입니다(제조AI, 사용 안 함). 그 항목을 다시 사용으로 바꾸세요.']);
  assert.deepEqual(validateMasterName('제조AI', [row('A', '제조AI')], '사업구분', 'A'), []);
  assert.deepEqual(validateMasterName('부처협업형', [row('A', '제조AI')], '사업구분'), []);
});

test('정렬 — 사용 중 먼저, 순서, 이름', () => {
  const s = sortMasters([row('a', '나', false, 1), row('b', '다', true, 20), row('c', '가', true, 20), row('d', '라', true, 10)]);
  assert.deepEqual(s.map((r) => r.id), ['d', 'c', 'b', 'a']);
});

test('순서 옮기기 — 화면 순서대로 10, 20, 30… 으로 다시 매기고 바뀐 것만 돌려준다', () => {
  const rows = [row('a', '가', true, 10), row('b', '나', true, 20), row('c', '다', true, 30), row('z', '하', false, 5)];
  // b 를 위로 → b·a·c
  assert.deepEqual(moveMaster(rows, 'b', -1), [{ id: 'b', order: 10 }, { id: 'a', order: 20 }]);
  // 맨 위는 더 못 올라가고, 사용 중 마지막은 사용 안 함 쪽으로 못 내려간다
  assert.deepEqual(moveMaster(rows, 'a', -1), []);
  assert.deepEqual(moveMaster(rows, 'c', 1), []);
  assert.deepEqual(moveMaster(rows, 'nope', 1), []);
});

test('순서 옮기기 — 같은 순서가 겹친 예전 값도 한 번 옮기면 고르게 다시 매겨진다', () => {
  const rows = [row('a', '가', true, 0), row('b', '나', true, 0), row('c', '다', true, 0)];
  assert.deepEqual(moveMaster(rows, 'c', -1), [{ id: 'a', order: 10 }, { id: 'c', order: 20 }, { id: 'b', order: 30 }]);
});

test('다음 순서 — 가장 큰 순서 + 10, 없으면 10', () => {
  assert.equal(nextOrder([]), 10);
  assert.equal(nextOrder([row('a', 'x', true, 30), row('b', 'y', false, 50)]), 60);
});

test('초기 기업분류 — 도입기업은 프로젝트당 한 곳, 매입기업은 여러 곳', () => {
  assert.deepEqual(INITIAL_COMPANY_CLASSES.map((c) => [c.name, c.singlePerProject]), [['도입기업', true], ['매입기업', false]]);
});

test('ID 머리 — CCL·BCT', () => {
  assert.match(newCompanyClassId(), /^CCL-[a-z0-9]+$/);
  assert.match(newBizCategoryId(), /^BCT-[a-z0-9]+$/);
});

test('사업구분 — 분야 칸이 없던 옛 항목(null)도 읽는다 · 초기값은 번호 모양', () => {
  assert.equal(bizCategorySchema.parse({ id: 'BCT-1', name: '옛 항목', withField: null }).withField, false);
  assert.equal(bizCategorySchema.parse({ id: 'BCT-1', name: '옛 항목' }).withField, false);
  assert.equal(bizCategorySchema.parse({ id: 'BCT-1', name: '부처협업', withField: true }).withField, true);
  assert.ok(INITIAL_BIZ_CATEGORIES.every((c) => isBizCategoryId(c.id)));
  assert.deepEqual(INITIAL_BIZ_CATEGORIES.filter((c) => c.withField).map((c) => c.name), ['부처협업']);
  assert.ok(!isBizCategoryId('부처협업'));
});
