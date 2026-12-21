import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTablePayload } from './sheetModel';
import { displayCellValue } from './sheetStyle';
import { approvedDateText, withOrderConfirmDate } from './orderConfirm';

const confirm = () =>
  normalizeTablePayload({
    version: 2,
    cols: ['구분', 'a', '내용', 'b'],
    rows: [
      { 구분: '발주자 워크핏(주)', a: '박 영 미', 내용: '수주자 주식회사 가나', b: '' },
      { 구분: '날짜', a: '2026년 10월 23일', 내용: '수주 확인일', b: '' },
    ],
    legacyHeaderRow: true,
  });

test('발주서 확인란 — 발주자 날짜는 결재가 끝난 날, 수주 확인일 칸은 비어 있어도 줄표 없이', () => {
  const done = withOrderConfirmDate(confirm(), '2026년 12월 18일');
  assert.equal(displayCellValue(done, 1, 'a'), '2026년 12월 18일');
  assert.equal(displayCellValue(done, 1, 'b'), '', '수주자가 손으로 적을 칸');
  assert.equal(displayCellValue(done, 1, '내용'), '수주 확인일');

  const waiting = withOrderConfirmDate(confirm(), '');
  assert.equal(displayCellValue(waiting, 1, 'a'), '', '결재가 끝나기 전에는 비워 둔다');
  assert.equal(confirm().rows[1].a, '2026년 10월 23일', '원래 값은 건드리지 않는다');
});

test('확인란이 없는 표는 그대로 — 빈 칸 줄표도 그대로', () => {
  const plain = normalizeTablePayload({ version: 2, cols: ['구분', '항목'], rows: [{ 구분: '제목', 항목: '값' }, { 구분: '날짜', 항목: '' }], legacyHeaderRow: true });
  const out = withOrderConfirmDate(plain, '2026년 12월 18일');
  assert.equal(out, plain);
  assert.equal(displayCellValue(out, 1, '항목'), '—');
});

test('결재가 끝난 날 — 완료 문서만', () => {
  assert.equal(approvedDateText({ status: '완료', completedAt: '2026-12-18T12:26:52.160Z' }), '2026년 12월 18일');
  assert.equal(approvedDateText({ status: '진행', completedAt: null }), '');
  assert.equal(approvedDateText({ status: '완료', completedAt: '' }), '');
});

test('예전 문서처럼 글자 사이를 띄운 확인란도 알아본다', () => {
  const old = normalizeTablePayload({ version: 2, cols: ['구분', 'a', '내용', 'b'], rows: [{ 구분: '발주자', a: '', 내용: '수주자', b: '' }, { 구분: '날  짜', a: '2026-10-21', 내용: '수주 확인일', b: '' }], legacyHeaderRow: true });
  const out = withOrderConfirmDate(old, '2026년 10월 24일');
  assert.equal(displayCellValue(out, 1, 'a'), '2026년 10월 24일');
  assert.equal(displayCellValue(out, 1, 'b'), '');
  assert.equal(displayCellValue(out, 1, '구분'), '날  짜', '적힌 글자는 그대로');
});
