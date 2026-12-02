/**
 * 메시지 읽음 명단 — 읽은 사람 / 안 읽은 사람.
 * 따로 저장하지 않고 메시지의 readBy 와 방의 현재 멤버에서 도출한다.
 * 말풍선 옆 안 읽은 수와 같은 기준(보낸 사람 제외, 지금 방에 있는 사람만)이라 숫자와 명단이 항상 맞는다.
 */
export interface ReadStatus {
  /** 읽은 사람 users.id (방 멤버 순서) */
  read: string[];
  /** 안 읽은 사람 users.id (방 멤버 순서) */
  unread: string[];
}

export function readStatusOf(message: { senderId: string; readBy: string[] }, roomMembers: string[]): ReadStatus {
  const readers = new Set(message.readBy);
  const read: string[] = [];
  const unread: string[] = [];
  for (const uid of new Set(roomMembers)) {
    if (uid === message.senderId) continue;
    (readers.has(uid) ? read : unread).push(uid);
  }
  return { read, unread };
}

/** 명단 표시 순서 — 이름 가나다순, 이름을 모르는 사람(퇴사 등)은 뒤로. */
export function sortReaders(ids: string[], nameOf: (id: string) => string | undefined): string[] {
  return [...ids].sort((a, b) => {
    const na = nameOf(a);
    const nb = nameOf(b);
    if (!na || !nb) return na ? -1 : nb ? 1 : 0;
    return na.localeCompare(nb, 'ko');
  });
}
