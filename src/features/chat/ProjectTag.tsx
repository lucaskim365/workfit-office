import { isProjectRoom, projectAvatar } from '@/domain/chatRoom/roomKinds';
import type { ChatRoom } from '@/domain/chatRoom/schema';

/**
 * 과제방 표식 — 방 이름 옆 작은 [과제]. 과제방이 아니면 아무것도 그리지 않는다.
 * 방 사진(고객사 로고 등)을 넣어 기본 표시(기업명 첫 글자 + 사업구분 색)가 가려져도 과제방인지 알 수 있게.
 * 색은 사업구분 색을 그대로 쓴다. onDark — 색이 깔린 머리(휴대폰 대화방 위)에서는 흰색으로.
 */
export function ProjectTag({ room, onDark = false }: { room: Pick<ChatRoom, 'type' | 'name'> | null | undefined; onDark?: boolean }) {
  if (!room || !isProjectRoom(room)) return null;
  const { color } = projectAvatar(room.name);
  return (
    <span
      className="shrink-0 rounded px-1 text-[0.5625rem] font-bold leading-[1.6]"
      style={onDark ? { background: 'rgba(255,255,255,0.25)', color: '#fff' } : { background: color + '22', color }}
    >
      과제
    </span>
  );
}
