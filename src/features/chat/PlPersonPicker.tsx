import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, Search, X } from 'lucide-react';
import { useOrgTree, type OrgMemberUser, type OrgNode } from '@/features/gw/useOrgTree';
import { useCanDesignate } from '@/features/auth/useCanDesignate';
import { hangulStartsWith } from '@/shared/lib/hangulPrefix';
import { ChatAvatarPhoto } from './ChatAvatarPhoto';
import { getAvatarStyle } from './avatarStyle';

/**
 * 과제방 담당(총괄PL·PL·개발PL) 고르는 화면 — 조직도에서 한 사람. 방 정보 창 안에서 내용만 바꿔 보인다(PC·휴대폰 공용).
 * 검색어가 없으면 조직도(부서를 접고 편다), 있으면 이름(초성도)·부서·직급에 맞는 사람만 한 줄씩.
 * 방에 없는 사람도 고를 수 있다 — 그 사람은 저장할 때 방에 초대된다(물어보고 정하는 일은 부르는 쪽).
 */
export function PlPersonPicker({
  title,
  memberIds,
  blockedIds,
  currentId,
  onPick,
  onBack,
}: {
  /** 화면 제목 — '총괄PL 지정' */
  title: string;
  /** 지금 방 참여자 — 아닌 사람에게는 '초대 필요'를 붙인다 */
  memberIds: readonly string[];
  /** 고를 수 없는 사람 — 본부장과 본부보다 위 조직(대표이사·위원회 등) 소속 */
  blockedIds: ReadonlySet<string>;
  /** 지금 지정된 사람 */
  currentId: string;
  onPick: (id: string) => void;
  onBack: () => void;
}) {
  const { roots, isLoading, rankOf } = useOrgTree();
  const { canChatWith } = useCanDesignate();
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const usable = useMemo(() => {
    const ok = (u: OrgMemberUser) => u.status === '사용' && !blockedIds.has(u.id) && canChatWith(u);
    return (node: OrgNode) => node.members.filter(ok).sort((a, b) => rankOf(a.position) - rankOf(b.position));
  }, [blockedIds, canChatWith, rankOf]);

  /** 검색 결과 — 겸직자는 한 번만(본직 부서로) */
  const found = useMemo(() => {
    const word = q.trim().toLowerCase();
    if (!word) return null;
    const rows = new Map<string, { user: OrgMemberUser; dept: string }>();
    const walk = (node: OrgNode) => {
      for (const u of usable(node)) {
        const had = rows.get(u.id);
        if (!had || !u.isConcurrent) rows.set(u.id, { user: u, dept: node.dept.name });
      }
      node.children.forEach(walk);
    };
    roots.forEach(walk);
    const hit = (r: { user: OrgMemberUser; dept: string }) =>
      r.user.name.toLowerCase().includes(word) || hangulStartsWith(r.user.name, word) || r.dept.toLowerCase().includes(word) || (r.user.position ?? '').toLowerCase().includes(word);
    return [...rows.values()].filter(hit).sort((a, b) => a.user.name.localeCompare(b.user.name, 'ko'));
  }, [q, roots, usable]);

  const personRow = (u: OrgMemberUser, dept?: string) => {
    const paint = getAvatarStyle(u.id);
    const inRoom = memberIds.includes(u.id);
    return (
      <button
        key={`${dept ?? ''}-${u.id}`}
        type="button"
        onClick={() => onPick(u.id)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-panel-alt active:bg-panel-alt"
      >
        <span style={{ backgroundColor: paint.bg, color: paint.text }} className="relative grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full text-[0.6875rem] font-bold">
          {u.name[0]}
          <ChatAvatarPhoto userId={u.id} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[0.78125rem] text-ink">
          <span className="font-semibold">{u.name}</span>
          <span className="ml-1.5 text-[0.6875rem] text-ink3">{[u.position, dept].filter(Boolean).join(' · ')}</span>
        </span>
        {!inRoom && <span className="shrink-0 rounded-full border border-[#4ea8de]/40 bg-[#f2f8fc] px-1.5 py-px text-[0.625rem] font-semibold text-[#2279ac]">초대 필요</span>}
        {u.id === currentId && <Check size={14} className="shrink-0 text-[#2279ac]" aria-label="지금 지정된 사람" />}
      </button>
    );
  };

  const deptNode = (node: OrgNode): ReactNode => {
    const people = usable(node);
    const kids = node.children.map(deptNode).filter(Boolean);
    if (!people.length && !kids.length) return null;
    const open = !closed[node.dept.id];
    return (
      <div key={node.dept.id}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setClosed((c) => ({ ...c, [node.dept.id]: open }))}
          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left hover:bg-panel-alt"
        >
          <span className="grid h-3 w-3 place-items-center text-[0.5625rem] text-ink3">{open ? '▼' : '▶'}</span>
          <span className="text-[0.75rem] font-bold text-ink2">{node.dept.name}</span>
        </button>
        {open && (
          <div className="ml-3.5 border-l border-border/50 pl-2.5">
            {people.map((u) => personRow(u))}
            {kids}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col" style={{ height: 'min(34rem, 76dvh)' }}>
      <div className="mb-3 flex items-center gap-1.5">
        <button type="button" onClick={onBack} aria-label="돌아가기" title="돌아가기" className="-ml-1.5 grid h-8 w-8 place-items-center rounded-lg text-ink2 hover:bg-panel-alt">
          <ArrowLeft size={17} />
        </button>
        <div className="text-[0.9375rem] font-bold text-ink">{title}</div>
      </div>
      <div className="mb-2 flex items-center gap-2 rounded-lg border border-border-hi bg-panel px-3 py-2 focus-within:border-[#4ea8de]">
        <Search size={14} className="shrink-0 text-ink3" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
          aria-label="사람 검색"
          placeholder="이름·부서·직급으로 찾기"
          className="w-full bg-transparent text-[0.8125rem] text-ink outline-none placeholder:text-ink3"
        />
        {q && (
          <button type="button" onClick={() => setQ('')} aria-label="검색어 지우기" className="shrink-0 text-ink3 hover:text-ink">
            <X size={14} />
          </button>
        )}
      </div>
      <div className="mb-2 text-[0.6875rem] text-ink3">이 방에 없는 사람을 고르면 저장할 때 함께 초대됩니다. 본부장과 그 위 조직(대표이사·위원회 등) 소속은 고를 수 없습니다.</div>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border bg-panel-alt/30 p-1.5">
        {isLoading ? (
          <div className="py-10 text-center text-[0.75rem] text-ink3">조직도를 불러오는 중…</div>
        ) : found ? (
          found.length ? found.map((r) => personRow(r.user, r.dept)) : <div className="py-10 text-center text-[0.75rem] text-ink3">맞는 사람이 없습니다.</div>
        ) : (
          roots.map(deptNode)
        )}
      </div>
    </div>
  );
}
