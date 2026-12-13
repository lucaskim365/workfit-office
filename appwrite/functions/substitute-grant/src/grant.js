/**
 * 휴일근무 사전 신청서 → 실제 근태로 대체휴무 지급 — 순수 계산(DB 없음).
 * 규칙은 앱의 src/domain/leave/substituteLedger.ts 와 같아야 한다(상한·배율·줄 id·비고). 바꿀 때 두 곳 다.
 * 설계: docs/superpowers/specs/2026-12-11-holiday-work-actual-substitute-design.md
 */

export const SUBSTITUTE_RATE = 1.5;
/** 휴일근로 인정 상한(분) — 넘긴 분은 주지 않는다 */
export const HOLIDAY_CREDIT_CAP = 480;
export const PLAN_DOC_TYPE = '휴일근무사전';
/** 예전 규칙(결재 완료 때 예정 시간으로 지급)으로 들어간 줄의 비고 */
export const PLAN_ESTIMATE_NOTE = '사전 신청(예정 근무 시간)';
export const NOTIFY_TITLE = '대체휴무 지급';

export const linkTypeOf = (doc) => {
  const link = doc.fieldValues?.__link;
  return typeof link === 'string' && link ? link : doc.docType;
};
export const isPlanDoc = (doc) => linkTypeOf(doc) === PLAN_DOC_TYPE;

export const planDateOf = (doc) => {
  const d = String(doc.fieldValues?.planDate ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
};

export const creditedMinutes = (min) => Math.min(Math.max(0, Math.round(min)), HOLIDAY_CREDIT_CAP);
export const grantMinutes = (min) => Math.floor(creditedMinutes(min) * SUBSTITUTE_RATE);

export function formatMinutes(min) {
  const sign = min < 0 ? '-' : '';
  const a = Math.abs(Math.round(min));
  const h = Math.floor(a / 60);
  const m = a % 60;
  if (h && m) return `${sign}${h}시간 ${m}분`;
  if (m) return `${sign}${m}분`;
  return `${sign}${h}시간`;
}

const capped = (min) => (min > HOLIDAY_CREDIT_CAP ? '(8시간까지 인정)' : '');

const plusOneYear = (date) => {
  const [y, m, d] = date.split('-');
  return m === '02' && d === '29' ? `${Number(y) + 1}-02-28` : `${Number(y) + 1}-${m}-${d}`;
};

/** 한국 날짜 'YYYY-MM-DD' */
export const kstDate = (now) => new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 'M/D' */
const md = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/**
 * 근태 한 줄 → 실제 근로 분. 출근·퇴근이 모두 있어야 한다(아직 퇴근 기록이 없으면 null — 다음 날 다시 본다).
 * totalMin 은 CAPS 가 휴게시간을 뺀 근로 분이다.
 */
export function actualMinutesOf(att) {
  if (!att || !att.inAt || !att.outAt) return null;
  const n = Number(att.totalMin);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/**
 * 오늘 넣을 원장 줄과 알림을 정한다.
 * @param {object} p
 * @param {Array} p.docs 결재 완료(완료·시행대기) 문서 — fieldValues 포함, 사전 신청서 아닌 것은 거른다
 * @param {Array} p.ledger 원장 전체
 * @param {(doc) => number|null} p.actualOf 그 문서 근무일의 실제 근로 분(근태 없으면 null)
 * @param {Date} p.now
 * @returns {{ entries: object[], notices: {entryId, userId, title, text}[], waiting: {docId, reason}[] }}
 */
export function planGrants({ docs, ledger, actualOf, now }) {
  const today = kstDate(now);
  const stamp = now.toISOString();
  const ids = new Set(ledger.map((e) => e.id));
  const aliveGrant = (e) => e.kind === 'GRANT' && !ids.has(`SHL-R-${e.sourceDocId}`);
  const grantedDays = new Set(ledger.filter(aliveGrant).map((e) => `${e.userId}|${e.workDate}`));

  const entries = [];
  const notices = [];
  const waiting = [];
  const sorted = docs.filter(isPlanDoc).sort((a, b) => planDateOf(a).localeCompare(planDateOf(b)) || String(a.id).localeCompare(String(b.id)));
  for (const doc of sorted) {
    const workDate = planDateOf(doc);
    // 근무 다음 날부터
    if (!workDate || workDate >= today) continue;
    if (ids.has(`SHL-R-${doc.id}`)) continue;
    const grant = ledger.find((e) => e.id === `SHL-G-${doc.id}`);
    const day = `${doc.drafterId}|${workDate}`;

    if (grant) {
      // 예전 규칙으로 예정 시간 지급 — 실제 근태로 차이만 조정
      if (grant.note !== PLAN_ESTIMATE_NOTE || ids.has(`SHL-A-${doc.id}`)) continue;
      const actual = actualOf(doc);
      if (actual == null) {
        waiting.push({ docId: doc.id, reason: 'no_attendance' });
        continue;
      }
      const minutes = grantMinutes(actual) - grant.minutes;
      entries.push({
        ...grant,
        id: `SHL-A-${doc.id}`,
        kind: 'ADJUST',
        minutes,
        workMinutes: Math.round(actual),
        createdAt: stamp,
        createdBy: '시스템',
        note: `실제 근무 ${formatMinutes(actual)}로 조정${capped(actual)}`,
      });
      if (minutes !== 0) {
        notices.push({
          entryId: `SHL-A-${doc.id}`,
          userId: doc.drafterId,
          title: NOTIFY_TITLE,
          text: `${md(workDate)} 휴일근무 실제 ${formatMinutes(actual)} 기준으로 대체휴무를 ${minutes > 0 ? '+' : ''}${formatMinutes(minutes)} 조정했습니다.`,
        });
      }
      continue;
    }

    // 같은 사람·같은 근무일에 다른 문서(사후 신청서)로 이미 지급됨
    if (grantedDays.has(day)) continue;

    const actual = actualOf(doc);
    if (actual == null) {
      waiting.push({ docId: doc.id, reason: 'no_attendance' });
      continue;
    }
    const minutes = grantMinutes(actual);
    if (minutes <= 0) continue;
    entries.push({
      id: `SHL-G-${doc.id}`,
      userId: doc.drafterId,
      kind: 'GRANT',
      minutes,
      sourceDocId: doc.id,
      sourceDocNo: doc.docNo ?? '',
      workDate,
      expiresOn: plusOneYear(workDate),
      workMinutes: Math.round(actual),
      createdAt: stamp,
      createdBy: '시스템',
      note: `사전 신청 · 실제 근무 ${formatMinutes(actual)}${capped(actual)}`,
    });
    grantedDays.add(day);
    notices.push({
      entryId: `SHL-G-${doc.id}`,
      userId: doc.drafterId,
      title: NOTIFY_TITLE,
      text: `${md(workDate)} 휴일근무 실제 ${formatMinutes(actual)}${capped(actual)} → 대체휴무 ${formatMinutes(minutes)}이 지급되었습니다.`,
    });
  }
  return { entries, notices, waiting };
}
