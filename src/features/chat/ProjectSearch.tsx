import { MOBILE_FRAME } from '@/shared/ui/mobileFrame';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, X } from 'lucide-react';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { isProjectRoom } from '@/domain/chatRoom/roomKinds';
import { ROOM_ROLES, ROOM_ROLE_LABEL } from '@/domain/chatRoom/projectRoles';
import {
  NO_BIZ_PART,
  PROJECT_DETAIL_ALL,
  bizPartChoices,
  isDetailActive,
  matchedMemberIds,
  matchesProjectDetail,
  matchesRoomSearch,
  personChoices,
  bizSubChoices,
  bizPartLabel,
  bizTopOf,
  bizCatName,
  personRoleCounts,
  projectPeopleLine,
  searchTokens,
  type ProjectDetail,
} from '@/domain/chatRoom/projectSearch';
import { useUsers } from '@/features/user/useUsers';
import { useBizCats } from '@/features/chat/useBizCats';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { useProjectRoles } from '@/features/chat/useProjectRoles';
import { MY_ROLES, NO_YEAR, type ProjectFilter } from '@/domain/chatRoom/projectFilter';

/**
 * 메신저 목록에서 과제방 찾기 — 검색창(방 이름·참여자 이름·과제번호)과 [과제] 상세 검색(사업구분·PL 미지정·사람 : 역할).
 * 방을 찾는 중(검색어가 있거나 상세 검색을 켰을 때)에는 과제방 이름 아래에 최근 메시지 대신 담당자 줄을 보인다.
 * PC(MessengerPanel)·휴대폰(MobileChatList) 공용. 규칙은 domain/chatRoom/projectSearch.
 */
export function useProjectSearch(me: string, q: string, shownRooms: ChatRoom[]) {
  const { data: users = [] } = useUsers();
  const org = useOrgTree();
  const { headIds } = useProjectRoles(me);
  const nameById = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);
  // 부서는 인사정보 기준(조직도가 employeeProfiles 로 맞춘 값)
  const deptById = useMemo(() => new Map(org.users.map((u) => [u.id, u.dept])), [org.users]);
  const nameOf = useCallback((id: string) => nameById.get(id) ?? '', [nameById]);
  const deptOf = useCallback((id: string) => deptById.get(id) ?? '', [deptById]);
  const tokens = useMemo(() => searchTokens(q), [q]);

  /** 거르는 조건 — 사업구분·PL 미지정은 필터 줄에서, 사람·역할은 사람 요약 카드의 역할 숫자를 눌러 고른다. 이 화면에서만 기억한다 */
  const [detail, setDetail] = useState<ProjectDetail>(PROJECT_DETAIL_ALL);
  // 고른 사람 — 필터 창이나 사람 카드에서 고른다. 목록 위 조건 줄에 늘 보인다
  const personOn = !!detail.person;
  const listDetail: ProjectDetail = { ...detail, person: '', personRole: '' };
  const cats = useBizCats();
  const bizParts = useMemo(() => bizPartChoices(shownRooms, cats), [shownRooms, cats]);
  const people = useMemo(() => personChoices(shownRooms, nameOf), [shownRooms, nameOf]);
  /** 고른 사업구분 아래 하위 사업구분 — 필터 창에서 하위가 있는 사업구분(부처협업)을 고르면 보인다 */
  const bizTop = detail.bizPart && detail.bizPart !== NO_BIZ_PART ? bizTopOf(cats, detail.bizPart) : '';
  const bizSubs = useMemo(() => (bizTop ? bizSubChoices(shownRooms, cats, bizTop) : []), [shownRooms, cats, bizTop]);
  const detailOn = isDetailActive(listDetail) || personOn;

  const matchesSearch = (room: ChatRoom, displayName: string) => matchesRoomSearch(room, tokens, displayName, nameOf);
  /** 필터 줄의 사업구분·PL 미지정 */
  const matchesDetail = (room: ChatRoom) => !isDetailActive(listDetail) || matchesProjectDetail(room, listDetail, headIds, cats);
  /** 사람 요약 카드에서 고른 사람·역할 */
  const matchesPerson = (room: ChatRoom) => !personOn || matchesProjectDetail(room, { ...PROJECT_DETAIL_ALL, person: detail.person, personRole: detail.personRole }, headIds);
  /** 이 방은 최근 메시지 대신 담당자 줄 — 방을 찾는 중인 과제방 */
  const peopleLineOf = (room: ChatRoom) => {
    if (!isProjectRoom(room) || (!tokens.length && !detailOn)) return null;
    const highlight = matchedMemberIds(room, tokens, nameOf);
    // 필터에서 고른 사람도 강조
    if (personOn && room.members.includes(detail.person)) highlight.add(detail.person);
    return { line: projectPeopleLine(room, headIds, highlight), highlight };
  };

  /** 사람 검색 맨 위 카드 — 검색 낱말과 이름이 똑같은 사람마다, 목록에 보이는 과제방에서의 역할 수 */
  const personSummaries = (visibleRooms: ChatRoom[]) => {
    if (!tokens.length) return [];
    return org.users
      .filter((u) => tokens.includes(u.name.toLowerCase()))
      .map((u) => ({ user: u, ...personRoleCounts(visibleRooms, u.id, headIds) }))
      .filter((p) => p.total > 0);
  };
  /** 역할 숫자 누르기 — 그 사람이 그 역할인 방만. 같은 것을 다시 누르면 풀린다 */
  const pickPersonRole = (person: string, role: ProjectDetail['personRole']) =>
    setDetail((d) => (personOn && d.person === person && d.personRole === role ? { ...d, person: '', personRole: '' } : { ...d, person, personRole: role }));

  return { tokens, nameOf, deptOf, detail, setDetail, personOn, detailOn, cats, bizParts, bizSubs, people, matchesSearch, matchesDetail, matchesPerson, peopleLineOf, personSummaries, pickPersonRole };
}

export type ProjectSearch = ReturnType<typeof useProjectSearch>;

type FilterState = { filter: ProjectFilter; years: string[]; onChange: (next: ProjectFilter) => void };

/** 지금 걸린 조건을 글로 — 목록 위 한 줄에 보인다 */
function activeConditions({ filter }: FilterState, search: ProjectSearch): string[] {
  const { detail, nameOf, cats } = search;
  const out: string[] = [];
  if (filter.year) out.push(filter.year === NO_YEAR ? '연도 미지정' : `${filter.year}년`);
  if (filter.roles[0]) out.push(`내가 ${ROOM_ROLE_LABEL[filter.roles[0]]}`);
  if (detail.person) out.push(`${nameOf(detail.person) || '알 수 없음'}${detail.personRole ? `: ${ROOM_ROLE_LABEL[detail.personRole]}` : ''}`);
  if (detail.bizPart) out.push(detail.bizPart === NO_BIZ_PART ? '사업구분 미입력' : bizPartLabel(detail.bizPart, cats));
  if (detail.plMissing) out.push('PL 미지정');
  return out;
}

/**
 * [과제] 목록 위 한 줄 — [필터] 단추와 지금 걸린 조건. 단추를 누르면 필터 창이 뜬다.
 * count: 조건에 맞는 과제방 수(창 아래 [N개 보기]에 쓴다)
 */
export function ProjectFilterLine({ state, search, count, mobile = false }: { state: FilterState; search: ProjectSearch; count: number; mobile?: boolean }) {
  const [open, setOpen] = useState(false);
  const conds = activeConditions(state, search);
  const clear = () => {
    state.onChange({ roles: [], year: '' });
    search.setDetail(PROJECT_DETAIL_ALL);
  };
  const text = mobile ? 'chat-text-[0.75rem]' : 'text-[0.6875rem]';
  return (
    <div className={`flex shrink-0 items-center gap-2 border-b border-border bg-[#f2f8fc] px-4 py-1.5 select-none ${text}`}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 font-bold ${mobile ? 'py-1.5' : 'py-1'} ${conds.length ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-border bg-white text-ink2 hover:bg-panel-alt'}`}
      >
        <SlidersHorizontal size={12} aria-hidden />
        필터{conds.length > 0 && ` ${conds.length}`}
      </button>
      {conds.length ? (
        <>
          <span className="min-w-0 flex-1 truncate font-semibold text-[#2279ac]" title={conds.join(' · ')}>{conds.join(' · ')}</span>
          <button type="button" onClick={clear} className="shrink-0 font-semibold text-ink3 hover:text-ink2 hover:underline">지우기</button>
        </>
      ) : (
        <span className="min-w-0 flex-1 truncate text-ink3">연도·역할·사람으로 과제방 거르기</span>
      )}
      {open && <ProjectFilterPanel state={state} search={search} count={count} mobile={mobile} onClose={() => setOpen(false)} />}
    </div>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-3.5">
      <h3 className="mb-1.5 text-[0.71875rem] font-bold text-ink3">{title}</h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </section>
  );
}

/**
 * 필터 창 — 사업 연도 · 내 역할 · 사람(+ 그 사람의 역할) · 사업구분 · PL 미지정.
 * 고르는 즉시 목록에 걸리고, 아래 [N개 보기]로 닫는다. PC 는 가운데 창, 휴대폰은 아래에서 올라오는 창.
 */
function ProjectFilterPanel({ state, search, count, mobile, onClose }: { state: FilterState; search: ProjectSearch; count: number; mobile: boolean; onClose: () => void }) {
  const { filter, years, onChange } = state;
  const { detail, setDetail, cats, bizParts, bizSubs, people, nameOf, deptOf } = search;
  // 고른 값이 하위면 top 은 그 상위, sub 는 그 하위
  const bizTop = detail.bizPart === NO_BIZ_PART ? NO_BIZ_PART : bizTopOf(cats, detail.bizPart);
  const biz = { top: bizTop, sub: bizTop === detail.bizPart ? '' : detail.bizPart };
  const role = filter.roles[0] ?? '';
  return createPortal(
    <div
      className={`fixed inset-0 z-[999999] flex bg-black/40 ${mobile ? 'flex-col items-center justify-end' : 'items-center justify-center p-4'}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="과제방 필터"
        className={`flex max-h-[88dvh] w-full flex-col bg-panel shadow-xl ${mobile ? `${MOBILE_FRAME} rounded-t-2xl` : 'max-w-sm rounded-xl'}`}
        style={{ paddingBottom: mobile ? 'env(safe-area-inset-bottom)' : undefined }}
      >
        <div className="flex items-center px-5 pb-2 pt-4">
          <h2 className="flex-1 text-[0.9375rem] font-bold text-ink">과제방 필터</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="grid h-7 w-7 place-items-center rounded-lg text-ink3 hover:bg-panel-alt"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1">
          {years.length > 0 && (
            <Section title="사업 연도">
              <Pick on={!filter.year} onClick={() => onChange({ ...filter, year: '' })}>전체</Pick>
              {years.map((y) => (
                <Pick key={y} on={filter.year === y} onClick={() => onChange({ ...filter, year: y })}>{y === NO_YEAR ? '미지정' : `${y}년`}</Pick>
              ))}
            </Section>
          )}
          <Section title="내 역할">
            <Pick on={!role} onClick={() => onChange({ ...filter, roles: [] })}>전체</Pick>
            {MY_ROLES.map((r) => (
              <Pick key={r} on={role === r} onClick={() => onChange({ ...filter, roles: [r] })}>{ROOM_ROLE_LABEL[r]}</Pick>
            ))}
          </Section>
          <section className="mb-3.5">
            <h3 className="mb-1.5 text-[0.71875rem] font-bold text-ink3">사람</h3>
            <select
              aria-label="사람"
              value={detail.person}
              onChange={(e) => setDetail({ ...detail, person: e.target.value, personRole: e.target.value ? detail.personRole : '' })}
              className="w-full rounded-lg border border-border-hi bg-white px-2.5 py-2 text-[0.8125rem] font-semibold text-ink outline-none focus:border-[#4ea8de]"
            >
              <option value="">전체</option>
              {people.map((id) => <option key={id} value={id}>{[nameOf(id), deptOf(id)].filter(Boolean).join(' · ')}</option>)}
            </select>
            {detail.person && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[0.71875rem] font-semibold text-ink3">그 사람의 역할</span>
                <Pick on={!detail.personRole} onClick={() => setDetail({ ...detail, personRole: '' })}>전체</Pick>
                {ROOM_ROLES.map((r) => (
                  <Pick key={r} on={detail.personRole === r} onClick={() => setDetail({ ...detail, personRole: r })}>{ROOM_ROLE_LABEL[r]}</Pick>
                ))}
              </div>
            )}
          </section>
          {bizParts.length > 0 && (
            <Section title="사업구분">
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
            </Section>
          )}
          <Section title="담당자">
            <Pick on={detail.plMissing} onClick={() => setDetail({ ...detail, plMissing: !detail.plMissing })}>PL 미지정 방만</Pick>
          </Section>
        </div>
        <div className="flex gap-2 border-t border-border px-5 py-3">
          <button
            type="button"
            onClick={() => { onChange({ roles: [], year: '' }); setDetail(PROJECT_DETAIL_ALL); }}
            className="rounded-lg px-3.5 py-2 text-[0.8125rem] font-semibold text-ink2 hover:bg-panel-alt"
          >
            초기화
          </button>
          <button type="button" onClick={onClose} className="flex-1 rounded-lg py-2 text-[0.8125rem] font-bold text-white" style={{ background: '#4ea8de' }}>
            과제방 {count}개 보기
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 과제방 이름 아래 담당자 줄 — 총괄PL·PL·개발PL(빈 역할은 빨간 '미지정'), 검색에 걸린 사람은 노란 강조 */
export function ProjectPeopleLine({ people, nameOf }: { people: NonNullable<ReturnType<ProjectSearch['peopleLineOf']>>; nameOf: (id: string) => string }) {
  const { line, highlight } = people;
  return (
    <>
      {line.map((e, i) => (
        <span key={`${e.role}-${e.id || i}`}>
          {i > 0 && ' · '}
          {ROOM_ROLE_LABEL[e.role]}{' '}
          {e.id ? (
            <b className={`font-bold text-ink ${highlight.has(e.id) ? 'rounded bg-[#fff1b8] px-0.5' : ''}`}>{nameOf(e.id) || '알 수 없음'}</b>
          ) : (
            <b className="font-bold text-[#e0483b]">미지정</b>
          )}
        </span>
      ))}
    </>
  );
}

/**
 * 사람 검색 맨 위 카드 — 홍길동 이사 · 사업1팀 / [총괄PL 12] [PL 1] [팀원 3] 과제방 16개.
 * 역할 숫자를 누르면 그 사람이 그 역할인 방만 보인다(다시 누르면 풀린다).
 * rooms: 사람·역할로 거르기 전의 목록(숫자가 고른 역할 하나로 줄지 않게)
 */
export function PersonSummaries({ search, rooms, mobile = false, onPick }: { search: ProjectSearch; rooms: ChatRoom[]; mobile?: boolean; /** 역할을 눌렀을 때 — [과제] 탭으로 옮긴다(조건은 그 탭에서만 걸린다) */ onPick?: () => void }) {
  const list = search.personSummaries(rooms.filter(isProjectRoom));
  if (!list.length) return null;
  const { detail, personOn, pickPersonRole } = search;
  const text = mobile ? 'chat-text-[0.71875rem]' : 'text-[0.6875rem]';
  return (
    <div className="border-b border-border bg-white px-4 py-2">
      {list.map(({ user, total, byRole }) => (
        <div key={user.id} className="mb-1 rounded-lg border border-border bg-[#f8fafc] px-3 py-2 last:mb-0">
          <div className={`font-bold text-ink ${mobile ? 'chat-text-[0.8125rem]' : 'text-[0.75rem]'}`}>
            {user.name} <span className="font-normal text-ink3">{[user.position, user.dept].filter(Boolean).join(' · ')}</span>
          </div>
          <div className={`mt-1 flex flex-wrap items-center gap-1 ${text}`}>
            {ROOM_ROLES.filter((r) => byRole[r]).map((r) => {
              const on = personOn && detail.person === user.id && detail.personRole === r;
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  title={`${user.name}님이 ${ROOM_ROLE_LABEL[r]}인 과제방만 보기`}
                  onClick={() => { pickPersonRole(user.id, r); onPick?.(); }}
                  className={`rounded-full border px-2 py-0.5 font-semibold ${on ? 'border-[#4ea8de] bg-[#4ea8de] text-white' : 'border-border bg-white text-ink2 hover:border-[#4ea8de] hover:text-[#2279ac]'}`}
                >
                  {ROOM_ROLE_LABEL[r]} <b>{byRole[r]}</b>
                </button>
              );
            })}
            <span className="ml-1 text-ink3">과제방 {total}개</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** 조건(사업구분·PL 미지정·사람 역할)을 켰을 때 목록 맨 위 한 줄 */
export function DetailResultCount({ count, mobile = false }: { count: number; mobile?: boolean }) {
  return <div className={`px-4 pt-2 pb-1 font-bold text-ink3 ${mobile ? 'chat-text-[0.71875rem]' : 'text-[0.65625rem]'}`}>조건에 맞는 과제방 {count}개</div>;
}
