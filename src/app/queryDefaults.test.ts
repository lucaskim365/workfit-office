import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { CommuteGatewayError } from '@/data/commute/commuteError';
import { applyQueryDefaults, commuteRetry, commuteRetryDelay, MASTER_STALE_MS } from './queryDefaults';

test('조직·기준 정보는 5분 동안 다시 받지 않는다', () => {
  const qc = new QueryClient();
  applyQueryDefaults(qc);
  for (const key of [['users', null], ['departments', null], ['employeeProfiles'], ['positions', null], ['jobTitles', null], ['departmentMembers'], ['roleGroups'], ['holidays', 2026], ['commonCodes', 'X']]) {
    assert.equal(qc.getQueryDefaults(key).staleTime, MASTER_STALE_MS, JSON.stringify(key));
  }
  assert.equal(MASTER_STALE_MS, 5 * 60_000);
});

test('그 밖의 데이터(메신저·결재 등)는 기본값 그대로', () => {
  const qc = new QueryClient();
  applyQueryDefaults(qc);
  assert.equal(qc.getQueryDefaults(['chatRooms']).staleTime, undefined);
  assert.equal(qc.getQueryDefaults(['approvalDocs']).staleTime, undefined);
});

test('근태 조회 재시도 — 잠깐의 실패만 세 번까지, 오래 붙잡힌 실패·권한 없음은 안 한다', () => {
  const qc = new QueryClient();
  applyQueryDefaults(qc);
  assert.equal(qc.getQueryDefaults(['commute', 'month', 1, '2026-12']).retry, commuteRetry);
  assert.equal(qc.getQueryDefaults(['commutePolicy']).retry, undefined);
  const busy = new CommuteGatewayError('BUSY', 'x');
  const quick = new CommuteGatewayError('UNAVAILABLE', 'x');
  assert.equal(commuteRetry(0, busy), true);
  assert.equal(commuteRetry(2, quick), true);
  assert.equal(commuteRetry(3, busy), false);
  assert.equal(commuteRetry(0, new CommuteGatewayError('UNAVAILABLE', 'x', { stuck: true })), false);
  assert.equal(commuteRetry(0, new CommuteGatewayError('FORBIDDEN', 'x')), false);
  assert.equal(commuteRetry(0, new Error('other')), false);
});

test('다시 묻기까지의 간격 — 1·2·4초 기준, 절반~1.5배', () => {
  assert.equal(commuteRetryDelay(0, () => 0), 500);
  assert.equal(commuteRetryDelay(0, () => 1), 1500);
  assert.equal(commuteRetryDelay(2, () => 0.5), 4000);
});
