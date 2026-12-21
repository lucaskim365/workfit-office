import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doneAtOf, doneStamp, dueGroupOf, pendingAssignees, hasDone, isPending, progressOf, registerBlock, ticketActions, ticketTextOf, dueLabel, inBox, isImportant, isOverdue, sortTickets } from './rules';
import type { ChatTicket } from './schema';

const t = (over: Partial<ChatTicket> = {}): ChatTicket => ({
  id: 'TK1',
  roomId: 'RM-1',
  messageId: '',
  title: '견적 정리',
  body: '',
  issuerId: 'BOSS',
  assigneeIds: ['A', 'B'],
  toAll: false,
  doneIds: [],
  doneAts: [],
  due: '',
  prio: 'normal',
  status: 'open',
  createdAt: '2026-12-18T09:00:00',
  updatedAt: '',
  updatedBy: '',
  doneAt: '',
  doneBy: '',
  linkRef: '',
  ...over,
});

test('누를 수 있는 것 — 받는 사람은 저마다 완료 한 번, 등록한 사람은 취소, 끝난 것은 되돌리지 않음', () => {
  assert.deepEqual(ticketActions(t(), 'A'), ['done']);
  assert.deepEqual(ticketActions(t({ doneIds: ['A'] }), 'A'), [], '이미 완료를 눌렀다');
  assert.deepEqual(ticketActions(t({ doneIds: ['A'] }), 'B'), ['done'], '다른 받는 사람은 아직');
  assert.deepEqual(ticketActions(t(), 'BOSS'), ['canceled']);
  assert.deepEqual(ticketActions(t({ status: 'done' }), 'A'), []);
  assert.deepEqual(ticketActions(t({ status: 'done' }), 'BOSS'), []);
  assert.deepEqual(ticketActions(t({ status: 'canceled' }), 'BOSS'), []);
  assert.deepEqual(ticketActions(t(), 'OTHER'), [], '다른 참여자는 보기만');
});

test('누가 처리했나 — 사람마다 완료, 몇 명 중 몇 명', () => {
  const one = t({ doneIds: ['A'] });
  assert.ok(hasDone(one, 'A'));
  assert.ok(!hasDone(one, 'B'));
  assert.deepEqual(progressOf(one), { done: 1, total: 2 });
  assert.deepEqual(progressOf(t({ status: 'done', doneIds: ['A'] })), { done: 2, total: 2 }, '완료된 업무는 모두 완료로');
  assert.ok(!isPending(one, 'received', 'A'), '나는 끝냈다');
  assert.ok(isPending(one, 'received', 'B'));
  assert.ok(isPending(one, 'issued', 'BOSS'), '보낸 사람에게는 아직 남은 업무');
});

test('기한 지남 — 끝나지 않은 것만', () => {
  assert.ok(isOverdue(t({ due: '2026-12-17' }), '2026-12-18'));
  assert.ok(!isOverdue(t({ due: '2026-12-18' }), '2026-12-18'), '오늘까지는 아직');
  assert.ok(!isOverdue(t({ due: '2026-12-17', status: 'done' }), '2026-12-18'));
  assert.ok(!isOverdue(t(), '2026-12-18'), '기한 없음');
});

test('모아보기 — 받은 업무·보낸 업무', () => {
  assert.ok(inBox(t(), 'received', 'A'));
  assert.ok(!inBox(t(), 'received', 'BOSS'));
  assert.ok(inBox(t(), 'issued', 'BOSS'));
});

test('늘어놓는 순서 — 기한 지남 → 긴급 → 기한 가까운 순 → 끝난 것은 뒤', () => {
  const today = '2026-12-18';
  const list = [
    t({ id: 'done', status: 'done', updatedAt: '2026-12-18T10:00:00' }),
    t({ id: 'nodue' }),
    t({ id: 'soon', due: '2026-12-20' }),
    t({ id: 'later', due: '2026-12-30' }),
    t({ id: 'urgent', prio: 'urgent', due: '2026-12-31' }),
    t({ id: 'late', due: '2026-12-10' }),
  ];
  assert.deepEqual(sortTickets(list, today).map((x) => x.id), ['late', 'urgent', 'soon', 'later', 'nodue', 'done']);
});

test('기한 글자', () => {
  const today = '2026-12-18';
  assert.equal(dueLabel('', today), '');
  assert.equal(dueLabel('2026-12-16', today), '2일 지남');
  assert.equal(dueLabel('2026-12-18', today), '오늘까지');
  assert.equal(dueLabel('2026-12-19', today), '내일까지');
  assert.equal(dueLabel('2026-12-21', today), 'D-3');
  assert.equal(dueLabel('2027-01-15', today), '1/15까지');
});

test('업무로 등록 — 내가 쓴 메시지만, 안내 줄·지워진 메시지는 안 됨', () => {
  const m = { senderId: 'A', type: 'text' as const, deletedAt: undefined, text: '견적 정리', attachment: null };
  assert.equal(registerBlock(m, 'A'), null);
  assert.match(registerBlock(m, 'B') ?? '', /내가 보낸 메시지만/);
  assert.ok(registerBlock({ ...m, type: 'system' }, 'A'));
  assert.ok(registerBlock({ ...m, deletedAt: '2026-12-18T10:00:00' }, 'A'));
});

test('업무 글 — 짧은 한 줄은 제목만, 길거나 여러 줄이면 전체 글을 내용에, 글이 없으면 파일 이름', () => {
  assert.deepEqual(ticketTextOf({ type: 'text', text: '  견적  정리 ', attachment: null }), { title: '견적 정리', body: '' });
  const two = ticketTextOf({ type: 'text', text: '견적 정리\n내일까지', attachment: null });
  assert.equal(two.title, '견적 정리 내일까지');
  assert.equal(two.body, '견적 정리\n내일까지');
  const long = ticketTextOf({ type: 'text', text: '가'.repeat(300), attachment: null });
  assert.equal(long.title.length, 200);
  assert.equal(long.body.length, 300);
  assert.equal(ticketTextOf({ type: 'file', text: '', attachment: { name: '성적서.pdf' } as never }).title, '파일: 성적서.pdf');
});

test('기한 묶음과 재촉 대상', () => {
  const today = '2026-12-18';
  assert.equal(dueGroupOf('2026-12-17', today), 'late');
  assert.equal(dueGroupOf('2026-12-18', today), 'today');
  assert.equal(dueGroupOf('2026-12-25', today), 'week');
  assert.equal(dueGroupOf('2026-12-26', today), 'later');
  assert.equal(dueGroupOf('', today), 'later');
  assert.deepEqual(pendingAssignees(t({ doneIds: ['A'] })), ['B']);
  assert.deepEqual(pendingAssignees(t({ status: 'canceled' })), []);
});

test('중요 업무 — 보통이 아니면 중요(예전 긴급·높음 포함)', () => {
  assert.equal(isImportant({ prio: 'normal' }), false);
  assert.equal(isImportant({ prio: 'high' }), true);
  assert.equal(isImportant({ prio: 'urgent' }), true);
});

test('사람마다 완료한 시각 — 적힌 사람만, 없으면 빈 글자', () => {
  const doneAts = [doneStamp('A', '2026-12-16T09:00:00'), doneStamp('AB', '2026-12-17T10:00:00')];
  assert.equal(doneAtOf({ doneAts }, 'A'), '2026-12-16T09:00:00');
  assert.equal(doneAtOf({ doneAts }, 'AB'), '2026-12-17T10:00:00', '번호가 앞부분만 같은 사람과 섞이지 않는다');
  assert.equal(doneAtOf({ doneAts }, 'B'), '');
});

test('글과 함께 붙인 파일은 업무 글 끝에 이름을 덧붙인다 — 사진은 덧붙이지 않는다', () => {
  const att = (name: string, mime: string) => ({ name, mime }) as NonNullable<Parameters<typeof ticketTextOf>[0]['attachments']>[number];
  const got = ticketTextOf({ type: 'text', text: '견적서 검토해 주세요', attachment: null, attachments: [att('견적서.pdf', 'application/pdf'), att('a.png', 'image/png')] });
  assert.equal(got.body, '견적서 검토해 주세요\n📎 견적서.pdf');
  assert.equal(got.title, '견적서 검토해 주세요 📎 견적서.pdf');
  const only = ticketTextOf({ type: 'text', text: '📎 견적서.pdf', attachment: null, attachments: [att('견적서.pdf', 'application/pdf')] });
  assert.deepEqual(only, { title: '📎 견적서.pdf', body: '' }, '파일만 보낸 글은 그대로');
});
