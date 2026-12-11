import { z } from 'zod';
import { clockOf } from '@/domain/commute/overtimeDraft';
import { HOLIDAY_PLAN_DOC_TYPE, HOLIDAY_WORK_DOC_TYPES } from '@/domain/approvalDoc/holidayWorkDuplicate';
import { docLinkType } from '@/domain/approvalDoc/linkType';

/**
 * 대체휴무 원장 — 휴일근로를 min(근로 분, 480) × 1.5 로 지급(GRANT), 그 문서가 취소완료되면 같은 분을 차감(REVOKE).
 * 8시간을 넘긴 근로 분은 대체휴무로 주지 않는다.
 * 결재 문서는 읽기만 하고, 원장 줄의 id 를 근거 문서로 정해 같은 문서로 두 번 들어가지 않는다.
 * - 사후 신청서: 결재 완료 때 신청서 출근~퇴근으로 지급.
 * - 사전 신청서: 결재 완료 때는 주지 않는다. 근무 다음 날 서버 함수(appwrite/functions/substitute-grant)가
 *   근태의 실제 근로 분으로 지급한다. 예전 규칙(예정 시간)으로 이미 지급된 건은 차이를 조정 줄(ADJUST)로.
 * 같은 사람·같은 근무일은 한 번만 지급한다.
 * 설계: docs/superpowers/specs/2026-11-13-substitute-holiday-minutes-design.md,
 *       docs/superpowers/specs/2026-12-11-holiday-work-actual-substitute-design.md
 */
export const SUBSTITUTE_RATE = 1.5;
/** 하루 기본 근무(분) — 대체휴무 종일 1개 */
export const DAY_MIN = 480;
/** 휴일근로 인정 상한(분) — 넘긴 분은 대체휴무로 주지 않는다 */
export const HOLIDAY_CREDIT_CAP = 480;
/** 예전 규칙으로 사전 신청서 결재 때 예정 시간으로 지급한 줄의 비고 */
export const PLAN_ESTIMATE_NOTE = '사전 신청(예정 근무 시간)';

export const substituteLedgerEntrySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  kind: z.enum(['GRANT', 'REVOKE', 'ADJUST']),
  minutes: z.number().int(),
  sourceDocId: z.string().min(1),
  sourceDocNo: z.string().default(''),
  workDate: z.string().default(''),
  expiresOn: z.string().default(''),
  workMinutes: z.number().int().default(0),
  createdAt: z.string().default(''),
  createdBy: z.string().default(''),
  note: z.string().default(''),
});
export type SubstituteLedgerEntry = z.infer<typeof substituteLedgerEntrySchema>;

interface DocLike {
  id: string;
  docNo?: string | null;
  docType: string;
  status: string;
  drafterId: string;
  fieldValues?: Record<string, unknown> | null;
}

type BreakPolicy = { breakStartTime: string; breakEndTime: string };

const toMin = (clock: string) => {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
};

/** 휴일근무 사전 신청서인가(시트 서식은 연동 유형으로) */
export const isPlanDoc = (doc: Pick<DocLike, 'docType' | 'fieldValues'>) => docLinkType(doc) === HOLIDAY_PLAN_DOC_TYPE;

/** 인정 분 — 8시간까지만 */
export const creditedHolidayMinutes = (workMinutes: number) => Math.min(Math.max(0, Math.round(workMinutes)), HOLIDAY_CREDIT_CAP);
/** 지급 분 — 인정 분 × 1.5(버림) */
export const substituteGrantMinutes = (workMinutes: number) => Math.floor(creditedHolidayMinutes(workMinutes) * SUBSTITUTE_RATE);

const capNote = (workMinutes: number) => (workMinutes > HOLIDAY_CREDIT_CAP ? '8시간까지 인정' : '');

export const workDateOf = (doc: DocLike) => {
  const d = String(doc.fieldValues?.[isPlanDoc(doc) ? 'planDate' : 'workDate'] ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
};

const hoursToMinutes = (value: unknown) => {
  const hours = Number(value);
  return Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : 0;
};

/** 휴일근로 문서 — 서식이 휴일근로이고 근무 구분이 휴일(값이 없으면 근무일이 주말). 사전 신청서는 작성 화면이 주말·공휴일만 받는다. */
export function isHolidayWorkDoc(doc: DocLike): boolean {
  if (isPlanDoc(doc)) return workDateOf(doc) !== '';
  // 시트 서식은 서식 코드가 달라도 연동 유형(__link)이 휴일근무면 휴일근로 문서다
  if (!HOLIDAY_WORK_DOC_TYPES.includes(docLinkType(doc))) return false;
  const kind = String(doc.fieldValues?.workKind ?? '').trim();
  if (kind) return kind === '휴일';
  const date = workDateOf(doc);
  if (!date) return false;
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * 휴일근로 분 — 출근~퇴근(퇴근이 이르면 자정 넘김) − 휴게시간과 겹친 분.
 * 시각이 없는 예전 문서는 근무 시간(시간) 칸 × 60. 사전 신청서는 예정 근무 시간(시간) 칸 × 60.
 */
export function holidayWorkMinutes(doc: DocLike, policy: BreakPolicy): number {
  if (isPlanDoc(doc)) return Math.min(hoursToMinutes(doc.fieldValues?.planHours), 24 * 60);
  const start = clockOf(doc.fieldValues?.workStart);
  const end = clockOf(doc.fieldValues?.workEnd);
  if (!start || !end) {
    if (doc.fieldValues?.workStart || doc.fieldValues?.workEnd) return 0;
    return hoursToMinutes(doc.fieldValues?.workHours);
  }
  const from = toMin(start);
  const to = toMin(end) + (toMin(end) < from ? 1440 : 0);
  const overlap = Math.min(to, toMin(policy.breakEndTime)) - Math.max(from, toMin(policy.breakStartTime));
  return Math.max(0, to - from - Math.max(0, overlap));
}

const plusOneYear = (date: string) => {
  const [y, m, d] = date.split('-');
  return m === '02' && d === '29' ? `${Number(y) + 1}-02-28` : `${Number(y) + 1}-${m}-${d}`;
};

/**
 * 결재 완료 휴일근로 문서의 지급 줄(사후 신청서). 지급할 것이 없으면 null.
 * 사전 신청서는 결재 완료 때 주지 않는다 — 근무 뒤 실제 근태로([[actualGrantEntryOf]]).
 */
export function grantEntryOf(doc: DocLike, policy: BreakPolicy, now: string): SubstituteLedgerEntry | null {
  if (doc.status !== '완료' || !isHolidayWorkDoc(doc) || isPlanDoc(doc)) return null;
  const workDate = workDateOf(doc);
  const workMinutes = holidayWorkMinutes(doc, policy);
  const minutes = substituteGrantMinutes(workMinutes);
  if (!workDate || minutes <= 0) return null;
  return {
    id: `SHL-G-${doc.id}`,
    userId: doc.drafterId,
    kind: 'GRANT',
    minutes,
    sourceDocId: doc.id,
    sourceDocNo: doc.docNo ?? '',
    workDate,
    expiresOn: plusOneYear(workDate),
    workMinutes,
    createdAt: now,
    createdBy: '시스템',
    note: capNote(workMinutes),
  };
}

/** 사전 신청서 실제 근무 지급 줄의 비고 — '사전 신청 · 실제 근무 9시간(8시간까지 인정)' */
export const actualGrantNote = (workMinutes: number) =>
  `사전 신청 · 실제 근무 ${formatMinutes(workMinutes)}${workMinutes > HOLIDAY_CREDIT_CAP ? '(8시간까지 인정)' : ''}`;

/**
 * 사전 신청서 — 근무일이 지난 뒤 근태의 실제 근로 분으로 지급하는 줄. 지급할 것이 없으면 null.
 * 서버 함수(substitute-grant)와 관리자 수동 지급이 같은 규칙을 쓴다.
 */
export function actualGrantEntryOf(
  doc: DocLike,
  actualMinutes: number,
  now: string,
  opts: { by?: string; note?: string } = {},
): SubstituteLedgerEntry | null {
  if (!isPlanDoc(doc)) return null;
  const workDate = workDateOf(doc);
  const minutes = substituteGrantMinutes(actualMinutes);
  if (!workDate || minutes <= 0) return null;
  return {
    id: `SHL-G-${doc.id}`,
    userId: doc.drafterId,
    kind: 'GRANT',
    minutes,
    sourceDocId: doc.id,
    sourceDocNo: doc.docNo ?? '',
    workDate,
    expiresOn: plusOneYear(workDate),
    workMinutes: Math.max(0, Math.round(actualMinutes)),
    createdAt: now,
    createdBy: opts.by ?? '시스템',
    note: opts.note ?? actualGrantNote(actualMinutes),
  };
}

/**
 * 예전 규칙(예정 시간)으로 이미 지급된 사전 신청 건 — 실제 근로 분으로 다시 셈한 값과의 차이를 조정 줄로.
 * 차이가 0 이어도 줄을 남긴다(이미 맞춰 봤다는 표시).
 */
export function adjustEntryOf(grant: SubstituteLedgerEntry, actualMinutes: number, now: string, by = '시스템'): SubstituteLedgerEntry {
  return {
    ...grant,
    id: `SHL-A-${grant.sourceDocId}`,
    kind: 'ADJUST',
    minutes: substituteGrantMinutes(actualMinutes) - grant.minutes,
    workMinutes: Math.max(0, Math.round(actualMinutes)),
    createdAt: now,
    createdBy: by,
    note: `실제 근무 ${formatMinutes(actualMinutes)}로 조정${actualMinutes > HOLIDAY_CREDIT_CAP ? '(8시간까지 인정)' : ''}`,
  };
}

/** 사전 신청서 지급 상태 — 지급 대기(근무 전·근태 기다림)인지, 끝났는지 */
export type PlanGrantState = 'BEFORE_WORK' | 'WAITING' | 'GRANTED' | 'CANCELLED';

/**
 * 결재 완료된 사전 신청서의 지급 상태.
 * - GRANTED: 실제 근무로 지급됨, 또는 예전 규칙 지급에 조정까지 끝남, 또는 같은 날 다른 문서로 지급됨
 * - BEFORE_WORK: 근무일이 오늘이거나 아직 안 옴
 * - WAITING: 근무일이 지났는데 아직 지급 안 됨(다음 날 아침 서버가 주거나, 근태가 없어 관리자가 처리)
 */
export function planGrantStateOf(doc: DocLike, ledger: readonly SubstituteLedgerEntry[], today: string): PlanGrantState {
  if (doc.status === '취소완료') return 'CANCELLED';
  const ids = new Set(ledger.map((e) => e.id));
  if (ids.has(`SHL-R-${doc.id}`)) return 'CANCELLED';
  const grant = ledger.find((e) => e.id === `SHL-G-${doc.id}`);
  if (grant && (grant.note !== PLAN_ESTIMATE_NOTE || ids.has(`SHL-A-${doc.id}`))) return 'GRANTED';
  const workDate = workDateOf(doc);
  const sameDay = ledger.some(
    (e) => e.kind === 'GRANT' && e.sourceDocId !== doc.id && e.userId === doc.drafterId && e.workDate === workDate && !ids.has(`SHL-R-${e.sourceDocId}`),
  );
  if (sameDay) return 'GRANTED';
  if (!workDate || workDate >= today) return 'BEFORE_WORK';
  return 'WAITING';
}

/** 결재 완료 사전 신청서 중 아직 지급되지 않은 것 — 근무 전 포함. 휴가 원장의 '지급 대기' 줄·관리자 목록에 쓴다 */
export function pendingPlanDocs<T extends DocLike>(docs: readonly T[], ledger: readonly SubstituteLedgerEntry[], today: string) {
  return docs
    .filter((d) => (d.status === '완료' || d.status === '시행대기') && isPlanDoc(d) && workDateOf(d) !== '')
    .map((doc) => ({ doc, workDate: workDateOf(doc), state: planGrantStateOf(doc, ledger, today) }))
    .filter((p): p is { doc: T; workDate: string; state: 'BEFORE_WORK' | 'WAITING' } => p.state === 'BEFORE_WORK' || p.state === 'WAITING')
    .sort((a, b) => a.workDate.localeCompare(b.workDate));
}

/** 취소완료된 문서의 차감 줄 — 지급(+조정)과 같은 분을 음수로. */
export function revokeEntryOf(grant: SubstituteLedgerEntry, now: string, adjustMin = 0): SubstituteLedgerEntry {
  return {
    ...grant,
    id: `SHL-R-${grant.sourceDocId}`,
    kind: 'REVOKE',
    minutes: -Math.max(0, Math.abs(grant.minutes) + adjustMin),
    createdAt: now,
    note: '휴일근로 취소',
  };
}

/** 같은 근거 문서의 조정 분 합 */
export const adjustMinutesOf = (ledger: readonly SubstituteLedgerEntry[], docId: string) =>
  ledger.filter((e) => e.kind === 'ADJUST' && e.sourceDocId === docId).reduce((s, e) => s + e.minutes, 0);

/**
 * 원장에 빠진 줄 — 완료 문서인데 지급이 없으면 지급, 취소완료 문서인데 지급만 있고 차감이 없으면 차감.
 * 같은 사람·같은 근무일에 살아 있는(취소되지 않은) 지급이 다른 문서로 이미 있으면 지급하지 않는다(사전·사후 신청서를 둘 다 낸 날).
 */
export function missingLedgerEntries(docs: readonly DocLike[], ledger: readonly SubstituteLedgerEntry[], policy: BreakPolicy, now: string): SubstituteLedgerEntry[] {
  const ids = new Set(ledger.map((e) => e.id));
  const dayKey = (e: Pick<SubstituteLedgerEntry, 'userId' | 'workDate'>) => `${e.userId}|${e.workDate}`;
  // 이번에 취소완료로 넘어온 문서의 지급은 곧 차감되므로 살아 있는 지급으로 세지 않는다
  const cancelled = new Set(docs.filter((d) => d.status === '취소완료').map((d) => d.id));
  const alive = (e: SubstituteLedgerEntry) => e.kind === 'GRANT' && !ids.has(`SHL-R-${e.sourceDocId}`) && !cancelled.has(e.sourceDocId);
  const grantedDays = new Set(ledger.filter(alive).map(dayKey));
  const out: SubstituteLedgerEntry[] = [];
  for (const doc of docs) {
    if (doc.status === '완료') {
      const g = grantEntryOf(doc, policy, now);
      if (!g || ids.has(g.id) || grantedDays.has(dayKey(g))) continue;
      grantedDays.add(dayKey(g));
      out.push(g);
    } else if (doc.status === '취소완료') {
      const grant = ledger.find((e) => e.id === `SHL-G-${doc.id}`);
      if (grant && !ids.has(`SHL-R-${doc.id}`)) out.push(revokeEntryOf(grant, now, adjustMinutesOf(ledger, doc.id)));
    }
  }
  return out;
}

/** 대체휴무 휴가 사용 분 — 종일 1 = 480, 반차 0.5 = 240, 반반차 0.25 = 120. */
export function substituteUseMinutes(days: number): number {
  return Math.round(days * DAY_MIN);
}

export interface SubstituteDetail {
  entry: SubstituteLedgerEntry;
  /** 지급 분(조정 반영, 취소 전) — 화면의 '+N' */
  grantedMin: number;
  /** 인정 근로 분의 근거 — 조정이 있으면 그 실제 근로 분 */
  workMin: number;
  netMin: number;
  usedMin: number;
  pendingMin: number;
  status: 'USED' | 'AVAILABLE' | 'EXPIRED' | 'REVOKED';
}

export interface SubstituteSummary {
  totalMin: number;
  usedMin: number;
  pendingMin: number;
  remainingMin: number;
  expiringSoonCount: number;
  /** 근거 문서별(지급 줄 기준), 최근 근무일 먼저 */
  detailList: SubstituteDetail[];
}

/** 원장과 사용 분으로 잔여 계산 — 근무일 오래된 지급부터 쓴다(선입선출). 만료·취소된 지급은 빼고 센다. */
export function allocateSubstitute(entries: readonly SubstituteLedgerEntry[], usedMin: number, pendingMin: number, refDate: string): SubstituteSummary {
  const grants = entries.filter((e) => e.kind === 'GRANT');
  const revokedBy = new Map<string, number>();
  const adjusted = new Map<string, SubstituteLedgerEntry[]>();
  // 차감(REVOKE)·조정(ADJUST)은 같은 근거 문서의 지급에 더한다
  for (const e of entries) {
    if (e.kind === 'GRANT') continue;
    revokedBy.set(e.sourceDocId, (revokedBy.get(e.sourceDocId) ?? 0) + e.minutes);
    if (e.kind === 'ADJUST') adjusted.set(e.sourceDocId, [...(adjusted.get(e.sourceDocId) ?? []), e]);
  }

  const soon = new Date(`${refDate}T00:00:00Z`);
  soon.setUTCDate(soon.getUTCDate() + 30);
  const soonStr = soon.toISOString().slice(0, 10);

  let leftUsed = usedMin;
  let leftPending = pendingMin;
  const details = [...grants]
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id.localeCompare(b.id))
    .map((entry): SubstituteDetail => {
      const adj = adjusted.get(entry.sourceDocId) ?? [];
      const grantedMin = Math.max(0, entry.minutes + adj.reduce((s, e) => s + e.minutes, 0));
      const workMin = adj.length ? adj[adj.length - 1].workMinutes : entry.workMinutes;
      const base = { entry, grantedMin, workMin };
      const netMin = Math.max(0, entry.minutes + (revokedBy.get(entry.sourceDocId) ?? 0));
      if (netMin === 0) return { ...base, netMin, usedMin: 0, pendingMin: 0, status: 'REVOKED' };
      if (entry.expiresOn && entry.expiresOn < refDate) return { ...base, netMin, usedMin: 0, pendingMin: 0, status: 'EXPIRED' };
      const u = Math.min(netMin, leftUsed);
      leftUsed -= u;
      const p = Math.min(netMin - u, leftPending);
      leftPending -= p;
      return { ...base, netMin, usedMin: u, pendingMin: p, status: u >= netMin ? 'USED' : 'AVAILABLE' };
    });

  const active = details.filter((d) => d.status === 'USED' || d.status === 'AVAILABLE');
  const totalMin = active.reduce((s, d) => s + d.netMin, 0);
  const used = active.reduce((s, d) => s + d.usedMin, 0);
  const pending = active.reduce((s, d) => s + d.pendingMin, 0);
  return {
    totalMin,
    usedMin: used,
    pendingMin: pending,
    remainingMin: Math.max(0, totalMin - used - pending),
    expiringSoonCount: active.filter((d) => d.usedMin + d.pendingMin < d.netMin && d.entry.expiresOn <= soonStr && d.entry.expiresOn >= refDate).length,
    detailList: details.reverse(),
  };
}

/** 분 → 'N시간 M분'. */
export function formatMinutes(min: number): string {
  const sign = min < 0 ? '-' : '';
  const a = Math.abs(Math.round(min));
  const h = Math.floor(a / 60);
  const m = a % 60;
  if (h && m) return `${sign}${h}시간 ${m}분`;
  if (m) return `${sign}${m}분`;
  return `${sign}${h}시간`;
}

/** 대체휴무 지급 알림 제목 — 처음 접속 때 창으로 띄우는 기준(서버 함수 substitute-grant 와 같음) */
export const SUBSTITUTE_GRANT_NOTICE_TITLE = '대체휴무 지급';

const monthDay = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** 지급·조정 알림 본문 — 서버 함수(substitute-grant/src/grant.js)와 같은 문장 */
export function substituteGrantNoticeText(entry: Pick<SubstituteLedgerEntry, 'kind' | 'workDate' | 'minutes' | 'workMinutes'>): string {
  const actual = entry.workMinutes;
  if (entry.kind === 'ADJUST') {
    return `${monthDay(entry.workDate)} 휴일근무 실제 ${formatMinutes(actual)} 기준으로 대체휴무를 ${entry.minutes > 0 ? '+' : ''}${formatMinutes(entry.minutes)} 조정했습니다.`;
  }
  return `${monthDay(entry.workDate)} 휴일근무 실제 ${formatMinutes(actual)}${actual > HOLIDAY_CREDIT_CAP ? '(8시간까지 인정)' : ''} → 대체휴무 ${formatMinutes(entry.minutes)}이 지급되었습니다.`;
}
