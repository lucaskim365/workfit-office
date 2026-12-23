import { z } from 'zod';

/**
 * 기업분류(시스템 기준정보, 관리자 콘솔)·사업구분(업무 기준정보, 사업관리).
 * 둘 다 지우지 않고 use=false. 프로젝트와의 연결은 다음 단계(설계 §6.4).
 */
const audit = {
  createdBy: z.string().default(''),
  createdAt: z.string().default(''),
  updatedBy: z.string().default(''),
  updatedAt: z.string().default(''),
};

/** 기업분류 — 프로젝트에서 기업이 맡는 자리(도입기업·매입기업…). singlePerProject: 프로젝트당 한 곳만. */
export const companyClassSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  singlePerProject: z.boolean().default(false),
  order: z.number().int().default(0),
  use: z.boolean().default(true),
  note: z.string().default(''),
  ...audit,
});
export type CompanyClass = z.infer<typeof companyClassSchema>;

/**
 * 사업구분 — 사업 종류(정부일반·부처협업·제조AI…). 두 단계까지: 부처협업 아래 K방산·조선해양처럼 하위 사업구분을 둔다.
 * 구축 일정·메신저 과제방(나중에는 프로젝트)이 번호 하나로 가리킨다 — 상위든 하위든.
 */
export const bizCategorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  // 상위 사업구분 번호('' = 맨 위). 이 칸이 생기기 전에 만든 항목은 DB 가 null 로 준다 — 목록에서 빠지지 않게 '' 로 읽는다
  parentId: z.string().nullish().transform((v) => v ?? ''),
  // 짧은 이름(4글자까지) — 메신저 과제방 표식처럼 좁은 자리에 쓴다. 비면 이름 앞 4글자(bizShortName). 이 칸이 생기기 전 항목은 null
  shortName: z.string().nullish().transform((v) => v ?? ''),
  order: z.number().int().default(0),
  use: z.boolean().default(true),
  note: z.string().default(''),
  ...audit,
});
export type BizCategory = z.infer<typeof bizCategorySchema>;

export const INITIAL_COMPANY_CLASSES: ReadonlyArray<{ id: string; name: string; singlePerProject: boolean; order: number }> = [
  { id: 'CCL-INTRO', name: '도입기업', singlePerProject: true, order: 10 },
  { id: 'CCL-BUY', name: '매입기업', singlePerProject: false, order: 20 },
];

/** 사업구분 초기값 — '자체구축' = 도입기업이 정부 지원 없이 스스로 구축하는 과제. K방산·조선해양·식품의약품 안전원은 부처협업 아래 */
export const INITIAL_BIZ_CATEGORIES: ReadonlyArray<{ id: string; name: string; parentId: string; order: number; shortName?: string }> = [
  { id: 'BCT-GOV', name: '정부일반', parentId: '', order: 10 },
  { id: 'BCT-MINISTRY', name: '부처협업', parentId: '', order: 20 },
  { id: 'BCT-MINISTRY-KDEFENSE', name: 'K방산', parentId: 'BCT-MINISTRY', order: 10 },
  { id: 'BCT-MINISTRY-SHIP', name: '조선해양', parentId: 'BCT-MINISTRY', order: 20 },
  { id: 'BCT-MINISTRY-FOODDRUG', name: '식품의약품 안전원', parentId: 'BCT-MINISTRY', order: 30, shortName: '식약안전' },
  { id: 'BCT-MINISTRY-DEFENSEENTRY', name: '방위산업진입', parentId: 'BCT-MINISTRY', order: 40, shortName: '방산진입' },
  { id: 'BCT-PURCHASE', name: '구매조건부', parentId: '', order: 30, shortName: '구매조건' },
  { id: 'BCT-MFGAI', name: '제조AI', parentId: '', order: 40 },
  { id: 'BCT-SELF', name: '자체구축', parentId: '', order: 50 },
];
const BIZ_CATEGORY_PREFIX = 'BCT';
/** 사업구분 번호 모양인가 — 번호와 예전에 글자로 적은 값을 가릴 때 */
export const isBizCategoryId = (v: string) => v.startsWith(`${BIZ_CATEGORY_PREFIX}-`);

const rid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const newCompanyClassId = () => rid('CCL');
export const newBizCategoryId = () => rid(BIZ_CATEGORY_PREFIX);

interface MasterLike { id: string; name: string; use: boolean; order: number; parentId?: string }

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 이름 검사 — 비었거나 같은 이름(공백·대소문자 무시, 사용 안 함 포함)이면 오류. */
export function validateMasterName(name: string, all: MasterLike[], label: string, excludeId?: string): string[] {
  if (!name.trim()) return [`${label} 이름을 입력하세요.`];
  const dup = all.find((r) => r.id !== excludeId && norm(r.name) === norm(name));
  if (!dup) return [];
  return [dup.use ? `이미 있는 ${label}입니다(${dup.name}).` : `이미 있는 ${label}입니다(${dup.name}, 사용 안 함). 그 항목을 다시 사용으로 바꾸세요.`];
}

/** 짧은 이름 글자 수 — 표식 너비를 하나로 맞추려고 4글자까지 */
export const SHORT_NAME_MAX = 4;
const chars = (s: string) => [...s];
/** 화면에 쓰는 짧은 이름 — 적어 둔 것, 없으면 이름(공백 뺌) 앞 4글자 */
export const bizShortName = (c: { name: string; shortName?: string }): string =>
  c.shortName?.trim() || chars(c.name.replace(/\s+/g, '')).slice(0, SHORT_NAME_MAX).join('');

/** 짧은 이름 검사 — 4글자까지, 다른 항목(사용 중)의 짧은 이름과 겹치면 오류. 비워 두어도 앞 4글자가 겹치면 적으라고 알린다 */
export function validateShortName(item: { name: string; shortName?: string }, all: (MasterLike & { shortName?: string })[], excludeId?: string): string[] {
  const typed = item.shortName?.trim() ?? '';
  if (chars(typed).length > SHORT_NAME_MAX) return [`짧은 이름은 ${SHORT_NAME_MAX}글자까지 적을 수 있습니다.`];
  const mine = bizShortName(item);
  const dup = all.find((r) => r.use && r.id !== excludeId && norm(bizShortName(r)) === norm(mine));
  if (!dup) return [];
  return [typed ? `짧은 이름이 ${dup.name}와(과) 같습니다(${mine}). 다른 이름을 적어 주세요.` : `이름 앞 4글자(${mine})가 ${dup.name}의 짧은 이름과 같습니다. 짧은 이름을 따로 적어 주세요.`];
}

/** 사용 중 먼저, 순서, 이름. */
export function sortMasters<T extends MasterLike>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(b.use) - Number(a.use) || a.order - b.order || a.name.localeCompare(b.name, 'ko'));
}

/**
 * 순서 옮기기(위 −1 / 아래 +1) — 화면 순서(sortMasters)에서 이웃과 자리를 바꾸고 같은 사용 묶음 안에서 10, 20, 30… 으로 다시 매긴다.
 * 순서 숫자를 사람이 직접 적지 않으므로 겹치거나 엉뚱한 값이 생기지 않는다. 저장할 것(순서가 바뀐 항목)만 돌려준다.
 */
export function moveMaster(rows: MasterLike[], id: string, dir: -1 | 1): { id: string; order: number }[] {
  const list = sortMasters(rows);
  const i = list.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length || list[j].use !== list[i].use) return [];
  const group = list.filter((r) => r.use === list[i].use);
  const gi = group.findIndex((r) => r.id === id);
  const next = [...group];
  [next[gi], next[gi + dir]] = [next[gi + dir], next[gi]];
  return next.map((r, k) => ({ id: r.id, order: (k + 1) * 10 })).filter((x, k) => next[k].order !== x.order);
}

export function nextOrder(rows: MasterLike[]): number {
  return rows.reduce((m, r) => Math.max(m, r.order), 0) + 10;
}

const parentOf = (r: MasterLike) => r.parentId ?? '';

/** 같은 상위 아래 항목들 — 순서 옮기기·새 순서 번호는 이 안에서 한다 */
export function siblingsOf<T extends MasterLike>(rows: T[], parentId: string): T[] {
  return rows.filter((r) => parentOf(r) === parentId);
}

/** 두 단계로 펼친 화면 순서 — 맨 위 항목(사용 먼저·순서·이름)마다 바로 아래에 그 하위. 상위를 못 찾는 하위는 끝에 */
export function masterTree<T extends MasterLike>(rows: T[]): T[] {
  const tops = sortMasters(siblingsOf(rows, ''));
  const topIds = new Set(tops.map((t) => t.id));
  const orphans = sortMasters(rows.filter((r) => parentOf(r) && !topIds.has(parentOf(r))));
  return [...tops.flatMap((t) => [t, ...sortMasters(siblingsOf(rows, t.id))]), ...orphans];
}

/** 화면 이름 — 하위는 '부처협업 › K방산' */
export function masterPath(rows: MasterLike[], id: string, sep = ' › '): string {
  const me = rows.find((r) => r.id === id);
  if (!me) return '';
  const parent = parentOf(me) ? rows.find((r) => r.id === parentOf(me)) : undefined;
  return parent ? `${parent.name}${sep}${me.name}` : me.name;
}

/** 고르는 칸에 넣을 목록 — 펼친 순서 그대로, 이름은 '부처협업 › K방산', 순서는 펼친 차례. 상위가 사용 안 함이면 하위도 사용 안 함으로 */
export function masterOptions<T extends MasterLike>(rows: T[]): T[] {
  const off = new Set(rows.filter((r) => !r.use).map((r) => r.id));
  // 상위가 '사용 안 함'이면 그 하위도 고를 수 없다(과제방과 같게)
  return masterTree(rows).map((r, i) => ({ ...r, name: masterPath(rows, r.id), order: (i + 1) * 10, use: r.use && !off.has(parentOf(r)) }));
}

/** 느슨한 비교 — 띄어쓰기·대소문자에 더해 기호(K-방산, K.방산)도 빼고 본다 */
const loose = (s: string) => norm(s).replace(/[-_·.,/()[\]]/g, '');

/** 적는 동안 보여 줄 비슷한 이름 — 한쪽이 다른 쪽을 품으면 비슷하다고 본다(두 글자부터) */
export function similarMasters<T extends MasterLike>(rows: T[], name: string): T[] {
  const want = loose(name);
  if (want.length < 2) return [];
  return rows.filter((r) => { const have = loose(r.name); return have.includes(want) || want.includes(have); });
}

/** 하위 이름 길이 제한 */
export const MASTER_NAME_MAX = 30;

/**
 * 고르는 화면에서 하위 이름을 직접 적었을 때 — 새로 만들지, 있는 것을 쓸지.
 * 같은 상위 아래 같은 이름(띄어쓰기·대소문자·기호 무시)이 있으면 그것을 쓴다(사용 안 함이어도 — 같은 것을 둘 만들지 않는다).
 * 다른 곳(맨 위나 다른 상위 아래)에 같은 이름이 있으면 만들지 않고 알린다.
 */
export function childByName<T extends MasterLike>(rows: T[], parentId: string, name: string):
  | { kind: 'use'; row: T }
  | { kind: 'taken'; row: T }
  | { kind: 'create'; name: string; order: number } {
  const peers = siblingsOf(rows, parentId);
  const same = peers.find((r) => loose(r.name) === loose(name));
  if (same) return { kind: 'use', row: same };
  const other = rows.find((r) => norm(r.name) === norm(name));
  if (other) return { kind: 'taken', row: other };
  return { kind: 'create', name: name.trim(), order: nextOrder(peers) };
}
