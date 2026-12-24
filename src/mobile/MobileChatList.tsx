import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Pin, MessageSquare, ClipboardList, X, GripVertical } from 'lucide-react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useChatRooms, useUnreadCounts, useLeaveRoom, useOpenSelfRoom } from '@/features/chat/useChatRooms';
import { useHiddenRooms, unhideRooms } from '@/features/chat/hiddenRooms';
import { useHideRoom } from '@/features/chat/useHideRoom';
import { EndedFoldRow, useEndProject, useEndedFold } from '@/features/chat/EndedProjects';
import { useKeepScroll } from '@/features/chat/useKeepScroll';
import { usePinnedRooms, togglePinnedRoom, sortPinnedFirst } from '@/features/chat/pinnedRooms';
import { usePinDrag } from './usePinDrag';
import { ROOM_SORTS, setRoomSort, sortRooms, useRoomSort } from '@/features/chat/roomSort';
import { isSelfRoom } from '@/domain/chatRoom/selfRoom';
import { ROOM_FILTERS, hasRoomInfo, kindSwitchLabel, isEndedProject, isGroupLike, isProjectRoom, roomInfoAccess, projectAvatar, unreadByFilter } from '@/domain/chatRoom/roomKinds';
import { useChatDrafts, draftPreview } from '@/features/chat/chatDrafts';
import { useFailedOutboxRooms } from '@/features/chat/chatOutbox';
import { useMarkRead } from '@/features/chat/useChatThread';
import { usePrefetchChatThread } from '@/features/chat/useChatThread';
import { useUsers } from '@/features/user/useUsers';
import { getRoomDisplayName, fmtTime } from './chatUtils';
import { MobileActionSheet, type SheetAction } from './MobileActionSheet';
import { useAllUserPresences } from '@/features/userPresence/useUserPresence';
import { PresenceDot, PresenceBadge } from '@/features/userPresence/PresenceIndicator';
import { BirthdayMark } from '@/features/birthday/BirthdayProvider';
import { chatTextScaleStyle, useChatTextSize } from './chatTextSize';
import { roomThumbStyle, thumbCss } from '@/features/chat/avatarStyle';
import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { EditRoomInfoModal } from '@/features/chat/RoomInfoModal';
import { useAuthz } from '@/features/authz/useAuthz';
import { projectEmptyText } from '@/features/chat/ProjectFilterBar';
import { ActiveFilterLine, ProjectYearBar, RoomFilterButton, RoomFilterPanel, useRoomListFilter } from '@/features/chat/RoomListFilter';
import { NameSuggestMenu, useNameSuggest } from '@/features/chat/NameSuggest';
import { PersonSummaries, ProjectPeopleLine, useProjectSearch } from '@/features/chat/ProjectSearch';
import { RoomTag } from '@/features/chat/RoomTag';
import { TicketBox } from '@/features/chat/tickets/TicketBox';
import { useChatTickets } from '@/features/chat/tickets/useChatTickets';
import { inBox, isPending } from '@/domain/chatTicket/rules';
import { confirmDialog } from '@/shared/ui/dialog';

/** 모바일 채팅방 목록 — 검색·상대 이름·상단 고정·숨김·새 대화. */
export default function MobileChatList() {
  const { user } = useAuth();
  const nav = useNavigate();
  const me = user!.id;
  const { can: canAuthz } = useAuthz();
  const isAdmin = Boolean(canAuthz('messenger.manage'));
  /** 길게 눌러 [방 정보] 로 연 방 */
  const [infoRoomId, setInfoRoomId] = useState<string | null>(null);
  /** 방 정보 창을 [과제방으로 전환]·[일반 대화방으로 전환]으로 열었는지 */
  const [infoSwitch, setInfoSwitch] = useState(false);
  const textSize = useChatTextSize(me);
  const { data: rooms = [] } = useChatRooms(me);
  const failedRooms = useFailedOutboxRooms(me);
  const { data: unread = {} } = useUnreadCounts(me);
  const drafts = useChatDrafts(me);
  const prefetchThread = usePrefetchChatThread();
  const { data: users = [] } = useUsers();
  const presenceMap = useAllUserPresences();
  const [q, setQ] = useState('');
  const [sheetRoom, setSheetRoom] = useState<{ id: string; type: string } | null>(null);
  // 방을 길게 누르면(0.5초) 더보기 메뉴 — 손가락이 움직이면(스크롤) 취소. 메뉴를 띄운 누름은 방을 열지 않는다
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number; fired: boolean }>({ timer: null, x: 0, y: 0, fired: false });
  const pressEnd = () => {
    if (press.current.timer) clearTimeout(press.current.timer);
    press.current.timer = null;
  };
  const pressStart = (e: ReactPointerEvent, r: { id: string; type: string }) => {
    pressEnd();
    press.current = { ...press.current, x: e.clientX, y: e.clientY, fired: false };
    press.current.timer = setTimeout(() => {
      press.current.fired = true;
      setSheetRoom({ id: r.id, type: r.type });
    }, 500);
  };
  const pressMove = (e: ReactPointerEvent) => {
    if (Math.abs(e.clientX - press.current.x) > 10 || Math.abs(e.clientY - press.current.y) > 10) pressEnd();
  };
  const hiddenIds = useHiddenRooms(me);
  const shownRooms = rooms.filter((r) => !hiddenIds.includes(r.id) || (unread[r.id] ?? 0) > 0);
  const projectSearch = useProjectSearch(q, shownRooms);
  /** 내 업무 창 — 받은 업무 중 끝나지 않은 수를 단추에 */
  const [ticketBoxOpen, setTicketBoxOpen] = useState(false);
  const { data: allTickets = [] } = useChatTickets();
  const myOpenTickets = allTickets.filter((t) => inBox(t, 'received', me) && isPending(t, 'received', me)).length;
  // 숨긴 과제방만 있으면 칩을 보이지 않는다 / 마지막 과제방이 풀리면 [전체]로 돌아간다
  const hasProjectRooms = shownRooms.some(isProjectRoom);
  /** 목록 필터 — 보기(전체·대화·과제 탭) · 사람 · 종류 · 과제 조건. 검색창 오른쪽 [필터]로 연다(PC 와 같은 규칙) */
  const lf = useRoomListFilter(me, shownRooms, projectSearch, hasProjectRooms);
  /** 검색창 이름 자동완성 — 초성·앞글자로 내 대화방의 사람 추천 */
  const nameSuggest = useNameSuggest(q, setQ, shownRooms, me);
  const roomFilter = lf.tab;
  const filterUnread = useMemo(() => unreadByFilter(rooms, unread), [rooms, unread]);

  // 상단 고정 — 웹 메신저와 같은 저장소(features/chat/pinnedRooms)
  const pinnedIds = usePinnedRooms(me);
  /** 고정한 방의 손잡이를 잡고 끌어 순서 바꾸기 */
  const pinDrag = usePinDrag(me);
  /** 목록 정렬 — 최신순·안읽은순(고정한 방은 언제나 맨 위). PC 와 같은 저장 키 */
  const roomSort = useRoomSort(me);

  const leave = useLeaveRoom();

  const handleLeaveRoom = async (roomId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return;
    if (!(await confirmDialog(`'${room.name || '대화방'}' 방에서 나가시겠어요?\n대화 내용은 보존됩니다.`))) return;
    try {
      await leave.mutateAsync({ roomId, userId: me, userName: user?.name || '' });
      setSheetRoom(null);
    } catch (e) {
      window.alert('방을 나가는 도중 오류가 발생했습니다.');
    }
  };

  const togglePin = (roomId: string) => togglePinnedRoom(me, roomId);

  // PC 와 같이 묻는다 — 지워지는 것이 아니라 숨기는 것임을 알린다. 안 읽은 방은 먼저 읽으라고 알린다
  const hideRoomAsking = useHideRoom(me);
  // 방에 들어갔다 나와도 목록은 보던 자리에서(다른 메뉴에 갔다 오면 맨 위) — 표시는 대화방 화면이 한다
  const listScroll = useKeepScroll(`m-rooms-${me}`, rooms.length > 0);
  const hideRoom = (roomId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (room) hideRoomAsking(room, unread[roomId] ?? 0);
  };

  // 나와의 채팅 — 처음 누를 때 방을 만들고, 목록이 그 방을 받은 뒤 연다
  const openSelfRoom = useOpenSelfRoom();
  const openSelf = async () => {
    try {
      const id = await openSelfRoom.mutateAsync(me);
      unhideRooms(me, [id]);
      nav(`/m/room/${id}`);
    } catch {
      window.alert('나와의 채팅을 열지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    }
  };

  // 새 메시지(미읽음)가 도착한 숨김 방은 자동으로 숨김 해제
  useEffect(() => {
    const arrived = hiddenIds.filter((id: string) => (unread[id] ?? 0) > 0);
    if (arrived.length > 0) unhideRooms(me, arrived);
  }, [hiddenIds, unread, me]);

  const kw = q.trim().toLowerCase();

  // 검색창 — 방 이름, 과제방은 참여자 이름·과제번호도(낱말마다 모두). 필터(보기·종류·과제 조건)로 거르고, 고른 사람은 그다음에
  // (사람 카드는 사람으로 거르기 전의 방에서 센다)
  const searched = shownRooms
    .filter(lf.matchesBase)
    .map((r) => ({ ...r, displayName: getRoomDisplayName(r, me, users) }))
    .filter((r) => projectSearch.matchesSearch(r, r.displayName));
  const named = searched.filter(lf.matchesPerson);
  const byRecent = [...named].sort((a, b) => {
    const at = a.lastMessage?.at ? new Date(a.lastMessage.at).getTime() : 0;
    const bt = b.lastMessage?.at ? new Date(b.lastMessage.at).getTime() : 0;
    return bt - at;
  });
  const sortedRooms = sortPinnedFirst(sortRooms(byRecent, roomSort, unread), pinnedIds);
  // 종료된 과제방은 맨 아래 접는 줄에 — 찾는 중(검색어·필터)에는 결과에 섞는다
  const endedFold = useEndedFold(me, sortedRooms, !!kw || lf.conds.length > 0, unread);
  const endProject = useEndProject({ id: me, name: user!.name, isAdmin });

  const sheetFull = sheetRoom ? rooms.find((r) => r.id === sheetRoom.id) ?? null : null;
  // 방을 열지 않고 읽음 처리(길게 누른 메뉴) — 안 읽은 메시지가 있는 방에만 보인다
  const markRoomRead = useMarkRead();
  const infoRoom = infoRoomId ? rooms.find((r) => r.id === infoRoomId) ?? null : null;
  const sheetActions: SheetAction[] = sheetRoom
    ? [
        { label: pinnedIds.includes(sheetRoom.id) ? '고정 해제' : '상단 고정', onClick: () => togglePin(sheetRoom.id) },
        ...(sheetFull && (unread[sheetFull.id] ?? 0) > 0
          ? [{ label: '읽음 처리', onClick: () => markRoomRead.mutate({ roomId: sheetFull.id, userId: me, since: sheetFull.joinedAt[me] }) }]
          : []),
        ...(sheetFull && hasRoomInfo(sheetFull)
          ? [{ label: '방 정보', onClick: () => { setInfoSwitch(false); setInfoRoomId(sheetFull.id); } }]
          : []),
        // 종류 전환 — 방 정보 수정 화면을 종류가 바뀐 채로 연다
        ...(sheetFull && kindSwitchLabel(sheetFull, me, isAdmin)
          ? [{ label: kindSwitchLabel(sheetFull, me, isAdmin)!, onClick: () => { setInfoSwitch(true); setInfoRoomId(sheetFull.id); } }]
          : []),
        ...(sheetFull && isProjectRoom(sheetFull) && roomInfoAccess(sheetFull, me, isAdmin).info
          ? [{ label: endProject.label(sheetFull), onClick: () => endProject.toggle(sheetFull) }]
          : []),
        ...(sheetRoom.type === 'direct'
          ? [{ label: '대화방 숨기기', danger: true, onClick: () => hideRoom(sheetRoom.id) }]
          : []),
        ...(isGroupLike(sheetRoom.type) || sheetRoom.type === 'dept'
          ? [{ label: '방 나가기', danger: true, onClick: () => handleLeaveRoom(sheetRoom.id) }]
          : []),
      ]
    : [];

  return (
    <div className="flex h-full flex-col" style={{ background: '#f2f8fc', ...chatTextScaleStyle(textSize) }}>
      {/* 검색 + 새 대화 */}
      <div className="flex items-center gap-2 border-b border-black/5 bg-white px-4 py-2.5">
        <div className="relative flex flex-1 items-center gap-2 rounded-full bg-black/5 px-3.5 py-2">
          <Search size={14} className="shrink-0 text-ink3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            {...nameSuggest.inputProps}
            placeholder="이름, 대화방, 과제번호 검색"
            className="w-full bg-transparent text-[0.78125rem] text-ink outline-none placeholder:text-ink3"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="검색어 지우기" className="-my-1.5 grid h-8 w-6 shrink-0 place-items-center text-ink3 active:text-ink">
              <X size={15} />
            </button>
          )}
          <RoomFilterButton mobile lf={lf} />
          <NameSuggestMenu mobile s={nameSuggest} />
        </div>
        <button
          onClick={() => setTicketBoxOpen(true)}
          title="내 업무"
          aria-label="내 업무"
          className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/5 text-ink2 active:bg-black/10"
        >
          <ClipboardList size={16} />
          {myOpenTickets > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#4ea8de] px-1 text-[0.5625rem] font-extrabold text-white">
              {myOpenTickets > 99 ? '99+' : myOpenTickets}
            </span>
          )}
        </button>
        <button
          onClick={() => void openSelf()}
          disabled={openSelfRoom.isPending}
          title="나와의 채팅"
          aria-label="나와의 채팅"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/5 text-ink2 active:bg-black/10 disabled:opacity-50"
        >
          <MessageSquare size={16} />
        </button>
        <button onClick={() => nav('/m/new')} title="새 대화" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[1.25rem] leading-none text-white" style={{ background: '#4ea8de' }}>＋</button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-b border-black/5 bg-white px-4 py-2">
        {hasProjectRooms && (
        <div role="tablist" aria-label="대화방 거르기" className="flex items-center gap-1.5">
          {ROOM_FILTERS.map((f) => {
            const on = roomFilter === f.key;
            const n = filterUnread[f.key];
            return (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => lf.setTab(f.key)}
                className={`flex items-center gap-1 rounded-full border px-3.5 py-1.5 chat-text-[0.75rem] font-semibold ${on ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-black/10 bg-white text-ink2 active:bg-black/5'}`}
              >
                {f.label}
                {n > 0 && (
                  <span className="rounded-full px-1.5 chat-text-[0.625rem] font-bold" style={on ? { background: '#fff', color: '#4ea8de' } : { background: '#e0483b', color: '#fff' }}>
                    {n > 99 ? '99+' : n}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        )}
        <div role="group" aria-label="대화방 정렬" className="ml-auto flex items-center rounded-full bg-black/5 p-0.5">
          {ROOM_SORTS.map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={roomSort === o.key}
              onClick={() => setRoomSort(me, o.key)}
              className={`rounded-full px-2.5 py-1 chat-text-[0.6875rem] font-semibold ${roomSort === o.key ? 'bg-white text-ink shadow-sm' : 'text-ink3 active:text-ink2'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <ProjectYearBar mobile lf={lf} />
      <ActiveFilterLine mobile lf={lf} count={sortedRooms.length} />
      <RoomFilterPanel mobile lf={lf} search={projectSearch} count={sortedRooms.length} />

      <div ref={listScroll.ref} onScroll={listScroll.onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {/* 역할 숫자는 과제 조건 — [대화]를 보고 있었으면 [전체]로 */}
        <PersonSummaries mobile search={projectSearch} rooms={searched} onPick={() => { if (lf.tab === 'talk') lf.setTab('all'); }} />
        {sortedRooms.length === 0 && (
          <div className="py-16 text-center chat-text-[0.75rem] text-ink3">{kw ? '검색 결과가 없습니다.' : lf.conds.length ? '조건에 맞는 방이 없습니다.' : roomFilter === 'project' ? projectEmptyText(lf.filter.project) : '대화방이 없습니다.'}</div>
        )}
        {endedFold.rows.map((r, i) => {
          const n = unread[r.id] ?? 0;
          const isPinned = pinnedIds.includes(r.id);
          const isDirect = r.type === 'direct';
          const isSelf = isSelfRoom(r);
          // 과제방 — 기업명 첫 글자(진한 바탕, 색은 과제방 모두 하나)
          const project = isProjectRoom(r) ? projectAvatar(r.name) : null;
          const thumb = roomThumbStyle(r, me);
          const otherId = isDirect ? r.members.find((m) => m !== me) : null;
          const otherPresence = otherId ? presenceMap[otherId] : null;
          // 방을 찾는 중인 과제방 — 최근 메시지 대신 총괄PL·PL·개발PL
          const people = projectSearch.peopleLineOf(r);

          return (
            <Fragment key={r.id}>
            {i === endedFold.foldAt && <EndedFoldRow mobile fold={endedFold} />}
            <div
              data-pin-row={isPinned ? r.id : undefined}
              className={`flex items-center border-b border-black/5 ${pinDrag.dragId === r.id ? 'relative z-[1] bg-[#eef5fb] shadow-md' : 'bg-white active:bg-black/5'} ${isEndedProject(r) ? 'opacity-60' : ''}`}
            >
              {/* 고정한 방 — 손잡이를 잡고 위아래로 끌어 순서를 바꾼다(고정방이 둘 이상일 때) */}
              {isPinned && pinnedIds.length > 1 && (
                <span
                  role="button"
                  aria-label={`${r.displayName} 고정 순서 바꾸기 — 잡고 위아래로 끌기`}
                  title="잡고 끌어서 순서 바꾸기"
                  onPointerDown={(e) => pinDrag.start(e, r.id)}
                  onContextMenu={(e) => e.preventDefault()}
                  className="grid w-8 shrink-0 cursor-grab touch-none select-none place-items-center self-stretch text-ink3 [-webkit-touch-callout:none]"
                >
                  <GripVertical size={16} aria-hidden />
                </span>
              )}
              <button
                onPointerDown={(e) => { prefetchThread(r.id); pressStart(e, r); }}
                onPointerMove={pressMove}
                onPointerUp={pressEnd}
                onPointerLeave={pressEnd}
                onPointerCancel={pressEnd}
                onContextMenu={(e) => { e.preventDefault(); pressEnd(); press.current.fired = true; setSheetRoom({ id: r.id, type: r.type }); }}
                onClick={() => { if (press.current.fired) { press.current.fired = false; return; } nav(`/m/room/${r.id}`); }}
                className={`flex min-w-0 flex-1 select-none items-center gap-3 py-3 text-left [-webkit-touch-callout:none] ${isPinned && pinnedIds.length > 1 ? 'pl-0.5' : 'pl-4'}`}
              >
                <div className="relative shrink-0">
                  <span
                    style={thumbCss(thumb)}
                    className="relative overflow-hidden grid h-9 w-9 place-items-center rounded-[0.625rem] text-[0.9375rem] font-bold"
                  >
                    {isSelf ? '나' : isDirect ? r.displayName[0] : r.type === 'dept' ? '🏢' : r.type === 'group' ? '👥' : project ? project.label : (r.displayName[0] ?? '#')}
                    <ChatAvatarPhoto userId={isDirect ? otherId : isSelf ? me : null} />
                    {!isDirect && !isSelf && <RoomAvatarPhoto url={r.photoUrl} />}
                  </span>
                  {isDirect && <PresenceDot presence={otherPresence} size="sm" />}
                </div>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 truncate chat-text-[0.875rem] font-bold text-ink">
                      <RoomTag room={r} />
                      <span className="truncate">{r.displayName}</span>
                      {isDirect && <BirthdayMark userId={otherId} />}
                      {isPinned && <Pin size={11} className="inline shrink-0" />}
                      {isDirect && otherPresence && otherPresence.status !== 'OFFLINE' && (
                        <PresenceBadge presence={otherPresence} showMessage={false} size="xs" />
                      )}
                    </span>
                    <span className="shrink-0 chat-text-[0.625rem] tabular-nums text-ink3">{fmtTime(r.lastMessage?.at)}</span>
                  </span>
                  <span className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate chat-text-[0.75rem] text-ink3">
                      {people ? (
                        <ProjectPeopleLine people={people} nameOf={projectSearch.nameOf} />
                      ) : (
                      <>
                      {isDirect && otherPresence?.message ? (
                        <span className="text-teal font-semibold mr-1">[{otherPresence.message}]</span>
                      ) : null}
                      {failedRooms.has(r.id) && <span className="mr-1 font-semibold" style={{ color: '#e0483b' }}>[전송 실패]</span>}
                      {drafts[r.id] ? (
                        <>
                          <span className="mr-1 font-semibold" style={{ color: '#e0483b' }}>[작성 중]</span>
                          {draftPreview(drafts[r.id])}
                        </>
                      ) : (
                        r.lastMessage?.text ?? '대화를 시작하세요'
                      )}
                      </>
                      )}
                    </span>
                    {n > 0 && (
                      <span className="shrink-0 rounded-full px-2 py-0.5 chat-text-[0.6875rem] font-bold text-white" style={{ background: '#e0483b' }}>{n}</span>
                    )}
                  </span>
                </span>
              </button>
              <button
                onClick={() => setSheetRoom({ id: r.id, type: r.type })}
                title="더보기"
                className="grid h-full shrink-0 place-items-center px-3 text-[1rem] text-ink3 active:bg-black/5"
              >
                ⋮
              </button>
            </div>
            </Fragment>
          );
        })}
        {/* 접혀 있으면 맨 끝에 접는 줄만 */}
        {endedFold.foldAt === endedFold.rows.length && <EndedFoldRow mobile fold={endedFold} />}
      </div>

      {sheetRoom && <MobileActionSheet actions={sheetActions} onClose={() => setSheetRoom(null)} />}
      {infoRoom && (
        <EditRoomInfoModal key={`${infoRoom.id}:${infoSwitch}`} room={infoRoom} me={me} isAdmin={isAdmin} variant="sheet" switchKind={infoSwitch} onClose={() => setInfoRoomId(null)} />
      )}
      {ticketBoxOpen && (
        <TicketBox me={me} meName={user!.name} onClose={() => setTicketBoxOpen(false)} onOpenMessage={(id, messageId) => { unhideRooms(me, [id]); nav(`/m/room/${id}${messageId ? `?msg=${encodeURIComponent(messageId)}` : ''}`); }} />
      )}
    </div>
  );
}

