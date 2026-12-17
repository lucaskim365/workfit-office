import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { observeServerTime, resetServerClock, serverClockOffsetMs, serverNowMs } from './serverClock';
import { localIsoOf } from './datetime';

const T = Date.parse('2026-12-17T02:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

beforeEach(() => resetServerClock());

test('아직 못 쟀으면 기기 시계 그대로', () => {
  assert.equal(serverClockOffsetMs(), 0);
  assert.equal(serverNowMs(T), T);
});

test('기기 시계가 3초 느리면 3초 더한다 — 보낸 때와 받은 때의 가운데를 서버 시각과 견준다', () => {
  // 기기 기준 T 에 보내 T+200 에 받음, 서버는 그 가운데(T+100)에 썼고 서버 시계는 3초 앞
  observeServerTime(iso(T + 100 + 3000), T, T + 200);
  assert.equal(serverClockOffsetMs(), 3000);
  assert.equal(serverNowMs(T + 5000), T + 8000);
});

test('가장 빨랐던 응답의 값을 쓰고, 너무 느린 응답·잘못된 값은 버린다', () => {
  observeServerTime(iso(T + 400 + 3000), T, T + 2000); // 느린 응답 — 오차 큼(가운데 기준 2400)
  observeServerTime(iso(T + 50 + 3000), T, T + 100); // 빠른 응답
  assert.equal(serverClockOffsetMs(), 3000);
  observeServerTime(iso(T + 9999), T, T + 5000); // 3초 넘게 걸림 — 버림
  observeServerTime('not a date', T, T + 10);
  observeServerTime(undefined, T, T + 10);
  assert.equal(serverClockOffsetMs(), 3000);
});

test('최근 값만 본다 — 기기 시계가 도중에 맞춰지면 따라간다', () => {
  observeServerTime(iso(T + 5 + 3000), T, T + 10); // 예전: 3초 느림, 아주 빠른 응답
  for (let i = 0; i < 8; i++) observeServerTime(iso(T + 50), T, T + 100); // 그 뒤로는 차이 없음
  assert.equal(serverClockOffsetMs(), 0);
});

test('기기 시계가 갑자기 바뀌면 다음 한 번으로 바로 따라간다 — 옛 값이 더 빠른 응답이었어도', () => {
  observeServerTime(iso(T + 5 + 3000), T, T + 10); // 3초 느림, 아주 빠른 응답
  observeServerTime(iso(T + 100), T, T + 200); // 시계를 맞춘 뒤: 차이 없음, 느린 응답
  assert.equal(serverClockOffsetMs(), 0);
});

test('오차 범위 안의 흔들림은 시계가 바뀐 것으로 보지 않는다 — 더 빠른 응답의 값을 지킨다', () => {
  observeServerTime(iso(T + 10 + 3000), T, T + 20);
  observeServerTime(iso(T + 400 + 3000), T, T + 600); // 느린 응답이라 100ms 어긋나 보임
  assert.equal(serverClockOffsetMs(), 3000);
});

test('저장 형식 — 초 단위 로컬 시각 문자열', () => {
  const d = new Date(2026, 11, 17, 9, 5, 7, 900);
  assert.equal(localIsoOf(d.getTime()), '2026-12-17T09:05:07');
});
