import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalDocRepo } from '@/data/approvalDoc/approvalDoc.repo';
import { parseSheet } from '@/lib/sheet/core';
import { stackReport, teamSheet } from '@/domain/weeklyMeeting/engine';
import { WEEKLY_REPORT_DOC_TYPE, WeeklyReportPartialError, WeeklySheetConflictError, weeklyMeetingRepo } from './weeklyMeeting.repo';

const A = { id: 'U-A', name: '가' };
const B = { id: 'U-B', name: '나' };
const WEEK = '2026-12-28';

test('팀 표는 주 × 부서마다 따로 저장된다 — 다른 팀·다른 주의 표를 건드리지 않는다', async () => {
  const one = teamSheet(WEEK);
  one.rows[1][one.cols[0]] = '1팀 일';
  await weeklyMeetingRepo.saveSheet({ weekStart: WEEK, deptId: 'D1', deptName: '1팀', sheet: one, baseUpdatedAt: '' }, A);
  await weeklyMeetingRepo.saveSheet({ weekStart: WEEK, deptId: 'D2', deptName: '2팀', sheet: teamSheet(WEEK), baseUpdatedAt: '' }, B);
  await weeklyMeetingRepo.saveSheet({ weekStart: '2027-01-04', deptId: 'D1', deptName: '1팀', sheet: teamSheet('2027-01-04'), baseUpdatedAt: '' }, B);

  const list = await weeklyMeetingRepo.listSheets(WEEK);
  assert.deepEqual(list.map((s) => s.deptId).sort(), ['D1', 'D2']);
  const d1 = list.find((s) => s.deptId === 'D1')!;
  assert.equal(d1.updatedByName, '가');
  const sheet = parseSheet(d1.sheet)!;
  assert.equal(sheet.rows[1][sheet.cols[0]], '1팀 일');
});

test('그사이 다른 사람이 저장한 표는 덮어쓰지 않고 알린다 — 덮어쓰기를 고르면 저장', async () => {
  const first = await weeklyMeetingRepo.saveSheet({ weekStart: WEEK, deptId: 'D9', deptName: '9팀', sheet: teamSheet(WEEK), baseUpdatedAt: '' }, A);
  // 처음 쓰는 줄 알고('') 저장하려는 사람
  await assert.rejects(
    weeklyMeetingRepo.saveSheet({ weekStart: WEEK, deptId: 'D9', deptName: '9팀', sheet: teamSheet(WEEK), baseUpdatedAt: '' }, B),
    WeeklySheetConflictError,
  );
  // 본 시각이 맞으면 저장
  const mine = teamSheet(WEEK);
  mine.rows[1][mine.cols[1]] = '다음 주';
  await weeklyMeetingRepo.saveSheet({ weekStart: WEEK, deptId: 'D9', deptName: '9팀', sheet: mine, baseUpdatedAt: first.updatedAt, force: false }, B);
  // 덮어쓰기
  await weeklyMeetingRepo.saveSheet({ weekStart: WEEK, deptId: 'D9', deptName: '9팀', sheet: teamSheet(WEEK), baseUpdatedAt: 'old', force: true }, A);
  const saved = (await weeklyMeetingRepo.listSheets(WEEK)).find((s) => s.deptId === 'D9')!;
  assert.equal(saved.updatedByName, '가');
});

test('결재에 올리면 표 사본을 담은 문서가 만들어지고 본인 결재로 바로 끝난다 — 참조자는 결재선에 참조로', async () => {
  assert.equal(await weeklyMeetingRepo.getReport(WEEK), null);
  const t = teamSheet(WEEK);
  t.rows[1][t.cols[0]] = '이번 주 한 일';
  const report = await weeklyMeetingRepo.submitReport({ weekStart: WEEK, sheet: stackReport([{ title: '1팀', sheet: t }]), approverId: null, referenceId: 'U-CEO', drafterDept: '본부' }, A);

  const doc = (await approvalDocRepo.get(report.docId))!;
  assert.equal(doc.status, '완료');
  assert.equal(doc.docType, WEEKLY_REPORT_DOC_TYPE);
  assert.equal(doc.title, '주간업무보고 (12/28~1/1)');
  assert.equal(doc.drafterId, 'U-A');
  assert.deepEqual(doc.steps.map((s) => [s.kind, s.approverId, s.decision]), [
    ['결재', 'U-A', '승인'],
    ['참조', 'U-CEO', '대기'],
  ]);
  assert.equal(doc.fieldValues.__formVersion, '주간업무보고@v1');
  assert.equal(doc.fieldValues.__generated, true);
  // 팀장급만 보는 내용 — 올린 사람 부서의 부서 문서함에 나오지 않게 비공개
  assert.equal(doc.visibility, '비공개');
  const own = parseSheet(doc.fieldValues.__sheet)!;
  assert.equal(own.rows[0][own.cols[0]], '1팀');
  assert.equal(own.rows[2][own.cols[0]], '이번 주 한 일');

  assert.equal((await weeklyMeetingRepo.getReport(WEEK))?.docId, report.docId);
});

test('결재할 사람을 정하면 그 사람의 결재를 기다린다 — 올린 사람이 승인하지 않는다', async () => {
  const week = '2027-03-01';
  const report = await weeklyMeetingRepo.submitReport({ weekStart: week, sheet: stackReport([{ title: '1팀', sheet: teamSheet(week) }]), approverId: 'U-CEO', referenceId: 'U-VC', drafterDept: '본부' }, A);
  const doc = (await approvalDocRepo.get(report.docId))!;
  assert.notEqual(doc.status, '완료');
  assert.deepEqual(doc.steps.map((s) => [s.kind, s.approverId, s.decision]), [
    ['결재', 'U-CEO', '대기'],
    ['참조', 'U-VC', '대기'],
  ]);
  assert.equal((await weeklyMeetingRepo.getReport(week))?.docId, report.docId);
});

test('참조자가 없으면 결재선에 본인만 — 다시 올리면 그 주의 기록이 새 문서로 바뀐다', async () => {
  const week = '2027-01-04';
  const first = await weeklyMeetingRepo.submitReport({ weekStart: week, sheet: stackReport([{ title: '1팀', sheet: teamSheet(week) }]), approverId: null, referenceId: null, drafterDept: '' }, A);
  const doc = (await approvalDocRepo.get(first.docId))!;
  assert.equal(doc.steps.length, 1);
  assert.equal(doc.status, '완료');
  const second = await weeklyMeetingRepo.submitReport({ weekStart: week, sheet: stackReport([{ title: '1팀', sheet: teamSheet(week) }]), approverId: null, referenceId: null, drafterDept: '' }, B);
  assert.notEqual(second.docId, first.docId);
  assert.equal((await weeklyMeetingRepo.getReport(week))?.docId, second.docId);
});

test('문서를 만든 뒤 멈추면 문서 번호와 멈춘 단계를 알린다 — 그 주의 기록은 남기지 않는다', async () => {
  const week = '2027-02-01';
  const sheet = stackReport([{ title: '1팀', sheet: teamSheet(week) }]);
  const original = approvalDocRepo.approve;
  approvalDocRepo.approve = async () => {
    throw new Error('끊김');
  };
  try {
    await assert.rejects(
      () => weeklyMeetingRepo.submitReport({ weekStart: week, sheet, approverId: null, referenceId: null, drafterDept: '1팀' }, A),
      (e: unknown) => {
        assert.ok(e instanceof WeeklyReportPartialError);
        assert.equal(e.stage, 'approve');
        assert.equal(e.message, '끊김');
        return true;
      },
    );
  } finally {
    approvalDocRepo.approve = original;
  }
  assert.equal(await weeklyMeetingRepo.getReport(week), null);
});

test('저장할 때마다 저장 기록이 한 줄씩 쌓인다 — 덮어쓴 뒤에도 앞서 저장된 내용이 남는다', async () => {
  const week = '2027-03-01';
  const first = await weeklyMeetingRepo.saveSheet({ weekStart: week, deptId: 'D1', deptName: '1팀', sheet: teamSheet(week, { left: '원래 글', right: '' }), baseUpdatedAt: '' }, A);
  await weeklyMeetingRepo.saveSheet({ weekStart: week, deptId: 'D1', deptName: '1팀', sheet: teamSheet(week), baseUpdatedAt: first.updatedAt, force: true }, B);

  const logs = await weeklyMeetingRepo.listLogs(week);
  assert.equal(logs.length, 2);
  assert.deepEqual(logs.map((l) => l.savedByName).sort(), ['가', '나']);
  const mine = logs.find((l) => l.savedBy === A.id)!;
  const sheet = parseSheet(mine.sheet)!;
  assert.equal(sheet.rows[1][sheet.cols[0]], '원래 글');
});
