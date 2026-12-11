import assert from 'node:assert/strict';
import test from 'node:test';
import {
  actualGrantEntryOf,
  adjustEntryOf,
  allocateSubstitute,
  creditedHolidayMinutes,
  formatMinutes,
  grantEntryOf,
  holidayWorkMinutes,
  isHolidayWorkDoc,
  missingLedgerEntries,
  pendingPlanDocs,
  planGrantStateOf,
  PLAN_ESTIMATE_NOTE,
  revokeEntryOf,
  substituteGrantMinutes,
  substituteUseMinutes,
  type SubstituteLedgerEntry,
} from './substituteLedger';

const policy = { breakStartTime: '12:30', breakEndTime: '13:30' };
const NOW = '2026-11-13T05:00:00.000Z';
const doc = (over: Record<string, unknown> = {}, fv: Record<string, unknown> = {}) => ({
  id: 'D1', docNo: 'AP-261108-001', docType: '휴일근무', status: '완료', drafterId: 'U1',
  fieldValues: { workDate: '2026-11-08', workKind: '휴일', workStart: '08:30', workEnd: '18:00', ...fv },
  ...over,
});

test('휴일근로 분 — 휴게 겹침 빼기, 자정 넘김, 표시 붙은 시각', () => {
  assert.equal(holidayWorkMinutes(doc({}, { workStart: '08:30', workEnd: '18:00' }), policy), 510);
  assert.equal(holidayWorkMinutes(doc({}, { workStart: '09:00', workEnd: '18:00' }), policy), 480);
  assert.equal(holidayWorkMinutes(doc({}, { workStart: '22:00', workEnd: '02:00' }), policy), 240);
  assert.equal(holidayWorkMinutes(doc({}, { workStart: '14:00', workEnd: '16:15 (수동 입력)' }), policy), 135);
  assert.equal(holidayWorkMinutes(doc({}, { workStart: '', workEnd: '18:00' }), policy), 0);
});

test('시각이 없는 예전 문서는 근무 시간(시간) 칸으로', () => {
  assert.equal(holidayWorkMinutes(doc({}, { workStart: undefined, workEnd: undefined, workHours: 4.5 }), policy), 270);
});

test('휴일근로 판정 — 서식·근무 구분(없으면 주말)', () => {
  assert.equal(isHolidayWorkDoc(doc()), true);
  assert.equal(isHolidayWorkDoc(doc({ docType: '연장근로' })), true);
  // 시트 서식 — 서식 코드가 달라도 연동 유형(__link)이 휴일근무면 휴일근로 문서
  const sheetDoc = doc({ docType: '휴일근무_시트' });
  assert.equal(isHolidayWorkDoc(sheetDoc), false);
  assert.equal(isHolidayWorkDoc({ ...sheetDoc, fieldValues: { ...sheetDoc.fieldValues, __link: '휴일근무' } }), true);
  assert.equal(isHolidayWorkDoc(doc({}, { workKind: '연장' })), false);
  assert.equal(isHolidayWorkDoc(doc({}, { workKind: undefined, workDate: '2026-11-08' })), true); // 일요일
  assert.equal(isHolidayWorkDoc(doc({}, { workKind: undefined, workDate: '2026-11-10' })), false); // 화요일
  assert.equal(isHolidayWorkDoc(doc({ docType: '휴가' })), false);
});

test('지급 줄 — 510분 근로는 8시간까지 인정 → 720분, 유효기간 1년, 완료 문서만', () => {
  const g = grantEntryOf(doc(), policy, NOW)!;
  assert.equal(g.id, 'SHL-G-D1');
  assert.equal(g.kind, 'GRANT');
  assert.equal(g.minutes, 720);
  assert.equal(g.workMinutes, 510);
  assert.equal(g.note, '8시간까지 인정');
  assert.equal(g.userId, 'U1');
  assert.equal(g.workDate, '2026-11-08');
  assert.equal(g.expiresOn, '2027-11-08');
  assert.equal(g.sourceDocNo, 'AP-261108-001');
  assert.equal(grantEntryOf(doc({}, { workStart: '09:00', workEnd: '18:00' }), policy, NOW)!.minutes, 720);
  assert.equal(grantEntryOf(doc({}, { workStart: '09:00', workEnd: '18:00' }), policy, NOW)!.note, '');
  assert.equal(grantEntryOf(doc({}, { workStart: '09:00', workEnd: '09:01' }), policy, NOW)!.minutes, 1); // 1.5 → 1 버림
  assert.equal(grantEntryOf(doc({ status: '진행중' }), policy, NOW), null);
  assert.equal(grantEntryOf(doc({}, { workKind: '연장' }), policy, NOW), null);
  assert.equal(grantEntryOf(doc({}, { workStart: '' }), policy, NOW), null);
});

test('인정·지급 분 — 8시간 상한', () => {
  assert.equal(creditedHolidayMinutes(389), 389);
  assert.equal(creditedHolidayMinutes(600), 480);
  assert.equal(substituteGrantMinutes(390), 585);
  assert.equal(substituteGrantMinutes(480), 720);
  assert.equal(substituteGrantMinutes(600), 720);
  assert.equal(substituteGrantMinutes(0), 0);
  assert.equal(substituteGrantMinutes(-5), 0);
});

test('차감 줄 — 지급(+조정)과 같은 분을 음수로', () => {
  const g = grantEntryOf(doc(), policy, NOW)!;
  const r = revokeEntryOf(g, NOW);
  assert.equal(r.id, 'SHL-R-D1');
  assert.equal(r.kind, 'REVOKE');
  assert.equal(r.minutes, -720);
  assert.equal(r.sourceDocId, 'D1');
  assert.equal(revokeEntryOf(g, NOW, -135).minutes, -585);
});

test('대조 — 빠진 지급·차감만, 두 번 돌려도 그대로', () => {
  const docs = [doc(), doc({ id: 'D2', status: '취소완료' }), doc({ id: 'D3', status: '취소완료' }), doc({ id: 'D4', status: '반려' })];
  const g2 = grantEntryOf({ ...doc({ id: 'D2' }) }, policy, NOW)!; // D2 는 완료 때 지급됐고 그 뒤 취소
  const first = missingLedgerEntries(docs, [g2], policy, NOW);
  assert.deepEqual(first.map((e) => e.id).sort(), ['SHL-G-D1', 'SHL-R-D2']); // D3: 지급 없던 취소 → 아무것도
  assert.deepEqual(missingLedgerEntries(docs, [g2, ...first], policy, NOW), []);
});

const planDoc = (over: Record<string, unknown> = {}, fv: Record<string, unknown> = {}) => ({
  id: 'P1', docNo: 'AP-261201-001', docType: '휴일근무사전', status: '완료', drafterId: 'U1',
  fieldValues: { planDate: '2026-12-25', planHours: '4', planStart: '09:00', planEnd: '13:00', ...fv },
  ...over,
});

test('사전 신청서 — 결재 완료 때는 지급하지 않는다(근무 뒤 실제 근태로)', () => {
  assert.equal(isHolidayWorkDoc(planDoc()), true); // 2026-12-25 는 금요일(공휴일)
  assert.equal(isHolidayWorkDoc(planDoc({}, { planDate: '' })), false);
  assert.equal(grantEntryOf(planDoc(), policy, NOW), null);
  assert.deepEqual(missingLedgerEntries([planDoc()], [], policy, NOW), []);
});

test('사전 신청서 실제 근무 지급 — 389분 → 583분, 600분 → 720분(8시간까지)', () => {
  const g = actualGrantEntryOf(planDoc(), 389, NOW)!;
  assert.equal(g.id, 'SHL-G-P1');
  assert.equal(g.kind, 'GRANT');
  assert.equal(g.workDate, '2026-12-25');
  assert.equal(g.workMinutes, 389);
  assert.equal(g.minutes, 583);
  assert.equal(g.expiresOn, '2027-12-25');
  assert.equal(g.createdBy, '시스템');
  assert.equal(g.note, '사전 신청 · 실제 근무 6시간 29분');
  const capped = actualGrantEntryOf(planDoc(), 600, NOW, { by: '관리자' })!;
  assert.equal(capped.minutes, 720);
  assert.equal(capped.createdBy, '관리자');
  assert.equal(capped.note, '사전 신청 · 실제 근무 10시간(8시간까지 인정)');
  assert.equal(actualGrantEntryOf(planDoc(), 0, NOW), null);
  assert.equal(actualGrantEntryOf(doc(), 300, NOW), null); // 사후 신청서는 대상 아님
});

test('예전 규칙 지급 조정 — 720(예정) → 실제 390분이면 -135, 상한 넘으면 0', () => {
  const old: SubstituteLedgerEntry = { ...actualGrantEntryOf(planDoc(), 480, NOW)!, note: PLAN_ESTIMATE_NOTE };
  const a = adjustEntryOf(old, 390, NOW);
  assert.equal(a.id, 'SHL-A-P1');
  assert.equal(a.kind, 'ADJUST');
  assert.equal(a.minutes, -135);
  assert.equal(a.sourceDocId, 'P1');
  assert.equal(adjustEntryOf(old, 540, NOW).minutes, 0);
  const r = allocateSubstitute([old, a], 0, 0, '2026-12-26');
  assert.equal(r.totalMin, 585);
});

test('사전 신청서 지급 상태 — 근무 전·대기·지급·취소, 같은 날 다른 문서 지급', () => {
  const today = '2026-12-26';
  const pre = planDoc();
  assert.equal(planGrantStateOf(pre, [], '2026-12-25'), 'BEFORE_WORK');
  assert.equal(planGrantStateOf(pre, [], today), 'WAITING');
  const grant = actualGrantEntryOf(pre, 389, NOW)!;
  assert.equal(planGrantStateOf(pre, [grant], today), 'GRANTED');
  const old = { ...grant, note: PLAN_ESTIMATE_NOTE };
  assert.equal(planGrantStateOf(pre, [old], today), 'WAITING'); // 예정 시간 지급은 조정 전까지 대기
  assert.equal(planGrantStateOf(pre, [old, adjustEntryOf(old, 389, NOW)], today), 'GRANTED');
  assert.equal(planGrantStateOf({ ...pre, status: '취소완료' }, [], today), 'CANCELLED');
  const post = grantEntryOf(doc({ id: 'D9' }, { workDate: '2026-12-25' }), policy, NOW)!;
  assert.equal(planGrantStateOf(pre, [post], today), 'GRANTED');
  assert.deepEqual(pendingPlanDocs([pre, planDoc({ id: 'P2', status: '진행중' })], [], today).map((p) => [p.doc.id, p.state]), [['P1', 'WAITING']]);
});

test('같은 사람·같은 근무일은 한 번만 지급 — 실제 근무 지급이 있으면 사후 신청서는 건너뜀, 취소되면 사후로 지급', () => {
  const pre = planDoc({}, { planDate: '2026-11-08' });
  const post = doc();
  const preGrant = actualGrantEntryOf(pre, 389, NOW)!;
  assert.deepEqual(missingLedgerEntries([pre, post], [preGrant], policy, NOW), []);
  // 다른 사람·다른 날은 따로 지급
  assert.equal(missingLedgerEntries([doc({ drafterId: 'U2' })], [preGrant], policy, NOW).length, 1);
  // 사전 문서가 취소되어 차감까지 들어갔으면 사후 문서로 지급
  const revoked = [preGrant, revokeEntryOf(preGrant, NOW)];
  assert.deepEqual(missingLedgerEntries([{ ...pre, status: '취소완료' }, post], revoked, policy, NOW).map((e) => e.id), ['SHL-G-D1']);
  // 취소완료로 넘어오면 차감은 조정까지 포함
  const old = { ...actualGrantEntryOf(pre, 480, NOW)!, note: PLAN_ESTIMATE_NOTE };
  const adj = adjustEntryOf(old, 390, NOW);
  assert.equal(missingLedgerEntries([{ ...pre, status: '취소완료' }], [old, adj], policy, NOW)[0].minutes, -585);
});

test('사용 분 — 종일 480·반차 240·반반차 120', () => {
  assert.equal(substituteUseMinutes(1), 480);
  assert.equal(substituteUseMinutes(0.5), 240);
  assert.equal(substituteUseMinutes(0.25), 120);
  assert.equal(substituteUseMinutes(2), 960);
});

const g = (docId: string, workDate: string, minutes: number, expiresOn?: string): SubstituteLedgerEntry => ({
  id: `SHL-G-${docId}`, userId: 'U1', kind: 'GRANT', minutes, sourceDocId: docId, sourceDocNo: '', workDate,
  expiresOn: expiresOn ?? `${Number(workDate.slice(0, 4)) + 1}${workDate.slice(4)}`, workMinutes: Math.round(minutes / 1.5), createdAt: NOW, createdBy: '', note: '',
});

test('선입선출 — 오래된 지급부터, 만료·취소 제외, 잔여·만료 임박', () => {
  const entries = [
    g('B', '2026-10-04', 600),
    g('A', '2026-09-06', 300),
    g('OLD', '2025-01-05', 480, '2026-01-05'), // 만료
    g('C', '2026-11-08', 765),
    { ...g('C', '2026-11-08', 765), id: 'SHL-R-C', kind: 'REVOKE' as const, minutes: -765 }, // 취소
  ];
  const r = allocateSubstitute(entries, 480, 240, '2026-11-13');
  assert.equal(r.totalMin, 900);
  assert.equal(r.usedMin, 480);
  assert.equal(r.pendingMin, 240);
  assert.equal(r.remainingMin, 180);
  const by = new Map(r.detailList.map((d) => [d.entry.sourceDocId, d]));
  assert.equal(by.get('A')!.usedMin, 300);
  assert.equal(by.get('A')!.status, 'USED');
  assert.equal(by.get('B')!.usedMin, 180);
  assert.equal(by.get('B')!.pendingMin, 240);
  assert.equal(by.get('OLD')!.status, 'EXPIRED');
  assert.equal(by.get('C')!.status, 'REVOKED');
  assert.equal(by.get('C')!.netMin, 0);
  assert.deepEqual(r.detailList.map((d) => d.entry.sourceDocId), ['C', 'B', 'A', 'OLD']); // 최근 근무일 먼저(표시용)
  assert.equal(allocateSubstitute([g('X', '2025-11-20', 480)], 0, 0, '2026-11-13').expiringSoonCount, 1);
});

test('시간 표시', () => {
  assert.equal(formatMinutes(765), '12시간 45분');
  assert.equal(formatMinutes(480), '8시간');
  assert.equal(formatMinutes(30), '30분');
  assert.equal(formatMinutes(0), '0시간');
  assert.equal(formatMinutes(-90), '-1시간 30분');
});
