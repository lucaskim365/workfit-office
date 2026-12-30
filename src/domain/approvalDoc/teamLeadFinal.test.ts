import assert from 'node:assert/strict';
import test from 'node:test';
import type { ApprovalStep } from './schema';
import { canSeeCcBox, isTeamLeadFinalDoc, lastApprovedStep } from './teamLeadFinal';

const step = (seq: number, approverId: string, over: Partial<ApprovalStep> = {}): ApprovalStep => ({
  seq, parallelGroup: null, executionType: 'sequential', kind: '결재', approverId, delegatedFromId: null,
  decision: '승인', decidedAt: '2026-12-01T00:00:00Z', comment: '', ...over,
});
const titles: Record<string, string> = { T1: '팀장', E1: '임원', M1: '팀원', S1: '소장', H1: '본부장' };
const titleOf = (id: string) => titles[id];

test('수신참조함은 손승원 상무이사(U003)만', () => {
  assert.equal(canSeeCcBox('U003'), true);
  assert.equal(canSeeCcBox('U001'), false);
  assert.equal(canSeeCcBox(undefined), false);
});

test('팀장 전결 — 완료이고 마지막 승인자가 팀장', () => {
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'M1'), step(2, 'T1')] }, titleOf), true);
  // 팀장 다음에 임원이 승인했으면 아님
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'T1'), step(2, 'E1')] }, titleOf), false);
  // 결재가 끝나지 않았으면 아님
  assert.equal(isTeamLeadFinalDoc({ status: '진행중', steps: [step(1, 'T1')] }, titleOf), false);
});

test('소장도 팀장 전결로 본다 — 본부장은 아니다', () => {
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'M1'), step(2, 'S1')] }, titleOf), true);
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'M1', { approverTitle: '소장' })] }, titleOf), true);
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'T1'), step(2, 'H1')] }, titleOf), false);
});

test('승인 때 남긴 직책이 먼저 — 지금 직책이 바뀌어도 그때 팀장이면 팀장 전결', () => {
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'E1', { approverTitle: '팀장' })] }, titleOf), true);
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'T1', { approverTitle: '' })] }, titleOf), false);
});

test('예전 전결 — 팀장이 전결하고 뒤 칸이 승인 안 됐으면 팀장 전결, 합의·참조는 마지막 승인자로 치지 않는다', () => {
  const doc = { status: '완료' as const, steps: [step(1, 'T1', { kind: '전결' }), step(2, 'E1', { decision: '대기', decidedAt: null })] };
  assert.equal(lastApprovedStep(doc)?.approverId, 'T1');
  assert.equal(isTeamLeadFinalDoc(doc, titleOf), true);
  assert.equal(isTeamLeadFinalDoc({ status: '완료', steps: [step(1, 'T1'), step(2, 'E1', { kind: '합의' })] }, titleOf), true);
});
