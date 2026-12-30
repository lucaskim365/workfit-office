import assert from 'node:assert/strict';
import test from 'node:test';
import { createSheet } from './model';
import { cellMarks, marksOfRuns, normalizeMarks, textRuns, withCellMarks } from './rich';

test('꾸밈 구간 — 글을 조각으로 나누고 다시 합치면 그대로', () => {
  const text = '가나다라마바';
  const marks = [
    { s: 1, e: 4, b: true as const },
    { s: 3, e: 5, x: true as const },
  ];
  const runs = textRuns(text, marks);
  assert.deepEqual(
    runs.map((r) => [r.text, r.b, r.i, r.x]),
    [
      ['가', false, false, false],
      ['나다', true, false, false],
      ['라', true, false, true],
      ['마', false, false, true],
      ['바', false, false, false],
    ],
  );
  const back = marksOfRuns(runs);
  assert.equal(back.text, text);
  assert.deepEqual(textRuns(back.text, back.marks), runs);
  // 꾸밈이 같은 이웃 조각은 한 구간
  assert.deepEqual(marksOfRuns([{ text: '가', b: true, i: false, x: false }, { text: '나', b: true, i: false, x: false }]).marks, [{ s: 0, e: 2, b: true }]);
});

test('꾸밈 구간 — 글 길이 밖·빈 구간·모양 틀린 값은 버린다', () => {
  assert.deepEqual(normalizeMarks([{ s: 2, e: 99, b: true }, { s: 3, e: 3, b: true }, { s: 0, e: 2 }, 'x', { s: -1, e: 1, i: 1 }], 4), [
    { s: 2, e: 4, b: true },
    { s: 0, e: 1, i: true },
  ]);
  assert.deepEqual(normalizeMarks('nope', 4), []);
});

test('칸에 꾸밈 구간을 두고 읽는다 — 비우면 이름공간도 사라진다', () => {
  const s = createSheet(1, 1);
  s.rows[0][s.cols[0]] = '가나다';
  const marked = withCellMarks(s, 0, s.cols[0], [{ s: 0, e: 2, b: true }]);
  assert.deepEqual(cellMarks(marked, 0, s.cols[0]), [{ s: 0, e: 2, b: true }]);
  assert.deepEqual(cellMarks(s, 0, s.cols[0]), []);
  assert.deepEqual(withCellMarks(marked, 0, s.cols[0], []).cellMeta, {});
});
