import type { QueryClient } from '@tanstack/react-query';
import { isCommuteTransient } from '@/data/commute/commuteError';

/**
 * 조직·기준 정보(부서·사용자·인명·직급·직책·겸직·역할·공휴일·공통코드)는 거의 바뀌지 않는데
 * 화면 여러 곳이 같이 쓴다. 기본 30초로 두면 화면을 옮길 때마다 한 묶음(인명 목록 하나에 6건)을 다시 받는다.
 * 5분 동안은 받아 둔 값을 쓴다 — 이 브라우저에서 고치면 저장 훅이 바로 무효화하므로 즉시 반영된다.
 * 훅에서 staleTime 을 따로 준 곳(예: 사번 채번 0)은 그 값이 우선한다.
 */
export const MASTER_STALE_MS = 5 * 60_000;

const MASTER_KEYS = ['users', 'departments', 'employeeProfiles', 'positions', 'jobTitles', 'departmentMembers', 'roleGroups', 'holidays', 'commonCodes'];

/**
 * 근태 조회 재시도 — 잠깐의 실패(서버가 바빠 빨리 돌려보냄·연결 끊김)만 세 번까지 다시 묻는다.
 * 서버가 오래 붙잡혔다 실패한 것은 다시 묻지 않는다 — 그 호출이 또 한도까지 서버를 붙잡는다(data/commute/callTurn 주석).
 */
export const COMMUTE_RETRIES = 3;
export const commuteRetry = (failureCount: number, error: unknown): boolean => failureCount < COMMUTE_RETRIES && isCommuteTransient(error);

/** 다시 묻기까지 — 1·2·4초를 기준으로 절반~1.5배 사이에서 어긋나게. 여러 화면이 같은 순간에 다시 몰리지 않는다. */
export const commuteRetryDelay = (attempt: number, random: () => number = Math.random): number =>
  Math.round(1000 * 2 ** attempt * (0.5 + random()));

export function applyQueryDefaults(client: QueryClient): void {
  for (const key of MASTER_KEYS) client.setQueryDefaults([key], { staleTime: MASTER_STALE_MS });
  client.setQueryDefaults(['commute'], { retry: commuteRetry, retryDelay: (attempt) => commuteRetryDelay(attempt) });
}
