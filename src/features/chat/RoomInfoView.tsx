import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { History, Pencil, X } from 'lucide-react';
import { isEndedProject, isProjectRoom, roomAvatar, roomAvatarPaint } from '@/domain/chatRoom/roomKinds';
import { PL_ROLES, ROOM_ROLE_LABEL, plsOf } from '@/domain/chatRoom/projectRoles';
import { bizPartLabel } from '@/domain/chatRoom/projectSearch';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { useUsers } from '@/features/user/useUsers';
import { thumbCss } from './avatarStyle';
import { RoomAvatarPhoto } from './RoomAvatarPhoto';
import { RoomLogView } from './RoomLogView';
import { RoomTag } from './RoomTag';
import { useBizCats } from './useBizCats';

const KIND_LABEL: Partial<Record<ChatRoom['type'], string>> = { group: '일반 대화방', project: '과제방', dept: '부서방', notice: '공지방' };

/** 이름표 · 값 한 줄 — 값이 없으면 옅은 '없음' */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 py-[0.4375rem]">
      <dt className="w-[4.25rem] shrink-0 text-[0.71875rem] font-semibold text-ink3">{label}</dt>
      <dd className="min-w-0 flex-1 break-words text-[0.8125rem] text-ink">{children || <span className="text-ink3">없음</span>}</dd>
    </div>
  );
}

/**
 * 방 정보 보기 — [방 정보]를 누르면 먼저 이 화면이 뜬다. 적힌 값을 글자로 읽고, 고칠 수 있는 사람만 [수정]으로 넘어간다
 * (보려고 열었다가 칸을 건드려 고치는 일이 없게). 방 정보는 다른 사람이 바꾸면 바로 따라 바뀐다. PC·휴대폰 공용.
 */
export function RoomInfoView({ room, variant, canEdit, onEdit, onClose }: { room: ChatRoom; variant: 'dialog' | 'sheet'; canEdit: boolean; onEdit: () => void; onClose: () => void }) {
  const { data: users = [] } = useUsers();
  const cats = useBizCats();
  const [showLog, setShowLog] = useState(false);
  const sheet = variant === 'sheet';
  const avatar = roomAvatar(room);
  const paint = roomAvatarPaint(room);
  const project = isProjectRoom(room);
  const pls = plsOf(room);
  const person = (id: string) => {
    if (!id) return '';
    const name = users.find((u) => u.id === id)?.name ?? '알 수 없음';
    return room.members.includes(id) ? name : `${name} (방에 없음)`;
  };
  const created = /^(\d{4})-(\d{2})-(\d{2})/.exec(room.createdAt);
  const ended = /^(\d{4})-(\d{2})-(\d{2})/.exec(room.endedAt);
  const day = (m: RegExpExecArray) => `${m[1]}.${m[2]}.${m[3]}`;

  return createPortal(
    <div
      className={`fixed inset-0 z-[999999] flex bg-black/40 ${sheet ? 'flex-col justify-end' : 'items-center justify-center p-4'}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="방 정보"
        className={`relative max-h-[92dvh] w-full overflow-y-auto bg-panel shadow-xl ${sheet ? 'rounded-t-2xl px-5 pt-4' : 'max-w-[26.5rem] rounded-2xl px-5 pt-5'}`}
        style={sheet ? { paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' } : { paddingBottom: '1rem' }}
      >
        <button type="button" onClick={onClose} aria-label="닫기" title="닫기" className="absolute right-3 top-3 z-[2] grid h-8 w-8 place-items-center rounded-lg text-ink3 hover:bg-panel-alt hover:text-ink">
          <X size={17} />
        </button>
        {showLog ? (
          <RoomLogView roomId={room.id} users={users} cats={cats} onBack={() => setShowLog(false)} />
        ) : (
          <>
            {/* 머리 — 방 사진 · 이름 · 종류 */}
            <div className="mb-4 flex items-center gap-3.5 pr-8">
              <div
                className="relative grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl text-[1.5rem] font-bold"
                style={thumbCss(paint)}
              >
                {avatar.label}
                <RoomAvatarPhoto url={room.photoUrl} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="break-words text-[1rem] font-bold leading-snug text-ink">{room.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.71875rem] text-ink2">
                  <RoomTag room={room} />
                  <span>{KIND_LABEL[room.type] ?? '대화방'}</span>
                  <span className="text-ink3">· 참여자 {room.members.length}명</span>
                </div>
              </div>
            </div>

            {project ? (
              <>
                <dl className="mb-3 divide-y divide-border rounded-xl border border-border bg-panel-alt/50 px-3.5 py-1">
                  <Row label="기업명">{room.companyName}</Row>
                  <Row label="사업구분">{room.bizPart && (bizPartLabel(room.bizPart, cats) || '알 수 없는 사업구분')}</Row>
                  <Row label="사업 연도">{room.bizYear && `${room.bizYear}년`}</Row>
                  <Row label="과제번호">{room.projectNo}</Row>
                </dl>
                <dl className="mb-3 divide-y divide-border rounded-xl border border-border bg-panel-alt/50 px-3.5 py-1">
                  {PL_ROLES.map((role) => <Row key={role} label={ROOM_ROLE_LABEL[role]}>{person(pls[role])}</Row>)}
                </dl>
              </>
            ) : null}
            {(created || (isEndedProject(room) && ended)) && (
              <div className="mb-3 px-1 text-[0.6875rem] text-ink3">
                {created && <>만든 날 {day(created)}</>}
                {isEndedProject(room) && ended && <> · 과제 종료 {day(ended)}</>}
              </div>
            )}

            <div className="mt-1 flex items-center justify-end gap-2 border-t border-border pt-3">
              <button type="button" onClick={() => setShowLog(true)} className="mr-auto inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[0.71875rem] font-semibold text-ink2 hover:bg-panel-alt hover:text-ink">
                <History size={13} aria-hidden /> 변경 기록
              </button>
              <button type="button" onClick={onClose} className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-semibold text-ink2 hover:bg-panel-alt">
                닫기
              </button>
              {canEdit && (
                <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[0.78125rem] font-bold text-white" style={{ background: '#4ea8de' }}>
                  <Pencil size={13} aria-hidden /> 수정
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
