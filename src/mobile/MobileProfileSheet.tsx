import { createPortal } from 'react-dom';
import { ProfileCardContent } from '@/features/chat/desktop/ProfileCard';
import { useAllUserPresences } from '@/features/userPresence/useUserPresence';
import { PresenceDot, PresenceBadge } from '@/features/userPresence/PresenceIndicator';
import { BirthdayMark } from '@/features/birthday/BirthdayProvider';
import { useUsers } from '@/features/user/useUsers';
import { getAvatarStyle } from '@/features/chat/avatarStyle';
import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { orderMembers, type RoomRole } from '@/domain/chatRoom/projectRoles';
import { MeTag } from '@/features/chat/MeTag';
import { RoleTag } from '@/features/chat/RoleTag';

/**
 * 모바일 대화방 명함 — 프로필 사진·이름을 누르면 아래에서 올라온다. 내용은 웹 명함과 같다(ProfileCardContent).
 * 배경을 누르면 닫힌다(MobileActionSheet 와 같은 모양).
 */
export function MobileProfileSheet({
  userId,
  fallbackName,
  me,
  meName,
  onClose,
  onOpenRoom,
}: {
  userId: string;
  fallbackName?: string;
  me: string;
  meName: string;
  onClose: () => void;
  /** 1:1 대화방이 정해지면 그 방을 연다 */
  onOpenRoom: (roomId: string) => void;
}) {
  return createPortal(
    <div className="fixed inset-0 z-[120] flex flex-col justify-end bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        className="mx-2 overflow-hidden rounded-2xl bg-white text-ink shadow-xl"
        style={{ marginBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <ProfileCardContent userId={userId} fallbackName={fallbackName} me={me} meName={meName} onOpenRoom={onOpenRoom} />
      </div>
    </div>,
    document.body,
  );
}

/**
 * 모바일 단체방 참여자 목록 — 방 이름(·인원)을 누르면 아래에서 올라온다. 사람을 누르면 명함(onPick).
 * 웹 메신저의 참여자 목록과 같은 정보(이름·직급·부서·상태).
 */
export function MobileMemberSheet({
  memberIds,
  me,
  roles = {},
  ownerId,
  title,
  onPick,
  onClose,
}: {
  memberIds: string[];
  /** 방장 users.id — 직급 뒤에 작은 회색 '· 방장'. 부서방은 없다 */
  ownerId?: string;
  /** 창 제목 — 사람을 고르게 할 때(예: 방장 넘기기). 없으면 '대화방 참여자 (N)' */
  title?: string;
  /** 내 users.id — 이름 왼쪽에 [나] */
  me: string;
  /** 과제방 역할(users.id → 역할) — 이름 옆 표식 */
  roles?: Record<string, RoomRole>;
  onPick: (userId: string, name: string) => void;
  onClose: () => void;
}) {
  const { data: users = [] } = useUsers();
  const presenceMap = useAllUserPresences();
  // PC 방 명함·참여자 목록과 같은 순서 — 나 → 본부장·총괄PL·PL·개발PL → 이름 순
  const members = orderMembers(
    memberIds.map((id) => users.find((u) => u.id === id)).filter((u): u is NonNullable<typeof u> => Boolean(u)),
    me,
    roles,
  );

  return createPortal(
    <div className="fixed inset-0 z-[120] flex flex-col justify-end bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-label="대화방 참여자"
        className="mx-2 flex max-h-[70vh] flex-col overflow-hidden rounded-2xl bg-white text-ink shadow-xl"
        style={{ marginBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <span className="text-[0.8125rem] font-bold text-ink">{title ?? `대화방 참여자 (${members.length})`}</span>
          <button type="button" onClick={onClose} className="text-[0.75rem] font-semibold text-ink3">닫기</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
          {members.map((m) => {
            const p = presenceMap[m.id];
            const avatar = getAvatarStyle(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onPick(m.id, m.name)}
                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left active:bg-panel-alt"
              >
                <span className="relative shrink-0">
                  <span style={{ backgroundColor: avatar.bg, color: avatar.text }} className="relative overflow-hidden grid h-8 w-8 place-items-center rounded-full text-[0.75rem] font-bold">
                    {m.name?.[0] ?? '?'}
                    <ChatAvatarPhoto userId={m.id} />
                  </span>
                  <PresenceDot presence={p} size="sm" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1">
                    {m.id === me && <MeTag />}
                    <span className="flex min-w-0 items-center">
                      <span className="truncate text-[0.8125rem] font-semibold text-ink">{m.name}</span>
                      <RoleTag role={roles[m.id]} />
                    </span>
                    <BirthdayMark userId={m.id} />
                    <span className="shrink-0 text-[0.6875rem] text-ink3">{m.position ?? ''}{ownerId && m.id === ownerId ? ' · 방장' : ''}</span>
                  </span>
                  <span className="block truncate text-[0.6875rem] text-ink3">{m.dept ?? ''}</span>
                </span>
                {p && <PresenceBadge presence={p} showMessage={false} size="xs" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
