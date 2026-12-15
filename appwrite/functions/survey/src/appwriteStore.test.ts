import test from 'node:test';
import assert from 'node:assert/strict';
import { forgetDirectory, rememberDirectory } from './appwriteStore';

test('명부는 기억 시간 안에 한 번만 읽고, 동시에 온 요청도 한 번만 읽는다', async () => {
  forgetDirectory();
  let reads = 0;
  const load = async () => { reads += 1; return [{ id: 'a' }]; };
  const [a, b] = await Promise.all([rememberDirectory('k', load, 1000), rememberDirectory('k', load, 1000)]);
  assert.deepEqual(a, [{ id: 'a' }]);
  assert.equal(a, b);
  await rememberDirectory('k', load, 1000 + 59_000);
  assert.equal(reads, 1, '1분 안에는 다시 읽지 않음');
  await rememberDirectory('k', load, 1000 + 60_000);
  assert.equal(reads, 2, '1분이 지나면 다시 읽음');
});

test('읽기가 실패하면 기억하지 않고 다음 요청이 다시 읽는다', async () => {
  forgetDirectory();
  let reads = 0;
  await assert.rejects(rememberDirectory('k', async () => { reads += 1; throw new Error('멈춤'); }, 0));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(await rememberDirectory('k', async () => { reads += 1; return [1]; }, 1), [1]);
  assert.equal(reads, 2);
});
