import { useState } from 'react';
import { MessageCircle, Settings } from 'lucide-react';
import { useChatRooms } from '@/features/chat/useChatRooms';
import { useUsers } from '@/features/user/useUsers';
import { getAvatarStyle, thumbCss } from '@/features/chat/avatarStyle';
import { ChatAvatarPhoto } from '@/features/chat/ChatAvatarPhoto';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { ProfilePhotoViewer } from '@/features/chat/ProfilePhotoViewer';
import { canEditRoomInfo, isGroupLike, roomAvatar, roomAvatarPaint, roomInfoAccess } from '@/domain/chatRoom/roomKinds';
import { orderMembers } from '@/domain/chatRoom/projectRoles';
import { useStartDirect } from './useStartDirect';
import { MeTag } from '@/features/chat/MeTag';
import { RoleTag } from '@/features/chat/RoleTag';
import { useProjectRoles } from '@/features/chat/useProjectRoles';
import { RoomTag } from '@/features/chat/RoomTag';
import { useBizCats } from '@/features/chat/useBizCats';
import { bizPartLabel } from '@/domain/chatRoom/projectSearch';

const KIND_LABEL: Record<string, string> = { project: '과제방', dept: '부서방', group: '단체방' };

/**
 * 방 명함(PC) — 단체방·과제방·부서방 썸네일을 누르면 사람 명함 자리에 뜬다.
 * 사진(크게 보기)·이름·종류·사업 연도, 과제방이면 기업명·사업구분·과제번호, 참여자 한 줄씩(사진·이름·과제방 역할·직급·💬 1:1 대화, 많으면 스크롤),
 * [대화하기](목록에서 열었을 때), [방 정보 수정](고칠 수 있는 사람).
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
  const { rolesIn, tagsIn } = useProjectRoles();
  const cats = useBizCats();
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return <div className="px-4 py-6 text-center text-[0.75rem] text-ink3">방 정보를 찾을 수 없습니다.</div>;

  const avatar = roomAvatar(room);
  const paint = roomAvatarPaint(room);
  const userOf = (id: string) => users.find((u) => u.id === id);
  const roles = rolesIn(room);
  const roleTags = tagsIn(room);
  // 나를 맨 앞에, 그다음 본부장·총괄PL·PL·개발PL, 나머지는 이름 순 — 사람이 많아도 찾기 쉽게
  const members = orderMembers(
    room.members.map((id) => ({ id, name: userOf(id)?.name ?? (id === me ? meName : '알 수 없음') })),
    me,
    roles,
  );
  // 부서방은 만든 사람이 없다(조직에서 만든 방)
  const creator = isGroupLike(room.type) ? room.createdBy : '';
  const canEdit = canEditRoomInfo(roomInfoAccess(room, me, isAdmin));

  return (
    <>
      <div className="flex items-center gap-3 bg-[#f2f8fc] px-4 py-3.5">
        <button
          type="button"
          disabled={!room.photoUrl}
          onClick={() => setPhotoOpen(true)}
          title={room.photoUrl ? '사진 크게 보기' : undefined}
          style={thumbCss(paint)}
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
        </div>
      </div>

      {/* 과제 정보 — 과제방만. 연도는 위 머리에, PL 은 아래 참여자 줄의 역할 표식에 있다 */}
      {room.type === 'project' && (
        <dl className="border-b border-border px-4 py-2 text-[0.71875rem]">
          {([['기업명', room.companyName], ['사업구분', room.bizPart ? bizPartLabel(room.bizPart, cats) || '알 수 없는 사업구분' : ''], ['과제번호', room.projectNo]] as const).map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-2 py-0.5">
              <dt className="w-[3.25rem] shrink-0 text-ink3">{label}</dt>
              <dd className={`min-w-0 flex-1 truncate ${value ? 'font-semibold text-ink' : 'text-ink3'}`} title={value || undefined}>{value || '없음'}</dd>
            </div>
          ))}
        </dl>
      )}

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
                {id === me && <MeTag />}
                <span className="flex min-w-0 items-center">
                  <span className="truncate text-[0.75rem] font-semibold text-ink">{name}</span>
                  <RoleTag roles={roleTags[id]} />
                </span>
                {sub && <span className="shrink-0 text-[0.65625rem] text-ink3">{sub}</span>}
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
      {creator && !room.members.includes(creator) && (
        <div className="border-t border-border px-4 py-2 text-[0.6875rem] text-ink3">
          만든 사람 <span className="font-semibold text-ink2">{userOf(creator)?.name ?? '알 수 없음'}</span> (나감)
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
              <Settings size={14} /> 방 정보
            </button>
          )}
        </div>
      )}
    </>
  );
}
