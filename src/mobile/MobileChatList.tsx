import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Pin, MessageSquare } from 'lucide-react';
import { useAuth } from '@/app/auth/AuthProvider';
import { useChatRooms, useUnreadCounts, useLeaveRoom, useOpenSelfRoom } from '@/features/chat/useChatRooms';
import { useHiddenRooms, hideRoom as hideRoomFor, unhideRooms } from '@/features/chat/hiddenRooms';
import { usePinnedRooms, togglePinnedRoom, shiftPinnedRoom, sortPinnedFirst } from '@/features/chat/pinnedRooms';
import { isSelfRoom } from '@/domain/chatRoom/selfRoom';
import { ROOM_FILTERS, canEditRoomInfo, hasRoomInfo, isGroupLike, isProjectRoom, roomInfoAccess, matchesRoomFilter, projectAvatar, unreadByFilter, type RoomFilter } from '@/domain/chatRoom/roomKinds';
import { useChatDrafts, draftPreview } from '@/features/chat/chatDrafts';
import { useFailedOutboxRooms } from '@/features/chat/chatOutbox';
import { usePrefetchChatThread } from '@/features/chat/useChatThread';
import { useUsers } from '@/features/user/useUsers';
import { getRoomDisplayName, fmtTime } from './chatUtils';
import { MobileActionSheet, type SheetAction } from './MobileActionSheet';
import { useAllUserPresences } from '@/features/userPresence/useUserPresence';
import { PresenceDot, PresenceBadge } from '@/features/userPresence/PresenceIndicator';
import { BirthdayMark } from '@/features/birthday/BirthdayProvider';
import { chatTextScaleStyle, useChatTextSize } from './chatTextSize';
import { roomThumbStyle } from '@/features/chat/avatarStyle';
import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { EditRoomInfoModal } from '@/features/chat/RoomInfoModal';
import { useAuthz } from '@/features/authz/useAuthz';
import { ProjectFilterBar, projectEmptyText, useProjectFilter } from '@/features/chat/ProjectFilterBar';
import { useProjectRoles } from '@/features/chat/useProjectRoles';
import { matchesProjectFilter } from '@/domain/chatRoom/projectFilter';
import { RoomTag } from '@/features/chat/RoomTag';

/** 모바일 채팅방 목록 — 검색·상대 이름·상단 고정·숨김·새 대화. */
export default function MobileChatList() {
  const { user } = useAuth();
  const nav = useNavigate();
  const me = user!.id;
  const { can: canAuthz } = useAuthz();
  const isAdmin = Boolean(canAuthz('messenger.manage'));
  /** 길게 눌러 [방 정보] 로 연 방 */
  const [infoRoomId, setInfoRoomId] = useState<string | null>(null);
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
  /** 목록 위 거르기 칩 — 과제방이 하나라도 있을 때만 보인다 */
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('all');
  const hiddenIds = useHiddenRooms(me);
  const shownRooms = rooms.filter((r) => !hiddenIds.includes(r.id) || (unread[r.id] ?? 0) > 0);
  const { canAssignPl } = useProjectRoles(me);
  const { filter: projectFilter, setFilter: setProjectFilter, years: projectYears } = useProjectFilter(me, shownRooms);
  // 숨긴 과제방만 있으면 칩을 보이지 않는다 / 마지막 과제방이 풀리면 [전체]로 돌아간다
  const hasProjectRooms = shownRooms.some(isProjectRoom);
  useEffect(() => {
    if (!hasProjectRooms) setRoomFilter('all');
  }, [hasProjectRooms]);
  const filterUnread = useMemo(() => unreadByFilter(rooms, unread), [rooms, unread]);

  // 상단 고정 — 웹 메신저와 같은 저장소(features/chat/pinnedRooms)
  const pinnedIds = usePinnedRooms(me);

  const leave = useLeaveRoom();

  const handleLeaveRoom = async (roomId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return;
    if (!window.confirm(`'${room.name || '채팅방'}' 방에서 나가시겠어요?\n대화 내용은 보존됩니다.`)) return;
    try {
      await leave.mutateAsync({ roomId, userId: me, userName: user?.name || '' });
      setSheetRoom(null);
    } catch (e) {
      window.alert('방을 나가는 도중 오류가 발생했습니다.');
    }
  };

  const togglePin = (roomId: string) => togglePinnedRoom(me, roomId);

  const hideRoom = (roomId: string) => hideRoomFor(me, roomId);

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
    const arrived = hiddenIds.filter((id) => (unread[id] ?? 0) > 0);
    if (arrived.length > 0) unhideRooms(me, arrived);
  }, [hiddenIds, unread, me]);

  const kw = q.trim().toLowerCase();

  const sortedRooms = useMemo(() => {
    const visible = rooms
      .filter((r) => !hiddenIds.includes(r.id) || (unread[r.id] ?? 0) > 0)
      .filter((r) => !hasProjectRooms || matchesRoomFilter(r, roomFilter))
      .filter((r) => roomFilter !== 'project' || matchesProjectFilter(r, { roles: projectFilter.roles, year: projectFilter.year }, me));
    const named = visible.map((r) => ({ ...r, displayName: getRoomDisplayName(r, me, users) }));
    const filtered = kw ? named.filter((r) => r.displayName.toLowerCase().includes(kw)) : named;
    const byRecent = [...filtered].sort((a, b) => {
      const at = a.lastMessage?.at ? new Date(a.lastMessage.at).getTime() : 0;
      const bt = b.lastMessage?.at ? new Date(b.lastMessage.at).getTime() : 0;
      return bt - at;
    });
    return sortPinnedFirst(byRecent, pinnedIds);
  }, [rooms, hiddenIds, unread, users, me, kw, pinnedIds, hasProjectRooms, roomFilter, projectFilter.roles, projectFilter.year]);

  const sheetFull = sheetRoom ? rooms.find((r) => r.id === sheetRoom.id) ?? null : null;
  const infoRoom = infoRoomId ? rooms.find((r) => r.id === infoRoomId) ?? null : null;
  const sheetActions: SheetAction[] = sheetRoom
    ? [
        { label: pinnedIds.includes(sheetRoom.id) ? '고정 해제' : '상단 고정', onClick: () => togglePin(sheetRoom.id) },
        // 고정 순서 — 한 칸씩(끝에 있으면 그쪽은 안 보인다)
        ...(pinnedIds.indexOf(sheetRoom.id) > 0 ? [{ label: '고정 순서 위로', onClick: () => shiftPinnedRoom(me, sheetRoom.id, -1) }] : []),
        ...(pinnedIds.includes(sheetRoom.id) && pinnedIds.indexOf(sheetRoom.id) < pinnedIds.length - 1
          ? [{ label: '고정 순서 아래로', onClick: () => shiftPinnedRoom(me, sheetRoom.id, 1) }]
          : []),
        ...(sheetFull && hasRoomInfo(sheetFull)
          ? [{ label: canEditRoomInfo(roomInfoAccess(sheetFull, me, isAdmin, canAssignPl)) ? '방 정보 수정' : '방 정보', onClick: () => setInfoRoomId(sheetFull.id) }]
          : []),
        ...(sheetRoom.type === 'direct'
          ? [{ label: '채팅방 삭제', danger: true, onClick: () => hideRoom(sheetRoom.id) }]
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
        <div className="flex flex-1 items-center gap-2 rounded-full bg-black/5 px-3.5 py-2">
          <Search size={14} className="shrink-0 text-ink3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="이름, 채팅방 검색"
            className="w-full bg-transparent text-[0.78125rem] text-ink outline-none placeholder:text-ink3"
          />
        </div>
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

      {hasProjectRooms && (
        <div role="tablist" aria-label="대화방 거르기" className="flex shrink-0 items-center gap-1.5 border-b border-black/5 bg-white px-4 py-2">
          {ROOM_FILTERS.map((f) => {
            const on = roomFilter === f.key;
            const n = filterUnread[f.key];
            return (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setRoomFilter(f.key)}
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
      {hasProjectRooms && roomFilter === 'project' && (
        <ProjectFilterBar mobile filter={projectFilter} years={projectYears} onChange={setProjectFilter} />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {sortedRooms.length === 0 && (
          <div className="py-16 text-center chat-text-[0.75rem] text-ink3">{kw ? '검색 결과가 없습니다.' : roomFilter === 'project' && hasProjectRooms ? projectEmptyText(projectFilter) : '대화방이 없습니다.'}</div>
        )}
        {sortedRooms.map((r) => {
          const n = unread[r.id] ?? 0;
          const isPinned = pinnedIds.includes(r.id);
          const isDirect = r.type === 'direct';
          const isSelf = isSelfRoom(r);
          // 과제방 — 기업명 첫 글자 + 사업구분 색
          const project = isProjectRoom(r) ? projectAvatar(r.name) : null;
          const thumb = roomThumbStyle(r, me);
          const otherId = isDirect ? r.members.find((m) => m !== me) : null;
          const otherPresence = otherId ? presenceMap[otherId] : null;

          return (
            <div
              key={r.id}
              className={`flex items-center border-b border-black/5 bg-white active:bg-black/5 ${isPinned ? 'bg-[#f2f8fc]' : ''}`}
            >
              <button
                onPointerDown={() => prefetchThread(r.id)}
                onClick={() => nav(`/m/room/${r.id}`)}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left"
              >
                <div className="relative shrink-0">
                  <span
                    style={{ background: thumb.bg, color: thumb.text }}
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
          );
        })}
      </div>

      {sheetRoom && <MobileActionSheet actions={sheetActions} onClose={() => setSheetRoom(null)} />}
      {infoRoom && (
        <EditRoomInfoModal room={infoRoom} me={me} meName={user!.name} isAdmin={isAdmin} variant="sheet" onClose={() => setInfoRoomId(null)} />
      )}
    </div>
  );
}

