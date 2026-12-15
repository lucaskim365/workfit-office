import { useState } from 'react';
import { MessageCircle, Settings } from 'lucide-react';
import { useChatRooms } from '@/features/chat/useChatRooms';
import { useUsers } from '@/features/user/useUsers';
import { getAvatarStyle } from '@/features/chat/avatarStyle';
import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { ProfilePhotoViewer } from '@/features/chat/ProfilePhotoViewer';
import { canEditRoomInfo, roomAvatar, roomInfoAccess } from '@/domain/chatRoom/roomKinds';

/** 명함에 얼굴로 보이는 참여자 수 — 나머지는 +N */
const FACES = 6;

const KIND_LABEL: Record<string, string> = { project: '과제방', dept: '부서방', group: '단체방' };

/**
 * 방 명함(PC) — 단체방·과제방·부서방 썸네일을 누르면 사람 명함 자리에 뜬다.
 * 사진(크게 보기)·이름·종류·참여자·만든 사람, [대화하기](목록에서 열었을 때), [방 정보 수정](방장·관리자).
 */
export function RoomCardContent({
  roomId,
  me,
  isAdmin,
  inRoom,
  onOpenRoom,
  onOpenMember,
  onEdit,
}: {
  roomId: string;
  me: string;
  isAdmin: boolean;
  /** 그 방 안에서 열었다 — [대화하기]를 뺀다 */
  inRoom: boolean;
  onOpenRoom: (roomId: string) => void;
  onOpenMember: (userId: string, name: string) => void;
  onEdit: () => void;
}) {
  const { data: rooms = [] } = useChatRooms(me);
  const { data: users = [] } = useUsers();
  const [photoOpen, setPhotoOpen] = useState(false);
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return <div className="px-4 py-6 text-center text-[12px] text-ink3">방 정보를 찾을 수 없습니다.</div>;

  const avatar = roomAvatar(room);
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? '알 수 없음';
  // 나를 맨 앞에, 나머지는 방에 들어온 순서
  const members = [...room.members.filter((m) => m === me), ...room.members.filter((m) => m !== me)];
  const faces = members.slice(0, FACES);
  const more = members.length - faces.length;
  const canEdit = canEditRoomInfo(roomInfoAccess(room, me, isAdmin));

  return (
    <>
      <div className="flex items-center gap-3 bg-[#f2f8fc] px-4 py-3.5">
        <button
          type="button"
          disabled={!room.photoUrl}
          onClick={() => setPhotoOpen(true)}
          title={room.photoUrl ? '사진 크게 보기' : undefined}
          style={{ background: avatar.color + '22', color: avatar.color }}
          className="relative grid h-11 w-11 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-[12px] text-[17px] font-bold disabled:cursor-default"
        >
          {avatar.label}
          <RoomAvatarPhoto url={room.photoUrl} />
        </button>
        {photoOpen && room.photoUrl && <ProfilePhotoViewer url={room.photoUrl} name={room.name} onClose={() => setPhotoOpen(false)} />}
        <div className="min-w-0">
          <div className="truncate text-[14px] font-extrabold" title={room.name}>{room.name}</div>
          <div className="mt-0.5 text-[11px] text-ink2">
            {KIND_LABEL[room.type] ?? '대화방'} · 참여자 {room.members.length}명
          </div>
        </div>
      </div>

      <div className="space-y-2 px-4 py-3 text-[11.5px]">
        {/* 참여자 얼굴 — 누르면 그 사람 명함 */}
        <div className="flex items-center gap-1">
          {faces.map((id) => {
            const st = getAvatarStyle(id);
            const name = nameOf(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onOpenMember(id, name)}
                title={name}
                style={{ backgroundColor: st.bg, color: st.text }}
                className="relative grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full text-[11px] font-bold ring-2 ring-white hover:ring-[#4ea8de]/60"
              >
                {name[0] ?? '?'}
                <ChatAvatarPhoto userId={id} />
              </button>
            );
          })}
          {more > 0 && <span className="ml-0.5 text-[11px] font-semibold text-ink3">+{more}</span>}
        </div>
        {room.createdBy && room.type !== 'dept' && (
          <div className="text-ink3">
            만든 사람 <span className="font-semibold text-ink2">{nameOf(room.createdBy)}</span>
          </div>
        )}
      </div>

      {(!inRoom || canEdit) && (
        <div className="flex gap-1.5 border-t border-border p-2">
          {!inRoom && (
            <button
              type="button"
              onClick={() => onOpenRoom(room.id)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] font-bold text-white transition-all hover:brightness-95 active:scale-[0.98]"
              style={{ background: '#4ea8de' }}
            >
              <MessageCircle size={14} /> 대화하기
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border py-2 text-[12px] font-bold text-ink transition-all hover:bg-panel-alt active:scale-[0.98]"
            >
              <Settings size={14} /> 방 정보 수정
            </button>
          )}
        </div>
      )}
    </>
  );
}
