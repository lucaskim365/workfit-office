import { serverNowLocalIso, serverNowMs } from '@/shared/lib/serverClock';
import { chatMessageRepo } from './chatMessage.repo';

/**
 * 방 안 시스템 메시지(가운데 캡슐) — 초대·나가기·내보내기·부서방 자동 처리 기록.
 * 보낸 사람이 없어(senderId '') 아무도 지울 수 없고, 방을 지워도 남는다 → 변경 이력(로그) 역할.
 * 남긴 시각을 돌려준다. 목록 미리보기에도 보이게 하려면 postRoomNotice 를 쓴다.
 */
export async function appendSystemMessage(roomId: string, text: string): Promise<string> {
  const at = serverNowLocalIso();
  await chatMessageRepo.append({
    id: systemMessageId(roomId, serverNowMs()),
    roomId,
    senderId: '',
    senderName: '',
    text,
    type: 'system',
    attachment: null,
    replyTo: null,
    approvalPayload: null,
    at,
    readBy: [],
    isEdited: false,
    reactions: {},
  });
  return at;
}

/**
 * 안내 글 번호 — 같은 1/1000초에 두 줄이 생겨도(예: 티켓 완료와 다른 안내) 겹쳐 앞 줄을 덮지 않게 끝에 글자 3자를 붙인다.
 * 번호가 DB 한도(36자)를 넘는 긴 방 번호(1:1 방 등)는 예전처럼 붙이지 않는다.
 */
export function systemMessageId(roomId: string, ms: number): string {
  const id = `${roomId}-sys-${ms}`;
  const withTail = `${id}-${Math.random().toString(36).slice(2, 4).padEnd(2, '0')}`;
  return withTail.length <= 36 ? withTail : id;
}
