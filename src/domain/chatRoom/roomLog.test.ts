import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeRoomLog, roomLogChanges } from './roomLog';

const room = { name: '가나_K방산', type: 'project' as const, photoUrl: '', bizPart: 'BCT-KD', projectNo: '', bizYear: '2026', plId: 'U1', midPlId: '', devPlId: 'U3' };
const names = { person: (id: string) => ({ U1: '홍길동', U2: '김철수', U3: '이영희' })[id] ?? '알 수 없음', bizPart: (id: string) => ({ 'BCT-KD': '부처협업 · K방산', 'BCT-GOV': '정부일반' })[id] ?? '' };

test('변경 기록 — 실제로 바뀐 칸만, 정해 둔 순서로', () => {
  assert.deepEqual(roomLogChanges(room, {}), []);
  assert.deepEqual(roomLogChanges(room, { name: '가나_K방산', bizYear: '2026' }), [], '같은 값을 다시 적은 것은 빼기');
  assert.deepEqual(roomLogChanges(room, { plId: 'U2', name: '가나_조선해양', bizYear: '2027' }), [
    { field: 'name', from: '가나_K방산', to: '가나_조선해양' },
    { field: 'bizYear', from: '2026', to: '2027' },
    { field: 'lead', from: 'U1', to: 'U2' },
  ]);
});

test('변경 기록 — 한 줄로 읽기', () => {
  const line = (fields: Parameters<typeof roomLogChanges>[1]) => describeRoomLog({ changes: roomLogChanges(room, fields) }, names);
  assert.equal(line({ name: '가나_조선해양' }), "방 이름 '가나_K방산' → '가나_조선해양'");
  assert.equal(line({ plId: 'U2', midPlId: 'U1', devPlId: '' }), '총괄PL 홍길동 → 김철수 · PL 홍길동 지정 · 개발PL 이영희 해제');
  assert.equal(line({ bizPart: 'BCT-GOV', projectNo: 'RS-2027-001' }), '사업구분 부처협업 · K방산 → 정부일반 · 과제번호 RS-2027-001');
  assert.equal(line({ bizPart: '', bizYear: '' }), '사업구분 지움 · 사업 연도 지움');
  assert.equal(line({ type: 'group' }), '일반 대화방으로 바꿈');
  assert.equal(line({ photoUrl: 'a.jpg' }), '방 사진 넣음');
  assert.equal(describeRoomLog({ changes: roomLogChanges({ ...room, photoUrl: 'a.jpg' }, { photoUrl: 'b.jpg' }) }, names), '방 사진 바꿈');
  assert.equal(describeRoomLog({ changes: roomLogChanges({ ...room, photoUrl: 'a.jpg' }, { photoUrl: '' }) }, names), '방 사진 지움');
  assert.equal(describeRoomLog({ changes: roomLogChanges(room, { plId: 'GONE' }) }, names), '총괄PL 홍길동 → 알 수 없음', '퇴사 등으로 못 찾는 사람');
});
