import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyContactText, formatPhone, isPrivateContact } from './publicContact';

test('연락처 비공개는 대표이사·부위원장만', () => {
  assert.equal(isPrivateContact({ id: 'U001' }), true);
  assert.equal(isPrivateContact({ id: 'U019' }), true);
  assert.equal(isPrivateContact({ id: 'U003' }), false); // 위원회 소속이어도 비공개 아님
  assert.equal(emptyContactText({ id: 'U001' }), '비공개');
  assert.equal(emptyContactText({ id: 'U012' }), '-');
});

test('전화번호는 000-0000-0000 모양으로', () => {
  assert.equal(formatPhone('01012345678'), '010-1234-5678');
  assert.equal(formatPhone('010 1234 5678'), '010-1234-5678');
  assert.equal(formatPhone('010-1234-5678'), '010-1234-5678');
  assert.equal(formatPhone('0212345678'), '02-1234-5678');
  assert.equal(formatPhone('0311234567'), '031-123-4567');
  assert.equal(formatPhone('010.1234.5678'), '010.1234.5678'); // 다른 글자가 섞이면 그대로
  assert.equal(formatPhone(''), '');
  assert.equal(formatPhone(null), '');
});
