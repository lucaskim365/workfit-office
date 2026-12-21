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

/** 사업구분 — 정부사업 종류(부처협업형·제조AI…). */
export const bizCategorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** 분야를 함께 적는 사업구분(부처협업 — K방산·조선해양…). 메신저 과제방이 사업구분 뒤에 협업 분야를 적게 한다 */
  // 이 칸이 생기기 전에 만든 항목은 DB 가 null 로 준다 — 그 항목이 목록에서 빠지지 않게 false 로 읽는다
  withField: z.boolean().nullish().transform((v) => !!v),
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

/** 사업구분 초기값 — '자체구축' = 정부 사업 없이 회사가 스스로 구축하는 과제 */
export const INITIAL_BIZ_CATEGORIES: ReadonlyArray<{ id: string; name: string; withField: boolean; order: number }> = [
  { id: 'BCT-GOV', name: '정부일반', withField: false, order: 10 },
  { id: 'BCT-MINISTRY', name: '부처협업', withField: true, order: 20 },
  { id: 'BCT-PURCHASE', name: '구매조건부', withField: false, order: 30 },
  { id: 'BCT-MFGAI', name: '제조AI', withField: false, order: 40 },
  { id: 'BCT-SELF', name: '자체구축', withField: false, order: 50 },
];
const BIZ_CATEGORY_PREFIX = 'BCT';
/** 사업구분 번호 모양인가 — 번호와 예전에 글자로 적은 값을 가릴 때 */
export const isBizCategoryId = (v: string) => v.startsWith(`${BIZ_CATEGORY_PREFIX}-`);

const rid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const newCompanyClassId = () => rid('CCL');
export const newBizCategoryId = () => rid(BIZ_CATEGORY_PREFIX);

interface MasterLike { id: string; name: string; use: boolean; order: number }

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 이름 검사 — 비었거나 같은 이름(공백·대소문자 무시, 사용 안 함 포함)이면 오류. */
export function validateMasterName(name: string, all: MasterLike[], label: string, excludeId?: string): string[] {
  if (!name.trim()) return [`${label} 이름을 입력하세요.`];
  const dup = all.find((r) => r.id !== excludeId && norm(r.name) === norm(name));
  if (!dup) return [];
  return [dup.use ? `이미 있는 ${label}입니다(${dup.name}).` : `이미 있는 ${label}입니다(${dup.name}, 사용 안 함). 그 항목을 다시 사용으로 바꾸세요.`];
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
