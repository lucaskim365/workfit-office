import assert from 'node:assert/strict';
import test from 'node:test';
import { actualMinutesOf, grantMinutes, kstDate, planGrants, PLAN_ESTIMATE_NOTE } from './grant.js';

// 2026-12-14 07:00 KST
const NOW = new Date('2026-12-13T22:00:00.000Z');
const plan = (over = {}, fv = {}) => ({
  id: 'P1', docNo: 'AP-261210-001', docType: '휴일근무사전', status: '완료', drafterId: 'U1',
  fieldValues: { planDate: '2026-12-13', planHours: '4', ...fv },
  ...over,
});

test('배율·상한 — 앱 규칙과 같은 예', () => {
  assert.equal(grantMinutes(389), 583);
  assert.equal(grantMinutes(390), 585);
  assert.equal(grantMinutes(480), 720);
  assert.equal(grantMinutes(600), 720);
  assert.equal(kstDate(NOW), '2026-12-14');
});

test('근태 — 출근·퇴근 둘 다 있어야', () => {
  assert.equal(actualMinutesOf({ inAt: 'a', outAt: 'b', totalMin: 389 }), 389);
  assert.equal(actualMinutesOf({ inAt: 'a', outAt: null, totalMin: 389 }), null);
  assert.equal(actualMinutesOf(null), null);
});

test('근무 다음 날 실제 근무로 지급 + 알림, 근무 당일·미래는 건너뜀', () => {
  const docs = [plan(), plan({ id: 'P2' }, { planDate: '2026-12-14' }), plan({ id: 'P3' }, { planDate: '2026-12-20' })];
  const r = planGrants({ docs, ledger: [], actualOf: () => 600, now: NOW });
  assert.deepEqual(r.entries.map((e) => e.id), ['SHL-G-P1']);
  const g = r.entries[0];
  assert.equal(g.minutes, 720);
  assert.equal(g.workMinutes, 600);
  assert.equal(g.expiresOn, '2027-12-13');
  assert.equal(g.note, '사전 신청 · 실제 근무 10시간(8시간까지 인정)');
  assert.equal(r.notices.length, 1);
  assert.equal(r.notices[0].userId, 'U1');
  assert.match(r.notices[0].text, /12\/13 휴일근무 실제 10시간\(8시간까지 인정\) → 대체휴무 12시간이 지급/);
});

test('이미 지급·취소·같은 날 사후 지급이면 건너뜀, 두 번 돌려도 그대로', () => {
  const first = planGrants({ docs: [plan()], ledger: [], actualOf: () => 389, now: NOW });
  assert.deepEqual(planGrants({ docs: [plan()], ledger: first.entries, actualOf: () => 389, now: NOW }).entries, []);
  const revoked = [{ id: 'SHL-R-P1', kind: 'REVOKE', sourceDocId: 'P1', userId: 'U1', workDate: '2026-12-13', minutes: 0 }];
  assert.deepEqual(planGrants({ docs: [plan()], ledger: revoked, actualOf: () => 389, now: NOW }).entries, []);
  const post = [{ id: 'SHL-G-D1', kind: 'GRANT', sourceDocId: 'D1', userId: 'U1', workDate: '2026-12-13', minutes: 720 }];
  assert.deepEqual(planGrants({ docs: [plan()], ledger: post, actualOf: () => 389, now: NOW }).entries, []);
  // 같은 날 사전 신청서 두 건 — 하나만
  assert.equal(planGrants({ docs: [plan(), plan({ id: 'P9' })], ledger: [], actualOf: () => 389, now: NOW }).entries.length, 1);
});

test('근태 없으면 대기 목록으로', () => {
  const r = planGrants({ docs: [plan()], ledger: [], actualOf: () => null, now: NOW });
  assert.deepEqual(r.entries, []);
  assert.deepEqual(r.waiting, [{ docId: 'P1', reason: 'no_attendance' }]);
});

test('예전 규칙(예정 시간) 지급은 차이만 조정 줄로, 차이 0 이면 알림 없음', () => {
  const old = { id: 'SHL-G-P1', userId: 'U1', kind: 'GRANT', minutes: 720, sourceDocId: 'P1', sourceDocNo: 'AP', workDate: '2026-12-13', expiresOn: '2027-12-13', workMinutes: 480, createdAt: '', createdBy: '시스템', note: PLAN_ESTIMATE_NOTE };
  const r = planGrants({ docs: [plan()], ledger: [old], actualOf: () => 390, now: NOW });
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].id, 'SHL-A-P1');
  assert.equal(r.entries[0].kind, 'ADJUST');
  assert.equal(r.entries[0].minutes, -135);
  assert.equal(r.notices.length, 1);
  const same = planGrants({ docs: [plan()], ledger: [old], actualOf: () => 540, now: NOW });
  assert.equal(same.entries[0].minutes, 0);
  assert.equal(same.notices.length, 0);
  assert.deepEqual(planGrants({ docs: [plan()], ledger: [old, ...r.entries], actualOf: () => 390, now: NOW }).entries, []);
});

test('시트 서식(연동 유형) 사전 신청서도, 사후 신청서는 대상 아님', () => {
  const sheet = plan({ docType: '휴일근무사전_시트' }, { __link: '휴일근무사전' });
  assert.equal(planGrants({ docs: [sheet], ledger: [], actualOf: () => 240, now: NOW }).entries[0].minutes, 360);
  const post = plan({ docType: '휴일근무' }, { workDate: '2026-12-13' });
  assert.deepEqual(planGrants({ docs: [post], ledger: [], actualOf: () => 240, now: NOW }).entries, []);
});
