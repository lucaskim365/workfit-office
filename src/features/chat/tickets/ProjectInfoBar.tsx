import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { PL_ROLES, ROOM_ROLE_LABEL, plsOf } from '@/domain/chatRoom/projectRoles';
import { bizPartLabel } from '@/domain/chatRoom/projectSearch';
import { useUsers } from '@/features/user/useUsers';
import { useBizCats } from '@/features/chat/useBizCats';

const KEY = 'workfit.chat.projectInfoOpen';
/** 처음엔 접힌 한 줄 — 대화를 가리지 않게. 편 상태는 이 기기에 기억한다(모든 과제방 공통) */
const readOpen = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * 과제방 머리 아래 과제 정보 — 접으면 한 줄(총괄PL·PL·개발PL), 펴면 한 줄 더(기업명·사업구분·연도·과제번호).
 * 참여자 수는 바로 위 머리에 있으니 두지 않는다. 업무도 여기 두지 않는다(머리의 [업무] 단추 → 옆 창).
 */
export function ProjectInfoBar({ room, me, mobile = false }: { room: ChatRoom; me: string; mobile?: boolean }) {
  const [open, setOpenState] = useState(readOpen);
  const toggle = () => {
    setOpenState(!open);
    try {
      localStorage.setItem(KEY, open ? '0' : '1');
    } catch {
      // 저장이 막힌 브라우저 — 이번 화면에서만
    }
  };
  const { data: users = [] } = useUsers();
  const cats = useBizCats();
  const pls = plsOf(room);
  const person = (id: string) => (id && room.members.includes(id) ? users.find((u) => u.id === id)?.name || '알 수 없음' : '');
  const facts = [room.companyName, room.bizPart && bizPartLabel(room.bizPart, cats), room.bizYear && `${room.bizYear}년`, room.projectNo || '과제번호 미입력'].filter(Boolean).join(' · ');
  const text = mobile ? 'chat-text-[0.6875rem]' : 'text-[0.6875rem]';

  return (
    <section className={`shrink-0 border-b border-border bg-[#f6f9fc] ${text}`} aria-label="과제 정보">
      <button type="button" aria-expanded={open} onClick={toggle} title={open ? '과제 정보 접기' : '과제 정보 펴기'} className="flex w-full items-center gap-2 px-4 py-1 text-left">
        <span className="shrink-0 font-bold text-[#2279ac]">과제</span>
        <span className="flex min-w-0 flex-1 items-center gap-x-3 overflow-hidden whitespace-nowrap">
          {PL_ROLES.map((r) => {
            const name = person(pls[r]);
            return (
              <span key={r} className="shrink-0">
                <span className="text-ink3">{ROOM_ROLE_LABEL[r]} </span>
                <b className={name ? (pls[r] === me ? 'text-[#2279ac]' : 'text-ink') : 'text-[#e0483b]'}>{name || '미지정'}</b>
              </span>
            );
          })}
        </span>
        <ChevronDown size={13} className={`shrink-0 text-ink3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className={`truncate px-4 pb-1.5 pl-[2.9rem] ${room.projectNo ? 'text-ink2' : 'text-ink3'}`}>{facts}</div>}
    </section>
  );
}
