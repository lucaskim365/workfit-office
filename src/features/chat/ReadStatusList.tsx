import { useMemo, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { ChatMessage } from '@/domain/chatMessage/schema';
import { readStatusOf, sortReaders } from '@/domain/chatMessage/readStatus';
import { useUsers } from '@/features/user/useUsers';
import { useAllUserPresences } from '@/features/userPresence/useUserPresence';
import { PresenceDot } from '@/features/userPresence/PresenceIndicator';
import { ChatAvatarPhoto } from './ChatAvatarPhoto';
import { getAvatarStyle } from './avatarStyle';
import { useCreateRoom } from './useChatRooms';

type Tab = 'unread' | 'read';

/**
 * 메시지 읽음 명단 — '안 읽음 / 읽음' 탭과 사람 목록. 웹(가운데 창)·모바일(아래 시트) 공용 본문.
 * message 는 화면에 있는 최신 메시지를 넘긴다 — 창을 열어 둔 동안 누가 읽으면 명단이 바로 바뀐다.
 */
export function ReadStatusList({
  message,
  roomMembers,
  variant,
  me,
  meName,
  onOpenRoom,
}: {
  message: ChatMessage;
  roomMembers: string[];
  variant: 'desktop' | 'mobile';
  me: string;
  meName: string;
  /** 1:1 대화방이 정해지면 그 방을 연다 */
  onOpenRoom: (roomId: string) => void;
}) {
  const { data: users = [] } = useUsers();
  const createRoom = useCreateRoom();
  const [openingId, setOpeningId] = useState<string | null>(null);

  // 같은 두 사람의 1:1 방이 있으면 저장소가 그 방을 돌려준다(명함의 1:1 대화와 같은 규칙)
  const startDirect = async (userId: string, name: string) => {
    if (openingId) return;
    setOpeningId(userId);
    try {
      const room = await createRoom.mutateAsync({ name: `${meName}, ${name}`, type: 'direct', members: [me, userId], createdBy: me });
      onOpenRoom(room.id);
    } catch (e) {
      window.alert(`대화방을 열지 못했습니다: ${(e as Error)?.message || e}`);
    } finally {
      setOpeningId(null);
    }
  };
  const presenceMap = useAllUserPresences();
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const status = useMemo(() => {
    const { read, unread } = readStatusOf(message, roomMembers);
    const nameOf = (id: string) => userById.get(id)?.name;
    return { read: sortReaders(read, nameOf), unread: sortReaders(unread, nameOf) };
  }, [message, roomMembers, userById]);

  // 처음엔 안 읽은 사람이 있으면 그쪽을, 모두 읽었으면 읽은 사람을 보여 준다
  const [tab, setTab] = useState<Tab>(() => (status.unread.length > 0 ? 'unread' : 'read'));
  const ids = tab === 'unread' ? status.unread : status.read;

  const mobile = variant === 'mobile';
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'unread', label: '안 읽음', count: status.unread.length },
    { key: 'read', label: '읽음', count: status.read.length },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" className="flex shrink-0 border-b border-border">
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={`flex-1 border-b-2 font-bold transition-colors ${mobile ? 'py-3 text-[0.8125rem]' : 'py-2 text-[0.71875rem]'} ${
                active ? 'border-[#1890ff] text-[#1890ff]' : 'border-transparent text-ink3 hover:text-ink2'
              }`}
            >
              {t.label} <span className="tabular-nums">{t.count}</span>
            </button>
          );
        })}
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain py-1 ${mobile ? '' : 'max-h-[20rem]'}`}>
        {ids.length === 0 ? (
          <div className={`py-10 text-center text-ink3 ${mobile ? 'text-[0.78125rem]' : 'text-[0.6875rem]'}`}>
            {tab === 'unread' ? '모두 읽었습니다' : '아직 읽은 사람이 없습니다'}
          </div>
        ) : (
          ids.map((id) => {
            const u = userById.get(id);
            const name = u?.name ?? '알 수 없음';
            const avatar = getAvatarStyle(id);
            const p = presenceMap[id];
            // 1:1 대화는 재직 중인 다른 사람에게만
            const canDirect = Boolean(u && u.status === '사용' && id !== me);
            return (
              <div key={id} className={`flex w-full items-center gap-2.5 ${mobile ? 'px-4 py-2.5' : 'px-3 py-1.5 hover:bg-panel-alt'}`}>
                <span className="relative shrink-0">
                  <span
                    style={{ backgroundColor: avatar.bg, color: avatar.text }}
                    className={`relative grid place-items-center overflow-hidden rounded-full font-bold ${mobile ? 'h-8 w-8 text-[0.75rem]' : 'h-7 w-7 text-[0.6875rem]'}`}
                  >
                    {name[0] ?? '?'}
                    <ChatAvatarPhoto userId={id} />
                  </span>
                  <PresenceDot presence={p} size="sm" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1">
                    <span className={`truncate font-semibold text-ink ${mobile ? 'text-[0.8125rem]' : 'text-[0.71875rem]'}`}>{name}</span>
                    {u?.position && <span className={`shrink-0 text-ink3 ${mobile ? 'text-[0.6875rem]' : 'text-[0.625rem]'}`}>{u.position}</span>}
                  </span>
                  {u?.dept && <span className={`block truncate text-ink3 ${mobile ? 'text-[0.6875rem]' : 'text-[0.625rem]'}`}>{u.dept}</span>}
                </span>
                {canDirect && (
                  <button
                    type="button"
                    onClick={() => void startDirect(id, name)}
                    disabled={openingId !== null}
                    className={`flex shrink-0 items-center gap-1 rounded-md border border-[#4ea8de]/40 font-bold text-[#2f8fcc] transition-colors disabled:opacity-50 ${
                      mobile ? 'px-2.5 py-1.5 text-[0.71875rem] active:bg-[#4ea8de]/10' : 'px-2 py-1 text-[0.65625rem] hover:bg-[#4ea8de]/10'
                    }`}
                  >
                    <MessageCircle size={mobile ? 13 : 12} />
                    {openingId === id ? '여는 중…' : '1:1 대화'}
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
