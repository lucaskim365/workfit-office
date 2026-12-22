import { createCrudBackend } from '@/data/_backend/crudBackend';
import { Query } from '@/shared/lib/appwrite';
import { serverNowLocalIso, serverNowMs } from '@/shared/lib/serverClock';
import { chatRoomLogSchema, type ChatRoomLog, type RoomLogChange } from '@/domain/chatRoom/roomLog';

/**
 * 방 변경 기록 저장소 — `chatRoomLogs`. 방 정보를 저장할 때(chatRoomRepo.updateInfo) 한 건씩 더한다.
 * 고치거나 지우지 않는다(남기기만 한다). 규칙은 domain/chatRoom/roomLog.
 */
const backend = createCrudBackend<ChatRoomLog>({
  coll: 'chatRoomLogs',
  parse: (raw) => {
    const p = chatRoomLogSchema.safeParse(raw);
    return p.success ? p.data : null;
  },
  idOf: (x) => x.id,
  seed: [],
  jsonFields: ['changes'],
});

/** 같은 순간(1/1000초 안)에 남긴 기록도 남긴 순서대로 놓이게 — 번호 = 시각 + 이 화면 안의 순번 + 겹치지 않을 덧붙임 */
let seq = 0;
const newLogId = (): string =>
  `RL-${serverNowMs().toString(36)}-${(seq++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 6)}`;

export const chatRoomLogRepo = {
  /** 한 방의 기록 — 옛 것부터(채팅처럼 최신이 맨 아래) */
  async listByRoom(roomId: string): Promise<ChatRoomLog[]> {
    const rows = await backend.loadWithQueries([Query.equal('roomId', roomId)]);
    return rows.filter((x) => x.roomId === roomId).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  },

  /** 한 건 더하기 — 바뀐 것이 없으면 남기지 않는다 */
  async add(roomId: string, by: string, changes: RoomLogChange[]): Promise<void> {
    if (!changes.length) return;
    const log = chatRoomLogSchema.parse({
      id: newLogId(),
      roomId,
      at: serverNowLocalIso(),
      by,
      changes,
    });
    await backend.insert(log);
  },
};
