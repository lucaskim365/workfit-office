import { useState } from 'react';
import { MessageCircle, Settings } from 'lucide-react';
import { useChatRooms } from '@/features/chat/useChatRooms';
import { useUsers } from '@/features/user/useUsers';
import { getAvatarStyle } from '@/features/chat/avatarStyle';
import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { ProfilePhotoViewer } from '@/features/chat/ProfilePhotoViewer';
import { canEditRoomInfo, roomAvatar, roomInfoAccess, roomPlRoles } from '@/domain/chatRoom/roomKinds';
import { useStartDirect } from './useStartDirect';
import { PlTag } from '@/features/chat/PlTag';
import { RoomTag } from '@/features/chat/RoomTag';

const KIND_LABEL: Record<string, string> = { project: '과제방', dept: '부서방', group: '단체방' };

/**
 * 방 명함(PC) — 단체방·과제방·부서방 썸네일을 누르면 사람 명함 자리에 뜬다.
 * 사진(크게 보기)·이름·종류·사업 연도·PL(과제방), 참여자 한 줄씩(사진·이름·직급·💬 1:1 대화, 많으면 스크롤),
 * [대화하기](목록에서 열었을 때), [방 정보 수정](방장·관리자).
 */
export function RoomCardContent({
  roomId,
  me,
  meName,
  isAdmin,
  inRoom,
  onOpenRoom,
  onOpenMember,
  onEdit,
}: {
  roomId: string;
  me: string;
  meName: string;
  isAdmin: boolean;
  /** 그 방 안에서 열었다 — [대화하기]를 뺀다 */
  inRoom: boolean;
  onOpenRoom: (roomId: string) => void;
  /** 참여자 줄을 누르면 — 그 사람 명함(돌아오기 버튼과 함께) */
  onOpenMember: (userId: string, name: string) => void;
  onEdit: () => void;
}) {
  const { data: rooms = [] } = useChatRooms(me);
  const { data: users = [] } = useUsers();
  const [photoOpen, setPhotoOpen] = useState(false);
  const direct = useStartDirect(me, meName, onOpenRoom);
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return <div className="px-4 py-6 text-center text-[0.75rem] text-ink3">방 정보를 찾을 수 없습니다.</div>;

  const avatar = roomAvatar(room);
  const userOf = (id: string) => users.find((u) => u.id === id);
  const plRoles = roomPlRoles(room);
  const plOrder = (id: string) => (plRoles[id] === 'lead' ? 0 : plRoles[id] === 'dev' ? 1 : 2);
  // 나를 맨 앞에, 그다음 총괄PL·개발PL, 나머지는 이름 순 — 사람이 많아도 찾기 쉽게
  const others = room.members
    .filter((m) => m !== me)
    .map((id) => ({ id, name: userOf(id)?.name ?? '알 수 없음' }))
    .sort((a, b) => plOrder(a.id) - plOrder(b.id) || a.name.localeCompare(b.name, 'ko'));
  const members = room.members.includes(me) ? [{ id: me, name: userOf(me)?.name ?? meName }, ...others] : others;
  // 부서방은 방장이 없다(조직에서 만든 방)
  const owner = room.type !== 'dept' ? room.createdBy : '';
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
          className="relative grid h-11 w-11 shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-[0.75rem] text-[1.0625rem] font-bold disabled:cursor-default"
        >
          {avatar.label}
          <RoomAvatarPhoto url={room.photoUrl} />
        </button>
        {photoOpen && room.photoUrl && <ProfilePhotoViewer url={room.photoUrl} name={room.name} onClose={() => setPhotoOpen(false)} />}
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <RoomTag room={room} />
            <span className="truncate text-[0.875rem] font-extrabold" title={room.name}>{room.name}</span>
          </div>
          <div className="mt-0.5 text-[0.6875rem] text-ink2">
            {KIND_LABEL[room.type] ?? '대화방'} {room.type === 'project' && room.bizYear ? ` · ${room.bizYear}년` : ''} · 참여자 {room.members.length}명
          </div>
          {(['lead', 'dev'] as const).map((role) => {
            const names = Object.keys(plRoles).filter((id) => plRoles[id] === role).map((id) => userOf(id)?.name ?? '알 수 없음');
            return names.length > 0 && (
              <div key={role} className="mt-0.5 flex items-start gap-1 text-[0.6875rem]">
                <PlTag role={role} />
                <span className="font-semibold text-ink">{names.join(', ')}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 참여자 — 한 줄에 한 사람. 줄을 누르면 그 사람 명함, 💬는 바로 1:1 대화 */}
      <ul className="menu-scroll max-h-[15rem] overflow-y-auto py-1">
        {members.map(({ id, name }) => {
          const u = userOf(id);
          const st = getAvatarStyle(id);
          const active = u?.status === '사용';
          const sub = !u ? '' : active ? u.position : '퇴직';
          return (
            <li key={id} className="flex items-center gap-1 pr-2 hover:bg-panel-alt">
              <button
                type="button"
                onClick={() => onOpenMember(id, name)}
                title={`${name} 프로필`}
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-4 text-left"
              >
                <span
                  style={{ backgroundColor: st.bg, color: st.text }}
                  className="relative grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full text-[0.6875rem] font-bold"
                >
                  {name[0] ?? '?'}
                  <ChatAvatarPhoto userId={id} />
                </span>
                <span className="min-w-0 truncate text-[0.75rem] font-semibold text-ink">{name}</span>
                {sub && <span className="shrink-0 text-[0.65625rem] text-ink3">{sub}</span>}
                {id === me && <span className="shrink-0 rounded bg-[#4ea8de]/15 px-1 text-[0.625rem] font-bold text-[#2b7fb5]">나</span>}
                <PlTag role={plRoles[id]} />
                {id === owner && <span className="shrink-0 rounded bg-amber-100 px-1 text-[0.625rem] font-bold text-amber-700">방장</span>}
              </button>
              {id !== me && u && active && (
                <button
                  type="button"
                  onClick={() => direct.start({ id, name })}
                  disabled={direct.pending}
                  title={`${name}님과 1:1 대화`}
                  aria-label={`${name}님과 1:1 대화`}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-ink3 hover:bg-[#4ea8de]/15 hover:text-[#2b7fb5] disabled:opacity-50"
                >
                  <MessageCircle size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {/* 방을 만든 사람이 나갔으면 줄에 없으니 따로 적는다 */}
      {owner && !room.members.includes(owner) && (
        <div className="border-t border-border px-4 py-2 text-[0.6875rem] text-ink3">
          만든 사람 <span className="font-semibold text-ink2">{userOf(owner)?.name ?? '알 수 없음'}</span> (나감)
        </div>
      )}

      {(!inRoom || canEdit) && (
        <div className="flex gap-1.5 border-t border-border p-2">
          {!inRoom && (
            <button
              type="button"
              onClick={() => onOpenRoom(room.id)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[0.75rem] font-bold text-white transition-all hover:brightness-95 active:scale-[0.98]"
              style={{ background: '#4ea8de' }}
            >
              <MessageCircle size={14} /> 대화하기
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border py-2 text-[0.75rem] font-bold text-ink transition-all hover:bg-panel-alt active:scale-[0.98]"
            >
              <Settings size={14} /> 방 정보 수정
            </button>
          )}
        </div>
      )}
    </>
  );
}
