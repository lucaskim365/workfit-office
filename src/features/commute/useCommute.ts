import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { commuteRepo } from '@/data/commute/commute.repo';

/**
 * 근태 화면을 열 때 필요한 것을 요청 하나로 받아, 아래 각 조회의 캐시에 채워 둔다.
 *
 * 화면이 viewer·employees·month·month-all 을 따로 부르면 요청 4~5개가 동시에 서버를 붙잡고 기다려
 * 함수가 DB 를 읽을 서버 작업자가 모자라 30초씩 멈췄다(caps-ingest 'bootstrap' 주석). 이걸 먼저 부르고,
 * 끝나면(isSettled) 각 조회를 켠다 — 캐시가 채워져 있어 각 조회는 서버에 다시 묻지 않는다.
 * 끝내 실패하면 각 조회가 따로 받는다. 다시 묻는 규칙은 근태 조회 공통이다(app/queryDefaults commuteRetry).
 */
export function useCommuteBootstrap(month: string, includeAll: boolean) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['commute', 'bootstrap', month, includeAll],
    queryFn: async () => {
      const b = await commuteRepo.bootstrap(month, includeAll);
      qc.setQueryData(['commute', 'viewer'], b.viewer);
      qc.setQueryData(['commute', 'employees'], b.employees);
      if (b.viewer.empId !== null && b.myMonth) qc.setQueryData(['commute', 'month', b.viewer.empId, month], b.myMonth);
      if (b.monthAll) qc.setQueryData(['commute', 'month-all', month], b.monthAll);
      return true;
    },
    staleTime: COMMUTE_REFETCH_INTERVAL_MS,
  });
  return { isSettled: query.isSuccess || query.isError };
}

interface CommuteQueryOptions {
  /** false 면 아직 묻지 않는다(useCommuteBootstrap 이 끝나기를 기다릴 때). 기본 true */
  enabled?: boolean;
}

/**
 * 내 열람 범위. 화면 구성(탭 노출·범위 표기)이 여기 달려 있어 먼저 온다.
 * 로그인 세션 안에서는 안 바뀌는 값이라 길게 캐시한다.
 */
export function useCommuteViewer({ enabled = true }: CommuteQueryOptions = {}) {
  return useQuery({
    queryKey: ['commute', 'viewer'],
    queryFn: () => commuteRepo.viewerScope(),
    enabled,
    staleTime: 10 * 60_000,
  });
}

/** 근태 조회 훅 — 읽기 전용이라 mutation이 없다. */
export function useCommuteEmployees({ enabled = true }: CommuteQueryOptions = {}) {
  return useQuery({
    queryKey: ['commute', 'employees'],
    queryFn: () => commuteRepo.listEmployees(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

const COMMUTE_REFETCH_INTERVAL_MS = 5 * 60_000; // 5분 주기 자동 갱신

export function useCommuteMonth(empId: number | null, month: string, { enabled = true }: CommuteQueryOptions = {}) {
  return useQuery({
    queryKey: ['commute', 'month', empId, month],
    queryFn: () => commuteRepo.listMonth(empId as number, month),
    enabled: enabled && empId !== null,
    staleTime: COMMUTE_REFETCH_INTERVAL_MS,
    refetchInterval: COMMUTE_REFETCH_INTERVAL_MS,
  });
}

/** 하루치 전 직원. 일별 현황 화면이 쓴다. */
export function useCommuteDay(date: string | null) {
  return useQuery({
    queryKey: ['commute', 'day', date],
    queryFn: () => commuteRepo.listDay(date as string),
    enabled: date !== null,
    staleTime: COMMUTE_REFETCH_INTERVAL_MS,
    refetchInterval: COMMUTE_REFETCH_INTERVAL_MS,
  });
}

/** 한 달치 전 직원. 월별 집계 화면이 쓴다. */
export function useCommuteMonthAll(month: string | null, { enabled = true }: CommuteQueryOptions = {}) {
  return useQuery({
    queryKey: ['commute', 'month-all', month],
    queryFn: () => commuteRepo.listMonthAll(month as string),
    enabled: enabled && month !== null,
    staleTime: COMMUTE_REFETCH_INTERVAL_MS,
    refetchInterval: COMMUTE_REFETCH_INTERVAL_MS,
  });
}

/**
 * 근태를 끝내 받지 못했는가 — 받아 둔 값 없이 실패로 끝난 조회가 있고, 지금 다시 받는 중이 아닐 때.
 * 화면이 "기록 없음"과 "못 불러옴"을 구분해 보여 주는 데 쓴다. retry 는 화면에 걸린 근태 조회를 다시 받는다.
 */
export function useCommuteLoadFailure() {
  const qc = useQueryClient();
  const fetching = useIsFetching({ queryKey: ['commute'] });
  const failed =
    fetching === 0 &&
    qc
      .getQueryCache()
      .findAll({ queryKey: ['commute'], type: 'active' })
      // 한 번에 받기(bootstrap)는 실패해도 각 조회가 대신 받는다 — 각 조회의 결과로 판단한다
      .some((q) => q.queryKey[1] !== 'bootstrap' && q.state.status === 'error' && q.state.data === undefined);
  return { failed, retry: () => void qc.refetchQueries({ queryKey: ['commute'], type: 'active' }) };
}
