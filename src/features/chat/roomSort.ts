import { useSyncExternalStore } from 'react';

/**
 * 대화 목록 정렬 — [최신순] 최근 대화가 위, [안읽은순] 안 읽은 메시지가 있는 방이 위(그 안에서는 최근 대화순).
 * 상단 고정한 방은 어느 정렬이든 맨 위다(sortPinnedFirst 가 맡는다).
 * 사용자별로 브라우저(localStorage)에 둔다 — 고정 방과 같은 방식(pinnedRooms.ts). PC·휴대폰 화면이 같은 키를 쓴다.
 */
export type RoomSort = 'recent' | 'unread';
export const ROOM_SORTS: { key: RoomSort; label: string }[] = [
  { key: 'recent', label: '최신순' },
  { key: 'unread', label: '안읽은순' },
];

const keyOf = (me: string) => `workfit-room-sort-${me}`;
const CHANGE_EVENT = 'workfit-room-sort-change';

export function readRoomSort(me: string): RoomSort {
  try {
    return localStorage.getItem(keyOf(me)) === 'unread' ? 'unread' : 'recent';
  } catch {
    return 'recent';
  }
}

export function setRoomSort(me: string, sort: RoomSort): void {
  try {
    localStorage.setItem(keyOf(me), sort);
  } catch {
    /* 저장 불가(사생활 모드 등) — 정렬은 부가 기능이라 무시 */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange); // 다른 탭에서 바꾼 경우
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** 고른 정렬 — 어디서 바꾸든 즉시 갱신된다. */
export function useRoomSort(me: string): RoomSort {
  return useSyncExternalStore(subscribe, () => readRoomSort(me));
}

/**
 * 최근 대화순으로 놓인 목록을 고른 정렬로. [안읽은순]이면 안 읽은 메시지가 있는 방을 앞으로 —
 * 각 무리 안의 순서(최근 대화순)는 그대로 둔다.
 */
export function sortRooms<T extends { id: string }>(rooms: T[], sort: RoomSort, unread: Record<string, number>): T[] {
  if (sort !== 'unread') return rooms;
  const has = (r: T) => (unread[r.id] ?? 0) > 0;
  return [...rooms.filter(has), ...rooms.filter((r) => !has(r))];
}
