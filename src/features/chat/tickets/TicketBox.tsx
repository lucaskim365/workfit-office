import { MOBILE_FRAME } from '@/shared/ui/mobileFrame';
import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import type { ChatTicket } from '@/domain/chatTicket/schema';
import {
  DUE_GROUPS,
  DUE_GROUP_LABEL,
  doneAtOf,
  dueGroupOf,
  inBox,
  isImportant,
  isPending,
  progressOf,
  sortTickets,
  type DueGroup,
  type TicketBox as Box,
} from '@/domain/chatTicket/rules';
import { useChatRooms } from '@/features/chat/useChatRooms';
import { useUsers } from '@/features/user/useUsers';
import { DueText, ImportantMark, PeopleStatus, monthDay, useTicketAction } from './TicketParts';
import { TicketRegisterModal } from './TicketRegisterModal';
import { ticketToday, useChatTickets } from './useChatTickets';

/** 끝난 업무를 한 번에 보이는 수 */
const CLOSED_PAGE = 30;
/** 고르는 칸(방·사람) 모양 */
const PICK = 'min-w-0 max-w-[11rem] rounded-lg border px-2 py-1 text-[0.71875rem] font-semibold outline-none';
const PICK_ON = 'border-[#4ea8de] bg-[#eaf5fc] text-[#2279ac]';
const PICK_OFF = 'border-border bg-white text-ink2';


/** 모아보기 범위 — 내가 받은 업무 / 내가 보낸 업무 */
export type TicketScope = Box;

const SCOPE_LABEL: Record<TicketScope, string> = { received: '받은 업무', issued: '보낸 업무' };

/** 방 이름 — 1:1 방은 상대 이름 */
/** 방 거르기에서 '나간 방'들을 한데 묶는 값 */
const LEFT_ROOMS = '__left';

function roomLabel(room: ChatRoom | undefined, me: string, nameOf: (id: string) => string): string {
  if (!room) return '나간 방';
  if (room.type === 'direct') return `${nameOf(room.members.find((m) => m !== me) ?? '') || room.name}님과의 대화`;
  if (room.type === 'self') return '나와의 채팅';
  return room.name;
}

/** 업무 단추에 띄우는 수 — 내가 받은 업무 중 남은 것(roomId 를 주면 그 방 것만) */
export function useOpenTicketCount(me: string, roomId?: string): number {
  const { data: tickets = [] } = useChatTickets();
  return tickets.filter((t) => (!roomId || t.roomId === roomId) && inBox(t, 'received', me) && isPending(t, 'received', me)).length;
}

/** 처음 열 탭 — 받은 업무에 남은 것이 없고 보낸 업무에 남은 것이 있으면 보낸 업무(지시를 주로 하는 사람) */
export function useDefaultTicketScope(me: string): TicketScope {
  const { data: tickets = [] } = useChatTickets();
  const left = (box: Box) => tickets.some((t) => inBox(t, box, me) && isPending(t, box, me));
  return !left('received') && left('issued') ? 'issued' : 'received';
}

/**
 * 업무 모아보기 본문 — 할 일 목록.
 * 남은 업무를 기한으로 묶어(기한 지남 → 오늘까지 → 이번 주 → 나중에) 위에서부터 하면 되게 하고, 끝난 업무는 맨 아래에 접어 둔다.
 * 받은 업무: 왼쪽 동그라미를 누르면 완료. 보낸 업무: 왼쪽에 몇 명이 했는지(2/5), 아래에 사람별 체크, 취소.
 * 줄을 누르면 그 대화로 간다. howTo: 업무가 하나도 없을 때 보이는 만드는 방법 한 줄.
 */
function TicketList({
  me,
  meName,
  scope,
  onScope,
  onOpenMessage,
  onClose,
  howTo,
  roomId = '',
  onRoomId,
  tapMenu = false,
}: {
  me: string;
  meName: string;
  scope: TicketScope;
  onScope: (s: TicketScope) => void;
  /** 고른 대화방('' = 모든 방) — 대화방 안에서 열면 그 방부터 */
  roomId?: string;
  onRoomId: (id: string) => void;
  /** 휴대폰 — 카드를 누르면 바로 옮겨 가지 않고 고르는 창(대화에서 보기·완료·취소)을 띄운다 */
  tapMenu?: boolean;
  /** 업무가 등록된 메시지를 대화방에서 보기 */
  onOpenMessage: (roomId: string, messageId: string) => void;
  onClose: () => void;
  howTo: string;
}) {
  const { data: tickets = [], isLoading } = useChatTickets();
  const { data: rooms = [] } = useChatRooms(me);
  const { data: users = [] } = useUsers();
  /** 남은 업무 / 끝난 업무 — 끝난 업무는 최근에 끝난 순서로 조금씩(CLOSED_PAGE) 보인다 */
  const [showClosed, setShowClosedRaw] = useState(false);
  const [closedShown, setClosedShown] = useState(CLOSED_PAGE);
  const setShowClosed = (v: boolean) => { setShowClosedRaw(v); setClosedShown(CLOSED_PAGE); };
  const today = ticketToday();
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? '';
  const roomById = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  /** 고치는 중인 업무(보낸 업무의 기한·받는 사람) */
  const [editing, setEditing] = useState<ChatTicket | null>(null);

  // 방으로 거르기 — 이 탭에 업무가 있는 방만 고를 수 있다(수는 남은 업무). 고른 방에 업무가 없어져도 그 방은 남긴다
  // 나간 방(지운 방 포함)의 업무는 방마다 나누지 않고 '나간 방' 한 줄로 모은다(이름을 알 수 없어 구분이 안 된다)
  const roomKey = (t: ChatTicket) => (roomById.has(t.roomId) ? t.roomId : LEFT_ROOMS);
  const roomChoices = useMemo(() => {
    const left = new Map<string, number>();
    for (const t of tickets) if (inBox(t, scope, me)) left.set(roomKey(t), (left.get(roomKey(t)) ?? 0) + (isPending(t, scope, me) ? 1 : 0));
    if (roomId && !left.has(roomId)) left.set(roomId, 0);
    const label = (id: string) => roomLabel(rooms.find((r) => r.id === id), me, (u) => users.find((x) => x.id === u)?.name ?? '');
    return [...left].map(([id, n]) => ({ id, n, name: label(id) })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [tickets, rooms, users, me, scope, roomId]); // eslint-disable-line react-hooks/exhaustive-deps -- roomKey 는 rooms 에서 나온다
  const onlyHere = !!roomId;
  const inScope = (s: TicketScope) => tickets.filter((t) => inBox(t, s, me) && (!onlyHere || roomKey(t) === roomId));
  // 사람으로 거르기 — 보낸 업무는 받는 사람, 받은 업무는 보낸 사람. 수는 남은 업무
  // (보낸 업무: 그 사람이 아직 안 한 것 / 받은 업무: 그 사람이 보낸 것 중 내가 아직 안 한 것)
  const [person, setPerson] = useState('');
  const people = useMemo(() => {
    const left = new Map<string, number>();
    const add = (id: string, n: number) => left.set(id, (left.get(id) ?? 0) + n);
    for (const t of tickets) {
      if (!inBox(t, scope, me) || (onlyHere && roomKey(t) !== roomId)) continue;
      if (scope === 'received') add(t.issuerId, isPending(t, 'received', me) ? 1 : 0);
      else for (const id of t.assigneeIds) add(id, t.status === 'open' && !t.doneIds.includes(id) ? 1 : 0);
    }
    return [...left].map(([id, n]) => ({ id, n, name: users.find((u) => u.id === id)?.name || '알 수 없음' })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [tickets, users, me, scope, onlyHere, roomId, roomById]); // eslint-disable-line react-hooks/exhaustive-deps -- roomKey 는 roomById 에서 나온다
  const who = people.some((p) => p.id === person) ? person : '';
  const withWho = (t: ChatTicket) => !who || (scope === 'received' ? t.issuerId === who : t.assigneeIds.includes(who));
  const pending = (t: ChatTicket) => (who && scope === 'issued' ? t.status === 'open' && !t.doneIds.includes(who) : isPending(t, scope, me));
  const sorted = sortTickets(inScope(scope).filter(withWho), today, pending);
  const open = sorted.filter(pending);
  const closed = sorted.filter((t) => !pending(t));
  const groups = DUE_GROUPS.map((g) => ({ g, list: open.filter((t) => dueGroupOf(t.due, today) === g) })).filter((x) => x.list.length > 0);
  const row = (t: ChatTicket) => (
    <TicketRow
      key={t.id}
      ticket={t}
      scope={scope}
      me={me}
      meName={meName}
      today={today}
      pending={pending(t)}
      roomName={onlyHere ? '' : roomLabel(roomById.get(t.roomId), me, nameOf)}
      nameOf={nameOf}
      onOpenMessage={roomById.has(t.roomId) ? () => onOpenMessage(t.roomId, t.messageId) : undefined}
      onEdit={() => setEditing(t)}
      tapMenu={tapMenu}
    />
  );

  return (
    <>
      <header className="flex shrink-0 items-center gap-2 px-4 pt-3">
        <h2 className="flex-1 text-[0.9375rem] font-bold text-ink">업무</h2>
        <button type="button" onClick={onClose} aria-label="업무 창 닫기" title="닫기" className="grid h-7 w-7 place-items-center rounded-lg text-ink3 hover:bg-panel-alt">
          <X size={16} />
        </button>
      </header>
      <div className="flex shrink-0 gap-4 border-b border-border px-4 pt-1" role="tablist" aria-label="업무 범위">
        {(['received', 'issued'] as const).map((key) => {
          const on = scope === key;
          const n = inScope(key).filter((t) => isPending(t, key, me)).length;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => { onScope(key); setShowClosed(false); setPerson(''); }}
              className={`-mb-px flex items-center gap-1.5 border-b-2 pb-2 pt-1.5 text-[0.8125rem] font-bold ${on ? 'border-[#2279ac] text-ink' : 'border-transparent text-ink3 hover:text-ink2'}`}
            >
              {SCOPE_LABEL[key]}
              <span className={`tabular-nums ${on ? 'text-[#2279ac]' : 'text-ink3'}`}>{n}</span>
            </button>
          );
        })}
      </div>

      {/* 고르는 줄 — 방 · 사람 · 남은/끝난 업무 */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border px-4 py-2">
        <select
          value={roomId}
          onChange={(e) => { onRoomId(e.target.value); setShowClosed(showClosed); }}
          aria-label="대화방으로 거르기"
          className={`${PICK} ${roomId ? PICK_ON : PICK_OFF}`}
        >
          <option value="">모든 방</option>
          {roomChoices.map((r) => <option key={r.id} value={r.id}>{r.name}{r.n ? ` · 남은 ${r.n}` : ''}</option>)}
        </select>
        {people.length > 0 && (
          <select
            value={who}
            onChange={(e) => { setPerson(e.target.value); setShowClosed(showClosed); }}
            aria-label={scope === 'issued' ? '받는 사람으로 거르기' : '보낸 사람으로 거르기'}
            className={`${PICK} ${who ? PICK_ON : PICK_OFF}`}
          >
            <option value="">{scope === 'issued' ? '받는 사람 전체' : '보낸 사람 전체'}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.n ? ` · 남은 ${p.n}` : ''}</option>)}
          </select>
        )}
        <div className="ml-auto flex shrink-0 rounded-lg bg-panel-alt p-0.5 text-[0.71875rem] font-semibold" role="group" aria-label="남은 업무 / 끝난 업무">
          {([false, true] as const).map((v) => (
            <button
              key={String(v)}
              type="button"
              aria-pressed={showClosed === v}
              onClick={() => setShowClosed(v)}
              className={`rounded-md px-2.5 py-1 ${showClosed === v ? 'bg-white text-ink shadow-sm' : 'text-ink3 hover:text-ink2'}`}
            >
              {v ? '끝난 업무' : '남은 업무'} <span className="tabular-nums">{v ? closed.length : open.length}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-[#f3f5f8] pb-4">
        {isLoading ? (
          <p className="py-10 text-center text-[0.75rem] text-ink3">불러오는 중…</p>
        ) : showClosed ? (
          closed.length === 0 ? (
            <p className="px-6 py-10 text-center text-[0.8125rem] font-semibold text-ink2">끝난 업무가 없습니다</p>
          ) : (
            <>
              <ul className="pt-3">{closed.slice(0, closedShown).map(row)}</ul>
              {closed.length > closedShown && (
                <button
                  type="button"
                  onClick={() => setClosedShown((n) => n + CLOSED_PAGE)}
                  className="mx-auto mt-2 block rounded-lg border border-border bg-white px-4 py-1.5 text-[0.71875rem] font-semibold text-ink2 hover:border-[#4ea8de] hover:text-[#2279ac]"
                >
                  더 보기 ({closed.length - closedShown}건 남음)
                </button>
              )}
            </>
          )
        ) : (
          <>
            {open.length === 0 && (
              <div className="px-6 py-10 text-center">
                <p className="text-[0.8125rem] font-semibold text-ink2">{onlyHere ? '이 방에는 ' : ''}{scope === 'received' ? (who ? `${nameOf(who)}님이 보낸 남은 업무가 없습니다` : '남은 업무가 없습니다') : who ? `${nameOf(who)}님에게 보낸 남은 업무가 없습니다` : '끝나지 않은 업무가 없습니다'}</p>
                <p className="mt-1.5 text-[0.6875rem] leading-relaxed text-ink3">{howTo}</p>
              </div>
            )}
            {groups.map(({ g, list }) => (
              <section key={g} aria-label={DUE_GROUP_LABEL[g]}>
                <GroupHead group={g} count={list.length} />
                <ul>{list.map(row)}</ul>
              </section>
            ))}
          </>
        )}
      </div>
      {editing && (
        <TicketRegisterModal
          ticket={editing}
          room={roomById.get(editing.roomId)}
          me={me}
          meName={meName}
          variant={tapMenu ? 'sheet' : 'dialog'}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function GroupHead({ group, count }: { group: DueGroup; count: number }) {
  return (
    <h3 className={`flex items-baseline gap-1.5 px-4 pb-1.5 pt-3.5 text-[0.6875rem] font-bold ${group === 'late' ? 'text-[#e0483b]' : 'text-ink3'}`}>
      {DUE_GROUP_LABEL[group]} <span className="tabular-nums">{count}</span>
    </h3>
  );
}

/** 줄 맨 왼쪽 표시 — 받은 업무는 누르는 동그라미(완료), 보낸 업무는 몇 명이 했는지, 끝난 것은 체크·취소 표시 */
function RowMark({ ticket: t, scope, pending, onDone, busy }: { ticket: ChatTicket; scope: TicketScope; pending: boolean; onDone: () => void; busy: boolean }) {
  const box = 'mt-px grid h-[1.375rem] shrink-0 place-items-center';
  // 보낸 업무는 남은 것도 끝난 것도 '몇 명 중 몇 명' — 바탕색으로 나눈다(기다리는 중 노랑·몇 명 함 연두·모두 완료 초록·취소 회색)
  if (scope === 'issued') {
    const { done, total } = progressOf(t);
    const tone =
      t.status === 'canceled' ? 'bg-[#eef0f4] text-ink3 line-through'
      : t.status === 'done' ? 'bg-[#2e9e5b] text-white'
      : done > 0 ? 'bg-[#e3f4e9] text-[#2e7d4f]'
      : 'bg-[#fff3dc] text-[#b26a00]';
    return (
      <span
        className={`${box} min-w-[2rem] rounded-md px-1 text-[0.65625rem] font-extrabold tabular-nums ${tone}`}
        title={t.status === 'canceled' ? `취소 — ${total}명 중 ${done}명 완료` : `${total}명 중 ${done}명 완료`}
      >
        {done}/{total}
      </span>
    );
  }
  // 받은 업무는 동그라미 — 남은 것은 누르면 완료, 끝난 것은 체크(완료)·X(취소)
  if (!pending) {
    return t.status === 'canceled' ? (
      <span className={`${box} w-[1.375rem] rounded-full bg-[#eef0f4] text-ink3`} title="취소"><X size={12} strokeWidth={3} aria-hidden /></span>
    ) : (
      <span className={`${box} w-[1.375rem] rounded-full bg-[#2e9e5b] text-white`} title="완료"><Check size={12} strokeWidth={3.5} aria-hidden /></span>
    );
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onDone}
      aria-label={`완료: ${t.title}`}
      title="완료"
      className={`${box} group/done w-[1.375rem] rounded-full border-[1.5px] border-[#9fb3c4] text-transparent hover:border-[#2e9e5b] hover:bg-[#e3f4e9] hover:text-[#2e9e5b] disabled:opacity-50`}
    >
      <Check size={12} strokeWidth={3.5} aria-hidden />
    </button>
  );
}

/**
 * 업무 한 줄 — [표시] 내용 … 기한 / 그 아래 작은 글자.
 * 받은 업무: 보낸 사람 · 대화방. 보낸 업무: 받는 사람별 체크(누가 했는지), 대화방, 취소.
 * 내용을 누르면 그 대화로 간다.
 */
function TicketRow({
  ticket: t,
  scope,
  me,
  meName,
  today,
  pending,
  roomName,
  nameOf,
  onOpenMessage,
  onEdit,
  tapMenu = false,
}: {
  ticket: ChatTicket;
  scope: TicketScope;
  me: string;
  meName: string;
  today: string;
  pending: boolean;
  roomName: string;
  nameOf: (id: string) => string;
  onOpenMessage?: () => void;
  /** 기한·받는 사람 고치기 — 내가 보낸 끝나지 않은 업무에만 단추가 보인다 */
  onEdit: () => void;
  tapMenu?: boolean;
}) {
  const { run, busy, can } = useTicketAction(t, me, meName);
  const canEdit = t.issuerId === me && t.status === 'open';
  const [menu, setMenu] = useState(false);
  /** PC — 카드를 누르면 긴 글을 다 펼치고 [대화에서 보기]·[업무 수정]·[업무 취소]를 보인다(휴대폰은 고르는 창에서 다 보인다) */
  const [expanded, setExpanded] = useState(false);
  const menuItems: SheetItem[] = [];
  if (onOpenMessage) menuItems.push({ label: '대화에서 보기', onClick: onOpenMessage });
  if (can('done')) menuItems.push({ label: '완료', onClick: () => void run('done') });
  if (canEdit) menuItems.push({ label: '업무 수정', onClick: onEdit });
  if (can('canceled')) menuItems.push({ label: '업무 취소', danger: true, onClick: () => void run('canceled') });
  const who = (id: string) => (id === me ? '나' : nameOf(id) || '알 수 없음');
  // 중요 업무 — 줄 바탕을 옅은 빨강으로(남은 것만)
  const important = pending && isImportant(t);
  // 카드 어디를 눌러도 — 휴대폰은 고르는 창, PC 는 제자리에서 펼친다(긴 글 전체 + 대화에서 보기·업무 수정·업무 취소).
  // 왼쪽 완료 동그라미와 그 밖의 단추는 따로 눌리고, 글자를 끌어 고르는 중(복사)에는 펼치지 않는다
  const openCard = (e: ReactMouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button:not([data-card-toggle]), a')) return;
    if (tapMenu) setMenu(true);
    else if (!window.getSelection()?.toString()) setExpanded((v) => !v);
  };
  const openMenu = tapMenu ? (menuItems.length > 0 ? openCard : undefined) : openCard;
  // 끝난 업무 — 언제 끝났는지(모두 완료한 날·취소한 날)와 언제 보냈는지/받았는지
  // 받은 업무는 내가 완료한 날(다른 사람이 아직이어도), 보낸 업무는 모두 완료한 날
  const myDone = scope === 'received' ? doneAtOf(t, me) : '';
  const closedAt = pending ? '' : t.status === 'canceled' ? `${monthDay(t.updatedAt)} 취소` : myDone || t.status === 'done' ? `${monthDay(myDone || t.doneAt)} 완료` : '';
  const sentAt = pending ? '' : `${monthDay(t.createdAt)} ${scope === 'received' ? '받음' : '보냄'}`;
  return (
    <li
      onClick={openMenu}
      className={`mx-3 mb-1.5 flex gap-2.5 rounded-xl border px-3 py-2 shadow-[0_1px_2px_rgba(16,24,48,0.06)] ${openMenu ? (tapMenu ? 'cursor-pointer active:brightness-95' : 'cursor-pointer hover:border-[#c9d3e0]') : ''} ${
        important ? 'border-[#f3c4bf] bg-[#fff1f0]' : pending ? 'border-[#e3e8ef] bg-white' : 'border-[#e3e8ef] bg-white/70'
      }`}
    >
      {/* 왼쪽 칸 — 표시(완료 동그라미·2/5) 아래에 중요 */}
      <div className="flex w-8 shrink-0 flex-col items-center gap-1" onClick={pending && scope === 'received' ? (e) => e.stopPropagation() : undefined}>
        <RowMark ticket={t} scope={scope} pending={pending} busy={busy} onDone={() => void run('done')} />
        {important && <ImportantMark ticket={t} className="text-[0.625rem]" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <button
            type="button"
            data-card-toggle
            disabled={tapMenu && menuItems.length === 0}
            aria-expanded={tapMenu ? undefined : expanded}
            title={tapMenu ? undefined : expanded ? '접기' : '전체 내용 보기'}
            className={`min-w-0 flex-1 text-left text-[0.78125rem] leading-snug whitespace-pre-wrap break-words ${expanded ? '' : 'line-clamp-2'} ${pending ? 'font-semibold text-ink' : 'text-ink3'} ${t.status === 'canceled' ? 'line-through' : ''} ${tapMenu ? '' : 'cursor-pointer hover:text-[#2279ac]'}`}
          >
            {t.body || t.title}
          </button>
          {pending && t.due && <span className="mt-px shrink-0 text-[0.6875rem] text-ink3"><DueText ticket={t} today={today} /></span>}
          {closedAt.trim().includes(' ') && <span className="mt-px shrink-0 text-[0.6875rem] tabular-nums text-ink3">{closedAt}</span>}
        </div>
        {/* 아랫줄 하나 — 보낸 업무(남은 것): 사람별 체크 · 방 / 그 밖: 보낸 사람(받는 사람) · 방 */}
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.6875rem] text-ink3">
          {scope === 'issued' && pending && <PeopleStatus ticket={t} nameOf={who} />}
          <span className="min-w-0 flex-1 truncate">
            {[scope === 'received' ? who(t.issuerId) : pending ? '' : t.toAll ? `전체 ${t.assigneeIds.length}명` : t.assigneeIds.map(who).join(', '), roomName, sentAt.trim().includes(' ') ? sentAt : ''].filter(Boolean).join(' · ')}
          </span>
        </div>
        {expanded && !tapMenu && (
          <div className="mt-1.5 flex items-center gap-2 border-t border-[#e3e8ef] pt-1.5 text-[0.6875rem]">
            {onOpenMessage ? (
              <button type="button" onClick={onOpenMessage} className="rounded-md border border-border bg-white px-2 py-0.5 font-semibold text-[#2279ac] hover:border-[#4ea8de]">
                대화에서 보기
              </button>
            ) : (
              <span className="text-ink3">나간 방의 업무라 대화로 갈 수 없습니다</span>
            )}
            {scope === 'issued' && pending && canEdit && (
              <button type="button" disabled={busy} onClick={onEdit} className="rounded-md border border-border bg-white px-2 py-0.5 font-semibold text-[#2279ac] hover:border-[#4ea8de] disabled:opacity-60">
                업무 수정
              </button>
            )}
            {scope === 'issued' && pending && can('canceled') && (
              <button type="button" disabled={busy} onClick={() => void run('canceled')} className="rounded-md border border-border bg-white px-2 py-0.5 font-semibold text-ink3 hover:border-danger/40 hover:text-danger disabled:opacity-60">
                업무 취소
              </button>
            )}
            <button type="button" onClick={() => setExpanded(false)} className="ml-auto font-semibold text-ink3 hover:underline">접기</button>
          </div>
        )}
      </div>
      {menu && <TapSheet title={t.body || t.title} items={menuItems} onClose={() => setMenu(false)} />}
    </li>
  );
}

/** 휴대폰 업무 카드를 눌렀을 때 아래에서 올라오는 고르는 창 — 업무 창(z 999998) 위에 뜬다 */
type SheetItem = { label: string; danger?: boolean; onClick: () => void };

function TapSheet({ title, items, onClose }: { title: string; items: SheetItem[]; onClose: () => void }) {
  return createPortal(
    // 이 창은 카드 안에서 띄운다 — 누름이 카드까지 올라가 창이 다시 열리지 않게 여기서 멈춘다
    <div className="fixed inset-0 z-[999999] flex flex-col items-center justify-end bg-black/40" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div
        className={`w-[calc(100%-1rem)] overflow-hidden rounded-2xl bg-panel shadow-xl ${MOBILE_FRAME}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 업무 글 전체 — 길면 이 안에서만 스크롤 */}
        <div className="max-h-[45dvh] overflow-y-auto whitespace-pre-wrap break-words border-b border-border px-4 py-3 text-[0.8125rem] leading-relaxed text-ink">{title}</div>
        {items.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={() => { onClose(); a.onClick(); }}
            className={`block w-full border-b border-border px-4 py-3.5 text-center text-[0.875rem] font-semibold last:border-b-0 active:bg-panel-alt ${a.danger ? 'text-danger' : 'text-ink'}`}
          >
            {a.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={onClose}
        className={`mt-2 w-[calc(100%-1rem)] rounded-2xl bg-panel py-3.5 text-center text-[0.875rem] font-bold text-ink2 shadow-xl active:bg-panel-alt ${MOBILE_FRAME}`}
        style={{ marginBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}
      >
        닫기
      </button>
    </div>,
    document.body,
  );
}

/** PC 업무 창 너비(px) — 왼쪽 가장자리를 끌어 조절하고 이 PC 에 기억한다 */
const SIDE_W = 440;
const SIDE_W_MIN = 320;
const SIDE_W_MAX = 720;
const SIDE_W_KEY = 'wf.chat.ticketPaneWidth';
const clampSideW = (w: number) => Math.min(SIDE_W_MAX, Math.max(SIDE_W_MIN, Math.round(w)));
function savedSideW(): number {
  try {
    const n = Number(localStorage.getItem(SIDE_W_KEY));
    return n ? clampSideW(n) : SIDE_W;
  } catch {
    return SIDE_W;
  }
}

/** 메신저 패널의 화면 위치 — 끌어서 너비를 바꾸거나 창 크기가 바뀌어도 따라간다 */
function useAnchorRect(anchor: HTMLElement | null) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const read = () => setRect(anchor.getBoundingClientRect());
    read();
    const ro = new ResizeObserver(read);
    ro.observe(anchor);
    window.addEventListener('resize', read);
    // 패널이 밀려 들어오는 동안(transition)에도 따라가도록 잠깐 더 읽는다
    const t = window.setInterval(read, 100);
    const stop = window.setTimeout(() => window.clearInterval(t), 600);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', read);
      window.clearInterval(t);
      window.clearTimeout(stop);
    };
  }, [anchor]);
  return rect;
}

/**
 * PC 업무 창 — 메신저 패널 바로 왼쪽에 붙는 별도 창. 뒤를 어둡게 하지 않아 대화를 보면서 쓴다.
 * 왼쪽에 자리가 없으면(메신저만 띄운 창) 메신저 위에 겹쳐 연다.
 */
export function TicketSidePanel({
  anchor,
  ...props
}: {
  anchor: HTMLElement | null;
  me: string;
  meName: string;
  scope: TicketScope;
  onScope: (s: TicketScope) => void;
  onOpenMessage: (roomId: string, messageId: string) => void;
  onClose: () => void;
  roomId?: string;
  onRoomId: (id: string) => void;
}) {
  const rect = useAnchorRect(anchor);
  const { onClose } = props;
  useEffect(() => {
    // 등록 창 같은 다른 창이 위에 떠 있으면 그 창만 닫히게 둔다
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !document.querySelector('[role="dialog"][aria-modal="true"]')) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const [sideW, setSideW] = useState(savedSideW);
  if (!rect || rect.width === 0 || rect.left >= window.innerWidth) return null;
  const roomBeside = rect.left >= SIDE_W_MIN + 8;
  // 메신저 왼쪽에 남은 자리보다 넓어지지 않게
  const width = Math.min(sideW, rect.left - 8);
  const style: CSSProperties = roomBeside
    ? { top: rect.top, height: rect.height, left: rect.left - width, width }
    : { top: rect.top, height: rect.height, left: rect.left, width: rect.width };
  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const right = rect.left;
    let last = width;
    const move = (ev: PointerEvent) => { last = clampSideW(Math.min(right - ev.clientX, right - 8)); setSideW(last); };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      document.body.style.userSelect = '';
      try { localStorage.setItem(SIDE_W_KEY, String(last)); } catch { /* 저장 못 해도 이번에는 그 너비로 쓴다 */ }
    };
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };
  return createPortal(
    <section
      role="complementary"
      aria-label="업무"
      className={`fixed z-[72] flex flex-col bg-panel ${roomBeside ? 'border-r border-border shadow-[-0.75rem_0_2rem_rgba(16,24,48,0.18)]' : ''}`}
      style={style}
    >
      {roomBeside && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="업무 창 너비 조절"
          title="끌어서 너비 조절"
          onPointerDown={startResize}
          className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize hover:bg-[#4ea8de]/40"
        />
      )}
      <TicketList {...props} howTo="업무 만들기: 대화방에서 내가 보낸 메시지를 우클릭하고 '업무로 등록'을 누릅니다." />
    </section>,
    document.body,
  );
}

/**
 * 휴대폰 업무 창 — 화면 전체. 카드를 누르면 고르는 창(대화에서 보기·완료·취소).
 * room: 대화방 안에서 열었을 때 그 방 — [모든 방 | 이 방]을 보이고 이 방부터 연다.
 */
export function TicketBox({
  me,
  meName,
  room,
  onClose,
  onOpenMessage,
}: {
  me: string;
  meName: string;
  room?: ChatRoom | null;
  onClose: () => void;
  onOpenMessage: (roomId: string, messageId: string) => void;
}) {
  const [scope, setScope] = useState<TicketScope>(useDefaultTicketScope(me));
  const [roomId, setRoomId] = useState(room?.id ?? '');
  return createPortal(
    <section
      role="dialog"
      aria-modal="true"
      aria-label="업무"
      className="fixed inset-0 z-[999998] flex justify-center bg-black/10"
    >
      <div className={`flex h-full w-full flex-col bg-panel ${MOBILE_FRAME}`} style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <TicketList
        me={me}
        meName={meName}
        scope={scope}
        onScope={setScope}
        onOpenMessage={(roomId, messageId) => { onClose(); onOpenMessage(roomId, messageId); }}
        onClose={onClose}
        roomId={roomId}
        onRoomId={setRoomId}
        tapMenu
        howTo="업무 만들기: 대화방에서 내가 보낸 메시지를 길게 누르고 '업무로 등록'을 누릅니다."
      />
      </div>
    </section>,
    document.body,
  );
}
