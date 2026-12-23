import assert from 'node:assert/strict';
import test from 'node:test';
import { hangulStartsWith } from './hangulPrefix';

test('초성·글자·치는 중인 글자로 이름 앞부분 맞추기', () => {
  assert.ok(hangulStartsWith('신지웅', 'ㅅ'));
  assert.ok(hangulStartsWith('신지웅', '신'));
  assert.ok(hangulStartsWith('신지웅', '시'), '신을 치는 중');
  assert.ok(hangulStartsWith('신지웅', 'ㅅㅈ'), '초성끼리');
  assert.ok(hangulStartsWith('신지웅', '신지'));
  assert.ok(hangulStartsWith('신지웅', '신ㅈ'));
  assert.ok(!hangulStartsWith('손승원', '신'));
  assert.ok(!hangulStartsWith('신지웅', '지'), '앞부분만');
  assert.ok(!hangulStartsWith('시영', '신'), '받침까지 친 글자는 그대로');
  assert.ok(!hangulStartsWith('신지웅', '시ㅈ'), '중간 글자는 치는 중으로 보지 않는다');
  assert.ok(hangulStartsWith('Kim', 'ki'));
  assert.ok(!hangulStartsWith('신', ''));
});

test('초성을 이어 쳐 겹자음으로 합쳐진 것도 풀어서 맞춘다', () => {
  assert.ok(hangulStartsWith('김승기', 'ㄳㄱ'), 'ㄱㅅㄱ');
  assert.ok(hangulStartsWith('김승기', 'ㄳ'));
  assert.ok(hangulStartsWith('봉선종', 'ㅄㅈ'), 'ㅂㅅㅈ');
  assert.ok(hangulStartsWith('이범석', 'ㅇㅄ'));
  assert.ok(hangulStartsWith('나지현', 'ㄵㅎ'));
  assert.ok(!hangulStartsWith('김기승', 'ㄳ'));
  assert.ok(!hangulStartsWith('김승', 'ㄳㄱ'), '친 글이 이름보다 길면 아니다');
});
