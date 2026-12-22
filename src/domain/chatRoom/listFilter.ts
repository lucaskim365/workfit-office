import type { ChatRoom } from './schema';
import { isProjectRoom, matchesRoomFilter, type RoomFilter } from './roomKinds';
import { PROJECT_FILTER_ALL, matchesProjectFilter, type ProjectFilter } from './projectFilter';
import { PROJECT_DETAIL_ALL, matchesProjectDetail, type BizCat, type ProjectDetail } from './projectSearch';

/**
 * 메신저 목록 필터 — 보기(전체·대화·과제 탭과 같은 값) · 사람(모든 방) · 대화 구역(종류) · 과제 구역(연도·내 역할·그 사람의 역할·사업구분·PL 미지정).
 * [대화]를 보면 과제 구역을, [과제]를 보면 대화 구역을 쓸 수 없다(고른 값은 지운다).
 * [전체]에서는 둘 다 쓰고, 고른 구역의 조건에 맞는 방만 남는다(예: 2027년을 고르면 과제방만).
 * 종류와 과제 조건은 같이 걸지 않는다 — 1:1 이면서 과제방인 방은 없어 늘 0개가 된다. 나중에 고른 쪽이 남는다(withKind, kindAfterProject).
 */
export const TALK_KINDS = [
  { key: 'direct', label: '1:1' },
  { key: 'group', label: '단체방' },
  { key: 'dept', label: '부서방' },
] as const;
export type TalkKind = (typeof TALK_KINDS)[number]['key'];

export interface ListFilter {
  tab: RoomFilter;
  /** '' = 모든 종류 */
  kind: TalkKind | '';
  project: ProjectFilter;
  /** 사람(person)은 모든 방에 — 그 밖(사업구분·PL 미지정·그 사람의 역할)은 과제 구역 */
  detail: ProjectDetail;
}
export const LIST_FILTER_ALL: ListFilter = { tab: 'all', kind: '', project: PROJECT_FILTER_ALL, detail: PROJECT_DETAIL_ALL };

/** 대화 구역·과제 구역을 지금 보기에서 쓸 수 있나 */
export const talkSectionOn = (tab: RoomFilter): boolean => tab !== 'project';
export const projectSectionOn = (tab: RoomFilter): boolean => tab !== 'talk';

/** 과제 구역에 고른 것이 있나 */
export function projectConditionsOn(f: Pick<ListFilter, 'project' | 'detail'>): boolean {
  const { project: p, detail: d } = f;
  return !!(p.roles.length || p.year || d.bizPart || d.plMissing || (d.person && d.personRole));
}

/** 보기를 바꾼다 — 그 보기에서 못 쓰는 구역의 값은 지운다(사람은 둔다) */
export function withTab(f: ListFilter, tab: RoomFilter): ListFilter {
  const next: ListFilter = { ...f, tab };
  if (!talkSectionOn(tab)) next.kind = '';
  if (!projectSectionOn(tab)) {
    next.project = PROJECT_FILTER_ALL;
    next.detail = { ...PROJECT_DETAIL_ALL, person: f.detail.person };
  }
  return next;
}

/** 종류를 고른다 — 과제 구역에 고른 것은 지운다(사람은 둔다) */
export function withKind(f: ListFilter, kind: TalkKind | ''): ListFilter {
  if (!kind || !projectConditionsOn(f)) return { ...f, kind };
  return { ...f, kind, project: PROJECT_FILTER_ALL, detail: { ...PROJECT_DETAIL_ALL, person: f.detail.person } };
}

/** 과제 구역에서 고른 뒤의 종류 — 과제 조건이 켜졌으면 종류는 지운다 */
export const kindAfterProject = (f: ListFilter): TalkKind | '' => (projectConditionsOn(f) ? '' : f.kind);

type ListRoom = Pick<ChatRoom, 'type' | 'members' | 'plId' | 'midPlId' | 'devPlId' | 'bizYear' | 'bizPart'>;

/** 사람·역할을 뺀 조건 — 보기·종류·과제 구역(그 사람의 역할 빼고) */
export function matchesListBase(room: ListRoom, f: ListFilter, me: string, cats: readonly BizCat[] = []): boolean {
  if (!matchesRoomFilter(room, f.tab)) return false;
  if (f.kind && room.type !== f.kind) return false;
  const d = { ...f.detail, person: '', personRole: '' as const };
  if (projectConditionsOn({ project: f.project, detail: d })) {
    if (!isProjectRoom(room) || !matchesProjectFilter(room, f.project, me)) return false;
    if ((d.bizPart || d.plMissing) && !matchesProjectDetail(room, d, undefined, cats)) return false;
  }
  return true;
}

/** 고른 사람 — 그 사람이 있는 방(어느 방이든). 역할까지 고르면 그 사람이 그 역할인 과제방 */
export function matchesListPerson(room: ListRoom, f: ListFilter, headIds: ReadonlySet<string> = new Set()): boolean {
  const { person, personRole } = f.detail;
  if (!person) return true;
  if (!personRole) return room.members.includes(person);
  return matchesProjectDetail(room, { ...PROJECT_DETAIL_ALL, person, personRole }, headIds);
}

/** 사람으로 고를 수 있는 사람 — 내가 있는 방들의 다른 참여자(이름을 아는 사람), 이름순 */
export function memberChoices(rooms: Pick<ChatRoom, 'members'>[], me: string, nameOf: (id: string) => string): string[] {
  const ids = new Set<string>();
  for (const r of rooms) for (const id of r.members) if (id !== me && nameOf(id)) ids.add(id);
  return [...ids].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'ko'));
}
