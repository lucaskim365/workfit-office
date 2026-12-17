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
    id: `${roomId}-sys-${serverNowMs()}`,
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
