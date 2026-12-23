import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeRoomLog, plannedRoomLogChanges, roomLogChangeParts, roomLogChanges } from './roomLog';

const room: Parameters<typeof roomLogChanges>[0] = { name: '가나_K방산', type: 'project', photoUrl: '', bizPart: 'BCT-KD', projectNo: '', bizYear: '2026', plId: 'U1', midPlId: '', devPlId: 'U3' };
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

test('저장 전 확인 — 고른 것을 실제로 바뀔 칸으로, 일반 대화방이 되면 과제 정보가 다 지워지는 것까지', () => {
  const planned = (change: Parameters<typeof plannedRoomLogChanges>[1], r = room) => describeRoomLog({ changes: plannedRoomLogChanges(r, change) }, names) || '(없음)';
  assert.equal(planned({}), '(없음)');
  assert.equal(planned({ pls: { mid: 'U2' }, year: '2027' }), '사업 연도 2026 → 2027 · PL 김철수 지정');
  assert.equal(planned({ pls: { mid: 'U1' } }), '총괄PL 홍길동 해제 · PL 홍길동 지정', '다른 역할로 옮기면 앞 역할은 비운다');
  assert.equal(planned({ kind: 'group' }), '일반 대화방으로 바꿈 · 사업구분 지움 · 사업 연도 지움 · 총괄PL 홍길동 해제 · 개발PL 이영희 해제');
  assert.equal(planned({ photo: 'set' }), '방 사진 넣음');
  assert.equal(planned({ photo: 'set' }, { ...room, photoUrl: 'a.jpg' }), '방 사진 바꿈');
  assert.equal(planned({ photo: 'cleared' }, { ...room, photoUrl: 'a.jpg' }), '방 사진 지움');
  assert.equal(planned({ kind: 'project', bizPart: 'BCT-GOV' }, { ...room, type: 'group', bizPart: '', bizYear: '', plId: '', devPlId: '' }), '과제방으로 바꿈 · 사업구분 정부일반');
});

test('변경 기록 — 과제 종료·다시 진행', () => {
  assert.equal(describeRoomLog({ changes: roomLogChanges(room, { endedAt: '2026-12-23T10:00:00' }) }, names), '과제 종료');
  assert.equal(describeRoomLog({ changes: roomLogChanges({ ...room, endedAt: '2026-12-23T10:00:00' }, { endedAt: '' }) }, names), '과제를 다시 진행 중으로 바꿈');
});

test('기록 한 칸을 무엇·예전 값·새 값으로 나눈다(화면용)', () => {
  const parts = (field: Parameters<typeof roomLogChangeParts>[0]['field'], from: string, to: string) => roomLogChangeParts({ field, from, to }, names);
  assert.deepEqual(parts('name', 'A', 'B'), { label: '방 이름', from: 'A', to: 'B', note: '' });
  assert.deepEqual(parts('type', 'group', 'project'), { label: '종류', from: '일반 대화방', to: '과제방', note: '' });
  assert.deepEqual(parts('lead', '', 'U1'), { label: '총괄PL', from: '', to: '홍길동', note: '' });
  assert.deepEqual(parts('mid', 'U1', 'U2'), { label: 'PL', from: '홍길동', to: '김철수', note: '' });
  assert.deepEqual(parts('dev', 'U3', ''), { label: '개발PL', from: '이영희', to: '', note: '해제' });
  assert.deepEqual(parts('bizPart', 'BCT-GOV', 'BCT-KD'), { label: '사업구분', from: '정부일반', to: '부처협업 · K방산', note: '' });
  assert.deepEqual(parts('bizYear', '2027', ''), { label: '사업 연도', from: '2027', to: '', note: '지움' });
  assert.deepEqual(parts('photo', '', 'u'), { label: '방 사진', from: '', to: '', note: '넣음' });
  assert.deepEqual(parts('ended', '', '2026-12-23T10:00:00'), { label: '과제', from: '', to: '', note: '종료' });
  assert.deepEqual(parts('ended', '2026-12-23T10:00:00', ''), { label: '과제', from: '', to: '', note: '다시 진행 중으로' });
});

test('기업명 — 바뀐 것만 기록하고, 일반 대화방이 되면 지운다', () => {
  const room = { name: 'A_K방산', type: 'project' as const, photoUrl: '', bizPart: '', projectNo: '', bizYear: '', plId: '', midPlId: '', devPlId: '', companyName: '' };
  assert.deepEqual(roomLogChanges(room, { companyName: '다우텔레콤' }), [{ field: 'company', from: '', to: '다우텔레콤' }]);
  assert.deepEqual(roomLogChanges({ ...room, companyName: '다우텔레콤' }, { companyName: '다우텔레콤' }), []);
  assert.equal(describeRoomLog({ changes: [{ field: 'company', from: 'A', to: 'B' }] }, names), '기업명 A → B');
  assert.deepEqual(roomLogChangeParts({ field: 'company', from: 'A', to: '' }, names), { label: '기업명', from: 'A', to: '', note: '지움' });
  assert.deepEqual(plannedRoomLogChanges({ ...room, companyName: '다우텔레콤' }, { kind: 'group' }).map((c) => c.field), ['type', 'company']);
});
