/**
 * 한국천문연구원 특일 정보 API(공공데이터포털) — 응답 해석과 동기화 계획. 순수 함수(네트워크·DB 없음).
 * 설계: docs/superpowers/specs/2026-11-30-holiday-kasi-sync-design.md §5
 *
 * 응답의 알려진 특성:
 * - 항목이 1개면 `item`이 배열이 아니라 객체, 0개면 `items`가 빈 문자열.
 * - `locdate`는 숫자(20260101)로 온다.
 * - 인증키 오류 등은 `_type=json`이어도 XML 본문으로 온다.
 */

const ENDPOINT = 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo';
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export class KasiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'KasiError';
    this.code = code;
  }
}

/** 한 달 조회 주소 */
export function kasiUrl(key, year, month) {
  const params = new URLSearchParams({
    serviceKey: key,
    solYear: String(year),
    solMonth: String(month).padStart(2, '0'),
    numOfRows: '100',
    _type: 'json',
  });
  return `${ENDPOINT}?${params.toString()}`;
}

/** 응답 본문 → 휴일 목록 [{date, name}] (isHoliday === 'Y'만) */
export function parseKasiResponse(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const reason = /<returnAuthMsg>([^<]*)</.exec(String(text))?.[1] ?? 'NOT_JSON';
    throw new KasiError(reason, `천문연 응답을 읽을 수 없습니다: ${reason}`);
  }
  const header = json?.response?.header;
  if (!header || header.resultCode !== '00') {
    const code = header?.resultCode ?? 'NO_HEADER';
    throw new KasiError(code, `천문연 응답 오류: ${code} ${header?.resultMsg ?? ''}`.trim());
  }
  const items = json.response.body?.items;
  const raw = items && typeof items === 'object' ? items.item : null;
  const list = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
  return list
    .filter((it) => it?.isHoliday === 'Y')
    .map((it) => {
      const d = String(it.locdate);
      return { date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, name: String(it.dateName ?? '').trim() };
    });
}

/** 같은 날짜를 한 건으로(이름은 ·로, 같은 이름은 한 번), ID = YYYYMMDD, 날짜순 */
export function mergeByDate(items) {
  const byDate = new Map();
  for (const { date, name } of items) {
    const names = byDate.get(date) ?? [];
    if (!names.includes(name)) names.push(name);
    byDate.set(date, names);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, names]) => ({ id: date.replace(/-/g, ''), date, name: names.join('·') }));
}

/** 한 연도 동기화 계획 — 그 연도의 기존 문서 중 이번 응답에 없는 것만 지운다 */
export function planYearSync(year, fetched, existingIds) {
  const keep = new Set(fetched.map((f) => f.id));
  return {
    upserts: fetched,
    deletes: existingIds.filter((id) => id.startsWith(String(year)) && !keep.has(id)),
  };
}

/** 대상 연도 — 한국 시간 기준 올해·내년 + (유효하면) 요청 연도 */
export function targetYears(now, requested) {
  const thisYear = new Date(now.getTime() + KST_OFFSET_MS).getUTCFullYear();
  const years = new Set([String(thisYear), String(thisYear + 1)]);
  if (typeof requested === 'string' && /^\d{4}$/.test(requested)) {
    const n = Number(requested);
    if (n >= 2000 && n <= 2100) years.add(requested);
  }
  return [...years].sort();
}
