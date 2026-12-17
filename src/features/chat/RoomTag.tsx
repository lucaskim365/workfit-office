import { isProjectRoom, projectAvatar } from '@/domain/chatRoom/roomKinds';
import { isSelfRoom } from '@/domain/chatRoom/selfRoom';
import type { ChatRoom } from '@/domain/chatRoom/schema';

/**
 * 방 이름 앞 작은 표식 — 과제방은 [과제], 나와의 채팅은 [나]. 다른 방은 아무것도 그리지 않는다.
 * - 과제: 방 사진(고객사 로고 등)을 넣어 기본 표시(기업명 첫 글자 + 사업구분 색)가 가려져도 과제방인지 알 수 있게. 색은 사업구분 색.
 * - 나: 나와의 채팅은 방 이름이 내 이름이라, 같은 이름의 다른 방과 헷갈리지 않게.
 * onDark — 색이 깔린 머리(휴대폰 대화방 위)에서는 흰색으로.
 */
const SELF_COLOR = '#2b7fb5';

export function RoomTag({ room, onDark = false }: { room: Pick<ChatRoom, 'type' | 'name'> | null | undefined; onDark?: boolean }) {
  if (!room) return null;
  const tag = isProjectRoom(room) ? { label: '과제', color: projectAvatar(room.name).color } : isSelfRoom(room) ? { label: '나', color: SELF_COLOR } : null;
  if (!tag) return null;
  return (
    <span
      className="shrink-0 rounded px-1 text-[0.5625rem] font-bold leading-[1.6]"
      style={onDark ? { background: 'rgba(255,255,255,0.25)', color: '#fff' } : { background: tag.color + '22', color: tag.color }}
    >
      {tag.label}
    </span>
  );
}
