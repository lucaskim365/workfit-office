import { createPortal } from 'react-dom';
import type { ChatMessage } from '@/domain/chatMessage/schema';
import { ReadStatusList } from '@/features/chat/ReadStatusList';
import { msgPreview } from './chatUtils';

/** 모바일 메시지 읽음 명단 — 안 읽은 수를 누르거나 길게 눌러 '읽음 확인'을 고르면 아래에서 올라온다. */
export function MobileReadStatusSheet({
  message,
  roomMembers,
  me,
  meName,
  onClose,
  onOpenRoom,
}: {
  message: ChatMessage;
  roomMembers: string[];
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
        aria-label="읽음 확인"
        className="mx-2 flex h-[60vh] flex-col overflow-hidden rounded-2xl bg-white text-ink shadow-xl"
        style={{ marginBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-3">
          <span className="text-[0.8125rem] font-bold text-ink">읽음 확인</span>
          <button type="button" onClick={onClose} className="text-[0.75rem] font-semibold text-ink3">닫기</button>
        </div>
        <div className="mx-4 mb-2 truncate rounded-lg bg-panel-alt px-3 py-2 text-[0.75rem] text-ink2">{msgPreview(message)}</div>
        <ReadStatusList message={message} roomMembers={roomMembers} variant="mobile" me={me} meName={meName} onOpenRoom={onOpenRoom} />
      </div>
    </div>,
    document.body,
  );
}
