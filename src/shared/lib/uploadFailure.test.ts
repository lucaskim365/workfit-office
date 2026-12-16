import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uploadFailMessage } from './uploadFailure';

const MB = 1024 * 1024;
const base = { online: true, bytes: 23.4 * MB } as const;

test('인터넷이 끊겨 있으면 단계와 상관없이 연결 안내', () => {
  assert.match(uploadFailMessage({ ...base, step: 'put', online: false }), /인터넷 연결이 끊겨/);
  assert.match(uploadFailMessage({ ...base, step: 'sign', online: false, status: 401 }), /인터넷 연결이 끊겨/);
});

test('주소 받기 단계 — 401 은 로그인 만료, 응답 없음은 서버 연결 불가, 그 밖은 코드 표시', () => {
  assert.match(uploadFailMessage({ ...base, step: 'sign', status: 401 }), /로그인이 만료/);
  assert.match(uploadFailMessage({ ...base, step: 'sign' }), /파일 서버에 연결할 수 없어요/);
  assert.match(uploadFailMessage({ ...base, step: 'sign', status: 500 }), /코드 500/);
});

test('보내기 단계 — 응답 없이 실패한 큰 파일은 크기 문제로 추정(크기 표시), 작은 파일은 연결 끊김', () => {
  assert.match(uploadFailMessage({ ...base, step: 'put' }), /파일\(23\.4MB\)이 너무 커서 파일 서버가 받지 않은 것 같아요/);
  assert.match(uploadFailMessage({ ...base, step: 'put', bytes: 2 * MB }), /올리는 중에 연결이 끊겼어요/);
});

test('보내기 단계 — 413 을 읽을 수 있으면 확정 문구, 다른 코드는 거절 + 코드', () => {
  assert.match(uploadFailMessage({ ...base, step: 'put', status: 413 }), /너무 커서 파일 서버가 받지 않았어요/);
  assert.match(uploadFailMessage({ ...base, step: 'put', status: 403 }), /거절했어요 \(코드 403\)/);
});
