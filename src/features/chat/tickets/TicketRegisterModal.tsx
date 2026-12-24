import { MOBILE_FRAME } from '@/shared/ui/mobileFrame';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ChatMessage } from '@/domain/chatMessage/schema';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import type { ChatTicket } from '@/domain/chatTicket/schema';
import { isImportant, ticketTextOf, type TicketEdit } from '@/domain/chatTicket/rules';
import { useUsers } from '@/features/user/useUsers';
import { ticketToday, useEditTicket, useRegisterTicket } from './useChatTickets';

/** 'YYYY-MM-DD' + n일 */
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** 다가오는 금요일 — 월~목은 이번 주, 금·토·일은 다음 주(금요일 당일은 '오늘' 단추가 있다) */
function nextFriday(day: string): { label: string; value: string } {
  const dow = new Date(`${day}T00:00:00`).getDay();
  return dow >= 1 && dow <= 4
    ? { label: '이번 주 금요일', value: addDays(day, 5 - dow) }
    : { label: '다음 주 금요일', value: addDays(day, (12 - dow) % 7 || 7) };
}

const LABEL = 'mb-1 block text-[0.71875rem] font-semibold text-ink2';

/**
 * 받는 사람·기한·중요 표시 고르기 — 업무로 등록·업무 수정 창과, 업무 메시지를 고치는 편집기 아래 칸(RichEditBox)이 같이 쓴다.
 * ticket 을 주면 지금 업무 값에서 시작한다.
 */
export function useTicketFields({ message, ticket, room, me }: { message?: ChatMessage; ticket?: ChatTicket; room?: ChatRoom; me: string }) {
  const { data: users = [] } = useUsers();
  const today = ticketToday();
  const members = useMemo(() => room?.members ?? [], [room]);
  /** 이미 완료한 사람 — 수정 창에서 뺄 수 없다 */
  const locked = useMemo(() => new Set(ticket?.doneIds ?? []), [ticket]);
  // 미리 고르기 — 1:1 방이면 상대, 아니면 메시지에서 @멘션한 이 방 참여자
  const [assignees, setAssignees] = useState<string[]>(() =>
    ticket ? ticket.assigneeIds : room?.type === 'direct' ? members.filter((id) => id !== me) : (message?.mentions ?? []).filter((id) => id !== me && members.includes(id)),
  );
  const [due, setDue] = useState(ticket?.due ?? '');

  // 받는 사람 후보 — 이 방 참여자(재직자) 중 나를 뺀 사람. 나에게 보내는 업무는 없다.
  // 수정 창에서는 지금 받는 사람도 넣는다(방을 나갔어도 — 그대로 두거나 뺄 수 있게)
  const people = useMemo(() => {
    const now = ticket?.assigneeIds ?? [];
    return [...new Set([...members, ...now])]
      .filter((id) => id !== me)
      .map((id) => users.find((u) => u.id === id))
      .filter((u): u is NonNullable<typeof u> => !!u && (u.status !== '미사용' || now.includes(u.id)))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [members, ticket, users, me]);

  // 미리 고른 사람 중 후보에 없는 사람(퇴사 등)은 뺀다 — 화면에 안 보이는 사람이 받는 사람으로 들어가지 않게
  // 수정 창에서는 지금 받는 사람을 명단에 없어도(숨긴 계정 등) 그대로 둔다 — 기한만 고쳤는데 사람이 빠지지 않게
  const hidden = useMemo(() => (ticket?.assigneeIds ?? []).filter((id) => !people.some((u) => u.id === id)), [ticket, people]);
  const picked = useMemo(() => [...hidden, ...assignees.filter((id) => people.some((u) => u.id === id))], [assignees, people, hidden]);
  const [important, setImportant] = useState(() => !!ticket && isImportant(ticket));
  const toggle = (id: string) => { if (!locked.has(id)) setAssignees((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])); };
  // 전체 — 모두 골라져 있으면 전체에게 보낸 업무로 등록한다(한 명이라도 빼면 고른 사람에게만)
  const all = people.length > 1 && people.every((u) => assignees.includes(u.id));
  const toggleAll = () => setAssignees(all ? [...locked] : people.map((u) => u.id));
  const quickDues = [{ label: '오늘', value: today }, { label: '내일', value: addDays(today, 1) }, nextFriday(today)];
  /** 업무 수정으로 저장할 값 — 중요 표시를 그대로 두면 예전 등급(긴급·높음)도 그대로 */
  const editChange = (): TicketEdit => ({ assigneeIds: picked, due, prio: important ? (ticket && isImportant(ticket) ? ticket.prio : 'high') : 'normal' });
  /** 처음 값에서 바뀌었나(업무 수정) */
  const changed = !!ticket && (due !== ticket.due || important !== isImportant(ticket) || picked.length !== ticket.assigneeIds.length || picked.some((id) => !ticket.assigneeIds.includes(id)));
  return { ticket, room, people, picked, assignees, locked, all, toggle, toggleAll, due, setDue, quickDues, important, setImportant, today, editChange, changed };
}
export type TicketFields = ReturnType<typeof useTicketFields>;

/** 받는 사람·기한·중요 표시 칸 — compact: 편집기 아래에 붙이는 작은 모양 */
export function TicketFieldsView({ f, compact = false }: { f: TicketFields; compact?: boolean }) {
  const { ticket, room, people, picked, assignees, locked, all, toggle, toggleAll, due, setDue, quickDues, important, setImportant, today } = f;
  const label = compact ? 'mb-0.5 block text-[0.65625rem] font-semibold text-ink2' : LABEL;
  const chip = compact ? 'px-2 py-0.5 text-[0.6875rem]' : 'px-2.5 py-1 text-[0.75rem]';
  return (
    <>
        <fieldset className={compact ? 'mb-1.5' : 'mb-3'}>
          <legend className={label}>
            받는 사람 {picked.length > 0 && <span className="font-normal text-[#2279ac]">{all ? `전체 ${picked.length}명` : `${picked.length}명`}</span>}
          </legend>
          <div className={`flex flex-wrap gap-1.5 overflow-y-auto ${compact ? 'max-h-24' : 'max-h-36'}`}>
            {people.length > 1 && (
              <button
                type="button"
                aria-pressed={all}
                onClick={toggleAll}
                className={`rounded-full border ${chip} font-bold ${all ? 'border-[#2279ac] bg-[#2279ac] text-white' : 'border-[#4ea8de] bg-white text-[#2279ac] hover:bg-[#f2f8fc]'}`}
              >
                전체
              </button>
            )}
            {people.map((u) => {
              const on = assignees.includes(u.id);
              const done = locked.has(u.id);
              return (
                <button
                  key={u.id}
                  type="button"
                  aria-pressed={on}
                  disabled={done}
                  title={done ? '이미 완료한 사람은 뺄 수 없습니다' : undefined}
                  onClick={() => toggle(u.id)}
                  className={`rounded-full border ${chip} font-semibold ${done ? 'border-[#a9dcbc] bg-[#d9f2e2] text-[#2e7d4f]' : on ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-border bg-white text-ink2 hover:bg-panel-alt'}`}
                >
                  {done && '✓ '}{u.name}
                </button>
              );
            })}
          </div>
          {ticket && !room && <p className="mt-1.5 text-[0.6875rem] text-ink3">나간 방의 업무라 새 사람은 넣을 수 없습니다.</p>}
        </fieldset>

        <div className={compact ? 'mb-1.5' : 'mb-4'}>
          <span className={label}>기한 <span className="font-normal text-ink3">(선택)</span></span>
          <div className="flex flex-wrap items-center gap-1.5">
            {quickDues.map((q) => (
              <button
                key={q.label}
                type="button"
                aria-pressed={due === q.value}
                onClick={() => setDue(due === q.value ? '' : q.value)}
                className={`rounded-lg border px-2 py-1 text-[0.71875rem] font-semibold ${due === q.value ? 'border-[#4ea8de] bg-[#e3f2fb] text-[#2279ac]' : 'border-border text-ink2 hover:bg-panel-alt'}`}
              >
                {q.label}
              </button>
            ))}
            <input
              type="date"
              value={due}
              min={ticket ? undefined : today}
              onChange={(e) => setDue(e.target.value)}
              aria-label="기한 날짜"
              className="rounded-lg border border-border-hi bg-panel px-2 py-1 text-[0.75rem] text-ink outline-none focus:border-[#4ea8de]"
            />
          </div>
        </div>

        <label className={`flex cursor-pointer items-center gap-2 text-ink2 ${compact ? 'mb-0.5 text-[0.6875rem]' : 'mb-4 text-[0.78125rem]'}`}>
          <input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} className="h-4 w-4 accent-[#e0483b]" />
          <span><b className="text-[#e0483b]">중요</b> 업무로 표시{!compact && <span className="text-ink3"> — 같은 기한 안에서 먼저, 빨간 글자로 보입니다</span>}</span>
        </label>

    </>
  );
}

/**
 * 업무로 등록 창 — 내가 보낸 메시지를 업무로 지정한다. 메시지 글이 그대로 업무 내용이 되고,
 * 여기서는 받는 사람(이 방 참여자, 또는 전체)과 기한만 고른다. 메시지에서 @멘션한 사람은 미리 골라 둔다. PC는 가운데 창, 휴대폰은 아래에서 올라오는 창.
 * ticket 을 주면 업무 수정 창 — 등록한 사람이 기한·받는 사람·중요 표시를 바꾼다. 이미 완료한 사람은 뺄 수 없고,
 * 내가 나간 방의 업무(room 없음)는 지금 받는 사람 안에서만 고친다(새 사람을 넣을 수 없다).
 */
export function TicketRegisterModal({
  message,
  ticket,
  room,
  me,
  meName,
  variant,
  onClose,
}: {
  /** 업무로 등록할 메시지 — 새로 등록할 때 */
  message?: ChatMessage;
  /** 고칠 업무 — 주면 수정 창 */
  ticket?: ChatTicket;
  /** 그 대화방 — 내가 나간 방의 업무를 고칠 때는 없다 */
  room?: ChatRoom;
  me: string;
  meName: string;
  variant: 'dialog' | 'sheet';
  onClose: () => void;
}) {
  const register = useRegisterTicket();
  const edit = useEditTicket();
  const busy = register.isPending || edit.isPending;
  const f = useTicketFields({ message, ticket, room, me });
  const { picked, all, due, important } = f;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  const { title, body } = ticket ?? (message ? ticketTextOf(message) : { title: '', body: '' });

  const submit = async () => {
    if (busy) return;
    if (!picked.length) {
      window.alert('받는 사람을 한 명 이상 골라 주세요.');
      return;
    }
    try {
      if (ticket) {
        await edit.mutateAsync({ id: ticket.id, change: f.editChange(), actor: { id: me, name: meName } });
      } else if (message) {
        await register.mutateAsync({ messageId: message.id, assigneeIds: picked, toAll: all, due, prio: important ? 'high' : 'normal', issuer: { id: me, name: meName } });
      }
      onClose();
    } catch (e) {
      window.alert(`${ticket ? '업무를 고치지 못했습니다' : '업무로 등록하지 못했습니다'}: ${(e as Error)?.message || e}`);
    }
  };

  const sheet = variant === 'sheet';
  return createPortal(
    <div
      className={`fixed inset-0 z-[999999] flex bg-black/40 ${sheet ? 'flex-col items-center justify-end' : 'items-center justify-center p-4'}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ticket ? '업무 수정' : '업무로 등록'}
        className={`max-h-[92dvh] w-full overflow-y-auto bg-panel px-5 pt-4 shadow-xl ${sheet ? `${MOBILE_FRAME} rounded-t-2xl` : 'max-w-md rounded-xl'}`}
        style={{ paddingBottom: sheet ? 'calc(1rem + env(safe-area-inset-bottom))' : '1rem' }}
      >
        <div className="mb-3 text-[0.9375rem] font-bold text-ink">{ticket ? '업무 수정' : '업무로 등록'}</div>

        <div className="mb-3">
          <span className={LABEL}>
            {ticket ? '업무 내용' : '내가 보낸 메시지'}
            {ticket && <span className="ml-1.5 font-normal text-ink3">- 업무 내용 수정은 채팅방 안에서 해주세요.</span>}
          </span>
          <p className="line-clamp-4 whitespace-pre-wrap break-words rounded-lg border-l-[3px] border-[#4ea8de] bg-[#f4f9fc] px-3 py-2 text-[0.78125rem] leading-relaxed text-ink">
            {body || title}
          </p>
        </div>

        <TicketFieldsView f={f} />

        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-semibold text-ink2 hover:bg-panel-alt disabled:opacity-50">
            취소
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-bold text-white disabled:opacity-50"
            style={{ background: '#4ea8de' }}
          >
            {ticket ? (busy ? '저장하는 중…' : '저장') : busy ? '등록하는 중…' : '업무로 등록'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
