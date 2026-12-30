import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeCell, sameText, sideText, withSide } from './cellEdit';

const plain = (text: string) => ({ text, marks: [] });

test('한 칸만 바꾼다 — 반대쪽 칸과 꾸밈은 그대로', () => {
  const t = { left: '가', right: '나', rightMarks: [{ s: 0, e: 1, b: true as const }] };
  const out = withSide(t, 'left', { text: '다', marks: [{ s: 0, e: 1, i: true }] });
  assert.deepEqual(out, { left: '다', right: '나', leftMarks: [{ s: 0, e: 1, i: true }], rightMarks: [{ s: 0, e: 1, b: true }] });
  assert.deepEqual(sideText(out, 'right'), { text: '나', marks: [{ s: 0, e: 1, b: true }] });
});

test('글이 같아도 꾸밈이 다르면 다른 글', () => {
  assert.equal(sameText(plain('가'), plain('가')), true);
  assert.equal(sameText(plain('가'), { text: '가', marks: [{ s: 0, e: 1, b: true }] }), false);
});

test('겹침 — 상대가 반대쪽 칸만 고쳤으면 묻지 않고 합친다', () => {
  // 나는 왼쪽을 '가'에서 '가2'로, 상대는 그사이 오른쪽을 '나'에서 '나2'로
  const out = mergeCell({ left: '가', right: '나2' }, 'left', plain('가2'), plain('가'));
  assert.equal(out.clean, true);
  assert.deepEqual(out.texts, { left: '가2', right: '나2' });
});

test('겹침 — 같은 칸을 둘이 고쳤으면 물어야 한다(합친 글의 반대쪽은 상대 글)', () => {
  const out = mergeCell({ left: '가-상대', right: '나2' }, 'left', plain('가-나'), plain('가'));
  assert.equal(out.clean, false);
  assert.deepEqual(out.texts, { left: '가-나', right: '나2' });
});
