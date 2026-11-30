import type { Holiday, HolidayType } from '@/domain/holiday/schema';
import {
  isCutOver,
  mergeLegacyHolidays,
  toHoliday,
  type PublicHoliday,
  type PublicHolidayYear,
} from '@/domain/holiday/publicHoliday';
import { createCrudBackend } from '@/data/_backend/crudBackend';

/**
 * 공휴일 읽기 — 화면은 읽기만 한다(쓰기는 Function `holiday-sync`).
 * 설계: docs/superpowers/specs/2026-11-30-holiday-kasi-sync-design.md
 *
 * - 천문연에서 한 번이라도 동기화된 연도가 있으면 새 표(`publicHolidays`)만 읽는다.
 * - 그 전에는 예전 표(`holidays`)를 날짜당 한 건으로 합쳐 읽는다(중복 표시 방지). 예전 표는 건드리지 않는다.
 */

/** 근태 계산(`domain/commute/engine.ts`)이 DB 로드 전에 쓰는 캐시 */
const STORAGE_KEY = 'workfit_holidays_v2';
/** 전환 전, 연도 없이 조회할 때 펼치는 범위(예전과 같음) */
const LEGACY_ALL_YEARS = ['2025', '2026', '2027'];

export interface HolidayRepoDeps {
  loadLegacy(): Promise<Holiday[]>;
  loadPublic(): Promise<PublicHoliday[]>;
  loadYears(): Promise<PublicHolidayYear[]>;
}

export function createHolidayRepo(deps: HolidayRepoDeps) {
  const yearStatuses = async (): Promise<PublicHolidayYear[]> => {
    try {
      return await deps.loadYears();
    } catch (e) {
      console.warn('[holidayRepo] 공휴일 연도 상태를 읽지 못함:', e);
      return [];
    }
  };

  const loadPublicSafe = async (): Promise<PublicHoliday[] | null> => {
    try {
      return await deps.loadPublic();
    } catch (e) {
      console.warn('[holidayRepo] 새 공휴일 표를 읽지 못함:', e);
      return null;
    }
  };

  async function list(year?: string): Promise<Holiday[]> {
    const y = year && year !== 'all' ? year : undefined;
    const years = await yearStatuses();
    const pub = isCutOver(years) ? await loadPublicSafe() : null;

    let result: Holiday[];
    if (pub) {
      result = pub
        .filter((p) => !y || p.date.startsWith(y))
        .map(toHoliday)
        .sort((a, b) => a.date.localeCompare(b.date));
    } else {
      const legacy = await deps.loadLegacy().catch((e) => {
        console.warn('[holidayRepo] 예전 공휴일 표를 읽지 못함:', e);
        return [] as Holiday[];
      });
      result = mergeLegacyHolidays(legacy, y ? [y] : LEGACY_ALL_YEARS);
    }

    // 연도 없이 조회한 결과만 캐시한다 — 마지막에 본 한 연도로 덮어써 다른 해가 비지 않게
    if (!y) {
      try {
        if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(result));
      } catch {
        // 저장 공간을 못 쓰면 캐시만 건너뛴다
      }
    }
    return result;
  }

  return { list, yearStatuses };
}

// ── 실제 Appwrite 백엔드 ─────────────────────────────────────

interface RawLegacyDoc {
  $id?: string;
  id?: string;
  name?: string;
  type?: string;
  isPaid?: boolean | null;
  recurring?: boolean;
  isRecurring?: boolean;
  memo?: string;
  date?: string | null;
  monthDay?: string;
}

const legacyBackend = createCrudBackend<Holiday>({
  coll: 'holidays',
  parse: (raw) => {
    const doc = raw as RawLegacyDoc | null;
    if (!doc) return null;
    // CAPS가 만든 반복 공휴일(md_MMDD)은 date 없이 monthDay만 있다 — 연도는 펼칠 때 바뀐다
    const date = doc.date || (doc.monthDay ? `2026-${doc.monthDay}` : '');
    if (!date) return null;
    return {
      id: doc.$id || doc.id || date,
      date,
      name: doc.name || '공휴일',
      type: (doc.type as HolidayType) || 'legal',
      isPaid: doc.isPaid == null ? true : Boolean(doc.isPaid),
      isRecurring: Boolean(doc.recurring ?? doc.isRecurring ?? false),
      memo: doc.memo || undefined,
    };
  },
  idOf: (item) => item.id,
  seed: [],
});

const publicBackend = createCrudBackend<PublicHoliday>({
  coll: 'publicHolidays',
  parse: (raw) => {
    const doc = raw as { date?: string; name?: string } | null;
    return doc?.date ? { date: doc.date, name: doc.name || '공휴일' } : null;
  },
  idOf: (item) => item.date.replace(/-/g, ''),
  seed: [],
});

const yearsBackend = createCrudBackend<PublicHolidayYear>({
  coll: 'publicHolidayYears',
  parse: (raw) => {
    const doc = raw as { year?: string; count?: number; syncedAt?: string } | null;
    return doc?.year ? { year: doc.year, count: Number(doc.count ?? 0), syncedAt: doc.syncedAt || '' } : null;
  },
  idOf: (item) => item.year,
  seed: [],
});

export const holidayRepo = createHolidayRepo({
  loadLegacy: () => legacyBackend.loadAll(),
  loadPublic: () => publicBackend.loadAll(),
  loadYears: () => yearsBackend.loadAll(),
});
