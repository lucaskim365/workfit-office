import { useMemo, useState, type KeyboardEvent } from 'react';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { hangulStartsWith } from '@/shared/lib/hangulPrefix';

const MAX = 6;

/**
 * 메신저 검색창 이름 자동완성 — 치는 중인 마지막 낱말로 이름이 시작하는 사람(초성도: 'ㅅ', 'ㅅㅈ', '신', '시').
 * 후보는 내 대화방에 있는 사람(나 빼고). 고르면 그 낱말을 전체 이름으로 바꾼다. PC·휴대폰 공용.
 */
export function useNameSuggest(q: string, setQ: (v: string) => void, rooms: ChatRoom[], me: string) {
  const org = useOrgTree();
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  /** Esc 로 닫은 낱말 — 다시 치면 열린다 */
  const [closedFor, setClosedFor] = useState<string | null>(null);

  const people = useMemo(() => {
    const ids = new Set<string>();
    for (const r of rooms) for (const id of r.members) if (id !== me) ids.add(id);
    return org.users.filter((u) => ids.has(u.id)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [rooms, me, org.users]);

  const head = q.replace(/\S*$/, '');
  const last = q.slice(head.length);
  const items = useMemo(() => (last ? people.filter((u) => u.name !== last && hangulStartsWith(u.name, last)).slice(0, MAX) : []), [people, last]);
  const open = focused && items.length > 0 && closedFor !== q;
  const at = Math.min(active, items.length - 1);

  const pick = (name: string) => {
    setQ(head + name);
    setActive(0);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!open || e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(items[at].name);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      setClosedFor(q);
    }
  };
  return {
    open,
    items,
    active: at,
    pick,
    inputProps: {
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      onKeyDown,
      onInput: () => setActive(0),
    },
  };
}

export type NameSuggest = ReturnType<typeof useNameSuggest>;

/** 검색창 바로 아래 추천 목록 — 검색창 칸(relative) 안에 둔다 */
export function NameSuggestMenu({ s, mobile = false }: { s: NameSuggest; mobile?: boolean }) {
  if (!s.open) return null;
  return (
    <ul role="listbox" aria-label="이름 추천" className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-border bg-white py-1 shadow-lg">
      {s.items.map((u, i) => (
        <li key={u.id} role="option" aria-selected={i === s.active}>
          <button
            type="button"
            // 검색창이 포커스를 잃기 전에 고른다
            onMouseDown={(e) => { e.preventDefault(); s.pick(u.name); }}
            className={`flex w-full items-baseline gap-2 px-3.5 text-left ${mobile ? 'py-2.5' : 'py-1.5'} ${i === s.active ? 'bg-[#e6f3fb]' : 'hover:bg-panel-alt active:bg-panel-alt'}`}
          >
            <b className={`font-bold text-ink ${mobile ? 'text-[0.8125rem]' : 'text-[0.75rem]'}`}>{u.name}</b>
            <span className={`min-w-0 truncate text-ink3 ${mobile ? 'text-[0.71875rem]' : 'text-[0.65625rem]'}`}>{[u.position, u.dept].filter(Boolean).join(' · ')}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
