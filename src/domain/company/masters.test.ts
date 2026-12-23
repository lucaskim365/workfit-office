import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_BIZ_CATEGORIES,
  INITIAL_COMPANY_CLASSES,
  bizCategorySchema,
  childByName,
  isBizCategoryId,
  similarMasters,
  masterOptions,
  masterPath,
  masterTree,
  siblingsOf,
  newBizCategoryId,
  newCompanyClassId,
  moveMaster,
  nextOrder,
  sortMasters,
  validateMasterName,
  validateShortName,
  bizShortName,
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

test('사업구분 — 상위 칸이 없던 옛 항목(null)도 읽는다 · 초기값은 번호 모양, 하위는 부처협업 아래', () => {
  assert.equal(bizCategorySchema.parse({ id: 'BCT-1', name: '옛 항목', parentId: null }).parentId, '');
  assert.equal(bizCategorySchema.parse({ id: 'BCT-1', name: '옛 항목' }).parentId, '');
  assert.equal(bizCategorySchema.parse({ id: 'BCT-2', name: 'K방산', parentId: 'BCT-1' }).parentId, 'BCT-1');
  assert.ok(INITIAL_BIZ_CATEGORIES.every((c) => isBizCategoryId(c.id)));
  assert.deepEqual(INITIAL_BIZ_CATEGORIES.filter((c) => c.parentId).map((c) => `${c.parentId}>${c.name}`), ['BCT-MINISTRY>K방산', 'BCT-MINISTRY>조선해양', 'BCT-MINISTRY>식품의약품 안전원', 'BCT-MINISTRY>방위산업진입']);
  assert.ok(INITIAL_BIZ_CATEGORIES.filter((c) => c.parentId).every((c) => INITIAL_BIZ_CATEGORIES.some((p) => p.id === c.parentId && !p.parentId)), '두 단계까지만');
  assert.ok(!isBizCategoryId('부처협업'));
});

test('두 단계로 펼치기 — 상위 바로 아래 그 하위, 순서는 같은 상위 안에서', () => {
  const rows = [
    { ...row('k', 'K방산', true, 10), parentId: 'm' },
    row('g', '정부일반', true, 10),
    { ...row('s', '조선해양', true, 20), parentId: 'm' },
    row('m', '부처협업', true, 20),
    { ...row('x', '떠돌이', true, 10), parentId: '없는상위' },
  ];
  assert.deepEqual(masterTree(rows).map((r) => r.id), ['g', 'm', 'k', 's', 'x']);
  assert.equal(masterPath(rows, 'k'), '부처협업 › K방산');
  assert.equal(masterPath(rows, 'g'), '정부일반');
  assert.deepEqual(masterOptions(rows).map((r) => r.name), ['정부일반', '부처협업', '부처협업 › K방산', '부처협업 › 조선해양', '떠돌이']);
  assert.deepEqual(siblingsOf(rows, 'm').map((r) => r.id), ['k', 's']);
  const offTop = rows.map((r) => (r.id === 'm' ? { ...r, use: false } : r));
  assert.deepEqual(masterOptions(offTop).filter((r) => !r.use).map((r) => r.id), ['m', 'k', 's'], '상위가 사용 안 함이면 하위도 고를 수 없다');
  assert.deepEqual(moveMaster(siblingsOf(rows, 'm'), 's', -1), [{ id: 's', order: 10 }, { id: 'k', order: 20 }], '하위끼리만 자리를 바꾼다');
  assert.equal(nextOrder(siblingsOf(rows, 'm')), 30);
});

test('하위 이름을 직접 적었을 때 — 같은 것은 다시 만들지 않는다', () => {
  const rows = [
    row('g', '정부일반', true, 10),
    row('m', '부처협업', true, 20),
    { ...row('k', 'K방산', true, 10), parentId: 'm' },
    { ...row('o', '옛분야', false, 20), parentId: 'm' },
    { ...row('z', '광주TP', true, 10), parentId: 'g' },
  ];
  assert.deepEqual(childByName(rows, 'm', ' k 방산 '), { kind: 'use', row: rows[2] }, '띄어쓰기·대소문자');
  assert.deepEqual(childByName(rows, 'm', 'K-방산'), { kind: 'use', row: rows[2] }, '기호만 다른 것');
  assert.deepEqual(childByName(rows, 'm', '옛분야'), { kind: 'use', row: rows[3] }, '사용 안 함이어도 그것을 쓴다');
  assert.deepEqual(childByName(rows, 'm', '정부일반'), { kind: 'taken', row: rows[0] }, '맨 위에 있는 이름');
  assert.deepEqual(childByName(rows, 'm', '광주TP'), { kind: 'taken', row: rows[4] }, '다른 상위 아래에 있는 이름');
  assert.deepEqual(childByName(rows, 'm', ' 식품의약품 안전원 '), { kind: 'create', name: '식품의약품 안전원', order: 30 });
  assert.deepEqual(similarMasters(siblingsOf(rows, 'm'), '방산').map((r) => r.id), ['k']);
  assert.deepEqual(similarMasters(siblingsOf(rows, 'm'), 'K방산업체').map((r) => r.id), ['k'], '적은 글이 더 길어도');
  assert.deepEqual(similarMasters(siblingsOf(rows, 'm'), '방'), [], '한 글자로는 찾지 않는다');
  assert.deepEqual(similarMasters(siblingsOf(rows, 'm'), '조선'), []);
});

test('짧은 이름 — 적어 둔 것, 없으면 이름(공백 뺌) 앞 4글자', () => {
  assert.equal(bizShortName({ name: '식품의약품 안전원', shortName: '식약안전' }), '식약안전');
  assert.equal(bizShortName({ name: '방위산업 진입' }), '방위산업');
  assert.equal(bizShortName({ name: 'K방산', shortName: '  ' }), 'K방산');
});

test('짧은 이름 검사 — 4글자까지, 사용 중인 다른 항목과 겹치면 오류(자기 자신·사용 안 함 제외)', () => {
  const all = [{ ...row('A', 'AX공통솔루션'), shortName: 'AX공통' }, { ...row('B', '제조AI') }, { ...row('C', '옛 구분', false), shortName: '옛것' }];
  assert.deepEqual(validateShortName({ name: '새 구분', shortName: '다섯글자임' }, all), ['짧은 이름은 4글자까지 적을 수 있습니다.']);
  assert.equal(validateShortName({ name: 'AX단계별고도화', shortName: 'ax공통' }, all).length, 1, '적은 이름이 겹침');
  assert.equal(validateShortName({ name: '제조AI 특화 물류' }, all).length, 1, '비워도 앞 4글자가 겹치면 알림');
  assert.deepEqual(validateShortName({ name: '제조AI 특화 물류', shortName: 'AI물류' }, all), []);
  assert.deepEqual(validateShortName({ name: 'AX공통솔루션', shortName: 'AX공통' }, all, 'A'), [], '자기 자신');
  assert.deepEqual(validateShortName({ name: '다른 것', shortName: '옛것' }, all), [], '사용 안 함과는 겹쳐도 됨');
});
