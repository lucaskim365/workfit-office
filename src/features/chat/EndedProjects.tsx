import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { isEndedProject, splitEndedRooms } from '@/domain/chatRoom/roomKinds';
import { useSetProjectEnded } from '@/features/chat/useChatRooms';
import { confirmDialog } from '@/shared/ui/dialog';

/**
 * 종료된 과제방 — 목록 맨 아래 '종료된 과제 N개' 한 줄에 접어 두고, 대화방에서는 입력창 자리에 안내를 보인다.
 * 규칙은 domain/chatRoom/roomKinds(isEndedProject). PC(MessengerPanel)·휴대폰(MobileChatList·MobileChatThread) 공용.
 */

const foldKey = (me: string) => `workfit-ended-fold-${me}`;

/**
 * 목록에 그릴 방 — 종료된 과제방은 맨 아래로 모으고 접어 둔다(펼친 것은 이 기기에 기억).
 * 찾는 중(searching: 검색어·필터)에는 모으지 않고 결과에 섞는다 — 이름으로 찾았는데 접힌 줄을 또 펼치게 하지 않는다.
 * foldAt: 접는 줄이 들어갈 자리(rows 의 이 번째 앞, 접혀 있으면 맨 끝). 종료된 방이 없거나 찾는 중이면 -1.
 */
export function useEndedFold<T extends Pick<ChatRoom, 'id' | 'type' | 'endedAt'>>(me: string, rooms: readonly T[], searching: boolean, unread: Readonly<Record<string, number>>) {
  const [open, setOpenState] = useState(() => {
    try {
      return localStorage.getItem(foldKey(me)) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    const next = !open;
    setOpenState(next);
    try {
      localStorage.setItem(foldKey(me), next ? '1' : '0');
    } catch {
      /* 이번 화면에서만 */
    }
  };
  const { active, ended } = splitEndedRooms(rooms);
  if (searching || ended.length === 0) return { rows: rooms as readonly T[], foldAt: -1, count: 0, unread: 0, open, toggle };
  return {
    rows: open ? [...active, ...ended] : active,
    foldAt: active.length,
    count: ended.length,
    unread: ended.reduce((n, r) => n + (unread[r.id] ?? 0), 0),
    open,
    toggle,
  };
}
export type EndedFold = ReturnType<typeof useEndedFold>;

/** '종료된 과제 N개' 접는 줄 — 안 읽은 메시지가 있으면(옛 화면에서 보낸 것 등) 숫자를 붙인다 */
export function EndedFoldRow({ fold, mobile = false }: { fold: Pick<EndedFold, 'count' | 'unread' | 'open' | 'toggle'>; mobile?: boolean }) {
  const Icon = fold.open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      onClick={fold.toggle}
      aria-expanded={fold.open}
      className={`flex w-full items-center gap-1.5 border-b border-border bg-panel-alt px-4 text-left font-semibold text-ink3 ${mobile ? 'py-3 chat-text-[0.75rem] active:bg-black/5' : 'py-2 text-[0.71875rem] hover:text-ink2'}`}
    >
      <Icon size={mobile ? 15 : 13} className="shrink-0" />
      종료된 과제 {fold.count}개
      {fold.unread > 0 && <span className="ml-1 rounded-full bg-[#e5484d] px-1.5 text-[0.625rem] font-bold leading-[1.6] text-white">{fold.unread > 99 ? '99+' : fold.unread}</span>}
    </button>
  );
}

/** 과제 종료·다시 진행 — 묻고 나서 바꾼다. 대화방에 "○○님이 과제를 종료하였습니다"가 남는다 */
export function useEndProject(me: { id: string; name: string; isAdmin: boolean }) {
  const save = useSetProjectEnded();
  const toggle = async (room: Pick<ChatRoom, 'id' | 'type' | 'endedAt'>) => {
    if (save.isPending) return;
    const ended = !isEndedProject(room);
    const ask = ended
      ? '이 과제를 종료할까요?\n종료하면 이 방에서 메시지를 보낼 수 없고, 목록 맨 아래 [종료된 과제]로 옮겨집니다.\n(대화 내용은 그대로 볼 수 있고, 참여자 누구나 다시 진행 중으로 바꿀 수 있습니다.)'
      : '이 과제를 다시 진행 중으로 바꿀까요?\n메시지를 다시 보낼 수 있게 됩니다.';
    if (!(await confirmDialog(ask))) return;
    save.mutate({ roomId: room.id, ended, by: me }, { onError: (e) => window.alert(e instanceof Error ? e.message : '바꾸지 못했습니다.') });
  };
  return { toggle, pending: save.isPending, label: (room: Pick<ChatRoom, 'type' | 'endedAt'>) => (isEndedProject(room) ? '다시 진행 중으로' : '과제 종료') };
}

/** 종료된 과제방의 입력창 자리 — 왜 못 보내는지와 푸는 단추 */
export function EndedComposerNotice({ onReopen, pending, mobile = false }: { onReopen: () => void; pending: boolean; mobile?: boolean }) {
  return (
    <div className={`flex shrink-0 items-center gap-3 border-t border-border bg-panel-alt px-4 ${mobile ? 'py-3 chat-text-[0.75rem]' : 'py-3 text-[0.75rem]'}`} style={mobile ? { paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' } : undefined}>
      <p className="min-w-0 flex-1 leading-relaxed text-ink3">
        <b className="font-bold text-ink2">종료된 과제방입니다.</b> 메시지를 보내려면 다시 진행 중으로 바꿔 주세요.
      </p>
      <button type="button" disabled={pending} onClick={onReopen} className="shrink-0 rounded-lg border border-[#4ea8de] bg-white px-3 py-1.5 font-bold text-[#2279ac] hover:bg-[#e6f3fb] disabled:opacity-50">
        다시 진행 중으로
      </button>
    </div>
  );
}
