/**
 * 서버 시계 맞추기 — 이 기기 시계가 서버와 얼마나 다른지 재서, 서버 기준 "지금"을 준다.
 *
 * 왜: 메신저는 보낸 시각(at)을 보낸 사람 기기 시계로 찍고 그 순서로 줄을 세운다. 기기 시계가 몇 초만 달라도
 * 거의 동시에 주고받은 메시지의 순서가 뒤집힌다(질문이 답 아래로). 모든 기기가 서버 기준 시각을 찍으면 순서가 맞는다.
 *
 * 어떻게: 서버에 문서를 쓰면 응답에 서버가 쓴 시각이 온다. 요청을 보낸 때와 받은 때의 가운데를 그 시각과 견주어
 * 차이를 잰다. 오차는 왕복 시간의 절반 이하라, 가장 빨랐던 응답의 값을 쓴다.
 * 재는 곳: 문서를 새로 만들 때(appwrite.ts — 메시지 보내기 등)와 1분마다 보내는 접속 신호(PresenceProvider).
 * ⚠ 서버가 방금 쓴 시각만 넘길 것 — 값이 안 바뀐 저장의 $updatedAt 은 옛 시각이라 차이를 크게 잘못 잰다.
 * 아직 한 번도 못 쟀으면 차이 0(기기 시계 그대로).
 */
import { localIsoOf } from './datetime';

interface Sample {
  /** 왕복 시간(ms) — 작을수록 정확 */
  rtt: number;
  /** 서버 − 기기 (ms) */
  offset: number;
}

/** 최근 몇 번의 값만 본다 — 기기 시계가 도중에 맞춰지거나 틀어져도 따라가게 */
const KEEP = 8;
/** 이보다 오래 걸린 응답은 버린다(오차가 너무 크다) */
const MAX_RTT_MS = 3000;

/** 시계가 바뀌었다고 볼 때 오차 범위에 더하는 여유 — 서버가 응답을 만드는 데 쓰는 시간 몫 */
const JUMP_MARGIN_MS = 100;

let samples: Sample[] = [];

/** 서버 응답 하나로 시계 차이를 잰다. serverIso: 서버가 쓴 시각, sentAt·receivedAt: 기기 시계(ms) */
export function observeServerTime(serverIso: unknown, sentAt: number, receivedAt: number): void {
  if (typeof serverIso !== 'string') return;
  const server = Date.parse(serverIso);
  const rtt = receivedAt - sentAt;
  if (Number.isNaN(server) || rtt < 0 || rtt > MAX_RTT_MS) return;
  const next: Sample = { rtt, offset: server - (sentAt + receivedAt) / 2 };
  // 잰 값의 오차는 왕복 시간의 절반까지다 — 새 값이 지금 쓰는 값과 그 범위를 넘어 다르면 기기 시계가 바뀐 것
  // (윈도우 시간 동기화 · 사용자가 시각을 고침)이라 옛 값을 버리고 새로 시작한다
  const best = bestSample();
  const moved = best !== null && Math.abs(next.offset - best.offset) > (next.rtt + best.rtt) / 2 + JUMP_MARGIN_MS;
  samples = moved ? [next] : [...samples.slice(-(KEEP - 1)), next];
}

function bestSample(): Sample | null {
  return samples.length ? samples.reduce((best, s) => (s.rtt < best.rtt ? s : best)) : null;
}

/** 서버 − 기기 (ms). 못 쟀으면 0 */
export function serverClockOffsetMs(): number {
  return Math.round(bestSample()?.offset ?? 0);
}

/** 서버 기준 지금(ms) */
export function serverNowMs(now: number = Date.now()): number {
  return now + serverClockOffsetMs();
}

/** 서버 기준 지금 — 저장 포맷(로컬 나이브 'YYYY-MM-DDTHH:mm:ss'). 여러 기기가 같은 순서로 줄 서야 하는 시각(메신저 메시지)에 쓴다 */
export function serverNowLocalIso(): string {
  return localIsoOf(serverNowMs());
}

/** 테스트용 — 잰 값을 지운다 */
export function resetServerClock(): void {
  samples = [];
}
