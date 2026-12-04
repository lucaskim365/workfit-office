import assert from 'node:assert/strict';
import test from 'node:test';
import { createCallTurn } from './callTurn';

const STUCK = new Error('stuck');
const isStuck = (error: unknown) => error === STUCK;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('한 번에 하나만 보낸다 — 앞 호출이 끝나야 다음 것이 시작', async () => {
  const inTurn = createCallTurn(isStuck);
  const started: string[] = [];
  let releaseA!: () => void;
  const a = inTurn(() => { started.push('a'); return new Promise<string>((resolve) => { releaseA = () => resolve('A'); }); });
  const b = inTurn(async () => { started.push('b'); return 'B'; });
  await tick();
  assert.deepEqual(started, ['a']);
  releaseA();
  assert.deepEqual(await Promise.all([a, b]), ['A', 'B']);
  assert.deepEqual(started, ['a', 'b']);
});

test('보통 오류는 다음 호출을 막지 않는다', async () => {
  const inTurn = createCallTurn(isStuck);
  const a = inTurn(async () => { throw new Error('forbidden'); });
  const b = inTurn(async () => 'B');
  await assert.rejects(a, /forbidden/);
  assert.equal(await b, 'B');
});

test('서버가 막혀 실패하면 줄 서 있던 호출은 보내지 않고, 그 뒤 새 호출은 보낸다', async () => {
  const inTurn = createCallTurn(isStuck);
  let sent = 0;
  const a = inTurn(async () => { sent++; throw STUCK; });
  const b = inTurn(async () => { sent++; return 'B'; });
  const c = inTurn(async () => { sent++; return 'C'; });
  await assert.rejects(a, (error) => error === STUCK);
  await assert.rejects(b, (error) => error === STUCK);
  await assert.rejects(c, (error) => error === STUCK);
  assert.equal(sent, 1);
  assert.equal(await inTurn(async () => { sent++; return 'D'; }), 'D');
  assert.equal(sent, 2);
});
