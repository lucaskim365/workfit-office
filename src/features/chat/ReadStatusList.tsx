import { useMemo, useState } from 'react';
import type { ChatMessage } from '@/domain/chatMessage/schema';
import { readStatusOf, sortReaders } from '@/domain/chatMessage/readStatus';
import { useUsers } from '@/features/user/useUsers';
import { useAllUserPresences } from '@/features/userPresence/useUserPresence';
import { PresenceDot } from '@/features/userPresence/PresenceIndicator';
import { ChatAvatarPhoto } from './ChatAvatarPhoto';
import { getAvatarStyle } from './avatarStyle';

type Tab = 'unread' | 'read';

/**
 * 메시지 읽음 명단 — '안 읽음 / 읽음' 탭과 사람 목록. 웹(가운데 창)·모바일(아래 시트) 공용 본문.
 * message 는 화면에 있는 최신 메시지를 넘긴다 — 창을 열어 둔 동안 누가 읽으면 명단이 바로 바뀐다.
 */
export function ReadStatusList({
  message,
  roomMembers,
  variant,
  onPick,
}: {
  message: ChatMessage;
  roomMembers: string[];
  variant: 'desktop' | 'mobile';
  /** 사람을 누르면(명함 열기 등). 없으면 누를 수 없는 목록 */
  onPick?: (userId: string, name: string, anchor: HTMLElement) => void;
}) {
  const { data: users = [] } = useUsers();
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
              className={`flex-1 border-b-2 font-bold transition-colors ${mobile ? 'py-3 text-[13px]' : 'py-2 text-[11.5px]'} ${
                active ? 'border-[#1890ff] text-[#1890ff]' : 'border-transparent text-ink3 hover:text-ink2'
              }`}
            >
              {t.label} <span className="tabular-nums">{t.count}</span>
            </button>
          );
        })}
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain py-1 ${mobile ? '' : 'max-h-[320px]'}`}>
        {ids.length === 0 ? (
          <div className={`py-10 text-center text-ink3 ${mobile ? 'text-[12.5px]' : 'text-[11px]'}`}>
            {tab === 'unread' ? '모두 읽었습니다' : '아직 읽은 사람이 없습니다'}
          </div>
        ) : (
          ids.map((id) => {
            const u = userById.get(id);
            const name = u?.name ?? '알 수 없음';
            const avatar = getAvatarStyle(id);
            const p = presenceMap[id];
            const content = (
              <>
                <span className="relative shrink-0">
                  <span
                    style={{ backgroundColor: avatar.bg, color: avatar.text }}
                    className={`relative grid place-items-center overflow-hidden rounded-full font-bold ${mobile ? 'h-8 w-8 text-[12px]' : 'h-7 w-7 text-[11px]'}`}
                  >
                    {name[0] ?? '?'}
                    <ChatAvatarPhoto userId={id} />
                  </span>
                  <PresenceDot presence={p} size="sm" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1">
                    <span className={`truncate font-semibold text-ink ${mobile ? 'text-[13px]' : 'text-[11.5px]'}`}>{name}</span>
                    {u?.position && <span className={`shrink-0 text-ink3 ${mobile ? 'text-[11px]' : 'text-[10px]'}`}>{u.position}</span>}
                  </span>
                  {u?.dept && <span className={`block truncate text-ink3 ${mobile ? 'text-[11px]' : 'text-[10px]'}`}>{u.dept}</span>}
                </span>
              </>
            );
            const rowClass = `flex w-full items-center gap-2.5 text-left ${mobile ? 'px-4 py-2.5 active:bg-panel-alt' : 'px-3 py-1.5 hover:bg-panel-alt'}`;
            return onPick && u ? (
              <button key={id} type="button" className={rowClass} onClick={(e) => onPick(id, name, e.currentTarget)}>
                {content}
              </button>
            ) : (
              <div key={id} className={rowClass}>
                {content}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
