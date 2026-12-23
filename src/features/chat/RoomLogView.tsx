import { useLayoutEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { roomLogChangeParts, type ChatRoomLog, type RoomLogNames } from '@/domain/chatRoom/roomLog';
import { bizPartLabel, type BizCat } from '@/domain/chatRoom/projectSearch';
import type { User } from '@/domain/user/schema';
import { useRoomLog } from './useRoomLog';

const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
/** '2026-12-22T14:05:31' → 날짜 '12월 22일 (화)' · 시각 '14:05' */
const dayOf = (at: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(at);
  if (!m) return at;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const year = d.getFullYear() === new Date().getFullYear() ? '' : `${m[1]}년 `;
  return `${year}${Number(m[2])}월 ${Number(m[3])}일 (${DAYS[d.getDay()]})`;
};
const timeOf = (at: string): string => /T(\d{2}:\d{2})/.exec(at)?.[1] ?? '';

/** 바뀐 칸 하나 — 무엇이 · 예전 값(줄 그음) → 새 값 */
function ChangeLine({ parts }: { parts: ReturnType<typeof roomLogChangeParts> }) {
  const { label, from, to, note } = parts;
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[0.75rem] leading-snug">
      <span className="shrink-0 rounded bg-panel-alt px-1.5 py-px text-[0.65625rem] font-semibold text-ink2">{label}</span>
      {from && <span className="min-w-0 break-words text-ink3 line-through decoration-ink3/50">{from}</span>}
      {from && to && <ArrowRight size={11} className="shrink-0 self-center text-ink3" aria-label="에서" />}
      {to && <span className="min-w-0 break-words font-semibold text-ink">{to}</span>}
      {note && <span className="shrink-0 text-ink2">{note}</span>}
    </div>
  );
}

/**
 * 방 변경 기록 — 방 정보 창 안에서 연다. 채팅처럼 옛 기록이 위, 최신이 맨 아래이고, 열면 맨 아래가 보인다.
 * 날짜별로 묶고, 한 번 저장한 것을 한 덩이로: 시각 · 바꾼 사람 · 바뀐 칸들(예전 값 → 새 값).
 */
export function RoomLogView({ roomId, users, cats, onBack }: { roomId: string; users: readonly User[]; cats: readonly BizCat[]; onBack: () => void }) {
  const { data: logs = [], isLoading, isError } = useRoomLog(roomId, true);
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs.length]);
  const names: RoomLogNames = {
    person: (id: string) => users.find((u) => u.id === id)?.name ?? '알 수 없음',
    bizPart: (id: string) => bizPartLabel(id, cats),
  };
  // 날짜별로 — 기록은 이미 옛것부터 온다
  const days: { day: string; logs: ChatRoomLog[] }[] = [];
  for (const l of logs) {
    const day = dayOf(l.at);
    const last = days[days.length - 1];
    if (last?.day === day) last.logs.push(l);
    else days.push({ day, logs: [l] });
  }
  const empty = (text: string, tone = 'text-ink3') => <div className={`py-10 text-center text-[0.75rem] ${tone}`}>{text}</div>;

  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-3 flex items-center gap-1.5">
        <button type="button" onClick={onBack} aria-label="방 정보로 돌아가기" title="방 정보로 돌아가기" className="-ml-1.5 grid h-7 w-7 place-items-center rounded-lg text-ink2 hover:bg-panel-alt hover:text-ink">
          <ArrowLeft size={16} />
        </button>
        <div className="text-[0.9375rem] font-bold text-ink">변경 기록</div>
        {logs.length > 0 && <span className="text-[0.6875rem] text-ink3">{logs.length}건</span>}
      </div>
      <div ref={listRef} className="content-scroll -mx-1 max-h-[60dvh] min-h-[6rem] overflow-y-auto px-1">
        {isLoading
          ? empty('불러오는 중…')
          : isError
            ? empty('기록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.', 'text-danger')
            : logs.length === 0
              ? empty('아직 바꾼 기록이 없습니다.')
              : days.map((d) => (
                  <section key={d.day} className="mb-3 last:mb-1">
                    <div className="sticky top-0 z-[1] -mx-1 bg-panel px-1 pb-1.5 pt-0.5 text-[0.6875rem] font-bold text-ink2">{d.day}</div>
                    {/* 왼쪽 세로줄에 점 — 시각 순서대로 이어진 기록임을 보인다 */}
                    <ul className="ml-1.5 border-l border-border">
                      {d.logs.map((l) => (
                        <li key={l.id} className="relative pb-3 pl-4 last:pb-1">
                          <span className="absolute -left-[0.21875rem] top-[0.4375rem] h-1.5 w-1.5 rounded-full bg-[#4ea8de]" aria-hidden />
                          <div className="mb-1 flex items-baseline gap-1.5">
                            <span className="text-[0.78125rem] font-bold text-ink">{names.person(l.by)}</span>
                            <span className="text-[0.6875rem] tabular-nums text-ink3">{timeOf(l.at)}</span>
                          </div>
                          <div className="space-y-1">
                            {l.changes.map((c, i) => <ChangeLine key={i} parts={roomLogChangeParts(c, names)} />)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
      </div>
    </div>
  );
}
