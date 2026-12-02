import assert from 'node:assert/strict';
import test from 'node:test';
import { KasiError, kasiUrl, mergeByDate, parseKasiResponse, planYearSync, targetYears } from './kasi.js';

const body = (items, resultCode = '00') =>
  JSON.stringify({ response: { header: { resultCode, resultMsg: 'NORMAL SERVICE.' }, body: { items, numOfRows: 100, pageNo: 1, totalCount: 0 } } });
const item = (locdate, dateName, isHoliday = 'Y') => ({ dateKind: '01', dateName, isHoliday, locdate, seq: 1 });

test('정상 응답(배열) — 날짜를 YYYY-MM-DD로', () => {
  const r = parseKasiResponse(body({ item: [item(20260101, '1월1일'), item(20260216, '설날')] }));
  assert.deepEqual(r, [{ date: '2026-01-01', name: '1월1일' }, { date: '2026-02-16', name: '설날' }]);
});

test('항목이 1개면 객체로 온다 — 1건으로 읽는다', () => {
  assert.deepEqual(parseKasiResponse(body({ item: item('20260301', '삼일절') })), [{ date: '2026-03-01', name: '삼일절' }]);
});

test('항목이 없으면 items가 빈 문자열 — 0건', () => {
  assert.deepEqual(parseKasiResponse(body('')), []);
});

test('휴일이 아닌 특일(isHoliday N)은 뺀다', () => {
  assert.deepEqual(parseKasiResponse(body({ item: [item(20260501, '노동절'), item(20260505, '어린이날', 'N')] })), [{ date: '2026-05-01', name: '노동절' }]);
});

test('결과 코드가 00이 아니면 실패', () => {
  assert.throws(() => parseKasiResponse(body('', '30')), KasiError);
});

test('인증키 오류처럼 XML 본문이 오면 실패', () => {
  const xml = '<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>';
  assert.throws(() => parseKasiResponse(xml), KasiError);
});

test('같은 날 휴일 둘은 이름을 ·로 이어 한 건, ID는 날짜 숫자', () => {
  const r = mergeByDate([
    { date: '2025-05-05', name: '어린이날' },
    { date: '2025-05-05', name: '부처님오신날' },
    { date: '2025-05-05', name: '어린이날' },
    { date: '2025-01-01', name: '1월1일' },
  ]);
  assert.deepEqual(r, [
    { id: '20250101', date: '2025-01-01', name: '1월1일' },
    { id: '20250505', date: '2025-05-05', name: '어린이날·부처님오신날' },
  ]);
});

test('연도 동기화 계획 — 그 연도의 응답에 없는 문서만 지운다', () => {
  const fetched = [{ id: '20260101', date: '2026-01-01', name: '1월1일' }];
  const plan = planYearSync('2026', fetched, ['20260101', '20260928', '20270101']);
  assert.deepEqual(plan.upserts, fetched);
  assert.deepEqual(plan.deletes, ['20260928']);
});

test('대상 연도 — 한국 시간 기준 올해·내년, 요청 연도 추가', () => {
  assert.deepEqual(targetYears(new Date('2026-12-31T16:00:00Z')), ['2027', '2028']); // KST 2027-01-01 01:00
  assert.deepEqual(targetYears(new Date('2026-11-30T00:00:00Z'), '2030'), ['2026', '2027', '2030']);
  assert.deepEqual(targetYears(new Date('2026-11-30T00:00:00Z'), '2026'), ['2026', '2027']);
  assert.deepEqual(targetYears(new Date('2026-11-30T00:00:00Z'), 'abc'), ['2026', '2027']);
  assert.deepEqual(targetYears(new Date('2026-11-30T00:00:00Z'), '1999'), ['2026', '2027']);
});

test('요청 주소 — 키는 인코딩, 월은 두 자리, JSON', () => {
  const u = new URL(kasiUrl('a+b/c=', '2026', '3'));
  assert.equal(u.origin + u.pathname, 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo');
  assert.equal(u.searchParams.get('serviceKey'), 'a+b/c=');
  assert.equal(u.searchParams.get('solYear'), '2026');
  assert.equal(u.searchParams.get('solMonth'), '03');
  assert.equal(u.searchParams.get('numOfRows'), '100');
  assert.equal(u.searchParams.get('_type'), 'json');
});
