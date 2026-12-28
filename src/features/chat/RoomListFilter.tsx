import { MOBILE_FRAME } from '@/shared/ui/mobileFrame';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Funnel, X } from 'lucide-react';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { ROOM_FILTERS, roomFilterOf, type RoomFilter } from '@/domain/chatRoom/roomKinds';
import { ROOM_ROLES, ROOM_ROLE_LABEL } from '@/domain/chatRoom/projectRoles';
import { MY_ROLES, NO_YEAR, PROJECT_FILTER_ALL } from '@/domain/chatRoom/projectFilter';
import { NO_BIZ_PART, PROJECT_DETAIL_ALL, bizCatName, bizPartLabel, bizTopOf } from '@/domain/chatRoom/projectSearch';
import {
  TALK_KINDS,
  kindAfterProject,
  matchesListBase,
  matchesListPerson,
  memberChoices,
  projectConditionsOn,
  projectSectionOn,
  talkSectionOn,
  withKind,
  withTab,
  type ListFilter,
  type TalkKind,
} from '@/domain/chatRoom/listFilter';
import { useProjectFilter } from '@/features/chat/ProjectFilterBar';
import { useProjectRoles } from '@/features/chat/useProjectRoles';
import type { ProjectSearch } from '@/features/chat/ProjectSearch';
import { modalStack } from '@/shared/ui/modalStack';

/**
 * 메신저 목록 필터 — 검색창 안 깔때기 단추로 여는 창, 켠 조건은 목록 위 한 줄(PC 는 ✕ 칩, 휴대폰은 'N개 [자세히 보기]').
 * 보기(전체·대화·과제)는 목록 위 탭과 같은 값이다. 규칙은 domain/chatRoom/listFilter.
 * PC(MessengerPanel)·휴대폰(MobileChatList) 공용.
 */
export function useRoomListFilter(me: string, shownRooms: ChatRoom[], search: ProjectSearch, hasProjectRooms: boolean) {
  // 고른 보기 — 고르기 전에는 [대화], 과제방이 하나도 없으면 [전체](탭과 과제 구역이 보이지 않는다)
  const [pickedTab, setTabState] = useState<RoomFilter | null>(null);
  const tab = roomFilterOf(pickedTab, hasProjectRooms);
  const [kind, setKindState] = useState<TalkKind | ''>('');
  const { filter: project, setFilter: setProject, years } = useProjectFilter(shownRooms);
  const { detail, setDetail, nameOf, cats } = search;
  const { headIds } = useProjectRoles();
  const [panelOpen, setPanelOpen] = useState(false);
  const filter: ListFilter = { tab, kind, project, detail };

  /** 보기 바꾸기 — 그 보기에서 못 쓰는 구역은 지운다(사람은 둔다) */
  const applyTab = (t: RoomFilter) => {
    const next = withTab(filter, t);
    setTabState(t);
    setKindState(next.kind);
    if (next.project !== project) setProject(next.project);
    // 사람 카드에서 역할을 고르는 것과 같이 불릴 수 있어 사람 칸은 그때 값을 둔다
    if (!projectSectionOn(t)) setDetail((d) => ({ ...PROJECT_DETAIL_ALL, person: d.person }));
  };
  /**
   * [대화]를 보다가 검색하면 [전체]에서 찾는다 — 메신저를 열자마자 과제방 이름·과제번호를 쳐도 나오게.
   * [과제]는 골라서 들어온 보기라 그 안에서만 찾는다(연도 줄도 그대로).
   * 검색어를 지우면 보던 보기로 돌아간다. 검색 중에 탭을 직접 고르면 그 보기에서 찾고, 지운 뒤에도 그대로 둔다.
   * 검색 중에 과제 조건(사람 카드의 역할·연도 등)을 골랐으면 돌아가지 않는다 — [대화]로 가면 그 조건이 지워진다.
   */
  const searching = search.tokens.length > 0;
  /** 검색으로 넓히기 전에 보던 보기 */
  const tabBeforeSearch = useRef<RoomFilter | null>(null);
  /** 이번 검색 중에 탭을 직접 골랐다 — 다시 넓히지 않는다 */
  const pickedWhileSearching = useRef(false);
  const live = useRef({ applyTab, filter });
  live.current = { applyTab, filter };
  useEffect(() => {
    if (searching) {
      // 방 목록을 늦게 읽어 탭이 뒤늦게 [대화]가 되어도 넓힌다
      if (tab === 'talk' && !pickedWhileSearching.current) {
        tabBeforeSearch.current = tab;
        live.current.applyTab('all');
      }
      return;
    }
    pickedWhileSearching.current = false;
    const back = tabBeforeSearch.current;
    tabBeforeSearch.current = null;
    if (back && !projectConditionsOn(live.current.filter)) live.current.applyTab(back);
  }, [searching, tab]);
  const setTab = (t: RoomFilter) => {
    tabBeforeSearch.current = null;
    if (searching) pickedWhileSearching.current = true;
    applyTab(t);
  };
  /** 종류 고르기 — 과제 구역에 고른 것은 지운다(같이 걸면 늘 0개) */
  const setKind = (k: TalkKind | '') => {
    const next = withKind(filter, k);
    setKindState(k);
    if (next.project !== project) setProject(next.project);
    if (next.detail !== detail) setDetail((d) => ({ ...PROJECT_DETAIL_ALL, person: d.person }));
  };
  // 반대로 과제 구역에서 고르면(창·사람 카드 어디서든) 종류를 지운다
  const kindLeft = kindAfterProject(filter);
  useEffect(() => {
    if (kindLeft !== kind) setKindState(kindLeft);
  }, [kindLeft, kind]);
  /** [과제]를 볼 때 탭 아래에 사업 연도 줄(ProjectYearBar)이 보이나 — 연도를 정한 과제방이 있을 때만 */
  const yearBarOn = tab === 'project' && years.length > 0;

  const people = useMemo(() => memberChoices(shownRooms, me, nameOf), [shownRooms, me, nameOf]);

  /** 켠 조건 — 목록 위 한 줄과 [자세히 보기]에 하나씩, ✕ 로 그것만 끈다 */
  const conds: { key: string; label: string; clear: () => void }[] = [];
  if (detail.person) {
    const who = nameOf(detail.person) || '알 수 없음';
    conds.push({ key: 'person', label: detail.personRole ? `${who} · ${ROOM_ROLE_LABEL[detail.personRole]}` : `${who} 님이 있는 방`, clear: () => setDetail((d) => ({ ...d, person: '', personRole: '' })) });
  }
  if (kind) conds.push({ key: 'kind', label: `${TALK_KINDS.find((k) => k.key === kind)?.label}만`, clear: () => setKind('') });
  // 연도 줄이 보이면 고른 연도가 거기 나와 있어 켠 조건 줄에는 넣지 않는다
  if (project.year && !yearBarOn) conds.push({ key: 'year', label: project.year === NO_YEAR ? '연도 미지정' : `${project.year}년`, clear: () => setProject({ ...project, year: '' }) });
  if (project.roles[0]) conds.push({ key: 'role', label: `내가 ${ROOM_ROLE_LABEL[project.roles[0]]}`, clear: () => setProject({ ...project, roles: [] }) });
  if (detail.bizPart) conds.push({ key: 'biz', label: detail.bizPart === NO_BIZ_PART ? '사업구분 미입력' : bizPartLabel(detail.bizPart, cats), clear: () => setDetail((d) => ({ ...d, bizPart: '' })) });
  if (detail.plMissing) conds.push({ key: 'pl', label: 'PL이 없는 방', clear: () => setDetail((d) => ({ ...d, plMissing: false })) });

  const clearAll = () => {
    setKindState('');
    setProject(PROJECT_FILTER_ALL);
    setDetail(PROJECT_DETAIL_ALL);
  };

  return {
    filter,
    tab,
    setTab,
    setKind,
    setProject,
    years,
    yearBarOn,
    people,
    conds,
    clearAll,
    hasProjectRooms,
    panelOpen,
    setPanelOpen,
    /** 보기·종류·과제 구역 — 사람 카드는 이것으로 거른 방에서 센다 */
    matchesBase: (room: ChatRoom) => matchesListBase(room, filter, me, cats),
    /** 고른 사람(과 그 사람의 역할) */
    matchesPerson: (room: ChatRoom) => matchesListPerson(room, filter, headIds),
  };
}

export type RoomListFilter = ReturnType<typeof useRoomListFilter>;

/** 검색창 안 오른쪽 끝 깔때기 단추 — 켜면 파랗게, 켠 조건 수를 붙인다 */
export function RoomFilterButton({ lf, mobile = false }: { lf: RoomListFilter; mobile?: boolean }) {
  const n = lf.conds.length;
  return (
    <button
      type="button"
      onClick={() => lf.setPanelOpen(true)}
      title="필터"
      aria-label={n ? `필터 ${n}개 켜짐` : '필터'}
      className={`relative -mr-1.5 grid shrink-0 place-items-center rounded-full ${mobile ? '-my-1.5 h-8' : '-my-1 h-7'} ${n ? `${mobile ? 'min-w-8' : 'min-w-7'} gap-0.5 bg-[#4ea8de] px-2 text-white` : `text-ink3 ${mobile ? 'w-8 active:bg-black/10' : 'w-7 hover:bg-black/10 hover:text-ink2'}`}`}
    >
      <span className="flex items-center gap-0.5">
        <Funnel size={mobile ? 16 : 14} />
        {n > 0 && <b className="text-[0.6875rem] font-extrabold">{n}</b>}
      </span>
    </button>
  );
}

/**
 * 켠 조건 한 줄 — 켰을 때만 보인다.
 * PC: 조건마다 ✕ 칩(넘치면 다음 줄) + [모두 지우기]. 휴대폰: '필터 N개 [자세히 보기] … [지우기]' — 자세히 보기에서 하나씩 끈다.
 */
export function ActiveFilterLine({ lf, count, mobile = false }: { lf: RoomListFilter; /** 휴대폰: 남은 방 수를 같은 줄에(줄을 하나 아낀다) */ count?: number; mobile?: boolean }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const { conds, clearAll } = lf;
  const n = conds.length;
  useEffect(() => {
    if (!n) setDetailOpen(false);
  }, [n]);
  if (!n) return null;
  if (mobile) {
    return (
      <div className="flex shrink-0 items-center gap-2 border-b border-black/5 bg-[#f2f8fc] px-4 py-1.5 chat-text-[0.75rem]">
        <span className="font-bold text-[#2279ac]">필터 {n}개{count !== undefined && <span className="font-semibold text-ink3"> · 방 {count}개</span>}</span>
        <button type="button" onClick={() => setDetailOpen(true)} className="rounded-full border border-[#4ea8de]/40 bg-white px-2.5 py-1 font-semibold text-[#2279ac] active:bg-[#e6f3fb]">자세히 보기</button>
        <button type="button" onClick={clearAll} className="ml-auto font-semibold text-ink3 active:text-ink2">모두 지우기</button>
        {detailOpen && (
          <Sheet mobile label="켠 필터" onClose={() => setDetailOpen(false)}>
            <ul className="px-5 pb-2">
              {conds.map((c) => (
                <li key={c.key} className="flex items-center border-b border-border py-2.5 last:border-b-0">
                  <span className="min-w-0 flex-1 truncate chat-text-[0.8125rem] font-semibold text-ink">{c.label}</span>
                  <button type="button" onClick={c.clear} aria-label={`${c.label} 끄기`} className="grid h-8 w-8 place-items-center rounded-full text-ink3 active:bg-black/5"><X size={15} /></button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2 border-t border-border px-5 py-3">
              <button type="button" onClick={() => { setDetailOpen(false); lf.setPanelOpen(true); }} className="flex-1 rounded-lg border border-border py-2 chat-text-[0.8125rem] font-semibold text-ink2 active:bg-black/5">필터 바꾸기</button>
              <button type="button" onClick={() => setDetailOpen(false)} className="flex-1 rounded-lg py-2 chat-text-[0.8125rem] font-bold text-white" style={{ background: '#4ea8de' }}>닫기</button>
            </div>
          </Sheet>
        )}
      </div>
    );
  }
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-[#f2f8fc] px-4 py-1.5 text-[0.6875rem] select-none">
      {conds.map((c) => (
        <span key={c.key} className="flex items-center gap-0.5 rounded-full border border-[#4ea8de]/40 bg-white py-0.5 pl-2.5 pr-1 font-semibold text-[#2279ac]">
          {c.label}
          <button type="button" onClick={c.clear} title={`${c.label} 끄기`} aria-label={`${c.label} 끄기`} className="grid h-4 w-4 place-items-center rounded-full text-[#2279ac]/70 hover:bg-[#e6f3fb] hover:text-[#2279ac]"><X size={11} /></button>
        </span>
      ))}
      <button type="button" onClick={clearAll} className="ml-auto font-semibold text-ink3 hover:text-ink2 hover:underline">모두 지우기</button>
    </div>
  );
}

/**
 * [과제]를 볼 때 탭 아래 한 줄 — 사업 연도만 바로 고른다(다른 조건은 필터 창). 필터 창의 사업 연도와 같은 값.
 * 연도를 정한 과제방이 없으면 보이지 않는다.
 */
export function ProjectYearBar({ lf, mobile = false }: { lf: RoomListFilter; mobile?: boolean }) {
  if (!lf.yearBarOn) return null;
  const { project } = lf.filter;
  const chip = (year: string, label: string) => {
    const on = project.year === year;
    return (
      <button
        key={year}
        type="button"
        aria-pressed={on}
        onClick={() => lf.setProject({ ...project, year })}
        className={`shrink-0 rounded-full border font-semibold ${mobile ? 'px-3 py-1 chat-text-[0.71875rem]' : 'px-2.5 py-0.5 text-[0.6875rem] transition-colors'} ${
          on ? 'border-[#4ea8de]/50 bg-[#e6f3fb] text-[#2279ac]' : `border-transparent text-ink3 ${mobile ? 'active:bg-black/5' : 'hover:bg-panel-alt hover:text-ink2'}`
        }`}
      >
        {label}
      </button>
    );
  };
  return (
    <div role="group" aria-label="사업 연도" className={`flex shrink-0 flex-wrap items-center gap-1 border-b bg-white px-4 py-1.5 select-none ${mobile ? 'border-black/5' : 'border-border'}`}>
      {chip('', '전체 연도')}
      {lf.years.map((y) => chip(y, y === NO_YEAR ? '연도 미지정' : `${y}년`))}
    </div>
  );
}

/** PC 는 가운데 창, 휴대폰은 아래에서 올라오는 창 */
function Sheet({ mobile, label, onClose, children }: { mobile: boolean; label: string; onClose: () => void; children: ReactNode }) {
  // Esc 로 닫는다 — 다른 창이 위에 겹쳐 있으면 맨 위 창만(글자 조합 중에는 닫지 않는다)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const id = modalStack.push();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && modalStack.isTop(id)) onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      modalStack.remove(id);
    };
  }, []);
  return createPortal(
    <div
      className={`fixed inset-0 z-[999999] flex bg-black/40 ${mobile ? 'flex-col items-center justify-end' : 'items-center justify-center p-4'}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`flex max-h-[88dvh] w-full flex-col bg-panel shadow-xl ${mobile ? `${MOBILE_FRAME} rounded-t-2xl` : 'max-w-sm rounded-xl'}`}
        style={{ paddingBottom: mobile ? 'env(safe-area-inset-bottom)' : undefined }}
      >
        <div className="flex items-center px-5 pb-2 pt-4">
          <h2 className="flex-1 text-[0.9375rem] font-bold text-ink">{label}</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="grid h-7 w-7 place-items-center rounded-lg text-ink3 hover:bg-panel-alt"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** 필터 창의 고르는 단추 하나 */
function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-1 text-[0.75rem] font-semibold ${on ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-border bg-white text-ink2 hover:bg-panel-alt'}`}
    >
      {children}
    </button>
  );
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-3">
      <h3 className="mb-1.5 text-[0.71875rem] font-bold text-ink3">{title}</h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </section>
  );
}

/** 구역 — '대화 ───' / '과제 ───'. 지금 보기에서 못 쓰면 흐리게, 누를 수 없게 */
function Group({ title, on, children }: { title: string; on: boolean; children: ReactNode }) {
  return (
    <div className="mb-1">
      <div className="mb-2 mt-1 flex items-center gap-2">
        <span className="text-[0.75rem] font-extrabold text-ink2">{title}</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <div aria-disabled={!on} inert={!on} className={on ? '' : 'pointer-events-none opacity-40'}>
        {children}
      </div>
    </div>
  );
}

/**
 * 필터 창 — 보기 · 사람(모든 방) · 대화 구역(종류) · 과제 구역(연도·내 역할·그 사람의 역할·사업구분·PL).
 * 고르는 즉시 목록에 걸리고, 아래 [N개 보기]로 닫는다. count: 지금 목록에 남은 방 수
 */
export function RoomFilterPanel({ lf, search, count, mobile = false }: { lf: RoomListFilter; search: ProjectSearch; count: number; mobile?: boolean }) {
  if (!lf.panelOpen) return null;
  const { filter, setTab, setKind, setProject, years, people, hasProjectRooms, clearAll } = lf;
  const { project, detail, tab, kind } = filter;
  const { setDetail, cats, bizParts, bizSubs, nameOf, deptOf } = search;
  const bizTop = detail.bizPart === NO_BIZ_PART ? NO_BIZ_PART : bizTopOf(cats, detail.bizPart);
  const biz = { top: bizTop, sub: bizTop === detail.bizPart ? '' : detail.bizPart };
  const role = project.roles[0] ?? '';
  const who = detail.person ? nameOf(detail.person) || '알 수 없음' : '';
  const close = () => lf.setPanelOpen(false);
  return (
    <Sheet mobile={mobile} label="대화방 필터" onClose={close}>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1">
        {hasProjectRooms && (
          <Row title="보기">
            {ROOM_FILTERS.map((f) => (
              <Pick key={f.key} on={tab === f.key} onClick={() => setTab(f.key)}>{f.label}</Pick>
            ))}
          </Row>
        )}
        <section className="mb-3">
          <h3 className="mb-1.5 text-[0.71875rem] font-bold text-ink3">사람 <span className="font-normal">— 그 사람이 있는 방</span></h3>
          <select
            aria-label="사람"
            value={detail.person}
            onChange={(e) => setDetail({ ...detail, person: e.target.value, personRole: e.target.value ? detail.personRole : '' })}
            className="w-full rounded-lg border border-border-hi bg-white px-2.5 py-2 text-[0.8125rem] font-semibold text-ink outline-none focus:border-[#4ea8de]"
          >
            <option value="">전체</option>
            {people.map((id) => <option key={id} value={id}>{[nameOf(id), deptOf(id)].filter(Boolean).join(' · ')}</option>)}
          </select>
        </section>

        <Group title="대화" on={talkSectionOn(tab)}>
          <Row title="종류">
            <Pick on={!kind} onClick={() => setKind('')}>전체</Pick>
            {TALK_KINDS.map((k) => (
              <Pick key={k.key} on={kind === k.key} onClick={() => setKind(k.key)}>{k.label}</Pick>
            ))}
          </Row>
        </Group>

        {hasProjectRooms && (
          <Group title="과제" on={projectSectionOn(tab)}>
            {years.length > 0 && (
              <Row title="사업 연도">
                <Pick on={!project.year} onClick={() => setProject({ ...project, year: '' })}>전체</Pick>
                {years.map((y) => (
                  <Pick key={y} on={project.year === y} onClick={() => setProject({ ...project, year: y })}>{y === NO_YEAR ? '미지정' : `${y}년`}</Pick>
                ))}
              </Row>
            )}
            <Row title="내 역할">
              <Pick on={!role} onClick={() => setProject({ ...project, roles: [] })}>전체</Pick>
              {MY_ROLES.map((r) => (
                <Pick key={r} on={role === r} onClick={() => setProject({ ...project, roles: [r] })}>{ROOM_ROLE_LABEL[r]}</Pick>
              ))}
            </Row>
            {detail.person && (
              <Row title={`${who} 님의 역할`}>
                <Pick on={!detail.personRole} onClick={() => setDetail({ ...detail, personRole: '' })}>전체</Pick>
                {ROOM_ROLES.filter((r) => r !== 'head').map((r) => ( // 본부장은 어느 방에서나 본부장이라 고를 것이 없다
                  <Pick key={r} on={detail.personRole === r} onClick={() => setDetail({ ...detail, personRole: r })}>{ROOM_ROLE_LABEL[r]}</Pick>
                ))}
              </Row>
            )}
            {bizParts.length > 0 && (
              <Row title="사업구분">
                <Pick on={!detail.bizPart} onClick={() => setDetail({ ...detail, bizPart: '' })}>전체</Pick>
                {bizParts.map((p) => (
                  <Pick key={p} on={biz.top === p} onClick={() => setDetail({ ...detail, bizPart: p })}>{p === NO_BIZ_PART ? '미입력' : bizCatName(cats, p) || '…'}</Pick>
                ))}
                {/* 하위가 있는 사업구분(부처협업)을 고르면 그 아래로 한 번 더 — 고르지 않으면 그 사업구분 전부 */}
                {bizSubs.length > 0 && (
                  <div className="mt-1 flex w-full flex-wrap items-center gap-1.5 rounded-lg bg-panel-alt px-2.5 py-2">
                    <span className="mr-0.5 text-[0.71875rem] font-semibold text-ink3">세부 구분</span>
                    <Pick on={!biz.sub} onClick={() => setDetail({ ...detail, bizPart: biz.top })}>전체</Pick>
                    {bizSubs.map((sub) => (
                      <Pick key={sub} on={biz.sub === sub} onClick={() => setDetail({ ...detail, bizPart: sub })}>{bizCatName(cats, sub) || '…'}</Pick>
                    ))}
                  </div>
                )}
              </Row>
            )}
            <Row title="PL">
              <Pick on={detail.plMissing} onClick={() => setDetail({ ...detail, plMissing: !detail.plMissing })}>PL이 없는 방만</Pick>
            </Row>
          </Group>
        )}
      </div>
      <div className="flex gap-2 border-t border-border px-5 py-3">
        <button type="button" onClick={clearAll} className="rounded-lg px-3.5 py-2 text-[0.8125rem] font-semibold text-ink2 hover:bg-panel-alt">
          모두 지우기
        </button>
        <button type="button" onClick={close} className="flex-1 rounded-lg py-2 text-[0.8125rem] font-bold text-white" style={{ background: '#4ea8de' }}>
          대화방 {count}개 보기
        </button>
      </div>
    </Sheet>
  );
}
