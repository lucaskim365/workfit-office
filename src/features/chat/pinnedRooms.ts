import { useMemo, useSyncExternalStore } from 'react';

/**
 * 채팅방 "상단 고정" — 사용자별로 브라우저(localStorage)에 둔다(숨김과 같은 방식, hiddenRooms.ts 참고).
 * 웹 메신저와 PWA 가 같은 저장 키를 써서, 같은 브라우저라면 어디서 고정해도 함께 보인다.
 * 쓸 때마다 이벤트를 쏴서 열려 있는 모든 화면이 즉시 다시 그린다.
 */
const keyOf = (me: string) => `workfit-pinned-rooms-${me}`;
/** 사용자별 키가 생기기 전의 옛 키 — 아직 사용자별 값이 없으면 이것을 읽는다 */
const LEGACY_KEY = 'workfit-pinned-rooms';
const CHANGE_EVENT = 'workfit-pinned-rooms-change';

function readRaw(me: string): string {
  try {
    return localStorage.getItem(keyOf(me)) ?? localStorage.getItem(LEGACY_KEY) ?? '[]';
  } catch {
    return '[]';
  }
}

function parse(raw: string): string[] {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function readPinnedRooms(me: string): string[] {
  return parse(readRaw(me));
}

/**
 * 저장한 목록 = 화면에 보이는 고정 순서(맨 앞이 맨 위). 새로 고정한 방은 맨 위에 넣는다.
 * (예전엔 맨 뒤에 붙였다 — 저장된 순서가 곧 보이는 순서라 옮길 것은 없다)
 */
export function togglePinned(ids: string[], roomId: string): string[] {
  return ids.includes(roomId) ? ids.filter((id) => id !== roomId) : [roomId, ...ids];
}

/** 고정한 방 하나를 다른 고정한 방 자리로 옮긴다(끌어 놓기). 둘 중 하나라도 고정이 아니면 그대로. */
export function movePinned(ids: string[], roomId: string, targetId: string): string[] {
  const from = ids.indexOf(roomId);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = ids.filter((id) => id !== roomId);
  next.splice(to, 0, roomId);
  return next;
}

/**
 * 손잡이로 끄는 중(휴대폰) — 손가락 높이(y)가 바로 위·아래 고정방의 가운데를 넘었으면 그 방 번호(그 자리로 옮긴다), 아니면 null.
 * rows 는 화면에 보이는 고정방 줄을 위에서부터.
 */
export function pinDragTarget(rows: { id: string; top: number; height: number }[], dragId: string, y: number): string | null {
  const i = rows.findIndex((r) => r.id === dragId);
  if (i < 0) return null;
  const mid = (r: { top: number; height: number }) => r.top + r.height / 2;
  const prev = rows[i - 1];
  const next = rows[i + 1];
  if (prev && y < mid(prev)) return prev.id;
  if (next && y > mid(next)) return next.id;
  return null;
}

function writePinned(me: string, next: string[]): void {
  try {
    localStorage.setItem(keyOf(me), JSON.stringify(next));
  } catch {
    /* 저장 불가(사생활 모드 등) — 고정은 부가 기능이라 무시 */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** 고정 ↔ 해제. 새로 고정한 방이 맨 위. */
export function togglePinnedRoom(me: string, roomId: string): void {
  writePinned(me, togglePinned(readPinnedRooms(me), roomId));
}

/** 끌어 놓기 — roomId 를 targetId 자리로 */
export function movePinnedRoom(me: string, roomId: string, targetId: string): void {
  writePinned(me, movePinned(readPinnedRooms(me), roomId, targetId));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange); // 다른 탭에서 바꾼 경우
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** 고정한 방 id 목록 — 어디서 고정/해제하든 즉시 갱신된다. */
export function usePinnedRooms(me: string): string[] {
  const raw = useSyncExternalStore(subscribe, () => readRaw(me));
  return useMemo(() => parse(raw), [raw]);
}

/** 고정한 방을 맨 위로(저장한 순서), 나머지는 원래 순서(최근 대화순)를 지킨다. */
export function sortPinnedFirst<T extends { id: string }>(rooms: T[], pinnedIds: string[]): T[] {
  const rank = new Map(pinnedIds.map((id, i) => [id, i]));
  return rooms
    .map((room, index) => ({ room, index }))
    .sort((a, b) => {
      const ra = rank.get(a.room.id);
      const rb = rank.get(b.room.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.index - b.index;
    })
    .map((x) => x.room);
}
