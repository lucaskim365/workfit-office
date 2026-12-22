import { useLayoutEffect, useRef } from 'react';
import { describeRoomLog } from '@/domain/chatRoom/roomLog';
import { bizPartLabel, type BizCat } from '@/domain/chatRoom/projectSearch';
import type { User } from '@/domain/user/schema';
import { useRoomLog } from './useRoomLog';

/** '2026-12-22T14:05:31' → '12/22 14:05' */
const shortAt = (at: string): string => {
  const m = /^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(at);
  return m ? `${Number(m[1])}/${Number(m[2])} ${m[3]}:${m[4]}` : at;
};

/**
 * 방 변경 기록 — 방 정보 창 안에서 연다. 채팅처럼 옛 기록이 위, 최신이 맨 아래이고, 열면 맨 아래가 보인다.
 * 한 줄에 한 번 저장한 것: 시각 · 바꾼 사람 · 바꾼 것.
 */
export function RoomLogView({ roomId, users, cats, onBack }: { roomId: string; users: readonly User[]; cats: readonly BizCat[]; onBack: () => void }) {
  const { data: logs = [], isLoading, isError } = useRoomLog(roomId, true);
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs.length]);
  const names = {
    person: (id: string) => users.find((u) => u.id === id)?.name ?? '알 수 없음',
    bizPart: (id: string) => bizPartLabel(id, cats),
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-2 flex items-center gap-2">
        <button type="button" onClick={onBack} className="rounded-md px-1.5 py-0.5 text-[0.75rem] text-ink2 hover:bg-panel-alt">
          ← 방 정보로 돌아가기
        </button>
      </div>
      <div className="mb-2 text-[0.875rem] font-bold text-ink">변경 기록</div>
      <div ref={listRef} className="max-h-[55dvh] min-h-[6rem] overflow-y-auto rounded-lg border border-border bg-panel-alt/40 px-3 py-2">
        {isLoading ? (
          <div className="py-6 text-center text-[0.75rem] text-ink3">불러오는 중…</div>
        ) : isError ? (
          <div className="py-6 text-center text-[0.75rem] text-danger">기록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</div>
        ) : logs.length === 0 ? (
          <div className="py-6 text-center text-[0.75rem] text-ink3">아직 바꾼 기록이 없습니다.</div>
        ) : (
          <ul className="space-y-2">
            {logs.map((l) => (
              <li key={l.id} className="text-[0.75rem] leading-snug">
                <div className="flex items-baseline gap-1.5">
                  <span className="shrink-0 text-[0.6875rem] tabular-nums text-ink3">{shortAt(l.at)}</span>
                  <span className="shrink-0 font-semibold text-ink2">{names.person(l.by)}</span>
                </div>
                <div className="break-words text-ink">{describeRoomLog(l, names)}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
