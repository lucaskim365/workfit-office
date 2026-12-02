import { Functions } from 'appwrite';
import { client } from '@/shared/lib/appwrite';
import { getWiddyToken } from '@/data/widdyChat/widdyAuth';
import { requestRelogin } from '@/shared/lib/relogin';

/**
 * 공휴일 동기화 Function(`holiday-sync`) 호출 — "지금 동기화" 버튼.
 * 신원은 로그인 때 받은 서명 토큰으로만 전달한다. 천문연 인증키는 Function에만 있다.
 */
const FUNCTION_ID = (import.meta.env?.VITE_HOLIDAY_SYNC_FUNCTION_ID as string | undefined) || 'holiday-sync';

export const SYNC_FAILED = '동기화에 실패했어요. 잠시 뒤 다시 시도해 주세요.';

export interface HolidaySyncResult {
  ok: boolean;
  years: Array<{ year: string; count: number; ok: boolean }>;
}

export async function syncPublicHolidays(year?: string): Promise<HolidaySyncResult> {
  if (!client) throw new Error(SYNC_FAILED);
  const token = getWiddyToken();
  if (!token) {
    requestRelogin();
    throw new Error(SYNC_FAILED);
  }
  let raw = '';
  let status = 0;
  try {
    const execution = await new Functions(client).createExecution(FUNCTION_ID, JSON.stringify({ token, year }), false);
    raw = execution.responseBody ?? '';
    status = execution.responseStatusCode ?? 0;
  } catch {
    throw new Error(SYNC_FAILED);
  }
  if (status === 401) requestRelogin();
  let parsed: HolidaySyncResult | null = null;
  try {
    parsed = JSON.parse(raw) as HolidaySyncResult;
  } catch {
    parsed = null;
  }
  if (!parsed || !Array.isArray(parsed.years) || !parsed.ok) throw new Error(SYNC_FAILED);
  return parsed;
}
