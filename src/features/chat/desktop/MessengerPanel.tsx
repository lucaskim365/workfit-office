import { useAuthz } from '@/features/authz/useAuthz';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { useCanDesignate } from '@/features/auth/useCanDesignate';
import type { MouseEvent, MutableRefObject, PointerEvent, ReactNode, WheelEvent } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Pencil, Download, MoreVertical, MessageSquare, ClipboardList } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/app/auth/AuthProvider';
import { useChatRooms, useUnreadCounts, useCreateRoom, useCreateGroupRoom, useInviteMembers, useLeaveRoom, useDeleteRoom, useKickMember, useOpenSelfRoom, CHAT_ROOMS_KEY, CHAT_UNREAD_KEY } from '@/features/chat/useChatRooms';
import { useHiddenRooms, hideRoom, unhideRooms } from '@/features/chat/hiddenRooms';
import { useHideRoom } from '@/features/chat/useHideRoom';
import { EndedComposerNotice, EndedFoldRow, useEndProject, useEndedFold } from '@/features/chat/EndedProjects';
import { keepScrollForReturn, useKeepScroll } from '@/features/chat/useKeepScroll';
import { usePinnedRooms, togglePinnedRoom, movePinnedRoom, sortPinnedFirst } from '@/features/chat/pinnedRooms';
import { ROOM_SORTS, setRoomSort, sortRooms, useRoomSort, type RoomSort } from '@/features/chat/roomSort';
import { useChatDrafts, draftPreview } from '@/features/chat/chatDrafts';
import { BundleSaveButton } from '@/features/chat/BundleSaveButton';
import { FileBoxSelectBar, FileBoxSelectToggle, SelectMark, useFileBoxSelection } from '@/features/chat/FileBoxSelect';
import { imagesOfRich, parseRichBody } from '@/domain/chatMessage/richBody';
import { CompositeMessageCard } from '@/features/chat/CompositeMessageCard';
import { isSameMinute, processMessageBundles, isGroupedWithPrevious, bubbleMessagesOf, type RenderMessageItem } from '@/features/chat/messageBundles';
import { useChatThread, useMarkRead, useUpdateMessageReactions, useDeleteMessage, usePrefetchChatThread, useRoomFiles, CHAT_THREAD_KEY } from '@/features/chat/useChatThread';
import { useThreadNavigator } from '@/features/chat/useThreadNavigator';
import { type MentionCandidate } from '@/features/chat/rich/ChatRichEditor';
import { RichEditBox, type EditAttach, type EditBoxSize } from '@/features/chat/rich/RichEditBox';
import { ChatComposer, type ChatComposerHandle } from '@/features/chat/ChatComposer';
import { TicketMark } from '@/features/chat/tickets/TicketMark';
import { RegisterTicketButton } from '@/features/chat/tickets/RegisterTicketButton';
import { TicketRegisterModal } from '@/features/chat/tickets/TicketRegisterModal';
import { useDeleteMessageConfirm, useTicketOfMessage } from '@/features/chat/tickets/useChatTickets';
import { isOpenTicket, registerBlock } from '@/domain/chatTicket/rules';
import type { ChatTicket } from '@/domain/chatTicket/schema';
import { TicketSidePanel, useDefaultTicketScope, useOpenTicketCount, type TicketScope } from '@/features/chat/tickets/TicketBox';
import { ProjectInfoBar } from '@/features/chat/tickets/ProjectInfoBar';
import { OutboxBubbles } from '@/features/chat/OutboxBubbles';
import { useFailedOutboxRooms } from '@/features/chat/chatOutbox';
import { RichMessageBody } from '@/features/chat/rich/RichMessageBody';
import { canDeleteMessage, DELETED_MESSAGE_TEXT, isDeletedMessage } from '@/domain/chatMessage/deletion';
import { useUsers } from '@/features/user/useUsers';
import { useOrgTree, type OrgNode } from '@/features/gw/useOrgTree';
import { useAllUserPresences } from '@/features/userPresence/useUserPresence';
import { PresenceDot, PresenceBadge } from '@/features/userPresence/PresenceIndicator';
import { BirthdayMark } from '@/features/birthday/BirthdayProvider';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { SELF_ROOM_NAME, isSelfRoom, selfRoomIdOf } from '@/domain/chatRoom/selfRoom';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { EditRoomInfoModal, RoomInfoModal, type RoomInfoValues } from '@/features/chat/RoomInfoModal';
import { ROOM_FILTERS, canEditRoomInfo, canKickMember, hasRoomInfo, kindSwitchLabel, isEndedProject, isGroupLike, isProjectRoom, projectAvatar, roomAvatar, newRoomAccess, roomInfoAccess, unreadByFilter, type RoomFilter } from '@/domain/chatRoom/roomKinds';
import { MAX_ATTACHMENT_BYTES, type ChatMessage, type Attachment } from '@/domain/chatMessage/schema';
import { chatRoomRepo } from '@/data/chatRoom/chatRoom.repo';
import { chatMessageRepo } from '@/data/chatMessage/chatMessage.repo';
import { serverNowLocalIso, serverNowMs } from '@/shared/lib/serverClock';
import { AutoLinkText } from '@/shared/ui/AutoLinkText';
import { registerViewedChatRoom } from '@/shared/lib/viewedChatRoom';
import { useWindowActive } from '@/shared/lib/useWindowActive';
import { ProfileCardHost, useOpenProfileCard, useOpenRoomCard } from './ProfileCard';
import { groupRoomFilesByDay, roomFilesOf, type RoomFile } from '@/domain/chatMessage/roomFiles';
import { RoomPhotoGrid } from '@/features/chat/RoomPhotoGrid';
import { FileKindIcon } from '@/features/chat/FileKindIcon';
import { ReadStatusList } from '@/features/chat/ReadStatusList';

/** ISO 시각 → 오늘 HH:MM / 어제 / MM/DD 표시. */
export function fmtTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d.toDateString() === now.toDateString()) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const yst = new Date(now);
  yst.setDate(now.getDate() - 1);
  if (d.toDateString() === yst.toDateString()) return '어제';
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

// 아바타 색 — 웹·모바일 공용(features/chat/avatarStyle)
export { getAvatarStyle } from '@/features/chat/avatarStyle';
import { getAvatarStyle, roomThumbStyle, thumbCss } from '@/features/chat/avatarStyle';

// SW 알림 클릭(데스크톱) → 메신저 도크에서 열 방 ID 를 전달하는 브릿지.
let pendingChatRoomId: string | null = null;
export function requestOpenChatRoom(roomId: string): void {
  pendingChatRoomId = roomId || null;
  window.dispatchEvent(new CustomEvent('workfit-open-chat-room'));
}

function getRoomDisplayName(room: ChatRoom, me: string, users: any[]): string {
  // 나와의 채팅 — 내 이름으로(1:1 방이 상대 이름인 것과 같게). 이름 앞 [나] 표식이 붙는다(RoomTag)
  if (room.type === 'self') {
    const meUser = users.find((x) => x.id === me);
    return meUser ? `${meUser.name} ${meUser.position}` : SELF_ROOM_NAME;
  }
  if (room.type !== 'direct') return room.name;
  const otherId = room.members.find((m) => m !== me);
  if (!otherId) return room.name;
  const u = users.find((x) => x.id === otherId);
  return u ? `${u.name} ${u.position}` : room.name;
}

/** 목록 위 줄 — 거르기 칩 [전체] [대화] [과제](과제방이 있을 때, 칩마다 안 읽은 수)과 오른쪽 끝 정렬 [최신순|안읽은순]. */
function RoomFilterChips({ value, onChange, unread, chips, sort, onSort }: { value: RoomFilter; onChange: (v: RoomFilter) => void; unread: Record<RoomFilter, number>; chips: boolean; sort: RoomSort; onSort: (v: RoomSort) => void }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 border-b border-border bg-white px-4 py-2 select-none">
      {chips && <div role="tablist" aria-label="대화방 거르기" className="flex items-center gap-1.5">
      {ROOM_FILTERS.map((f) => {
        const on = value === f.key;
        const n = unread[f.key];
        return (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(f.key)}
            className={`flex items-center gap-1 rounded-full border px-3 py-1 text-[0.71875rem] font-semibold transition-colors ${
              on ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-border bg-white text-ink2 hover:bg-panel-alt'
            }`}
          >
            {f.label}
            {n > 0 && (
              <span className={`grid h-[0.9375rem] min-w-[0.9375rem] place-items-center rounded-full px-1 text-[0.5625rem] font-extrabold ${on ? 'bg-white text-[#4ea8de]' : 'bg-[#ff4d4f] text-white'}`}>
                {n > 99 ? '99+' : n}
              </span>
            )}
          </button>
        );
      })}
      </div>}
      <div role="group" aria-label="대화방 정렬" className="ml-auto flex items-center rounded-full bg-black/5 p-0.5">
        {ROOM_SORTS.map((o) => (
          <button
            key={o.key}
            type="button"
            aria-pressed={sort === o.key}
            onClick={() => onSort(o.key)}
            className={`rounded-full px-2.5 py-0.5 text-[0.65625rem] font-semibold transition-colors ${sort === o.key ? 'bg-white text-ink shadow-sm' : 'text-ink3 hover:text-ink2'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function msgPreview(m: ChatMessage): string {
  if (m.type === 'image') return '📷 사진';
  if (m.type === 'file') return `📎 ${m.attachment?.name ?? '파일'}`;
  return m.text;
}

import { downloadFile } from '@/shared/lib/download';

function downloadAttachment(att: Attachment) {
  void downloadFile(att.url, att.name);
}

import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { RoomTag } from '@/features/chat/RoomTag';
import { MeTag } from '@/features/chat/MeTag';
import { RoleTag } from '@/features/chat/RoleTag';
import { useProjectRoles } from '@/features/chat/useProjectRoles';
import { orderMembers, type RoomRole } from '@/domain/chatRoom/projectRoles';
import { projectEmptyText } from '@/features/chat/ProjectFilterBar';
import { ActiveFilterLine, ProjectYearBar, RoomFilterButton, RoomFilterPanel, useRoomListFilter } from '@/features/chat/RoomListFilter';
import { NameSuggestMenu, useNameSuggest } from '@/features/chat/NameSuggest';
import { DetailResultCount, PersonSummaries, ProjectPeopleLine, useProjectSearch } from '@/features/chat/ProjectSearch';
import { audienceOf, isUnreadFor } from '@/domain/chatMessage/unread';
import { confirmDialog } from '@/shared/ui/dialog';

/** 메신저 패널 — 방 목록 ↔ 대화 뷰 2-state 전환. */
export function MessengerPanel({ isVisible = true }: { isVisible?: boolean }) {
  const { user } = useAuth();
  const { can: canAuthz } = useAuthz();
  const isSuperAdmin = canAuthz('messenger.manage');
  const me = user?.id ?? 'U001';
  const meName = user?.name ?? '김승기';
  const isAdmin = Boolean(isSuperAdmin);
  const [openRoomId, setOpenRoomId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const { data: rooms = [] } = useChatRooms(me);
  const failedRooms = useFailedOutboxRooms(me);
  const { data: unreadMap = {} } = useUnreadCounts(me);
  // 방 위에 마우스를 올리면 메시지를 미리 받아 둔다 — 누르면 바로 보이게
  const prefetchThread = usePrefetchChatThread();
  const drafts = useChatDrafts(me);
  const { data: users = [] } = useUsers();
  const presenceMap = useAllUserPresences();
  const [q, setQ] = useState('');
  const hiddenIds = useHiddenRooms(me);
  const shownRooms = rooms.filter((r) => !hiddenIds.includes(r.id) || (unreadMap[r.id] ?? 0) > 0);
  const projectSearch = useProjectSearch(q, shownRooms);
  /**
   * 업무 창 — 메신저 왼쪽에 붙는 별도 창(목록·대화방 어디서 열어도 같은 창). 범위가 없으면 닫힘.
   * 창 위치는 메신저 패널(aside)을 따라간다 — 숨은 표식(span)으로 패널을 찾는다.
   */
  const [ticketScope, setTicketScope] = useState<TicketScope | null>(null);
  /** 업무 창에서 지금 방의 업무만 볼지 — 대화방 안의 업무 단추로 열면 이 방부터 */
  /** 업무 창에서 고른 대화방('' = 모든 방) — 대화방 머리줄 단추로 열면 그 방부터 */
  const [ticketRoomId, setTicketRoomId] = useState('');
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null);
  const dockAnchorRef = useCallback((el: HTMLSpanElement | null) => {
    if (el) setDockEl((el.closest('aside') as HTMLElement | null) ?? el.parentElement);
  }, []);
  // 숨긴 과제방만 있으면 칩을 보이지 않는다 / 마지막 과제방이 풀리면 [전체]로 돌아간다
  const hasProjectRooms = shownRooms.some(isProjectRoom);
  /** 목록 필터 — 보기(전체·대화·과제 탭) · 사람 · 종류 · 과제 조건. 검색창 오른쪽 [필터]로 연다 */
  const lf = useRoomListFilter(me, shownRooms, projectSearch, hasProjectRooms);
  /** 검색창 이름 자동완성 — 초성·앞글자로 내 대화방의 사람 추천 */
  const nameSuggest = useNameSuggest(q, setQ, shownRooms, me);
  const roomFilter = lf.tab;
  const filterUnread = useMemo(() => unreadByFilter(rooms, unreadMap), [rooms, unreadMap]);
  const openRoom = rooms.find((r) => r.id === openRoomId) ?? null;

  useLayoutEffect(() => {
    if (!isVisible || composing || !openRoom) return;
    return registerViewedChatRoom(openRoom.id);
  }, [isVisible, composing, openRoom?.id]);

  // 나와의 채팅 — 처음 누를 때 방을 만들고, 목록이 그 방을 받은 뒤 연다
  const openSelfRoom = useOpenSelfRoom();
  const openSelf = async () => {
    setComposing(false);
    try {
      setOpenRoomId(await openSelfRoom.mutateAsync(me));
    } catch {
      window.alert('나와의 채팅을 열지 못했습니다. 잠시 뒤 다시 눌러 주세요.');
    }
  };
  const openSelfRef = useRef(openSelf);
  openSelfRef.current = openSelf;

  // 알림 클릭(데스크톱)·바로가기 → 지정된 방 열기. 마운트 직후 대기값 소비 + 이후 이벤트 수신.
  useEffect(() => {
    const consume = () => {
      if (pendingChatRoomId) {
        const id = pendingChatRoomId;
        pendingChatRoomId = null;
        if (id === selfRoomIdOf(me)) {
          void openSelfRef.current();
          return;
        }
        setComposing(false);
        setOpenRoomId(id);
      }
    };
    consume();
    window.addEventListener('workfit-open-chat-room', consume);
    return () => window.removeEventListener('workfit-open-chat-room', consume);
  }, [me]);

  /** 상단 고정한 방 — PWA 와 같은 저장 키(같은 브라우저면 함께 보인다) */
  const pinnedIds = usePinnedRooms(me);
  /** 목록 정렬 — 최신순·안읽은순(고정한 방은 언제나 맨 위) */
  const roomSort = useRoomSort(me);
  /** 고정한 방 끌어 놓기 — 끄는 방과 놓을 자리(그 방 위·아래 줄 표시) */
  const [dragPinId, setDragPinId] = useState<string | null>(null);
  const [dropPinId, setDropPinId] = useState<string | null>(null);
  const endPinDrag = () => {
    setDragPinId(null);
    setDropPinId(null);
  };
  /** 방 우클릭 메뉴 */
  const [roomMenu, setRoomMenu] = useState<{ roomId: string; x: number; y: number } | null>(null);
  const menuRoom = roomMenu ? rooms.find((r) => r.id === roomMenu.roomId) ?? null : null;
  // 방을 열지 않고 읽음 처리(우클릭 메뉴) — 안 읽은 메시지가 있는 방에만 보인다
  const markRoomRead = useMarkRead();
  /** 우클릭 [방 정보] 로 연 방 — 이름·종류·사진을 한 창에서 */
  const [infoRoomId, setInfoRoomId] = useState<string | null>(null);
  /** 방 정보 창을 [과제방으로 전환]·[일반 대화방으로 전환]으로 열었는지 */
  const [infoSwitch, setInfoSwitch] = useState(false);
  const infoRoom = infoRoomId ? rooms.find((r) => r.id === infoRoomId) ?? null : null;

  // [＋]로 숨긴 방을 다시 열면(1:1은 기존 방 재사용) 그 즉시 숨김을 푼다 — 메시지를 안 보내고 나와도 목록에 남게.
  const handleCreated = (id: string) => {
    if (id === selfRoomIdOf(me)) {
      void openSelf(); // 내 명함의 [나와의 채팅] — 아직 없으면 만든다
      return;
    }
    unhideRooms(me, [id]);
    setComposing(false);
    setOpenRoomId(id);
  };

  // 방에 들어갔다 나와도 목록은 보던 자리에서(메신저를 닫았다 열면 맨 위)
  const listScroll = useKeepScroll(`pc-rooms-${me}`, rooms.length > 0);
  useEffect(() => {
    if (openRoomId) keepScrollForReturn(`pc-rooms-${me}`);
  }, [openRoomId, me]);
  const hideRoomAsking = useHideRoom(me);
  const handleHideRoom = (roomId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (room) hideRoomAsking(room, unreadMap[roomId] ?? 0);
  };

  // 방에 들어가면(알림 클릭 포함) 숨김 해제
  useEffect(() => {
    if (openRoomId) unhideRooms(me, [openRoomId]);
  }, [openRoomId, me]);

  // 새 메시지(미읽음)가 도착한 숨김 방은 자동으로 숨김 해제
  useEffect(() => {
    const arrived = hiddenIds.filter((id: string) => (unreadMap[id] ?? 0) > 0);
    if (arrived.length > 0) unhideRooms(me, arrived);
  }, [hiddenIds, unreadMap, me]);

  // 검색창 — 방 이름, 과제방은 참여자 이름·과제번호도(낱말마다 모두). 필터(보기·종류·과제 조건)로 거르고, 고른 사람은 그다음에
  // (사람 카드는 사람으로 거르기 전의 방에서 센다)
  const searchedRooms = shownRooms
    .filter(lf.matchesBase)
    .filter((r) => projectSearch.matchesSearch(r, getRoomDisplayName(r, me, users)));
  // 고정한 방을 맨 위로(고정한 순서), 나머지는 고른 정렬(최신순·안읽은순)
  const visibleRooms = sortPinnedFirst(sortRooms(searchedRooms.filter(lf.matchesPerson), roomSort, unreadMap), pinnedIds);
  // 종료된 과제방은 맨 아래 접는 줄에 — 찾는 중(검색어·필터)에는 결과에 섞는다
  const endedFold = useEndedFold(me, visibleRooms, !!q.trim() || lf.conds.length > 0, unreadMap);
  const endProject = useEndProject({ id: me, name: meName, isAdmin });

  // 우클릭 메뉴는 바깥을 누르거나 Esc·스크롤하면 닫는다
  useEffect(() => {
    if (!roomMenu) return;
    const close = () => setRoomMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
    };
  }, [roomMenu]);

  const ticketCount = useOpenTicketCount(me);
  /** 대화방 머리줄 단추는 이 방 것만 — 누르면 [이 방]으로 열리므로 수도 맞춘다 */
  const roomTicketCount = useOpenTicketCount(me, openRoomId ?? undefined);
  const firstTicketScope = useDefaultTicketScope(me);
  /** 업무 창의 [대화에서 보기] — 그 방을 열고 업무로 등록된 메시지 자리로 간다 */
  const [jumpRequest, setJumpRequest] = useState<{ roomId: string; messageId: string } | null>(null);
  const openTicketMessage = (roomId: string, messageId: string) => {
    handleCreated(roomId);
    if (messageId) setJumpRequest({ roomId, messageId });
  };
  const ticketPane = (
    <>
      <span ref={dockAnchorRef} hidden />
      {ticketScope && isVisible && (
        <TicketSidePanel
          anchor={dockEl}
          me={me}
          meName={meName}
          scope={ticketScope}
          onScope={setTicketScope}
          onOpenMessage={openTicketMessage}
          onClose={() => setTicketScope(null)}
          roomId={ticketRoomId}
          onRoomId={setTicketRoomId}
        />
      )}
    </>
  );

  if (composing) {
    return <NewRoomView me={me} onCancel={() => setComposing(false)} onCreated={handleCreated} />;
  }

  if (openRoom) {
    return (
      <ProfileCardHost key={`thread-${openRoom.id}`} me={me} meName={meName} isAdmin={isAdmin} onOpenRoom={handleCreated}>
        <MessengerThread
          room={openRoom}
          me={me}
          meName={meName}
          isAdmin={isAdmin}
          users={users}
          onBack={() => setOpenRoomId(null)}
          jumpTo={jumpRequest?.roomId === openRoom.id ? jumpRequest.messageId : null}
          onJumped={() => setJumpRequest(null)}
          ticketsButton={
            <TicketsButton
              count={roomTicketCount}
              on={ticketScope !== null}
              small
              title="업무 모아보기 — 받은 업무·보낸 업무"
              onClick={() => {
                if (!ticketScope) setTicketRoomId(openRoom.id);
                setTicketScope((cur) => (cur ? null : firstTicketScope));
              }}
            />
          }
        />
        {ticketPane}
      </ProfileCardHost>
    );
  }

  return (
    <ProfileCardHost key="list" me={me} meName={meName} isAdmin={isAdmin} onOpenRoom={handleCreated}>
    <div className="flex h-full flex-col">
      {/* 검색 + 새 대화 (PWA와 완벽히 동일화) */}
      <div className="flex items-center gap-2 border-b border-border bg-white px-4 py-2.5 select-none">
        <div className="relative flex flex-1 items-center gap-2 rounded-full bg-black/5 px-3.5 py-2">
          <Search size={14} className="shrink-0 text-ink3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            {...nameSuggest.inputProps}
            placeholder="이름, 대화방, 과제번호 검색"
            className="w-full bg-transparent text-[0.75rem] text-ink outline-none placeholder:text-ink3"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} title="검색어 지우기" aria-label="검색어 지우기" className="shrink-0 text-ink3 hover:text-ink">
              <X size={13} />
            </button>
          )}
          <RoomFilterButton lf={lf} />
          <NameSuggestMenu s={nameSuggest} />
        </div>
        <TicketsButton
          count={ticketCount}
          on={ticketScope !== null}
          title="업무 모아보기 — 받은 업무·보낸 업무"
          onClick={() => {
            if (!ticketScope) setTicketRoomId('');
            setTicketScope((cur) => (cur ? null : firstTicketScope));
          }}
        />
        <button
          onClick={() => void openSelf()}
          disabled={openSelfRoom.isPending}
          title="나와의 채팅"
          aria-label="나와의 채팅"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-black/5 text-ink2 transition-all hover:bg-black/10 active:scale-95 disabled:opacity-50"
        >
          <MessageSquare size={16} />
        </button>
        <button
          onClick={() => setComposing(true)}
          title="새 대화"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[1.25rem] leading-none text-white transition-all active:scale-95"
          style={{ background: '#4ea8de' }}
        >
          ＋
        </button>
      </div>

      <RoomFilterChips value={roomFilter} onChange={lf.setTab} unread={filterUnread} chips={hasProjectRooms} sort={roomSort} onSort={(v) => setRoomSort(me, v)} />
      <ProjectYearBar lf={lf} />
      <ActiveFilterLine lf={lf} />
      <RoomFilterPanel lf={lf} search={projectSearch} count={visibleRooms.length} />

      <div ref={listScroll.ref} onScroll={listScroll.onScroll} className="content-scroll flex-1 overflow-y-auto">
        {/* 역할 숫자는 과제 조건 — [대화]를 보고 있었으면 [전체]로 */}
        <PersonSummaries search={projectSearch} rooms={searchedRooms} onPick={() => { if (lf.tab === 'talk') lf.setTab('all'); }} />
        {lf.conds.length > 0 && <DetailResultCount count={visibleRooms.length} />}
        {visibleRooms.length === 0 ? (
          <div className="py-12 text-center text-[0.78125rem] text-ink3">{q.trim() ? '검색 결과가 없습니다.' : lf.conds.length ? '조건에 맞는 방이 없습니다.' : roomFilter === 'project' ? projectEmptyText(lf.filter.project) : '대화방이 없습니다.'}</div>
        ) : (
          <>
          {endedFold.rows.map((r, i) => {
            const display = getRoomDisplayName(r, me, users);
            // 방을 찾는 중인 과제방 — 최근 메시지 대신 총괄PL·PL·개발PL
            const people = projectSearch.peopleLineOf(r);
            // 내 미읽음 수
            const n = unreadMap[r.id] ?? 0;
            const isDirect = r.type === 'direct';
            const isSelf = isSelfRoom(r);
            // 과제방 — 기업명 첫 글자(진한 바탕, 색은 과제방 모두 하나)
            const project = isProjectRoom(r) ? projectAvatar(r.name) : null;
            const thumb = roomThumbStyle(r, me);
            const otherId = isDirect ? r.members.find((m) => m !== me) : null;
            const otherPresence = otherId ? presenceMap[otherId] : null;
            const pinned = pinnedIds.includes(r.id);
            // 끌어 놓을 자리 표시 — 아래로 옮기면 그 방 아래, 위로 옮기면 위에 줄
            const dropHere = dropPinId === r.id && dragPinId !== null && dragPinId !== r.id;
            const dropBelow = dropHere && pinnedIds.indexOf(dragPinId!) < pinnedIds.indexOf(r.id);
            return (
              <Fragment key={r.id}>
              {i === endedFold.foldAt && <EndedFoldRow fold={endedFold} />}
              <div
                draggable={pinned}
                title={pinned ? '끌어서 고정 순서 바꾸기' : undefined}
                onDragStart={(e) => {
                  if (!pinned) return;
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', r.id);
                  setDragPinId(r.id);
                }}
                onDragOver={(e) => {
                  if (!dragPinId || !pinned) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dropPinId !== r.id) setDropPinId(r.id);
                }}
                onDrop={(e) => {
                  if (!dragPinId || !pinned) return;
                  e.preventDefault();
                  movePinnedRoom(me, dragPinId, r.id);
                  endPinDrag();
                }}
                onDragEnd={endPinDrag}
                onMouseEnter={() => prefetchThread(r.id)}
                onClick={() => setOpenRoomId(r.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setRoomMenu({ roomId: r.id, x: e.clientX, y: e.clientY });
                }}
                className={`group relative flex items-center gap-3 border-b border-border px-4 py-3 hover:bg-panel-alt cursor-pointer ${dragPinId === r.id ? 'opacity-40' : isEndedProject(r) ? 'opacity-60' : ''}`}
              >
                {dropHere && (
                  <div className={`pointer-events-none absolute inset-x-0 h-0.5 bg-[#4ea8de] ${dropBelow ? 'bottom-0' : 'top-0'}`} />
                )}
                {/* 왼쪽 위 📌 — 누르면 상단 고정/해제. 고정한 방은 늘 보이고, 아니면 마우스를 올렸을 때만 */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePinnedRoom(me, r.id);
                  }}
                  title={pinned ? '고정 해제' : '상단 고정'}
                  aria-label={pinned ? '고정 해제' : '상단 고정'}
                  aria-pressed={pinned}
                  className={`absolute left-1 top-1 z-10 grid h-5 w-5 place-items-center rounded text-[0.6875rem] leading-none transition-opacity hover:bg-black/5 ${
                    pinned ? 'opacity-100' : 'opacity-0 grayscale group-hover:opacity-60 hover:!opacity-100'
                  }`}
                >
                  📌
                </button>
                <ListThumb room={r} me={me} meName={meName} otherId={otherId ?? null} display={display}>
                  <span
                    style={thumbCss(thumb)}
                    className="relative overflow-hidden grid h-9 w-9 place-items-center rounded-[0.625rem] text-[0.9375rem] font-bold"
                  >
                    {isSelf ? '나' : isDirect ? display[0] : project ? project.label : '👥'}
                    <ChatAvatarPhoto userId={isDirect ? otherId : isSelf ? me : null} />
                    {!isDirect && !isSelf && <RoomAvatarPhoto url={r.photoUrl} />}
                  </span>
                  {isDirect && <PresenceDot presence={otherPresence} size="sm" />}
                </ListThumb>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <RoomTag room={r} />
                      <span className="truncate text-[0.78125rem] font-bold text-ink">{display}</span>
                      {isDirect && <BirthdayMark userId={otherId} />}
                      {isDirect && otherPresence && otherPresence.status !== 'OFFLINE' && (
                        <PresenceBadge presence={otherPresence} showMessage={false} size="xs" />
                      )}
                    </div>
                    <span className="shrink-0 text-[0.625rem] text-ink3">{fmtTime(r.lastMessage?.at)}</span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate text-[0.71875rem] text-ink3">
                      {people ? (
                        <ProjectPeopleLine people={people} nameOf={projectSearch.nameOf} />
                      ) : (
                      <>
                      {isDirect && otherPresence?.message ? (
                        <span className="text-teal font-semibold mr-1">[{otherPresence.message}]</span>
                      ) : null}
                      {failedRooms.has(r.id) && <span className="mr-1 font-semibold text-[#e5484d]">[전송 실패]</span>}
                      {drafts[r.id] ? (
                        <>
                          <span className="mr-1 font-semibold text-amber">[작성 중]</span>
                          {draftPreview(drafts[r.id])}
                        </>
                      ) : r.lastMessage ? (
                        msgPreview(r.lastMessage as any)
                      ) : (
                        '대화 내용이 없습니다.'
                      )}
                      </>
                      )}
                    </span>
                    {n > 0 && (
                      <span className="grid h-[1rem] min-w-[1rem] shrink-0 place-items-center rounded-full bg-[#ff4d4f] px-1.5 text-[0.53125rem] font-extrabold text-white shadow-[0_0.125rem_0.375rem_rgba(255,77,79,0.3)] select-none">
                        {n}
                      </span>
                    )}
                  </div>
                </div>
                {!isSelf && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleHideRoom(r.id);
                    }}
                    title="대화방 숨기기"
                    className="absolute right-2 top-2 hidden h-5 w-5 place-items-center rounded bg-black/5 text-ink3 hover:bg-black/10 group-hover:grid"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
              </Fragment>
            );
          })}
          {/* 접혀 있으면 맨 끝에 접는 줄만 */}
          {endedFold.foldAt === endedFold.rows.length && <EndedFoldRow fold={endedFold} />}
          </>
        )}
      </div>
      {roomMenu && createPortal(
        <div
          role="menu"
          onMouseDown={(e) => e.stopPropagation()}
          style={{ left: roomMenu.x, top: roomMenu.y }}
          className="fixed z-[200] w-40 overflow-hidden rounded-lg border border-border bg-panel py-1 text-[0.75rem] shadow-xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              togglePinnedRoom(me, roomMenu.roomId);
              setRoomMenu(null);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink hover:bg-panel-alt"
          >
            <span>📌</span>
            {pinnedIds.includes(roomMenu.roomId) ? '고정 해제' : '상단 고정'}
          </button>
          {menuRoom && (unreadMap[menuRoom.id] ?? 0) > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                markRoomRead.mutate({ roomId: menuRoom.id, userId: me, since: menuRoom.joinedAt[me] });
                setRoomMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink hover:bg-panel-alt"
            >
              <span>✓</span>
              읽음 처리
            </button>
          )}
          {menuRoom && hasRoomInfo(menuRoom) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRoomMenu(null);
                setInfoSwitch(false);
                setInfoRoomId(menuRoom.id);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink hover:bg-panel-alt"
            >
              <span>⚙️</span>
              방 정보
            </button>
          )}
          {/* 종류 전환 — 방 정보 수정 화면을 종류가 바뀐 채로 연다(기업명·사업구분을 적고 저장) */}
          {menuRoom && kindSwitchLabel(menuRoom, me, isAdmin) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRoomMenu(null);
                setInfoSwitch(true);
                setInfoRoomId(menuRoom.id);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink hover:bg-panel-alt"
            >
              <span>🔁</span>
              {kindSwitchLabel(menuRoom, me, isAdmin)}
            </button>
          )}
          {menuRoom && isProjectRoom(menuRoom) && roomInfoAccess(menuRoom, me, isAdmin).info && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setRoomMenu(null);
                endProject.toggle(menuRoom);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink hover:bg-panel-alt"
            >
              <span>🏁</span>
              {endProject.label(menuRoom)}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const id = roomMenu.roomId;
              setRoomMenu(null);
              handleHideRoom(id);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink hover:bg-panel-alt"
          >
            <X size={12} className="text-ink3" />
            대화방 숨기기
          </button>
        </div>,
        document.body,
      )}
      {infoRoom && (
        <EditRoomInfoModal key={`${infoRoom.id}:${infoSwitch}`} room={infoRoom} me={me} isAdmin={isAdmin} variant="dialog" switchKind={infoSwitch} onClose={() => setInfoRoomId(null)} />
      )}
      {ticketPane}
    </div>
    </ProfileCardHost>
  );
}

/**
 * 목록 썸네일 — 누르면 방을 여는 대신 명함을 띄운다(PC). 1:1은 상대, 나와의 채팅은 나, 단체방은 방 명함.
 * 명함 틀(ProfileCardHost) 안에서 그려야 해서 따로 둔다.
 */
function ListThumb({ room, me, meName, otherId, display, children }: { room: ChatRoom; me: string; meName: string; otherId: string | null; display: string; children: ReactNode }) {
  const openProfile = useOpenProfileCard();
  const openRoomCard = useOpenRoomCard();
  const isSelf = isSelfRoom(room);
  const isDirect = room.type === 'direct';
  const canOpen = isSelf || (isDirect ? !!otherId : hasRoomInfo(room));
  // 명함이 없는 방(공지방 등)은 썸네일도 줄처럼 — 누르면 방이 열린다
  if (!canOpen) return <div className="relative shrink-0">{children}</div>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (isSelf) openProfile?.(me, e.currentTarget, meName);
        else if (isDirect) { if (otherId) openProfile?.(otherId, e.currentTarget, display); }
        else openRoomCard?.(room.id, e.currentTarget);
      }}
      title={isSelf ? '내 프로필' : isDirect ? `${display} 프로필` : '방 정보'}
      className="relative shrink-0 cursor-pointer rounded-[0.625rem] hover:ring-2 hover:ring-[#4ea8de]/50"
    >
      {children}
    </button>
  );
}

function MessengerThread({
  room,
  me,
  meName,
  isAdmin,
  users,
  onBack,
  jumpTo,
  onJumped,
  ticketsButton,
}: {
  room: ChatRoom;
  me: string;
  meName: string;
  isAdmin: boolean;
  users: any[];
  onBack: () => void;
  /** 열자마자 이 메시지 자리로 간다(업무 창의 [대화에서 보기]) — 가고 나면 onJumped 로 알린다 */
  jumpTo?: string | null;
  onJumped?: () => void;
  /** 머리의 [업무] 단추 — 창은 MessengerPanel 이 연다 */
  ticketsButton?: ReactNode;
}) {
  const displayName = getRoomDisplayName(room, me, users);
  const presenceMap = useAllUserPresences();
  const openProfile = useOpenProfileCard();
  const openRoomCard = useOpenRoomCard();
  const { data: messages = [] } = useChatThread(room.id);
  const { data: rooms = [] } = useChatRooms(me);
  const markRead = useMarkRead();
  const leave = useLeaveRoom();
  const remove = useDeleteRoom();
  // 방 정보(이름·종류·사진) — 방 목록 우클릭 메뉴와 같은 창·같은 규칙
  const { rolesIn, tagsIn } = useProjectRoles();
  const infoAccess = roomInfoAccess(room, me, isAdmin);
  const [infoOpen, setInfoOpen] = useState(false);
  const updateReactions = useUpdateMessageReactions(room.id);
  const deleteMessage = useDeleteMessage(room.id);
  const deleteConfirm = useDeleteMessageConfirm();
  const handleDeleteMessage = async (msg: ChatMessage) => {
    // 한 말풍선에 든 것(사진 여러 장·글+사진)은 함께 지운다
    const now = new Date();
    const own = bubbleMessagesOf(processedItems, msg)
      .filter((m) => canDeleteMessage(m, me, now).allowed)
      .map((m) => m.id);
    const messageIds = own.length ? own : [msg.id];
    // 업무로 등록된 메시지면 업무도 취소된다고 알린다
    if (!(await confirmDialog(deleteConfirm(messageIds)))) return;
    try {
      await deleteMessage.mutateAsync({ messageIds, actor: { id: me, name: meName } });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '삭제에 실패했습니다.');
    }
  };

  const handleToggleEmoji = async (messageId: string, emoji: string) => {
    if (isEndedProject(room)) return; // 종료된 과제방은 읽을 수만 있다
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg) return;

    const curReactions = targetMsg.reactions ? { ...targetMsg.reactions } as Record<string, string[]> : {} as Record<string, string[]>;
    const userList = curReactions[emoji] ? [...curReactions[emoji]] : [];

    let nextUserList: string[];
    if (userList.includes(me)) {
      nextUserList = userList.filter((uid) => uid !== me);
    } else {
      nextUserList = [...userList, me];
    }

    if (nextUserList.length === 0) {
      delete curReactions[emoji];
    } else {
      curReactions[emoji] = nextUserList;
    }

    try {
      await updateReactions.mutateAsync({ messageId, reactions: curReactions });
    } catch {
      window.alert("반응 업데이트에 실패했습니다.");
    }
  };

  const [inviting, setInviting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<{ m: ChatMessage; x: number; y: number; mine: boolean } | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [forwardMessage, setForwardMessage] = useState<ChatMessage | null>(null);
  /** 읽음 명단을 연 메시지 id — 메시지 자체는 최신 목록에서 다시 찾아 창을 연 동안 읽은 사람이 바로 반영되게 한다 */
  const [readStatusMsgId, setReadStatusMsgId] = useState<string | null>(null);
  const readStatusMsg = readStatusMsgId ? messages.find((x) => x.id === readStatusMsgId) ?? null : null;
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  const [hasNewMsg, setHasNewMsg] = useState(false);
  /** 맨 아래 메시지 — 바뀌면 새 메시지가 온 것(위로 올려 옛 메시지를 받아 길이만 늘어난 것과 구분) */
  const lastId = messages.at(-1)?.id ?? null;
  const prevLastIdRef = useRef(lastId);
  const isInitialLoadRef = useRef(true);
  const prevRoomIdRef = useRef(room.id);

  useEffect(() => {
    if (!activeMenu) return;
    const close = () => setActiveMenu(null);
    const timer = setTimeout(() => {
      window.addEventListener('click', close);
      window.addEventListener('contextmenu', close);
    }, 50);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [activeMenu]);

  /** saveAll: 메시지 하나의 사진들을 연 것 — 창에 '전체 저장'(방 전체 사진함에서 연 것은 아님) */
  const [viewer, setViewer] = useState<{ attachments: Attachment[]; initialIdx: number; saveAll?: boolean } | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 입력창(PC·모바일 공용) — 끌어놓기·붙여넣기 파일을 넘긴다 */
  const composerRef = useRef<ChatComposerHandle>(null);
  // 종료된 과제방은 읽을 수만 있다 — 입력창 자리에 안내와 [다시 진행 중으로]
  const ended = isEndedProject(room);
  const endProject = useEndProject({ id: me, name: meName, isAdmin });
  const readonly = room.type === 'notice' || ended;

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    nav.onScroll();
    const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 150;
    setShowScrollBtn(!isAtBottom);
    if (isAtBottom) {
      setHasNewMsg(false);
    }
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      setHasNewMsg(false);
    }
  };

  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  /** 나눠 받은 메시지 위에서의 위로 올려 더 받기·검색·원문 이동(웹·모바일 공용) */
  const nav = useThreadNavigator({ roomId: room.id, messages, scrollRef, searchQuery });
  /** 답장 인용을 누르면 원본 메시지로 이동해 잠깐 강조한다. 아직 안 받은 옛 메시지면 받아 온 뒤 이동한다. */
  const { reveal } = nav;
  const jumpToMessage = useCallback(async (messageId: string) => {
    const el = await reveal(messageId);
    if (!el) {
      window.alert('원본 메시지를 찾을 수 없습니다.');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('chat-jump-highlight');
    void el.offsetWidth; // 같은 메시지를 연달아 눌러도 강조 애니메이션이 다시 돌게
    el.classList.add('chat-jump-highlight');
    window.setTimeout(() => el.classList.remove('chat-jump-highlight'), 1800);
  }, [reveal]);
  useEffect(() => {
    if (!jumpTo) return;
    onJumped?.();
    void jumpToMessage(jumpTo);
  }, [jumpTo, onJumped, jumpToMessage]);

  const [showFileBox, setShowFileBox] = useState(false);
  /** 업무로 등록할 메시지 — 메시지 메뉴의 [업무로 등록] */
  const [ticketFor, setTicketFor] = useState<ChatMessage | null>(null);
  /** 고칠 업무 — 내가 보낸 업무 메시지 메뉴의 [업무 수정](업무 창의 수정과 같은 창) */
  const [ticketEdit, setTicketEdit] = useState<ChatTicket | null>(null);
  /** 파일함 — 안 받은 옛 메시지의 파일까지(열었을 때 서버에서 받는다. 받기 전엔 받아 둔 것으로) */
  const { data: fileMessages } = useRoomFiles(room.id, showFileBox);

  // 파일함 — 예전 메시지(attachment)와 서식 메시지(attachments 여러 개)를 모두(웹·PWA 공용 roomFilesOf)
  const filesInRoom = useMemo(() => roomFilesOf(fileMessages ?? messages), [fileMessages, messages]);

  const [showMemberList, setShowMemberList] = useState(false);
  /** 참여자 목록에서 케밥 메뉴가 열린 사람, 내보내기 확인 단계 */
  const [memberMenu, setMemberMenu] = useState<MemberMenuAnchor | null>(null);
  /** 케밥 메뉴에서 내보내기를 한 번 더 확인받는 중 */
  const [confirming, setConfirming] = useState<'kick' | null>(null);
  const closeMemberList = () => {
    setShowMemberList(false);
    setMemberMenu(null);
    setConfirming(null);
  };
  const kick = useKickMember();
  const roles = rolesIn(room);
  const roleTags = tagsIn(room);
  /** 그 사람을 내보낼 수 있는지 — 대화방에 "○○님이 △△님을 내보냈습니다" 로 남는다 */
  const canKick = (targetId: string) => canKickMember(room, me, isAdmin, targetId);
  const closeMemberMenu = () => {
    setMemberMenu(null);
    setConfirming(null);
  };
  const onKick = async (targetId: string, targetName: string) => {
    if (kick.isPending) return;
    // 확인은 케밥 메뉴 안에서 한 번 더 받는다
    try {
      await kick.mutateAsync({ roomId: room.id, targetId, targetName, kicker: { id: me, name: meName, isAdmin } });
      closeMemberMenu();
    } catch (e) {
      window.alert(`내보내지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };
  /** @멘션 후보 — 이 방 참여자(나 제외) */
  const mentionCandidates = useMemo<MentionCandidate[]>(
    () =>
      room.members
        .filter((id) => id !== me)
        .map((id) => users.find((u) => u.id === id))
        .filter((u): u is NonNullable<typeof u> => Boolean(u))
        .map((u) => ({ id: u.id, name: u.name, position: u.position, dept: u.dept })),
    [room.members, users, me],
  );
  // 방 명함과 같은 순서 — 나 → 본부장·총괄PL·PL·개발PL → 이름 순
  const memberDetails = orderMembers(
    room.members.map((mId) => users.find((u) => u.id === mId)).filter((u): u is NonNullable<typeof u> => Boolean(u)),
    me,
    roles,
  );

  const [isDragging, setIsDragging] = useState(false);
  /** 수정 창이 열려 있으면 그 창의 파일 넣기 — 끌어놓은 파일을 입력창이 아니라 수정 중인 메시지에 넣는다 */
  const editAttachRef = useRef<EditAttach | null>(null);
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // 읽기만 하는 방(공지·종료된 과제) — 받지 않는다고 알려 둔다. 안 그러면 놓은 파일을 브라우저가 열어 화면을 떠난다
    if (readonly) {
      e.dataTransfer.dropEffect = 'none';
      return;
    }
    setIsDragging(true);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (readonly) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      if (editAttachRef.current) editAttachRef.current(e.dataTransfer.files);
      else composerRef.current?.attachFiles(e.dataTransfer.files);
    }
  };

  // 검색 시 전체 대화를 유지하면서 위치 탐색만 하도록 변경
  const filteredMessages = messages;

  const processedItems = useMemo(() => processMessageBundles(filteredMessages), [filteredMessages]);

  const canLeave = isGroupLike(room.type) || room.type === 'dept';
  const showRoomInfo = hasRoomInfo(room);
  // 부서방은 부서가 있는 한 유지 — 관리자도 삭제하지 않는다(부서 삭제 시 일반 단체방으로 전환).
  const canDelete = isAdmin && room.type !== 'dept' && !isSelfRoom(room);

  const onLeave = async () => {
    if (leave.isPending) return;
    if (!(await confirmDialog(`'${room.name}' 방에서 나가시겠어요?\n대화 내용은 보존됩니다.`))) return;
    await leave.mutateAsync({ roomId: room.id, userId: me, userName: meName });
    onBack();
  };
  const onDelete = async () => {
    if (remove.isPending) return;
    if (!(await confirmDialog(`'${room.name}' 방을 삭제하시겠어요?\n목록에서 숨겨지지만 대화 내용은 보존되어 관리자가 조회할 수 있습니다.`))) return;
    await remove.mutateAsync({ roomId: room.id, adminId: me, adminName: meName });
    onBack();
  };
  const onDeleteDirect = async () => {
    if (!(await confirmDialog('이 대화방을 목록에서 숨길까요?\n(새 메시지가 오면 다시 보입니다.)'))) return;
    hideRoom(me, room.id);
    onBack();
  };

  // 읽음 처리 — 들어올 때뿐 아니라 방을 열어 둔 동안 새로 온 메시지도(안 그러면 보낸 사람 쪽 숫자가 안 줄어든다)
  // 다른 창·탭을 보는 동안은 읽음으로 치지 않는다 — 돌아오면 그때 읽음 처리(windowActive 가 바뀌며 다시 돈다)
  const windowActive = useWindowActive();
  const joinedSince = room.joinedAt[me];
  const myUnreadCount = useMemo(() => messages.filter((m) => isUnreadFor(m, me, joinedSince)).length, [messages, me, joinedSince]);
  // 서버가 세는 이 방 안 읽음 — 불러온 최근 메시지 밖(오래된 메시지)에 안 읽은 게 남아 있어도 읽음 처리를 돌린다.
  // (화면에 불러온 메시지만 보면, 오래된 안 읽음은 들어가도 영영 안 사라졌다)
  const { data: unreadMap = {} } = useUnreadCounts(me);
  const serverUnread = unreadMap[room.id] ?? 0;
  useEffect(() => {
    if (windowActive && (myUnreadCount > 0 || serverUnread > 0)) markRead.mutate({ roomId: room.id, userId: me, since: joinedSince });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myUnreadCount, serverUnread, room.id, me, windowActive, joinedSince]);

  useEffect(() => {
    if (prevRoomIdRef.current !== room.id) {
      prevRoomIdRef.current = room.id;
      isInitialLoadRef.current = true;
      prevLastIdRef.current = null;
    }
  }, [room.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    if (isInitialLoadRef.current) {
      if (filteredMessages.length > 0) {
        el.scrollTop = el.scrollHeight;
        requestAnimationFrame(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }
        });
        setTimeout(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
          }
        }, 100);
        isInitialLoadRef.current = false;
        setHasNewMsg(false);
      }
    } else {
      const isAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 200;
      if (lastId !== prevLastIdRef.current) {
        if (isAtBottom) {
          el.scrollTop = el.scrollHeight;
          setHasNewMsg(false);
        } else {
          setHasNewMsg(true);
        }
      }
    }
    prevLastIdRef.current = lastId;
  }, [lastId, room.id]);

  const handlePaste = (e: React.ClipboardEvent<any>) => {
    // 입력창 안에서 붙여넣은 사진은 편집기가 이미 넣었다 — 여기서 또 넣으면 두 장이 된다
    if (readonly || e.defaultPrevented) return;
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;

    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          const ext = file.type.split('/')[1] || 'png';
          const namedFile = new File(
            [file],
            `capture_${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${i + 1}.${ext}`,
            { type: file.type }
          );
          imageFiles.push(namedFile);
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      if (editAttachRef.current) editAttachRef.current(imageFiles);
      else composerRef.current?.attachFiles(imageFiles);
    }
  };

  if (inviting) {
    return <InviteView room={room} meName={meName} onCancel={() => setInviting(false)} onDone={() => setInviting(false)} />;
  }

  return (
    <div className="flex h-full w-full bg-white relative">
      {showFileBox ? (
        <DesktopFileBoxPanel
          files={filesInRoom}
          onClose={() => setShowFileBox(false)}
          onOpenImage={(att, list) => setViewer({ attachments: list, initialIdx: Math.max(0, list.indexOf(att)) })}
        />
      ) : (
        <div
          onDragOver={handleDragOver}
          onPaste={handlePaste}
          className="flex-1 flex h-full flex-col relative min-w-0"
        >
      {isDragging && !readonly && (
        <div
          onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragging(false); }}
          onDrop={handleDrop}
          className="absolute inset-0 z-[60] flex flex-col items-center justify-center bg-[#f2f8fc]/95 backdrop-blur-xs border-2 border-dashed border-amber m-2 rounded-2xl"
        >
          <Download size={32} className="text-amber mb-2" />
          <div className="text-[0.8125rem] font-extrabold text-[#1c2536]">{editingMsgId ? '여기에 파일을 놓아 수정 중인 메시지에 넣기' : '여기에 파일을 놓아 전송'}</div>
          <div className="text-[0.65625rem] text-ink3 mt-1">최대 {Math.floor(MAX_ATTACHMENT_BYTES / 1024 / 1024)}MB</div>
        </div>
      )}

      {(() => {
        const isDirect = room.type === 'direct';
        const isSelf = isSelfRoom(room);
        const otherId = isDirect ? room.members.find((m) => m !== me) : null;
        const otherPresence = otherId ? presenceMap[otherId] : null;
        // 과제방은 기업명 첫 글자, 다른 단체방은 👥
        const headerAvatar = roomAvatar(room);
        const headerThumb = roomThumbStyle(room, me);

        return (
          <div className="relative flex shrink-0 items-center gap-2.5 border-b border-border bg-panel px-2.5 py-2.5">
            {/* 참여자 목록 — 머리 아래에 가볍게 뜨는 창. 바깥을 누르면 닫힌다 */}
            {showMemberList && !isDirect && !isSelf && (
              <>
                <div className="fixed inset-0 z-20" onClick={closeMemberList} />
                {/* 목록을 굴리면 메뉴는 닫는다 — 메뉴는 목록 밖(화면 기준)에 떠 있어 따라 움직이지 않는다 */}
                <div onScroll={() => setMemberMenu(null)} className="absolute left-2 right-2 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-border bg-panel p-2 shadow-lg">
                  <div className="px-1.5 pb-1.5 text-[0.6875rem] font-bold text-ink2">참여자 {memberDetails.length}</div>
                  {memberDetails.map((m) => {
                    const p = presenceMap[m.id];
                    const menuOpenHere = memberMenu?.id === m.id;
                    const kickable = canKick(m.id);
                    return (
                      <div key={m.id} className="relative flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-[0.71875rem] hover:bg-panel-alt/60">
                        <button
                          type="button"
                          disabled={!openProfile}
                          onClick={(e) => openProfile?.(m.id, e.currentTarget, m.name)}
                          title={`${m.name} 프로필`}
                          className="flex min-w-0 cursor-pointer items-center gap-2 text-left disabled:cursor-default"
                        >
                          <div className="relative shrink-0">
                            <span style={{ backgroundColor: getAvatarStyle(m.id).bg, color: getAvatarStyle(m.id).text }} className="relative overflow-hidden grid h-6 w-6 place-items-center rounded-full text-[0.625rem] font-bold">
                              {m.name?.[0] ?? '?'}
                              <ChatAvatarPhoto userId={m.id} />
                            </span>
                            <PresenceDot presence={p} size="sm" />
                          </div>
                          {m.id === me && <MeTag />}
                          <span className="flex min-w-0 items-center">
                            <span className="font-semibold text-ink truncate">{m.name}</span>
                            <RoleTag roles={roleTags[m.id]} />
                          </span>
                          <BirthdayMark userId={m.id} />
                          <span className="truncate text-[0.625rem] text-ink3">{m.position ?? ''}{m.dept ? ` · ${m.dept}` : ''}</span>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          {p && <PresenceBadge presence={p} showMessage={false} size="xs" />}
                          {kickable && (
                            <button
                              type="button"
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                setMemberMenu(menuOpenHere ? null : { id: m.id, right: r.right, top: r.top, bottom: r.bottom });
                                setConfirming(null);
                              }}
                              aria-label={`${m.name} 더보기`}
                              className="grid h-6 w-6 place-items-center rounded-md text-ink3 hover:bg-panel-alt hover:text-ink"
                            >
                              <MoreVertical size={14} />
                            </button>
                          )}
                        </div>
                        {/* 케밥 메뉴 — 내보내기는 한 번 더 확인 */}
                        {menuOpenHere && memberMenu && (
                          <MemberMenuLayer anchor={memberMenu}>
                            {!confirming ? (
                              <button type="button" onClick={() => setConfirming('kick')} className="block w-full rounded-md px-2.5 py-1.5 text-left text-[0.75rem] text-danger hover:bg-panel-alt">
                                내보내기
                              </button>
                            ) : (
                              <div className="px-2 py-1.5">
                                <div className="text-[0.71875rem] text-ink">{`${m.name}님을 내보낼까요?`}</div>
                                <div className="mt-1.5 flex justify-end gap-1">
                                  <button type="button" onClick={closeMemberMenu} className="rounded-md px-2 py-1 text-[0.6875rem] text-ink2 hover:bg-panel-alt">
                                    취소
                                  </button>
                                  <button
                                    type="button"
                                    disabled={kick.isPending}
                                    onClick={() => void onKick(m.id, m.name)}
                                    className="rounded-md bg-danger px-2 py-1 text-[0.6875rem] font-semibold text-white hover:opacity-90 disabled:opacity-50"
                                  >
                                    내보내기
                                  </button>
                                </div>
                              </div>
                            )}
                          </MemberMenuLayer>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            <button onClick={onBack} title="목록" className="grid h-7 w-7 place-items-center rounded-lg text-[1rem] text-ink2 hover:bg-panel-alt">←</button>
            <div className="relative shrink-0">
              {/* 방 사진 — 단체방은 방 명함, 1:1은 상대 명함, 나와의 채팅은 내 명함(참여자 목록은 'N명 ▼') */}
              <button
                type="button"
                onClick={(e) => {
                  if (isSelf) openProfile?.(me, e.currentTarget, meName);
                  else if (hasRoomInfo(room)) openRoomCard?.(room.id, e.currentTarget, { inRoom: true });
                  else if (!isDirect) setShowMemberList((prev) => !prev); // 공지방 등 — 예전처럼 참여자 목록
                  else if (otherId) openProfile?.(otherId, e.currentTarget, displayName);
                }}
                title={isSelf ? '내 프로필' : isDirect ? `${displayName} 프로필` : hasRoomInfo(room) ? '방 정보' : '참여자 목록 보기'}
                className="relative overflow-hidden grid h-8 w-8 cursor-pointer place-items-center rounded-[0.625rem] text-[0.875rem] font-bold hover:ring-2 hover:ring-[#4ea8de]/50"
                style={thumbCss(headerThumb)}
              >
                {isSelf ? '나' : isDirect ? displayName[0] : headerAvatar.label}
                <ChatAvatarPhoto userId={isDirect ? otherId : isSelf ? me : null} />
                {!isDirect && !isSelf && <RoomAvatarPhoto url={room.photoUrl} />}
              </button>
              {isDirect && <PresenceDot presence={otherPresence} size="md" />}
            </div>
            <div className="min-w-0 flex-1 ml-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <RoomTag room={room} />
                <span className="truncate text-[0.78125rem] font-bold text-ink">{displayName}</span>
                {isDirect && <BirthdayMark userId={otherId} />}
                {isDirect && otherPresence && (
                  <PresenceBadge presence={otherPresence} showMessage={false} size="xs" />
                )}
                {showRoomInfo && canEditRoomInfo(infoAccess) && (
                  <button
                    onClick={() => setInfoOpen(true)}
                    title="방 정보"
                    className="opacity-60 hover:opacity-100 hover:text-teal transition-all shrink-0 cursor-pointer p-0.5"
                  >
                    <Pencil size={11} />
                  </button>
                )}
              </div>
              {isSelf ? (
                <div className="text-[0.625rem] text-ink3">나만 보는 대화방</div>
              ) : room.type !== 'direct' ? (
                <button
                  onClick={() => setShowMemberList((prev) => !prev)}
                  className="text-[0.625rem] text-ink3 hover:text-teal font-semibold hover:underline transition-colors flex items-center gap-0.5"
                >
                  {room.members.length}명 {showMemberList ? '▲' : '▼'}
                </button>
              ) : otherPresence?.message ? (
                <div className="text-[0.625rem] text-teal truncate font-medium">
                  {otherPresence.message}
                </div>
              ) : null}
            </div>
            {/* 오른쪽 단추 묶음 — 서로 붙여 두어 방 이름 자리를 넓힌다 */}
            <div className="flex shrink-0 items-center">
            {!isSelf && ticketsButton}
            <button
              onClick={() => {
                setShowSearch((prev) => !prev);
                if (showSearch) setSearchQuery('');
              }}
              title="대화 검색"
              className={`grid h-7 w-7 place-items-center rounded-lg text-[0.9375rem] hover:bg-panel-alt ${showSearch ? 'text-amber bg-panel-alt' : 'text-ink2'}`}
            >
              🔍
            </button>
            <button
              onClick={() => {
                setShowFileBox((prev) => !prev);
              }}
              title="파일함 모아보기"
              className={`grid h-7 w-7 place-items-center rounded-lg text-[0.875rem] hover:bg-panel-alt ${showFileBox ? 'text-amber bg-panel-alt' : 'text-ink2'}`}
            >
              📁
            </button>
            {(isGroupLike(room.type) || room.type === 'dept') && (
              <button onClick={() => setInviting(true)} title="참여자 초대" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[1.0625rem] leading-none text-ink2 hover:bg-panel-alt">＋</button>
            )}
            {(canLeave || canDelete || showRoomInfo || room.type === 'direct') && (
              <div className="relative shrink-0">
                <button onClick={() => setMenuOpen((v) => !v)} title="더보기" className="grid h-7 w-7 place-items-center rounded-lg text-[1rem] leading-none text-ink2 hover:bg-panel-alt">⋮</button>
                {menuOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                    <div className="absolute right-0 top-8 z-20 w-32 overflow-hidden rounded-lg border border-border bg-panel py-1 shadow-lg">
                      {showRoomInfo && (
                        <button onClick={() => { setMenuOpen(false); setInfoOpen(true); }} className="block w-full px-3 py-2 text-left text-[0.75rem] text-ink hover:bg-panel-alt">
                          방 정보
                        </button>
                      )}
                      {isProjectRoom(room) && infoAccess.info && (
                        <button onClick={() => { setMenuOpen(false); endProject.toggle(room); }} className="block w-full px-3 py-2 text-left text-[0.75rem] text-ink hover:bg-panel-alt">{endProject.label(room)}</button>
                      )}
                      {canLeave && (
                        <button onClick={() => { setMenuOpen(false); onLeave(); }} className="block w-full px-3 py-2 text-left text-[0.75rem] text-ink hover:bg-panel-alt">방 나가기</button>
                      )}
                      {canDelete && (
                        <button onClick={() => { setMenuOpen(false); onDelete(); }} className="block w-full px-3 py-2 text-left text-[0.75rem] text-danger hover:bg-panel-alt">방 삭제</button>
                      )}
                      {room.type === 'direct' && (
                        <button onClick={() => { setMenuOpen(false); onDeleteDirect(); }} className="block w-full px-3 py-2 text-left text-[0.75rem] text-danger hover:bg-panel-alt">대화방 숨기기</button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
            </div>
          </div>
        );
      })()}

      {room.type === 'project' && <ProjectInfoBar room={room} me={me} onOpenInfo={() => setInfoOpen(true)} />}

      {showSearch && (
        <div className="shrink-0 border-b border-border bg-panel px-4 py-2 flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-full border border-border-hi bg-panel px-3 py-1.5">
            <Search size={12} className="text-ink3 shrink-0" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
              placeholder="메시지 또는 첨부파일명 검색..."
              className="w-full bg-transparent text-[0.6875rem] text-ink outline-none placeholder:text-ink3"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="text-ink3 hover:text-ink w-4 h-4 grid place-items-center rounded bg-black/5 cursor-pointer"
              >
                <X size={10} />
              </button>
            )}
          </div>
          {nav.search.count > 0 && (
            <div className="flex items-center gap-1.5 shrink-0 text-[0.6875rem] font-bold text-ink2 bg-panel-alt rounded-full px-2.5 py-1 select-none">
              <button
                type="button"
                onClick={nav.search.prev}
                className="text-[0.8125rem] leading-none px-1 hover:text-ink active:scale-90 transition-transform cursor-pointer"
              >
                ◀
              </button>
              <span className="tabular-nums">
                {nav.search.index + 1}/{nav.search.count}
              </span>
              <button
                type="button"
                onClick={nav.search.next}
                className="text-[0.8125rem] leading-none px-1 hover:text-ink active:scale-90 transition-transform cursor-pointer"
              >
                ▶
              </button>
            </div>
          )}
        </div>
      )}

      <div ref={scrollRef} onScroll={handleScroll} className="content-scroll flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        {nav.loadingOlder && <div className="py-2 text-center text-[0.65625rem] text-ink3">이전 대화를 불러오는 중…</div>}
        {processedItems.length === 0 && (
          <div className="py-12 text-center text-[0.71875rem] text-ink3">{searchQuery ? '검색된 메시지가 없습니다' : '대화 내용이 없습니다'}</div>
        )}
        {processedItems.map((item, idx) => {
          const m = item.message;
          let prevMsg: ChatMessage | null = null;
          if (idx > 0) {
            const prevItem = processedItems[idx - 1];
            if (prevItem.bundleMessages && prevItem.bundleMessages.length > 0) {
              prevMsg = prevItem.bundleMessages[prevItem.bundleMessages.length - 1];
            } else {
              prevMsg = prevItem.message;
            }
          }
          const showDateDivider = !prevMsg || (() => {
            const d1 = new Date(m.at).toDateString();
            const d2 = prevMsg.at ? new Date(prevMsg.at).toDateString() : '';
            return d1 !== d2;
          })();
          // 같은 사람이 같은 분에 이어 보낸 메시지는 바짝 붙이고 프로필(이름·사진)은 첫 말풍선에만
          const groupedWithPrev = !showDateDivider && isGroupedWithPrevious(prevMsg, m);

          const formatDateDivider = (iso?: string) => {
            if (!iso) return '';
            const d = new Date(iso);
            if (isNaN(d.getTime())) return '';
            const y = d.getFullYear();
            const month = d.getMonth() + 1;
            const day = d.getDate();
            const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
            const dayName = dayNames[d.getDay()];
            return `${y}년 ${month}월 ${day}일 ${dayName}요일`;
          };

          return (
            <div key={m.id} id={`msg-${m.id}`} data-msg-ids={(item.bundleMessages ?? [m]).map((x) => x.id).join(' ')} className={`space-y-2.5 ${idx === 0 ? '' : groupedWithPrev ? 'mt-1' : 'mt-2.5'}`}>
              {showDateDivider && (
                <div className="my-3 flex justify-center">
                  <span className="rounded-full bg-panel-alt px-3.5 py-1 text-[0.625rem] font-extrabold text-ink3 tracking-wider shadow-3xs border border-border/40 select-none">
                    📅 {formatDateDivider(m.at)}
                  </span>
                </div>
              )}
              {(() => {
                const curLastMsg = item.bundleMessages && item.bundleMessages.length > 0
                  ? item.bundleMessages[item.bundleMessages.length - 1]
                  : item.message;

                const nextItem = idx < processedItems.length - 1 ? processedItems[idx + 1] : null;
                const nextFirstMsg = nextItem
                  ? (nextItem.bundleMessages && nextItem.bundleMessages.length > 0
                      ? nextItem.bundleMessages[0]
                      : nextItem.message)
                  : null;

                const hideTime = Boolean(
                  nextFirstMsg &&
                  nextFirstMsg.type !== 'system' &&
                  curLastMsg.type !== 'system' &&
                  nextFirstMsg.senderId === curLastMsg.senderId &&
                  isSameMinute(curLastMsg.at, nextFirstMsg.at)
                );
                const showTime = !hideTime;

                if (item.type === 'composite-bundle') {
                  return (
                    <CompositeMessageBubble
                      item={item}
                      me={me}
                      group={isGroupLike(room.type)}
                      roomMembers={audienceOf(room, m)}
                      role={roleTags[m.senderId ?? '']}
                      onOpenImage={(att, list) => setViewer({ attachments: list, initialIdx: Math.max(0, list.indexOf(att)), saveAll: true })}
                      locked={ended}
                      onReply={setReplyTo}
                      onJumpToMessage={jumpToMessage}
                      onToggleEmoji={handleToggleEmoji}
                      showTime={showTime}
                      showProfile={!groupedWithPrev}
                      onShowReadStatus={() => setReadStatusMsgId(m.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setActiveMenu({ m, x: e.clientX, y: e.clientY, mine: m.senderId === me });
                      }}
                    />
                  );
                }

                return (
                  <MessageBubble
                    m={m}
                    me={me}
                    group={isGroupLike(room.type)}
                    roomMembers={audienceOf(room, m)}
                    role={roleTags[m.senderId ?? '']}
                    // 서식 메시지는 본문 속 사진들을 함께 넘긴다 — 넘겨 보기·전체 저장(휴대폰과 같게)
                    onOpenImage={(att, list) => setViewer({ attachments: list.length ? list : [att], initialIdx: Math.max(0, list.indexOf(att)), saveAll: true })}
                    locked={ended}
                    onReply={setReplyTo}
                    onRegisterTicket={isSelfRoom(room) || ended ? undefined : setTicketFor}
                    onJumpToMessage={jumpToMessage}
                    isEditing={editingMsgId === m.id}
                    mentionMembers={mentionCandidates}
                    editAttachRef={editAttachRef}
                    onStartEdit={() => setEditingMsgId(m.id)}
                    onCancelEdit={() => setEditingMsgId(null)}
                    onToggleEmoji={handleToggleEmoji}
                    searchQuery={searchQuery}
                    isSearchActive={nav.search.activeId === m.id}
                    showTime={showTime}
                    showProfile={!groupedWithPrev}
                    onShowReadStatus={() => setReadStatusMsgId(m.id)}
                    onContextMenu={(e) => {
                      if (m.type === 'system') return;
                      e.preventDefault();
                      e.stopPropagation();
                      setActiveMenu({ m, x: e.clientX, y: e.clientY, mine: m.senderId === me });
                    }}
                  />
                );
              })()}
            </div>
          );
        })}
        {!searchQuery && <OutboxBubbles roomId={room.id} me={me} noRetry={ended} />}
        {filteredMessages.length === 0 && searchQuery && (
          <div className="py-12 text-center text-[0.71875rem] text-ink3">검색된 메시지가 없습니다</div>
        )}
      </div>
      {/* 높이 0 기준점 — 입력창이 길어져도 버튼이 항상 입력창 바로 위에 뜬다 */}
      <div className="relative h-0 shrink-0">
        {showScrollBtn && (
          <button
            onClick={scrollToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2.5 text-[0.6875rem] font-extrabold text-[#101830] shadow-lg border border-[#e2e8f0] active:scale-95 transition-all select-none animate-bounce whitespace-nowrap"
            style={{ boxShadow: '0 4px 12px rgba(16, 24, 48, 0.15)' }}
          >
            ⬇ 최근 메시지
            {hasNewMsg && (
              <span className="w-2.5 h-2.5 rounded-full bg-[#ff4d4f] shadow-[0_0_0.375rem_#ff4d4f]" />
            )}
          </button>
        )}
      </div>


      {ended ? (
        infoAccess.info ? <EndedComposerNotice onReopen={() => endProject.toggle(room)} pending={endProject.pending} /> : <div className="shrink-0 border-t border-border bg-panel-alt px-4 py-3 text-center text-[0.6875rem] text-ink3">종료된 과제방입니다</div>
      ) : readonly ? (
        <div className="shrink-0 border-t border-border bg-panel-alt px-4 py-3 text-center text-[0.6875rem] text-ink3">공지 전용 방입니다</div>
      ) : (
        <ChatComposer
          key={room.id}
          ref={composerRef}
          roomId={room.id}
          senderId={me}
          senderName={meName}
          members={mentionCandidates}
          replyTo={replyTo ? { id: replyTo.id, senderName: replyTo.senderName || '알 수 없음', text: msgPreview(replyTo) } : null}
          onCancelReply={() => setReplyTo(null)}
        />
      )}
      </div>
      )}
      {/* 사진 크게 보기 — 대화 화면 바깥에 둔다(안에 두면 파일함을 연 동안엔 그려지지 않아, 파일함을 닫아야 사진이 떴다) */}
      {viewer && <ImageViewer attachments={viewer.attachments} initialIdx={viewer.initialIdx} saveAll={viewer.saveAll} onClose={() => setViewer(null)} />}
      {ticketFor && <TicketRegisterModal message={ticketFor} room={room} me={me} meName={meName} variant="dialog" onClose={() => setTicketFor(null)} />}
      {ticketEdit && <TicketRegisterModal ticket={ticketEdit} room={room} me={me} meName={meName} variant="dialog" onClose={() => setTicketEdit(null)} />}
      {activeMenu && (
        <MessageContextMenuPortal
          activeMenu={activeMenu}
          me={me}
          locked={ended}
          onClose={() => setActiveMenu(null)}
          onToggleEmoji={handleToggleEmoji}
          onReply={(msg) => setReplyTo(msg)}
          onForward={(msg) => setForwardMessage(msg)}
          onStartEdit={(msgId) => setEditingMsgId(msgId)}
          onRegisterTicket={isSelfRoom(room) ? undefined : setTicketFor}
          onEditTicket={setTicketEdit}
          onDownload={(att) => downloadAttachment(att)}
          onDelete={(msg) => void handleDeleteMessage(msg)}
          onShowReadStatus={(msg) => setReadStatusMsgId(msg.id)}
        />
      )}
      {readStatusMsg && (
        <ReadStatusDialog
          message={readStatusMsg}
          roomMembers={audienceOf(room, readStatusMsg)}
          me={me}
          meName={meName}
          onClose={() => setReadStatusMsgId(null)}
          onOpenRoom={(id) => {
            setReadStatusMsgId(null);
            requestOpenChatRoom(id);
          }}
        />
      )}
      {forwardMessage && createPortal(
        <DesktopForwardModal
          msg={forwardMessage}
          me={me}
          meName={meName}
          rooms={rooms}
          users={users}
          onClose={() => setForwardMessage(null)}
          onSuccess={() => {
            setForwardMessage(null);
            window.alert('성공적으로 전달되었습니다.');
          }}
        />,
        document.body
      )}
      {infoOpen && (
        <EditRoomInfoModal room={room} me={me} isAdmin={isAdmin} variant="dialog" onClose={() => setInfoOpen(false)} />
      )}
    </div>
  );
}


/** 메시지 읽음 명단 창 — 안 읽은 수를 누르거나 우클릭 메뉴 '읽음 확인'으로 연다. */
function ReadStatusDialog({
  message,
  roomMembers,
  me,
  meName,
  onClose,
  onOpenRoom,
}: {
  message: ChatMessage;
  roomMembers: string[];
  me: string;
  meName: string;
  onClose: () => void;
  onOpenRoom: (roomId: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[999999] flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label="읽음 확인"
        className="flex w-[21.25rem] max-h-[80vh] flex-col overflow-hidden rounded-xl bg-white shadow-2xl select-none"
        style={{ color: '#1c2536' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-3">
          <span className="text-[0.78125rem] font-extrabold text-ink">읽음 확인</span>
          <button type="button" onClick={onClose} aria-label="닫기" className="grid h-6 w-6 place-items-center rounded text-ink3 hover:bg-black/5">
            <X size={14} />
          </button>
        </div>
        <div className="mx-4 mb-2 truncate rounded-md bg-panel-alt px-2.5 py-1.5 text-[0.65625rem] text-ink2">{msgPreview(message)}</div>
        <ReadStatusList message={message} roomMembers={roomMembers} variant="desktop" me={me} meName={meName} onOpenRoom={onOpenRoom} />
      </div>
    </div>,
    document.body,
  );
}

function MessageContextMenuPortal({
  activeMenu,
  me,
  locked = false,
  onClose,
  onToggleEmoji,
  onReply,
  onForward,
  onStartEdit,
  onRegisterTicket,
  onEditTicket,
  onDownload,
  onDelete,
  onShowReadStatus,
}: {
  activeMenu: { m: ChatMessage; x: number; y: number; mine: boolean };
  me: string;
  /** 읽을 수만 있는 방(종료된 과제) — 반응·답장·수정·업무·삭제를 빼고 복사·전달·읽음 확인·다운로드만 둔다 */
  locked?: boolean;
  onClose: () => void;
  onToggleEmoji: (msgId: string, emoji: string) => void;
  onReply: (m: ChatMessage) => void;
  onForward: (m: ChatMessage) => void;
  onStartEdit: (msgId: string) => void;
  /** [업무로 등록] — 내가 보낸 메시지에만, 아직 업무가 아닐 때만 보인다. 없으면(나와의 채팅) 메뉴에 두지 않는다 */
  onRegisterTicket?: (m: ChatMessage) => void;
  /** [업무 수정] — 내가 보낸, 끝나지 않은 업무의 메시지에만 */
  onEditTicket: (t: ChatTicket) => void;
  onDownload: (att: Attachment) => void;
  onDelete: (m: ChatMessage) => void;
  onShowReadStatus: (m: ChatMessage) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const ticket = useTicketOfMessage(activeMenu.m.id);
  const ticketButton =
    onRegisterTicket && !ticket && !registerBlock(activeMenu.m, me) ? (
      <button
        onClick={() => { onClose(); onRegisterTicket(activeMenu.m); }}
        className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors text-[#2279ac] cursor-pointer"
      >
        업무로 등록
      </button>
    ) : ticket && ticket.issuerId === me && isOpenTicket(ticket) ? (
      <button
        onClick={() => { onClose(); onEditTicket(ticket); }}
        className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors text-[#2279ac] cursor-pointer"
      >
        수정
      </button>
    ) : null;
  /** 글 메시지는 [수정] 하나로 글과 업무(받는 사람·기한)를 함께 고친다 — 같은 뜻의 항목을 둘 두지 않는다 */
  const editsInPlace = activeMenu.m.type === 'text' && activeMenu.mine && !!ticket;
  const readStatusButton = (
    <button
      onClick={() => onShowReadStatus(activeMenu.m)}
      className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors cursor-pointer"
    >
      읽음 확인
    </button>
  );
  // 삭제 가능 여부는 공용 규칙 하나로 판단(본인·24시간·일반/사진/파일)
  const canDelete = canDeleteMessage(activeMenu.m, me, new Date()).allowed;
  const deleteButton = canDelete && !locked ? (
    <button
      onClick={() => { onClose(); onDelete(activeMenu.m); }}
      className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors text-danger cursor-pointer"
    >
      삭제
    </button>
  ) : null;
  const [pos, setPos] = useState({ x: activeMenu.x, y: activeMenu.y });

  // 화면을 그리기 전에 위치를 맞춘다 — useEffect 면 누른 자리에 한 번 그려진 뒤 옮겨져 튀어 보인다
  useLayoutEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const vWidth = window.innerWidth;
    const vHeight = window.innerHeight;

    let targetX = activeMenu.x;
    let targetY = activeMenu.y;

    const menuW = rect.width;
    const menuH = rect.height;

    // 하단 경계 넘침 시 위쪽 방향으로 반전
    if (targetY + menuH > vHeight - 12) {
      targetY = Math.max(12, targetY - menuH);
    }
    // 우측 경계 넘침 시 왼쪽 방향으로 반전
    if (targetX + menuW > vWidth - 12) {
      targetX = Math.max(12, targetX - menuW);
    }

    setPos({ x: targetX, y: targetY });
  }, [activeMenu]);

  return createPortal(
    <div
      ref={menuRef}
      style={{
        top: `${pos.y}px`,
        left: `${pos.x}px`,
        backgroundColor: '#ffffff',
        color: '#1c2536',
        border: '1px solid #e2e8f0',
        boxShadow: '0 4px 16px rgba(16, 24, 48, 0.18)',
        right: 'auto',
        bottom: 'auto',
        margin: 0,
      }}
      className="fixed z-[99999] min-w-[9.375rem] rounded-lg py-1 text-[0.71875rem] font-medium outline-none select-none"
      onClick={onClose}
    >
      {/* 이모지 리액션 단축 5종 */}
      <div className={`flex items-center justify-around border-b border-border/40 px-2 py-1 bg-panel-alt/30 ${locked ? 'hidden' : ''}`} onClick={(e) => e.stopPropagation()}>
        {['👍', '❤️', '😄', '😮', '😢'].map((emoji) => {
          const list = (activeMenu.m.reactions as Record<string, string[]> | undefined)?.[emoji] ?? [];
          const active = list.includes(me);
          return (
            <button
              key={emoji}
              onClick={() => {
                onToggleEmoji(activeMenu.m.id, emoji);
                onClose();
              }}
              className="grid h-6 w-6 place-items-center text-[0.8125rem] rounded-md hover:bg-black/5 active:bg-black/10 transition-colors"
              style={active ? { background: '#e6960c20' } : undefined}
            >
              {emoji}
            </button>
          );
        })}
      </div>

      {activeMenu.m.type === 'text' ? (
        <>
          <button
            onClick={() => {
              navigator.clipboard.writeText(activeMenu.m.text);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors cursor-pointer"
          >
            메시지 복사
          </button>
          {!locked && (
            <button
              onClick={() => onReply(activeMenu.m)}
              className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors cursor-pointer"
            >
              답장
            </button>
          )}
          <button
            onClick={() => onForward(activeMenu.m)}
            className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors cursor-pointer"
          >
            전달
          </button>
          {readStatusButton}
          {activeMenu.mine && !locked && (
            <button
              onClick={() => onStartEdit(activeMenu.m.id)}
              className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors text-teal cursor-pointer"
            >
              수정
            </button>
          )}
          {!locked && !editsInPlace && ticketButton}
          {deleteButton}
        </>
      ) : (
        <>
          {!locked && (
            <button
              onClick={() => onReply(activeMenu.m)}
              className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors cursor-pointer"
            >
              답장
            </button>
          )}
          <button
            onClick={() => onForward(activeMenu.m)}
            className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors cursor-pointer"
          >
            전달
          </button>
          {readStatusButton}
          {activeMenu.m.attachment && (
            <button
              onClick={() => onDownload(activeMenu.m.attachment!)}
              className="w-full px-3 py-1.5 text-left hover:bg-black/5 transition-colors cursor-pointer"
            >
              다운로드
            </button>
          )}
          {!locked && ticketButton}
          {deleteButton}
        </>
      )}
    </div>,
    document.body
  );
}

function CompositeMessageBubble({
  item,
  me,
  group,
  roomMembers,
  role,
  onOpenImage,
  locked = false,
  onReply,
  onJumpToMessage,
  onContextMenu,
  onToggleEmoji,
  onShowReadStatus,
  showTime = true,
  showProfile = true,
}: {
  item: RenderMessageItem;
  me: string;
  group: boolean;
  roomMembers: string[];
  /** 과제방에서 보낸 사람의 역할 — 이름 옆 표식 */
  role: RoomRole[] | undefined;
  onOpenImage: (att: Attachment, list: Attachment[]) => void;
  /** 읽을 수만 있는 방(종료된 과제) — 답장·업무·반응 단추를 숨긴다 */
  locked?: boolean;
  onReply: (m: ChatMessage) => void;
  onJumpToMessage?: (messageId: string) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onToggleEmoji?: (messageId: string, emoji: string) => void;
  /** 안 읽은 수를 누르면 읽음 명단 */
  onShowReadStatus?: () => void;
  showTime?: boolean;
  showProfile?: boolean;
}) {
  const m = item.message;
  const presenceMap = useAllUserPresences();
  const openProfile = useOpenProfileCard();
  const mine = m.senderId === me;
  const unreadCount = roomMembers.filter((uid) => uid !== m.senderId && !m.readBy.includes(uid)).length;

  const fmtBubbleTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const hasMeta = unreadCount > 0 || showTime;
  const bubbleMeta = hasMeta ? (
    <div className={`flex shrink-0 flex-col gap-0.5 pb-0.5 leading-none ${mine ? 'items-end' : 'items-start'}`}>
      {unreadCount > 0 && (
        <button
          type="button"
          onClick={onShowReadStatus}
          title="읽음 확인"
          className="-m-1 cursor-pointer rounded p-1 text-[0.59375rem] font-extrabold leading-none hover:bg-black/5"
          style={{ color: '#1890ff' }}
        >
          {unreadCount}
        </button>
      )}
      {showTime && <span className="text-[0.59375rem] tabular-nums text-ink3">{fmtBubbleTime(m.at)}</span>}
    </div>
  ) : null;

  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex max-w-[82%] gap-2 ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
        {!mine && !showProfile && <div className="w-[1.625rem] shrink-0" />}
        {!mine && showProfile && (
          <div className="relative shrink-0 self-end">
            <button
              type="button"
              disabled={!openProfile || !m.senderId}
              onClick={(e) => openProfile?.(m.senderId || '', e.currentTarget, m.senderName)}
              title={`${m.senderName ?? ''} 프로필`}
              style={{ backgroundColor: getAvatarStyle(m.senderId || '').bg, color: getAvatarStyle(m.senderId || '').text }}
              className="relative overflow-hidden grid h-[1.625rem] w-[1.625rem] cursor-pointer place-items-center rounded-full text-[0.6875rem] font-bold hover:ring-2 hover:ring-[#4ea8de]/50 disabled:cursor-default disabled:hover:ring-0"
            >
              {m.senderName?.[0] ?? '?'}
              <ChatAvatarPhoto userId={m.senderId} />
            </button>
            <PresenceDot presence={presenceMap[m.senderId || '']} size="sm" />
          </div>
        )}
        <div className="group min-w-0">
          {!mine && group && showProfile && (
            <button
              type="button"
              disabled={!openProfile || !m.senderId}
              onClick={(e) => openProfile?.(m.senderId || '', e.currentTarget, m.senderName)}
              className="mb-0.5 block cursor-pointer text-[0.625rem] text-ink3 hover:text-ink hover:underline disabled:cursor-default disabled:no-underline"
            >
              {m.senderName}
              <RoleTag roles={role} />
            </button>
          )}
          {m.replyTo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToMessage?.(m.replyTo!.id);
              }}
              title="원본 메시지로 이동"
              className={`mb-1 block w-full cursor-pointer rounded-md border-l-2 px-2 py-1 text-left transition-[filter] hover:brightness-95 ${mine ? 'border-amber/70 bg-black/[0.06]' : 'border-border-hi bg-panel-alt'}`}
            >
              <div className="text-[0.59375rem] font-bold text-ink2">{m.replyTo.senderName || '메시지'}</div>
              <div className="truncate text-[0.65625rem] text-ink3">{m.replyTo.text}</div>
            </button>
          )}
          <div
            className={`flex items-end gap-1 ${mine ? 'flex-row-reverse' : 'flex-row'}`}
            onContextMenu={onContextMenu}
          >
            <CompositeMessageCard
              text={item.text}
              images={item.images}
              files={item.files}
              mine={mine}
              onOpenImage={(att, list) => onOpenImage(att, list)}
              saveAllTarget="zip"
              onContextMenu={onContextMenu}
            />
            {bubbleMeta}
            <div className={`flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 ${locked ? 'hidden' : ''}`}>
              <button
                onClick={() => onReply(m)}
                title="답글"
                className="grid h-6 w-6 place-items-center rounded-full text-[0.75rem] text-ink3 hover:bg-panel-alt"
              >
                ↩
              </button>
            </div>
          </div>
          {m.reactions && Object.keys(m.reactions as Record<string, string[]>).length > 0 && (
            <div data-reactions className={`mt-1 flex flex-wrap gap-1 [[data-ticket-mark]+&]:mb-3 ${mine ? 'justify-end' : 'justify-start'}`}>
              {Object.entries(m.reactions as Record<string, string[]>).map(([emoji, uids]) => {
                if (!uids || uids.length === 0) return null;
                const active = uids.includes(me);
                return (
                  <button
                    key={emoji}
                    disabled={locked}
                    onClick={() => onToggleEmoji?.(m.id, emoji)}
                    className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[0.59375rem] font-bold shadow-3xs transition-all hover:scale-105"
                    style={active
                      ? { background: '#e6960c20', borderColor: '#e6960c', color: '#e6960c' }
                      : { background: '#fff', borderColor: 'rgba(0,0,0,0.08)', color: '#666' }
                    }
                  >
                    <span>{emoji}</span>
                    <span className="tabular-nums">{uids.length}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** 전달할 첨부 — 저장소 경로 없이(파일 삭제는 원본 메시지만 한다) */
function withoutStoragePath(att: Attachment): Attachment {
  const { path: _path, ...rest } = att;
  return rest;
}

function MessageBubble({
  m,
  me,
  group,
  roomMembers,
  role,
  onOpenImage,
  locked = false,
  onReply,
  onRegisterTicket,
  onJumpToMessage,
  isEditing,
  mentionMembers,
  editAttachRef,
  onStartEdit: _onStartEdit,
  onCancelEdit,
  onContextMenu,
  onToggleEmoji,
  onShowReadStatus,
  searchQuery = '',
  isSearchActive = false,
  showTime = true,
  showProfile = true,
}: {
  m: ChatMessage;
  me: string;
  group: boolean;
  roomMembers: string[];
  /** 과제방에서 보낸 사람의 역할 — 이름 옆 표식 */
  role: RoomRole[] | undefined;
  onOpenImage: (att: Attachment, list: Attachment[]) => void;
  /** 읽을 수만 있는 방(종료된 과제) — 답장·업무·반응 단추를 숨긴다 */
  locked?: boolean;
  onReply: (m: ChatMessage) => void;
  /** 말풍선 옆 [업무로 등록] 단추 — 없으면(나와의 채팅) 두지 않는다 */
  onRegisterTicket?: (m: ChatMessage) => void;
  /** 답장 인용 클릭 → 원본 메시지로 이동 */
  onJumpToMessage?: (messageId: string) => void;
  isEditing: boolean;
  /** 수정 창의 @멘션 후보 — 입력창과 같게 */
  mentionMembers?: MentionCandidate[];
  editAttachRef?: MutableRefObject<EditAttach | null>;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onToggleEmoji?: (messageId: string, emoji: string) => void;
  /** 안 읽은 수를 누르면 읽음 명단 */
  onShowReadStatus?: () => void;
  searchQuery?: string;
  isSearchActive?: boolean;
  showTime?: boolean;
  /** 앞 말풍선과 이어지면 false — 프로필 사진·이름을 숨기고 자리만 둔다 */
  showProfile?: boolean;
}) {
  /** 말풍선 크기 — 메뉴를 열 때 재어 두고, 수정 창을 같은 크기로 연다 */
  const rowRef = useRef<HTMLDivElement>(null);
  const editSizeRef = useRef<EditBoxSize | null>(null);
  const handleContextMenu = (e: React.MouseEvent) => {
    const bubble = rowRef.current?.firstElementChild as HTMLElement | null | undefined;
    if (bubble && !isEditing) editSizeRef.current = { width: bubble.offsetWidth, height: bubble.offsetHeight };
    onContextMenu(e);
  };
  const presenceMap = useAllUserPresences();
  const openProfile = useOpenProfileCard();

  if (m.type === 'system') {
    return (
      <div className="my-1 flex justify-center">
        <span className="rounded-full bg-panel-alt px-3 py-1 text-[0.65625rem] text-ink3">{m.text}</span>
      </div>
    );
  }
  const mine = m.senderId === me;
  const att = m.attachment;

  const fmtBubbleTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const unreadCount = roomMembers.filter((uid) => uid !== m.senderId && !m.readBy.includes(uid)).length;

  let body: ReactNode;
  if (isEditing) {
    // 글·서식 메시지 모두 입력창과 같은 편집기로 — 사진·파일 추가·빼기, 말풍선 크기로 연다
    body = <RichEditBox message={m} onDone={onCancelEdit} fitTo={editSizeRef.current} members={mentionMembers} attachRef={editAttachRef} />;
  } else if (m.type === 'image' && att) {
    body = (
      <div className="flex flex-col gap-1.5" onContextMenu={handleContextMenu}>
        <button onClick={() => onOpenImage(att, [att])} title="크게 보기" data-ticket-frame className="block cursor-zoom-in overflow-hidden rounded-xl border border-border">
          <img src={att.url} alt={att.name} className="max-h-52 w-auto max-w-full object-cover" />
        </button>
        {m.text && (
          <div
            style={mine ? { backgroundColor: '#bae0ff', color: '#1c2536' } : undefined}
            className={`whitespace-pre-wrap break-words [word-break:break-word] max-w-full min-w-0 rounded-xl px-3 py-2.5 text-[0.75rem] leading-relaxed shadow-[0_1px_0.125rem_rgba(16,24,48,0.05)] select-text cursor-text ${mine ? '' : 'border border-border bg-panel text-ink'}`}
          >
            {renderHighlightedText(m.text, searchQuery, isSearchActive)}
          </div>
        )}
      </div>
    );
  } else if (m.type === 'file' && att) {
    body = (
      <div className="flex flex-col gap-1.5 min-w-0 max-w-full" onContextMenu={handleContextMenu}>
        <button
          type="button"
          onClick={() => downloadAttachment(att)}
          title={`${att.name} 다운로드`}
          data-bubble
          style={mine ? { backgroundColor: '#bae0ff', color: '#1c2536' } : undefined}
          className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left shadow-[0_1px_0.125rem_rgba(16,24,48,0.05)] transition-[filter] hover:brightness-95 select-text min-w-0 max-w-full ${mine ? '' : 'border border-border bg-panel text-ink'}`}
        >
          <FileKindIcon name={att.name} size={28} />
          <span className="min-w-0 flex-1">
            <span className="block max-w-[13.75rem] truncate text-[0.75rem] font-semibold">{att.name}</span>
            <span className={`block text-[0.625rem] ${mine ? 'opacity-85' : 'text-ink3'}`}>{fmtSize(att.size)} · 다운로드</span>
          </span>
        </button>
        {m.text && (
          <div
            style={mine ? { backgroundColor: '#bae0ff', color: '#1c2536' } : undefined}
            className={`whitespace-pre-wrap break-words [word-break:break-word] max-w-full min-w-0 rounded-xl px-3 py-2.5 text-[0.75rem] leading-relaxed shadow-[0_1px_0.125rem_rgba(16,24,48,0.05)] select-text cursor-text ${mine ? '' : 'border border-border bg-panel text-ink'}`}
          >
            {renderHighlightedText(m.text, searchQuery, isSearchActive)}
          </div>
        )}
      </div>
    );
  } else if (isDeletedMessage(m)) {
    // 삭제된 메시지 — 내용 없이 안내만, 메뉴(복사·답장·전달·수정·삭제)는 열지 않는다
    body = (
      <div className="rounded-xl border border-dashed border-border px-3 py-2 text-[0.71875rem] italic text-ink3 select-none min-w-0 max-w-full">
        {DELETED_MESSAGE_TEXT}
      </div>
    );
  } else if (m.format === 'rich') {
    // 서식 메시지 — 글·서식·본문 속 사진·파일이 한 말풍선(메시지 1건). 사진이 여러 장이면 말풍선 맨 아래 줄에 '사진 전체 저장'
    // (글·파일 줄을 덮지 않게 따로 한 줄 — 크게 보기 창과 같은 목록·순서), 파일이 여러 개면 '파일 전체 저장'을 따로
    const atts = m.attachments ?? [];
    const allImages = atts.length > 1 ? imagesOfRich(parseRichBody(m.body), atts) : [];
    const richImages = allImages.length > 1 ? allImages : [];
    const richFiles = atts.length > 1 ? atts.filter((a) => !allImages.includes(a)) : [];
    body = (
      <div
        data-bubble
        style={mine ? { backgroundColor: '#bae0ff', color: '#1c2536' } : undefined}
        className={`max-w-full min-w-0 rounded-xl px-3 py-2.5 shadow-[0_1px_0.125rem_rgba(16,24,48,0.05)] cursor-text ${mine ? '' : 'border border-border bg-panel text-ink'} ${isSearchActive ? 'ring-2 ring-amber' : ''}`}
        onContextMenu={handleContextMenu}
      >
        <RichMessageBody body={m.body} attachments={m.attachments} mine={mine} onOpenImage={onOpenImage} />
        {(richImages.length > 1 || richFiles.length > 1) && (
          <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
            {richImages.length > 1 && <BundleSaveButton attachments={richImages} target="zip" variant="row" label="사진 전체 저장" />}
            {richFiles.length > 1 && <BundleSaveButton attachments={richFiles} target="zip" variant="row" kind="file" label="파일 전체 저장" />}
          </div>
        )}
      </div>
    );
  } else {
    body = (
      <div
        data-bubble
        style={mine ? { backgroundColor: '#bae0ff', color: '#1c2536' } : undefined}
        className={`whitespace-pre-wrap break-words [word-break:break-word] max-w-full min-w-0 rounded-xl px-3 py-2.5 text-[0.75rem] leading-relaxed shadow-[0_1px_0.125rem_rgba(16,24,48,0.05)] select-text cursor-text ${mine ? '' : 'border border-border bg-panel text-ink'}`}
        onContextMenu={handleContextMenu}
      >
        {renderHighlightedText(m.text, searchQuery, isSearchActive)}
      </div>
    );
  }

  // 안읽음 수·시간은 말풍선 바로 옆(아래 맞춤)에 붙인다 — 시간을 숨긴 말풍선에서도 숫자가 떨어져 보이지 않게
  const hasMeta = unreadCount > 0 || showTime || m.isEdited;
  const bubbleMeta = hasMeta ? (
    <div className={`flex shrink-0 flex-col gap-0.5 pb-0.5 leading-none ${mine ? 'items-end' : 'items-start'}`}>
      {unreadCount > 0 && (
        <button
          type="button"
          onClick={onShowReadStatus}
          title="읽음 확인"
          className="-m-1 cursor-pointer rounded p-1 text-[0.59375rem] font-extrabold leading-none hover:bg-black/5"
          style={{ color: '#1890ff' }}
        >
          {unreadCount}
        </button>
      )}
      {m.isEdited && <span className="text-[0.53125rem] font-medium text-ink3/80 select-none">(수정됨)</span>}
      {showTime && <span className="text-[0.59375rem] tabular-nums text-ink3">{fmtBubbleTime(m.at)}</span>}
    </div>
  ) : null;

  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex max-w-[82%] gap-2 ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
        {!mine && !showProfile && <div className="w-[1.625rem] shrink-0" />}
        {!mine && showProfile && (
          <div className="relative shrink-0 self-end">
            <button
              type="button"
              disabled={!openProfile || !m.senderId}
              onClick={(e) => openProfile?.(m.senderId || '', e.currentTarget, m.senderName)}
              title={`${m.senderName ?? ''} 프로필`}
              style={{ backgroundColor: getAvatarStyle(m.senderId || '').bg, color: getAvatarStyle(m.senderId || '').text }}
              className="relative overflow-hidden grid h-[1.625rem] w-[1.625rem] cursor-pointer place-items-center rounded-full text-[0.6875rem] font-bold hover:ring-2 hover:ring-[#4ea8de]/50 disabled:cursor-default disabled:hover:ring-0"
            >
              {m.senderName?.[0] ?? '?'}
              <ChatAvatarPhoto userId={m.senderId} />
            </button>
            <PresenceDot presence={presenceMap[m.senderId || '']} size="sm" />
          </div>
        )}
        <div className="group min-w-0">
          {!mine && group && showProfile && (
            <button
              type="button"
              disabled={!openProfile || !m.senderId}
              onClick={(e) => openProfile?.(m.senderId || '', e.currentTarget, m.senderName)}
              className="mb-0.5 block cursor-pointer text-[0.625rem] text-ink3 hover:text-ink hover:underline disabled:cursor-default disabled:no-underline"
            >
              {m.senderName}
              <RoleTag roles={role} />
            </button>
          )}
          {m.replyTo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToMessage?.(m.replyTo!.id);
              }}
              title="원본 메시지로 이동"
              className={`mb-1 block w-full cursor-pointer rounded-md border-l-2 px-2 py-1 text-left transition-[filter] hover:brightness-95 ${mine ? 'border-amber/70 bg-black/[0.06]' : 'border-border-hi bg-panel-alt'}`}
            >
              <div className="text-[0.59375rem] font-bold text-ink2">{m.replyTo.senderName || '메시지'}</div>
              <div className="truncate text-[0.65625rem] text-ink3">{m.replyTo.text}</div>
            </button>
          )}
          <TicketMark messageId={m.id} me={me} mine={mine} locked={locked}>
          <div
            ref={rowRef}
            className={`flex items-end gap-1 ${mine ? 'flex-row-reverse' : 'flex-row'}`}
          >
            {body}
            {bubbleMeta}
            <div className={`flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 ${isDeletedMessage(m) || locked ? 'hidden' : ''}`}>
              <button
                onClick={() => onReply(m)}
                title="답글"
                className="grid h-6 w-6 place-items-center rounded-full text-[0.75rem] text-ink3 hover:bg-panel-alt"
              >
                ↩
              </button>
              {onRegisterTicket && <RegisterTicketButton message={m} me={me} onClick={onRegisterTicket} />}
            </div>
          </div>
          </TicketMark>
          {m.reactions && Object.keys(m.reactions as Record<string, string[]>).length > 0 && (
            <div data-reactions className={`mt-1 flex flex-wrap gap-1 [[data-ticket-mark]+&]:mb-3 ${mine ? 'justify-end' : 'justify-start'}`}>
              {Object.entries(m.reactions as Record<string, string[]>).map(([emoji, uids]) => {
                if (!uids || uids.length === 0) return null;
                const active = uids.includes(me);
                return (
                  <button
                    key={emoji}
                    disabled={locked}
                    onClick={() => onToggleEmoji?.(m.id, emoji)}
                    className="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[0.59375rem] font-bold shadow-3xs transition-all hover:scale-105"
                    style={active
                      ? { background: '#e6960c20', borderColor: '#e6960c', color: '#e6960c' }
                      : { background: '#fff', borderColor: 'rgba(0,0,0,0.08)', color: '#666' }
                    }
                  >
                    <span>{emoji}</span>
                    <span className="tabular-nums">{uids.length}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const ZOOM_MIN = 1;
const ZOOM_MAX = 6;

function ImageViewer({
  attachments,
  initialIdx,
  saveAll = false,
  onClose,
}: {
  attachments: Attachment[];
  initialIdx: number;
  /** 여러 장이면 위쪽 줄에 '전체 저장'(ZIP) */
  saveAll?: boolean;
  onClose: () => void;
}) {
  const [currentIdx, setCurrentIdx] = useState(initialIdx);
  const att = attachments[currentIdx];

  const [z, setZ] = useState({ scale: 1, tx: 0, ty: 0 });
  const [panning, setPanning] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ startX: 0, startY: 0, baseTx: 0, baseTy: 0, moved: false });

  // 사진이 변경되면 드래그/패닝 배율 상태 초기화
  useEffect(() => { setZ({ scale: 1, tx: 0, ty: 0 }); }, [currentIdx]);

  const clamp = (n: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, n));

  const applyZoom = useCallback((calc: (prev: number) => number, cx?: number, cy?: number) => {
    setZ((prev) => {
      const s2 = clamp(calc(prev.scale));
      if (s2 === prev.scale) return prev;
      if (s2 <= ZOOM_MIN) return { scale: ZOOM_MIN, tx: 0, ty: 0 };
      const el = containerRef.current;
      let { tx, ty } = prev;
      if (el) {
        const r = el.getBoundingClientRect();
        const dx = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2);
        const dy = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2);
        const k = s2 / prev.scale;
        tx = tx * k + dx * (1 - k);
        ty = ty * k + dy * (1 - k);
      }
      return { scale: s2, tx, ty };
    });
  }, []);

  const reset = useCallback(() => setZ({ scale: 1, tx: 0, ty: 0 }), []);

  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx < attachments.length - 1;

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (hasPrev) setCurrentIdx((prev) => prev - 1);
  };

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (hasNext) setCurrentIdx((prev) => prev + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && hasPrev) setCurrentIdx((prev) => prev - 1);
      else if (e.key === 'ArrowRight' && hasNext) setCurrentIdx((prev) => prev + 1);
      else if (e.key === '+' || e.key === '=') applyZoom((s) => s * 1.4);
      else if (e.key === '-' || e.key === '_') applyZoom((s) => s / 1.4);
      else if (e.key === '0') reset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, applyZoom, reset, hasPrev, hasNext]);

  const onWheel = (e: WheelEvent) => {
    applyZoom((s) => s * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
  };
  const onDoubleClick = (e: MouseEvent) => {
    applyZoom((s) => (s > 1 ? 1 : 2.5), e.clientX, e.clientY);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (z.scale <= 1) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startY: e.clientY, baseTx: z.tx, baseTy: z.ty, moved: false };
    setPanning(true);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!panning) return;
    const dx = e.clientX - drag.current.startX;
    const dy = e.clientY - drag.current.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
    setZ((prev) => ({ ...prev, tx: drag.current.baseTx + dx, ty: drag.current.baseTy + dy }));
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!panning) return;
    setPanning(false);
    if (drag.current.moved) e.stopPropagation();
  };

  const pct = Math.round(z.scale * 100);

  if (!att) return null;

  return createPortal(
    <div
      ref={containerRef}
      onClick={onClose}
      onWheel={onWheel}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-black/85 p-6"
    >
      <div className="absolute left-0 right-0 top-0 flex items-center gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <span className="min-w-0 flex-1 truncate text-[0.78125rem] font-semibold">
          {att.name} {attachments.length > 1 ? `(${currentIdx + 1}/${attachments.length})` : ''}
        </span>
        {saveAll && attachments.length > 1 && <BundleSaveButton attachments={attachments} target="zip" variant="viewer" />}
        <button
          type="button"
          onClick={() => downloadAttachment(att)}
          title="이 사진 다운로드"
          className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg bg-white/15 text-[0.9375rem] hover:bg-white/25"
        >
          ⤓
        </button>
        <button onClick={onClose} title="닫기(Esc)" className="grid h-8 w-8 place-items-center rounded-lg bg-white/15 hover:bg-white/25">
          <X size={18} />
        </button>
      </div>

      {/*
        사진 자리 = 위 제목줄과 아래 확대 막대 사이. 오버레이 기준으로 위아래를 비운다.
      */}
      <div className="absolute inset-x-6 bottom-16 top-14 flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {hasPrev && (
          <button
            onClick={handlePrev}
            title="이전 사진 (←)"
            className="absolute left-4 z-20 grid h-12 w-12 place-items-center rounded-full bg-black/40 text-[1.375rem] text-white hover:bg-black/60 active:scale-95 transition-all select-none"
          >
            ◀
          </button>
        )}
        <img
          src={att.url}
          alt={att.name}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={onDoubleClick}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          style={{
            transform: `translate(${z.tx}px, ${z.ty}px) scale(${z.scale})`,
            transformOrigin: 'center center',
            transition: panning ? 'none' : 'transform 120ms ease-out',
            cursor: z.scale > 1 ? (panning ? 'grabbing' : 'grab') : 'zoom-in',
            touchAction: 'none',
          }}
          className="max-h-full max-w-full select-none rounded-lg object-contain shadow-2xl"
        />
        {hasNext && (
          <button
            onClick={handleNext}
            title="다음 사진 (→)"
            className="absolute right-4 z-20 grid h-12 w-12 place-items-center rounded-full bg-black/40 text-[1.375rem] text-white hover:bg-black/60 active:scale-95 transition-all select-none"
          >
            ▶
          </button>
        )}
      </div>

      <div
        className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-white/12 px-1.5 py-1 text-white backdrop-blur"
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={() => applyZoom((s) => s / 1.4)} title="축소(−)" className="grid h-8 w-8 place-items-center rounded-lg text-[1.0625rem] hover:bg-white/20">－</button>
        <button onClick={reset} title="원본(0)" className="min-w-[3.25rem] rounded-lg px-2 py-1 text-[0.75rem] font-semibold tabular-nums hover:bg-white/20">{pct}%</button>
        <button onClick={() => applyZoom((s) => s * 1.4)} title="확대(+)" className="grid h-8 w-8 place-items-center rounded-lg text-[1.0625rem] hover:bg-white/20">＋</button>
      </div>
    </div>,
    document.body,
  );
}

function OrgTreeNode({
  node,
  exclude,
  selected,
  onToggle,
  expanded,
  toggleExpand,
  isExpanded,
}: {
  node: OrgNode;
  exclude: string[];
  selected: string[];
  onToggle: (id: string) => void;
  expanded: Record<string, boolean>;
  toggleExpand: (id: string) => void;
  isExpanded: (id: string) => boolean;
}) {
  const { rankOf } = useOrgTree();
  const { canChatWith } = useCanDesignate();
  const presenceMap = useAllUserPresences();
  const show = isExpanded(node.dept.id);
  const deptUsers = useMemo(() => {
    const filtered = node.members.filter((u) => u.status === '사용' && !exclude.includes(u.id) && canChatWith(u));
    return filtered.sort((a, b) => rankOf(a.position) - rankOf(b.position));
  }, [node.members, exclude, rankOf, canChatWith]);

  const hasContent = deptUsers.length > 0 || node.children.length > 0;
  if (!hasContent) return null;

  return (
    <div className="flex flex-col mt-0.5">
      <div
        onClick={() => toggleExpand(node.dept.id)}
        className="flex items-center gap-1.5 py-1.5 px-2 rounded-lg cursor-pointer hover:bg-black/5"
      >
        <span className="text-[0.625rem] text-ink3 w-3 h-3 grid place-items-center">
          {show ? '▼' : '▶'}
        </span>
        <span className="text-[0.75rem] font-bold text-ink2">{node.dept.name}</span>
        <span className="text-[0.625rem] text-ink3">({node.members.filter((u) => u.status === '사용').length})</span>
      </div>

      {show && (
        <div className="flex flex-col pl-3.5 border-l border-border/50 ml-3.5 my-0.5 gap-0.5">
          {deptUsers.map((u) => {
            const on = selected.includes(u.id);
            const p = presenceMap[u.id];
            return (
              <button
                key={u.id}
                onClick={() => onToggle(u.id)}
                className="flex items-center gap-3 py-1.5 px-2 rounded-lg text-left hover:bg-panel-alt transition-colors w-full"
              >
                <div className="relative shrink-0">
                  <span
                    style={{ backgroundColor: getAvatarStyle(u.id).bg, color: getAvatarStyle(u.id).text }}
                    className="relative overflow-hidden grid h-7 w-7 place-items-center rounded-full text-[0.6875rem] font-bold"
                  >
                    {u.name[0]}
                    <ChatAvatarPhoto userId={u.id} />
                  </span>
                  <PresenceDot presence={p} size="sm" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[0.75rem] font-medium text-ink">{u.name}</span>
                    <BirthdayMark userId={u.id} />
                    <span className="text-[0.625rem] text-ink3">{u.position}</span>
                    {p && p.status !== 'OFFLINE' && (
                      <PresenceBadge presence={p} showMessage={false} size="xs" />
                    )}
                  </div>
                  {p?.message && (
                    <div className="text-[0.59375rem] text-ink3 truncate font-normal mt-0.5">
                      {p.message}
                    </div>
                  )}
                </div>
                <span className={`grid h-[1.0625rem] w-[1.0625rem] shrink-0 place-items-center rounded-full border text-[0.5625rem] font-bold ${on ? 'border-amber bg-amber text-white' : 'border-border-hi text-transparent'}`}>✓</span>
              </button>
            );
          })}

          {node.children.map((child) => (
            <OrgTreeNode
              key={child.dept.id}
              node={child}
              exclude={exclude}
              selected={selected}
              onToggle={onToggle}
              expanded={expanded}
              toggleExpand={toggleExpand}
              isExpanded={isExpanded}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MemberPicker({ exclude, selected, onToggle }: { exclude: string[]; selected: string[]; onToggle: (id: string) => void }) {
  const { roots, isLoading } = useOrgTree();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const toggleExpand = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  const isExpanded = (id: string) => expanded[id] !== false;

  if (isLoading) {
    return <div className="p-10 text-center text-[0.75rem] text-ink3">조직도를 불러오는 중...</div>;
  }

  return (
    <div className="p-3.5 flex flex-col gap-0.5 select-none">
      {roots.map((root) => (
        <OrgTreeNode
          key={root.dept.id}
          node={root}
          exclude={exclude}
          selected={selected}
          onToggle={onToggle}
          expanded={expanded}
          toggleExpand={toggleExpand}
          isExpanded={isExpanded}
        />
      ))}
    </div>
  );
}

function NewRoomView({ me, onCancel, onCreated }: { me: string; onCancel: () => void; onCreated: (id: string) => void }) {
  const { data: users = [] } = useUsers();
  const create = useCreateRoom();
  const createGroup = useCreateGroupRoom();
  const [selected, setSelected] = useState<string[]>([]);
  /** 여럿을 고르면 방 정보 창(종류·사진·이름)을 띄운다 — 1:1은 바로 시작 */
  const [infoOpen, setInfoOpen] = useState(false);
  const isGroup = selected.length >= 2;
  const pending = create.isPending || createGroup.isPending;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const pickedNames = users.filter((u) => selected.includes(u.id)).map((u) => u.name);

  const startDirect = async () => {
    if (selected.length !== 1 || pending) return;
    const room = await create.mutateAsync({ name: pickedNames[0] ?? '새 대화', type: 'direct', members: [me, ...selected] });
    onCreated(room.id);
  };

  const createGroupRoom = async (v: RoomInfoValues) => {
    if (pending) return;
    try {
      const { room, photoError, plError } = await createGroup.mutateAsync({
        name: v.name || pickedNames.join(', '),
        type: v.kind,
        members: [me, ...selected],
        photo: v.photo ?? null,
        pls: v.pls,
        bizYear: v.bizYear,
        projectNo: v.projectNo,
        companyName: v.companyName,
        bizPart: v.bizPart,
      });
      if (photoError) window.alert(`방은 만들었지만 사진을 올리지 못했습니다: ${photoError}
[방 정보]에서 다시 넣어 주세요.`);
      if (plError) window.alert(`방은 만들었지만 과제 정보(PL·사업 연도·과제번호·사업구분)를 저장하지 못했습니다: ${plError}
[방 정보]에서 다시 지정해 주세요.`);
      onCreated(room.id);
    } catch (e) {
      window.alert(`방을 만들지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2.5 border-b border-border bg-panel px-3 py-2.5">
        <button onClick={onCancel} title="취소" className="grid h-7 w-7 place-items-center rounded-lg text-[1rem] text-ink2 hover:bg-panel-alt">←</button>
        <div className="flex-1 text-[0.78125rem] font-bold text-ink">새 대화</div>
        <button
          onClick={() => (isGroup ? setInfoOpen(true) : void startDirect())}
          disabled={!selected.length || pending}
          className="rounded-lg bg-amber px-3 py-1.5 text-[0.71875rem] font-bold text-white transition-opacity disabled:opacity-40"
        >
          {isGroup ? `다음 (${selected.length})` : '대화 시작'}
        </button>
      </div>
      <div className="menu-scroll min-h-0 flex-1 overflow-y-auto">
        <MemberPicker exclude={[me]} selected={selected} onToggle={toggle} />
      </div>
      {infoOpen && isGroup && (
        <RoomInfoModal
          variant="dialog"
          mode="create"
          access={newRoomAccess()}
          namePlaceholder={pickedNames.join(', ')}
          memberIds={[me, ...selected]}
          pending={createGroup.isPending}
          onSubmit={(v) => void createGroupRoom(v)}
          onClose={() => setInfoOpen(false)}
        />
      )}
    </div>
  );
}

function InviteView({ room, meName, onCancel, onDone }: { room: ChatRoom; meName: string; onCancel: () => void; onDone: () => void }) {
  const { data: users = [] } = useUsers();
  const invite = useInviteMembers();
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const submit = async () => {
    if (!selected.length || invite.isPending) return;
    const inviteeNames = users.filter((u) => selected.includes(u.id)).map((u) => u.name);
    await invite.mutateAsync({ roomId: room.id, userIds: selected, inviterName: meName, inviteeNames });
    onDone();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2.5 border-b border-border bg-panel px-3 py-2.5">
        <button onClick={onCancel} title="취소" className="grid h-7 w-7 place-items-center rounded-lg text-[1rem] text-ink2 hover:bg-panel-alt">←</button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[0.78125rem] font-bold text-ink">참여자 초대</div>
          <div className="text-[0.625rem] text-ink3">{room.name}</div>
        </div>
        <button
          onClick={submit}
          disabled={!selected.length || invite.isPending}
          className="rounded-lg bg-amber px-3 py-1.5 text-[0.71875rem] font-bold text-white transition-opacity disabled:opacity-40"
        >
          초대 ({selected.length})
        </button>
      </div>
      <div className="menu-scroll min-h-0 flex-1 overflow-y-auto">
        <MemberPicker exclude={room.members} selected={selected} onToggle={toggle} />
      </div>
    </div>
  );
}


// ─────────────────────────────────────────────────────────────
// Teams 스타일 전달 모달 (데스크톱 웹 메신저 전용)
// ─────────────────────────────────────────────────────────────
interface DesktopForwardTarget {
  id: string; // roomId 혹은 userId
  name: string;
  type: 'room' | 'user';
  roomColor?: string;
  position?: string;
  dept?: string;
  email?: string;
}

function DesktopForwardModal({
  msg,
  me,
  meName,
  rooms,
  users,
  onClose,
  onSuccess,
}: {
  msg: ChatMessage;
  me: string;
  meName: string;
  rooms: ChatRoom[];
  users: any[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [comment, setComment] = useState('');
  const [selectedTargets, setSelectedTargets] = useState<DesktopForwardTarget[]>([]);
  const [sending, setSending] = useState(false);

  // 검색 필터링 후보군 (방 + 직원)
  const suggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    
    // 1:1 방의 상대방 유저 ID 수집
    const directUserIds = new Set<string>();
    rooms.forEach((r) => {
      if (r.type === 'direct') {
        const other = r.members.find((m) => m !== me);
        if (other) directUserIds.add(other);
      }
    });

    // 1. 방 검색
    const filteredRooms: DesktopForwardTarget[] = rooms
      .filter((r) => {
        if (isEndedProject(r)) return false; // 종료된 과제방에는 보낼 수 없다
        const displayName = getRoomDisplayName(r, me, users);
        return displayName.toLowerCase().includes(q);
      })
      .map((r) => ({
        id: r.id,
        name: getRoomDisplayName(r, me, users),
        type: 'room',
        roomColor: r.color,
      }));

    // 2. 직원 검색 (나 자신 및 이미 1:1 방이 개설된 사용자 제외)
    const filteredUsers: DesktopForwardTarget[] = users
      .filter((u) => u.id !== me && !directUserIds.has(u.id) && (u.name.toLowerCase().includes(q) || u.dept?.toLowerCase().includes(q)))
      .map((u) => ({
        id: u.id,
        name: u.name,
        type: 'user',
        position: u.position,
        dept: u.dept,
        email: u.email,
      }));

    // 이미 선택된 항목 제외
    const selectedIds = selectedTargets.map((t) => t.id);
    return [...filteredRooms, ...filteredUsers].filter((t) => !selectedIds.includes(t.id));
  }, [search, rooms, users, me, selectedTargets]);

  const handleAddTarget = (t: DesktopForwardTarget) => {
    setSelectedTargets((prev) => [...prev, t]);
    setSearch('');
  };

  const handleRemoveTarget = (id: string) => {
    setSelectedTargets((prev) => prev.filter((t) => t.id !== id));
  };

  const handleForward = async () => {
    if (selectedTargets.length === 0) {
      window.alert('받는 사람을 1명 이상 선택해 주세요.');
      return;
    }
    setSending(true);
    try {
      const at = serverNowLocalIso();
      for (const target of selectedTargets) {
        let targetRoomId = '';
        
        if (target.type === 'room') {
          targetRoomId = target.id;
        } else {
          // 유저인 경우 1:1 대화방 검색
          const existingRoom = rooms.find(
            (r) => r.type === 'direct' && r.members.includes(target.id) && r.members.includes(me)
          );
          if (existingRoom) {
            targetRoomId = existingRoom.id;
          } else {
            // 방 개설
            const newRoom = await chatRoomRepo.create({
              name: `${meName}, ${target.name}`,
              type: 'direct',
              members: [me, target.id],
              createdBy: me,
            });
            targetRoomId = newRoom.id;
          }
        }

        // 메시지 추가 및 갱신
        if (comment.trim()) {
          const forwardPreview = msg.text || (msg.type === 'image' ? '📷 사진' : `📎 ${msg.attachment?.name ?? '파일'}`);
          const newMsg: ChatMessage = {
            id: `${targetRoomId}-${serverNowMs()}`,
            roomId: targetRoomId,
            senderId: me,
            senderName: meName,
            text: comment.trim(),
            type: 'text',
            attachment: null,
            replyTo: {
              id: msg.id,
              senderName: msg.senderName || '알 수 없음',
              text: forwardPreview,
            },
            approvalPayload: null,
            at,
            readBy: [me],
            isEdited: false,
            reactions: {},
          };
          await chatMessageRepo.append(newMsg);
          await chatRoomRepo.updateLastMessage(targetRoomId, {
            text: comment.trim(),
            at,
            senderId: me,
          });
        } else {
          const newMsg: ChatMessage = {
            id: `${targetRoomId}-${serverNowMs()}`,
            roomId: targetRoomId,
            senderId: me,
            senderName: meName,
            text: msg.text,
            type: msg.type,
            // 저장소 경로(path)는 빼고 전달한다 — 전달본을 지울 때 원본 메시지의 파일까지 지워지지 않게
            attachment: msg.attachment ? withoutStoragePath(msg.attachment) : null,
            replyTo: msg.replyTo,
            approvalPayload: msg.approvalPayload,
            at,
            readBy: [me],
            isEdited: false,
            reactions: {},
            // 서식 메시지는 본문·첨부째 그대로 전달한다(멘션은 원래 방 사람이라 비운다)
            ...(msg.format === 'rich' ? { format: 'rich' as const, body: msg.body ?? null, attachments: (msg.attachments ?? []).map(withoutStoragePath), mentions: [] } : {}),
          };
          await chatMessageRepo.append(newMsg);
          await chatRoomRepo.updateLastMessage(targetRoomId, {
            text: msg.text || (msg.type === 'image' ? '📷 사진' : `📎 ${msg.attachment?.name ?? '파일'}`),
            at,
            senderId: me,
          });
        }
      }
      
      // 캐시 무효화
      qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_UNREAD_KEY] });
      
      onSuccess();
    } catch (e) {
      window.alert('메시지 전달에 실패했습니다: ' + (e instanceof Error ? e.message : '알 수 없는 오류'));
    } finally {
      setSending(false);
    }
  };

  const previewText = msg.text || (msg.type === 'image' ? '📷 사진' : `📎 ${msg.attachment?.name ?? '파일'}`);

  const fmtBubbleTime = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  return (
    <div className="fixed inset-0 z-[999999] flex items-center justify-center bg-black/45 p-4" onClick={onClose}>
      <div 
        className="flex w-[28.125rem] max-h-[90vh] flex-col rounded-xl bg-white p-5 shadow-2xl select-none" 
        onClick={(e) => e.stopPropagation()}
        style={{ color: '#1c2536' }}
      >
        <div className="flex items-center justify-between border-b border-border/60 pb-3">
          <span className="text-[0.9375rem] font-bold text-ink">이 메시지 전달</span>
          <button onClick={onClose} className="text-ink3 hover:text-ink transition-colors cursor-pointer p-1">
            <X size={16} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-4 space-y-4">
          {/* 받는 사람 추가 */}
          <div>
            <label className="block text-[0.6875rem] font-bold text-ink2 mb-1.5">받는 사람 추가 *</label>
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-border-hi bg-panel-alt/10 p-2 focus-within:border-amber focus-within:bg-white transition-all relative">
              {selectedTargets.map((t) => (
                <div key={t.id} className="flex items-center gap-1 rounded-md bg-[#e6960c]/10 border border-[#e6960c]/25 px-2 py-0.5 text-[0.6875rem] font-semibold text-[#b8780a]">
                  <span>{t.name}</span>
                  <button onClick={() => handleRemoveTarget(t.id)} className="hover:text-red transition-colors ml-0.5 cursor-pointer">
                    <X size={10} />
                  </button>
                </div>
              ))}
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={selectedTargets.length === 0 ? "이름, 부서 또는 대화방 입력..." : ""}
                className="flex-1 min-w-[9.375rem] bg-transparent text-[0.71875rem] outline-none"
              />

              {/* 검색 드롭다운 */}
              {search.trim() && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-[1000000] max-h-48 overflow-y-auto rounded-lg border border-border bg-panel shadow-2xl py-1">
                  {suggestions.length === 0 ? (
                    <div className="px-3 py-2 text-center text-[0.6875rem] text-ink3">검색 결과가 없습니다.</div>
                  ) : (
                    suggestions.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => handleAddTarget(t)}
                        className="w-full px-3 py-2 text-left text-[0.71875rem] hover:bg-panel-alt transition-colors flex items-center justify-between cursor-pointer"
                      >
                        <span className="font-semibold text-ink">
                          {t.type === 'room' ? `👥 ${t.name}` : `👤 ${t.name}`}
                        </span>
                        {t.type === 'user' && (
                          <span className="text-[0.625rem] text-ink3">
                            {t.dept ? `${t.dept} / ` : ''}{t.position || ''} {t.email ? `(${t.email})` : ''}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 메시지 추가 */}
          <div>
            <label className="block text-[0.6875rem] font-bold text-ink2 mb-1.5">메시지 추가(선택 사항)</label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="전달 메시지를 추가하세요..."
              className="w-full rounded-lg border border-border-hi bg-panel-alt/10 p-2.5 text-[0.71875rem] outline-none focus:border-amber focus:bg-white resize-none transition-all"
            />
          </div>

          {/* 메시지 미리보기 */}
          <div>
            <label className="block text-[0.6875rem] font-bold text-ink2 mb-1.5">메시지 미리보기</label>
            <div className="rounded-xl border border-border bg-panel-alt/20 p-3 flex flex-col gap-1 border-l-[0.1875rem] border-l-amber">
              <div className="flex items-center gap-1.5 text-[0.65625rem] font-bold text-ink2">
                <span>{msg.senderName || '알 수 없음'}</span>
                <span className="text-[0.5625rem] text-ink3 font-normal">{fmtBubbleTime(msg.at)}</span>
              </div>
              <div className="text-[0.71875rem] text-ink whitespace-pre-wrap line-clamp-4 leading-relaxed">
                {previewText}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-3 mt-1">
          <button 
            onClick={onClose} 
            disabled={sending}
            className="px-4 py-2 rounded-lg bg-panel-alt text-[0.75rem] font-bold text-ink2 hover:bg-panel-alt-hi active:scale-95 transition-all disabled:opacity-40 cursor-pointer"
          >
            취소
          </button>
          <button 
            onClick={handleForward} 
            disabled={sending || selectedTargets.length === 0}
            className="px-4 py-2 rounded-lg text-[0.75rem] font-bold text-white bg-amber hover:bg-amber-dark active:scale-95 transition-all disabled:opacity-40 cursor-pointer"
          >
            {sending ? '전달 중...' : '전달'}
          </button>
        </div>
      </div>
    </div>
  );
}

function renderHighlightedText(text: string, query: string, isActive: boolean) {
  if (!text) return '';
  if (!query.trim()) {
    return <AutoLinkText text={text} className="break-words [word-break:break-word] whitespace-pre-wrap select-text" />;
  }
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return (
    <span className="break-words [word-break:break-word] whitespace-pre-wrap select-text">
      {parts.map((part, i) => {
        const isMatch = part.toLowerCase() === query.trim().toLowerCase();
        if (isMatch) {
          return (
            <mark
              key={i}
              className="rounded-xs px-0.5"
              style={{
                backgroundColor: isActive ? '#f57c00' : '#ffe082',
                color: isActive ? '#fff' : '#1c2536',
                fontWeight: 'bold',
              }}
            >
              {part}
            </mark>
          );
        }
        return <AutoLinkText key={i} text={part} />;
      })}
    </span>
  );
}

/** 파일함 모아보기(PC) — [사진]은 날짜별 바둑판(누르면 크게 보기), [파일]은 날짜별 목록(이름을 누르면 내려받기).
 *  [선택]을 누르면 여러 개를 골라 압축 파일(ZIP) 하나로 받는다 */
function DesktopFileBoxPanel({
  files,
  onClose,
  onOpenImage,
}: {
  files: RoomFile[];
  onClose: () => void;
  onOpenImage: (att: Attachment, list: Attachment[]) => void;
}) {
  const photos = useMemo(() => files.filter((f) => f.type === 'image'), [files]);
  const docs = useMemo(() => files.filter((f) => f.type !== 'image'), [files]);
  const docDays = useMemo(() => groupRoomFilesByDay(docs), [docs]);
  const [tab, setTab] = useState<'photo' | 'file'>(() => (photos.length === 0 && docs.length > 0 ? 'file' : 'photo'));
  // 골라 받기 — 탭마다 따로(탭을 바꾸면 고른 것을 비운다)
  const sel = useFileBoxSelection(tab === 'photo' ? photos : docs);

  const handleGoToMessage = (messageId: string) => {
    onClose();
    setTimeout(() => {
      const el = document.getElementById(`msg-${messageId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.style.transition = 'background-color 0.3s ease';
        el.style.backgroundColor = '#ffd33d55';
        setTimeout(() => {
          el.style.backgroundColor = '';
        }, 1500);
      }
    }, 150);
  };

  const tabBtn = (key: 'photo' | 'file', label: string, count: number) => (
    <button
      type="button"
      onClick={() => {
        if (sel.locked) return; // 받는 중에는 탭을 바꾸지 않는다
        if (key !== tab) sel.stop();
        setTab(key);
      }}
      className={`flex-1 py-2 text-[0.75rem] font-bold border-b-2 cursor-pointer transition-colors ${tab === key ? 'border-amber text-ink' : 'border-transparent text-ink3 hover:text-ink2'}`}
    >
      {label} <span className="tabular-nums font-semibold">{count}</span>
    </button>
  );

  return (
    <div className="w-full h-full bg-white flex flex-col select-none" style={{ color: '#1c2536' }}>
      <header className="flex shrink-0 items-center gap-3 border-b border-border bg-panel px-3.5 py-3 text-ink">
        <button
          onClick={onClose}
          title="대화방으로 돌아가기"
          className="grid h-7 w-7 place-items-center rounded-lg text-[1rem] text-ink2 hover:bg-panel-alt transition-colors cursor-pointer"
        >
          ←
        </button>
        <span className="text-[0.8125rem] font-bold text-ink flex-1">📁 파일함 모아보기</span>
        <FileBoxSelectToggle sel={sel} disabled={(tab === 'photo' ? photos : docs).length === 0} className="text-ink2 hover:bg-panel-alt" />
      </header>
      <div className="flex shrink-0 border-b border-border bg-white">
        {tabBtn('photo', '사진', photos.length)}
        {tabBtn('file', '파일', docs.length)}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto menu-scroll">
        {tab === 'photo' ? (
          <RoomPhotoGrid photos={photos} onOpen={onOpenImage} cols={4} sel={sel} />
        ) : docs.length === 0 ? (
          <div className="py-24 text-center text-[0.6875rem] text-ink3">공유된 파일이 없습니다.</div>
        ) : (
          <div className="pb-3">
            {docDays.map((d) => (
              <section key={d.day}>
                <h3 className="sticky top-0 z-[1] bg-white/95 px-3.5 pb-1.5 pt-3 text-[0.6875rem] font-bold text-ink2">{d.label}</h3>
                <div className="space-y-2 px-3.5">
                {d.files.map((f) =>
                  sel.selecting ? (
                    // 고르는 동안 — 줄 전체가 고르기 단추
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => sel.toggle(f.key)}
                      aria-pressed={sel.isChosen(f.key)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-lg border p-2.5 text-left shadow-3xs transition-colors ${
                        sel.isChosen(f.key) ? 'border-[#1890ff] bg-[#e6f4ff]' : 'border-border bg-panel hover:border-amber/40'
                      }`}
                    >
                      <SelectMark on={sel.isChosen(f.key)} />
                      <FileKindIcon name={f.attachment.name} size={40} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.71875rem] font-bold text-ink">{f.attachment.name}</span>
                        <span className="mt-0.5 flex items-center gap-1 text-[0.59375rem] text-ink3">
                          <span className="truncate max-w-[3.75rem]">{f.senderName}</span>
                          <span>·</span>
                          <span>{fmtSize(f.attachment.size)}</span>
                          <span>·</span>
                          <span className="tabular-nums">{f.at.slice(11, 16)}</span>
                        </span>
                      </span>
                    </button>
                  ) : (
                  <div key={f.key} className="flex items-center gap-3 rounded-lg border border-border bg-panel p-2.5 shadow-3xs hover:border-amber/40 transition-colors">
                    <FileKindIcon name={f.attachment.name} size={40} />
                    <div className="min-w-0 flex-1">
                      <button
                        onClick={() => downloadAttachment(f.attachment)}
                        className="block text-left text-[0.71875rem] font-bold text-ink hover:underline truncate w-full cursor-pointer"
                        title={`${f.attachment.name} 내려받기`}
                      >
                        {f.attachment.name}
                      </button>
                      <div className="flex items-center gap-1 text-[0.59375rem] text-ink3 mt-0.5">
                        <span className="truncate max-w-[3.75rem]">{f.senderName}</span>
                        <span>·</span>
                        <span>{fmtSize(f.attachment.size)}</span>
                        <span>·</span>
                        <span className="tabular-nums">{f.at.slice(11, 16)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleGoToMessage(f.messageId)}
                        className="shrink-0 text-[0.8125rem] p-1.5 hover:bg-panel-alt rounded-md active:scale-95 transition-all cursor-pointer text-ink3 hover:text-ink"
                        title="대화 위치로 이동"
                      >
                        💬
                      </button>
                      <button
                        onClick={() => downloadAttachment(f.attachment)}
                        className="shrink-0 p-1.5 hover:bg-panel-alt rounded-md active:scale-95 transition-all cursor-pointer text-ink3 hover:text-ink"
                        title="다운로드"
                      >
                        <Download size={14} />
                      </button>
                    </div>
                  </div>
                  ),
                )}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
      <FileBoxSelectBar sel={sel} kind={tab === 'photo' ? 'photo' : 'file'} target="zip" />
    </div>
  );
}

/** 참여자 목록에서 ⋮ 를 누른 사람과 그 버튼의 화면 위치 */
interface MemberMenuAnchor {
  id: string;
  right: number;
  top: number;
  bottom: number;
}

/**
 * 참여자 ⋮ 메뉴 — 목록 안이 아니라 화면 위에 띄운다. 목록은 높이가 정해져 굴러가는 창이라,
 * 안에 띄우면 아래쪽 사람의 메뉴가 잘려 목록을 굴려야 보였다. 아래 자리가 모자라면 버튼 위로 띄운다.
 */
function MemberMenuLayer({ anchor, children }: { anchor: MemberMenuAnchor; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(anchor.bottom + 2);
  // 그리기 전에 자리를 맞춘다 — 내용(내보내기 ↔ 확인)에 따라 높이가 달라져 매번 다시 잰다
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    const below = anchor.bottom + 2;
    setTop(below + h > window.innerHeight - 8 ? Math.max(8, anchor.top - 2 - h) : below);
  });
  return createPortal(
    <div
      ref={ref}
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      style={{ top, right: Math.max(8, window.innerWidth - anchor.right) }}
      className="fixed z-[200] w-44 rounded-lg border border-border bg-panel p-1 shadow-lg"
    >
      {children}
    </div>,
    document.body,
  );
}

/** [업무] 단추 — 목록 머리는 글자 단추, 대화방 머리는 다른 단추와 같은 크기의 아이콘(수는 모서리 점). 수는 끝나지 않은 업무(목록: 받은 업무, 대화방: 이 방) */
function TicketsButton({ count, on, small = false, title, onClick }: { count: number; on: boolean; small?: boolean; title: string; onClick: () => void }) {
  const n = count > 99 ? '99+' : String(count);
  if (small) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label="업무 모아보기"
        aria-pressed={on}
        className={`relative grid h-7 w-7 shrink-0 place-items-center rounded-lg select-none ${on ? 'bg-[#4ea8de] text-white' : 'text-ink2 hover:bg-panel-alt'}`}
      >
        <ClipboardList size={15} />
        {count > 0 && (
          <span className="absolute -right-1 -top-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-[#4ea8de] px-0.5 text-[0.5rem] font-extrabold text-white ring-2 ring-white">{n}</span>
        )}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label="업무 모아보기"
      aria-pressed={on}
      className={`flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[0.75rem] font-bold select-none transition-colors ${on ? 'bg-[#4ea8de] text-white' : 'bg-black/5 text-ink2 hover:bg-black/10'}`}
    >
      <ClipboardList size={14} />
      업무
      {count > 0 && <span className={`rounded-full px-1 text-[0.625rem] leading-4 ${on ? 'bg-white text-[#2279ac]' : 'bg-[#4ea8de] text-white'}`}>{n}</span>}
    </button>
  );
}
