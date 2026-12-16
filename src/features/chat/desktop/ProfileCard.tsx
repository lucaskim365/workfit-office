import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Copy, Mail, MessageCircle, Phone } from 'lucide-react';
import { useUsers } from '@/features/user/useUsers';
import { useEmployeeProfiles } from '@/features/employeeProfile/useEmployeeProfiles';
import { useAllUserPresences } from '@/features/userPresence/useUserPresence';
import { PresenceBadge } from '@/features/userPresence/PresenceIndicator';
import { useChatRooms } from '@/features/chat/useChatRooms';
import { EditRoomInfoModal } from '@/features/chat/RoomInfoModal';
import { RoomCardContent } from './RoomCard';
import { useStartDirect } from './useStartDirect';
import { getAvatarStyle } from '@/features/chat/avatarStyle';
import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { ProfilePhotoViewer } from '@/features/chat/ProfilePhotoViewer';
import { selfRoomIdOf } from '@/domain/chatRoom/selfRoom';
import { rem, uiScale } from '@/shared/lib/uiScale';

/**
 * 대화방 명함 — 사람 사진·이름을 누르면 사람 명함, 단체방 썸네일을 누르면 방 명함이 그 옆에 작게 뜬다(PC).
 * 사람 명함은 업무 정보(부서·직급·직책·업무 이메일·업무 연락처)만 보여 주고, 1:1 대화로 바로 갈 수 있다.
 */
type OpenProfileCard = (userId: string, anchor: HTMLElement, fallbackName?: string) => void;
/** 방 명함 — inRoom: 그 방 안에서 열었다([대화하기]를 빼고 그린다) */
type OpenRoomCard = (roomId: string, anchor: HTMLElement, opts?: { inRoom?: boolean }) => void;

const ProfileCardContext = createContext<OpenProfileCard | null>(null);
const RoomCardContext = createContext<OpenRoomCard | null>(null);

/** 명함을 여는 함수. 명함을 띄울 곳(ProfileCardHost) 밖이면 null — 누를 수 없게 그린다. */
export const useOpenProfileCard = () => useContext(ProfileCardContext);
/** 단체방·과제방·부서방 명함을 여는 함수. ProfileCardHost 밖이면 null */
export const useOpenRoomCard = () => useContext(RoomCardContext);

/** 누른 자리 — 명함을 그 옆(메신저 패널 바깥)에 띄운다 */
interface Anchor {
  /** 누른 것 — 같은 것을 다시 누르면 닫히게(바깥 누름으로 치지 않는다) */
  el: HTMLElement;
  rect: DOMRect;
  /** 누른 자리를 담은 메신저 패널(.dock-panel) — 명함을 그 바깥에 띄운다. 전체 화면 메신저 등 패널이 없으면 null */
  panel: DOMRect | null;
}
type Target =
  /** back — 방 명함의 참여자 줄에서 열었다. 위에 [← 방 정보]를 두어 그 방 명함으로 돌아간다 */
  | ({ kind: 'user'; userId: string; fallbackName?: string; back?: { roomId: string; inRoom: boolean } } & Anchor)
  | ({ kind: 'room'; roomId: string; inRoom: boolean } & Anchor);

const anchorOf = (el: HTMLElement): Anchor => ({ el, rect: el.getBoundingClientRect(), panel: el.closest('.dock-panel')?.getBoundingClientRect() ?? null });

export function ProfileCardHost({
  me,
  meName,
  isAdmin,
  onOpenRoom,
  children,
}: {
  me: string;
  meName: string;
  /** 방 명함의 [방 정보 수정] 권한 */
  isAdmin: boolean;
  /** 1:1 대화방이 정해지면(또는 방 명함의 [대화하기]) 그 방을 연다 */
  onOpenRoom: (roomId: string) => void;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  /** 방 명함의 [방 정보 수정]으로 연 방 */
  const [editRoomId, setEditRoomId] = useState<string | null>(null);
  const { data: rooms = [] } = useChatRooms(me);
  const editRoom = editRoomId ? rooms.find((r) => r.id === editRoomId) ?? null : null;

  const open: OpenProfileCard = (userId, anchor, fallbackName) => {
    if (!userId) return;
    setTarget((cur) => (cur?.kind === 'user' && cur.userId === userId ? null : { kind: 'user', userId, fallbackName, ...anchorOf(anchor) }));
  };
  const openRoom: OpenRoomCard = (roomId, anchor, opts) => {
    // 같은 방 썸네일을 다시 누르면 닫는다 — 그 방 명함에서 넘어간 참여자 명함이 떠 있어도
    const same = (cur: Target | null) => (cur?.kind === 'room' ? cur.roomId === roomId : cur?.back?.roomId === roomId && cur.el === anchor);
    setTarget((cur) => (same(cur) ? null : { kind: 'room', roomId, inRoom: !!opts?.inRoom, ...anchorOf(anchor) }));
  };
  const close = () => setTarget(null);
  const goRoom = (id: string) => {
    setTarget(null);
    onOpenRoom(id);
  };

  return (
    <ProfileCardContext.Provider value={open}>
      <RoomCardContext.Provider value={openRoom}>
        {children}
        {target && (
          <FloatingCard
            anchor={target}
            label={target.kind === 'user' ? '프로필' : '방 정보'}
            onClose={close}
          >
            {target.kind === 'user' ? (
              <>
                {target.back && (
                  <BackToRoom onClick={() => setTarget({ kind: 'room', roomId: target.back!.roomId, inRoom: target.back!.inRoom, el: target.el, rect: target.rect, panel: target.panel })} />
                )}
                <ProfileCardContent userId={target.userId} fallbackName={target.fallbackName} me={me} meName={meName} onOpenRoom={goRoom} />
              </>
            ) : (
              <RoomCardContent
                roomId={target.roomId}
                me={me}
                meName={meName}
                isAdmin={isAdmin}
                inRoom={target.inRoom}
                onOpenRoom={goRoom}
                // 참여자 줄 → 그 사람 명함(같은 자리에, [← 방 정보]로 돌아온다)
                onOpenMember={(userId, name) =>
                  setTarget({ kind: 'user', userId, fallbackName: name, back: { roomId: target.roomId, inRoom: target.inRoom }, el: target.el, rect: target.rect, panel: target.panel })
                }
                onEdit={() => {
                  setTarget(null);
                  setEditRoomId(target.roomId);
                }}
              />
            )}
          </FloatingCard>
        )}
        {editRoom && (
          <EditRoomInfoModal room={editRoom} me={me} meName={meName} isAdmin={isAdmin} variant="dialog" onClose={() => setEditRoomId(null)} />
        )}
      </RoomCardContext.Provider>
    </ProfileCardContext.Provider>
  );
}

const CARD_W = 264;

/** 방 명함에서 사람 명함으로 넘어왔을 때 맨 위 줄 — 누르면 그 방 명함으로 */
function BackToRoom({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-0.5 border-b border-border bg-white px-2 py-1.5 text-left text-[0.71875rem] font-semibold text-ink2 hover:bg-panel-alt hover:text-ink"
    >
      <ChevronLeft size={14} /> 방 정보
    </button>
  );
}

/** 명함 틀 — 누른 자리 옆에 띄우고, 바깥을 누르거나 Esc 면 닫는다(사람·방 명함 공용) */
function FloatingCard({ anchor, label, onClose, children }: { anchor: Anchor; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  // 메신저 패널 바깥(왼쪽)에 — 패널 안에 뜨면 대화를 가린다. 바깥 자리가 모자라면 누른 자리 오른쪽(모자라면 왼쪽)에.
  // 화면 밖으로 나가지 않게. 계산은 디자인 단위(px 숫자)로 하고 rem 으로 그린다 — 화면 좌표는 글자 크기 배율로 나눈다.
  useLayoutEffect(() => {
    const zoom = uiScale();
    const vw = window.innerWidth / zoom;
    const vh = window.innerHeight / zoom;
    const r = anchor.rect;
    const h = (ref.current?.getBoundingClientRect().height ?? 220) / zoom;
    const outside = anchor.panel ? anchor.panel.left / zoom - CARD_W - 8 : -1;
    let x = r.right / zoom + 8;
    if (outside >= 8) x = outside;
    else if (x + CARD_W > vw - 8) x = r.left / zoom - CARD_W - 8;
    x = Math.min(Math.max(8, x), vw - CARD_W - 8);
    const y = Math.min(Math.max(8, r.top / zoom - 8), vh - h - 8);
    setPos({ x, y });
  }, [anchor]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const node = e.target as Node;
      if (!ref.current?.contains(node) && !anchor.el.contains(node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, anchor]);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      style={{ left: pos ? rem(pos.x) : -9999, top: pos ? rem(pos.y) : -9999, width: rem(CARD_W) }}
      className="fixed z-[99999] overflow-hidden rounded-xl border border-border bg-white text-ink shadow-[0_0.75rem_2rem_rgba(16,24,48,0.22)]"
    >
      {children}
    </div>,
    document.body,
  );
}

/**
 * 명함 내용 — 사진·이름·직급·부서·상태, 업무 이메일·연락처, 1:1 대화.
 * 웹은 누른 자리 옆에 작게 띄우고(ProfileCard), 모바일은 아래에서 올라오는 시트에 담는다(mobile/MobileProfileSheet).
 */
export function ProfileCardContent({
  userId,
  fallbackName,
  me,
  meName,
  onOpenRoom,
}: {
  userId: string;
  fallbackName?: string;
  me: string;
  meName: string;
  /** 1:1 대화방이 정해지면 그 방을 연다 */
  onOpenRoom: (roomId: string) => void;
}) {
  const { data: users = [] } = useUsers();
  const { data: profiles = [] } = useEmployeeProfiles();
  const presenceMap = useAllUserPresences();
  const direct = useStartDirect(me, meName, onOpenRoom);
  const [copied, setCopied] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  const user = users.find((u) => u.id === userId);
  const profile = profiles.find((p) => p.userId === userId || p.id === userId);
  const name = user?.name ?? fallbackName ?? '알 수 없음';
  const active = user?.status === '사용';
  const title = [user?.position, user?.jobTitle && user.jobTitle !== user.position ? user.jobTitle : ''].filter(Boolean).join(' · ');
  const avatar = getAvatarStyle(userId);

  const startDirect = () => user && direct.start(user);

  const copyEmail = async () => {
    if (!user?.email) return;
    try {
      await navigator.clipboard.writeText(user.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      window.prompt('이메일 주소', user.email);
    }
  };

  return (
    <>
      <div className="flex items-center gap-3 bg-[#f2f8fc] px-4 py-3.5">
        <button
          type="button"
          disabled={!user?.photoUrl}
          onClick={() => setPhotoOpen(true)}
          title={user?.photoUrl ? '사진 크게 보기' : undefined}
          style={{ backgroundColor: avatar.bg, color: avatar.text }}
          className="relative overflow-hidden grid h-11 w-11 shrink-0 cursor-zoom-in place-items-center rounded-full text-[1.0625rem] font-bold disabled:cursor-default"
        >
          {name[0] ?? '?'}
          <ChatAvatarPhoto userId={userId} />
        </button>
        {photoOpen && user?.photoUrl && <ProfilePhotoViewer url={user.photoUrl} name={name} onClose={() => setPhotoOpen(false)} />}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[0.875rem] font-extrabold">{name}</span>
            {title && <span className="shrink-0 text-[0.6875rem] font-semibold text-ink2">{title}</span>}
          </div>
          <div className="mt-0.5 truncate text-[0.6875rem] text-ink2">{user ? (active ? user.dept : '퇴직') : ''}</div>
          {active && presenceMap[userId] && <PresenceBadge presence={presenceMap[userId]} showMessage size="xs" className="mt-1" />}
        </div>
      </div>

      {user && active && (
        <div className="space-y-1.5 px-4 py-3 text-[0.71875rem]">
          <div className="flex items-center gap-2">
            <Mail size={13} className="shrink-0 text-ink3" />
            <span className="min-w-0 flex-1 truncate font-mono text-ink2">{user.email || '-'}</span>
            {user.email && (
              <button type="button" onClick={copyEmail} title="이메일 복사" className="shrink-0 rounded p-0.5 text-ink3 hover:bg-black/5 hover:text-ink">
                {copied ? <span className="text-[0.625rem] font-bold text-teal">복사됨</span> : <Copy size={12} />}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Phone size={13} className="shrink-0 text-ink3" />
            <span className="font-mono text-ink2">{profile?.phone || '-'}</span>
          </div>
        </div>
      )}

      {user && active && user.id !== me && (
        <div className="border-t border-border p-2">
          <button
            type="button"
            onClick={startDirect}
            disabled={direct.pending}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-[0.75rem] font-bold text-white transition-all hover:brightness-95 active:scale-[0.98] disabled:opacity-60"
            style={{ background: '#4ea8de' }}
          >
            <MessageCircle size={14} /> {direct.pending ? '여는 중…' : '1:1 대화'}
          </button>
        </div>
      )}
      {/* 내 명함 — 나와의 채팅으로 바로 간다(아직 없으면 메신저가 만들어 연다) */}
      {userId === me && (
        <div className="border-t border-border p-2">
          <button
            type="button"
            onClick={() => onOpenRoom(selfRoomIdOf(me))}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-[0.75rem] font-bold text-white transition-all hover:brightness-95 active:scale-[0.98]"
            style={{ background: '#4ea8de' }}
          >
            <MessageCircle size={14} /> 나와의 채팅
          </button>
        </div>
      )}
    </>
  );
}
