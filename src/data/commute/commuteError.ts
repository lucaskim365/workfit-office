export class CommuteGatewayError extends Error {
  /** 서버가 오래 붙잡고도 답하지 못했다(시간 초과). 바로 끝난 실패(통신 끊김 등)와 구분한다. */
  readonly stuck: boolean;

  constructor(public readonly code: string, message: string, options: { stuck?: boolean } = {}) {
    super(message);
    this.name = 'CommuteGatewayError';
    this.stuck = options.stuck ?? false;
  }
}

/** 서버가 막혀서 난 실패인가 — 다시 보내면 또 한도까지 붙잡으므로 재시도하지 않는다. */
export const isCommuteServerStuck = (error: unknown): boolean => error instanceof CommuteGatewayError && error.stuck;

/**
 * 잠깐의 실패인가 — 다시 물으면 될 가능성이 높은 것만. 서버가 바빠 빨리 돌려보낸 것(BUSY)과 바로 끝난 연결 실패다.
 * 오래 붙잡혔다 실패한 것(stuck)·권한 없음·잘못된 요청은 다시 물어도 같거나 해롭다.
 */
export const isCommuteTransient = (error: unknown): boolean =>
  error instanceof CommuteGatewayError && !error.stuck && (error.code === 'BUSY' || error.code === 'UNAVAILABLE');
