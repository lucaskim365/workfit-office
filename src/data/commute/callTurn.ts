/**
 * 호출을 한 번에 하나씩 보내는 줄.
 *
 * 근태 Function 은 응답할 때까지 서버 작업자를 붙잡는다(caps-ingest 'bootstrap' 주석). 한 화면이 여러 건을
 * 동시에 보내면 그만큼 작업자를 묶어 서버 전체가 30초씩 멈출 수 있어, 앞 호출이 끝난 뒤에 다음 것을 보낸다.
 *
 * 앞 호출이 서버가 막혀 실패하면(시간 초과) 그때 줄 서 있던 호출은 보내지 않고 같은 오류로 끝낸다 —
 * 막힌 서버에 이어서 보내면 한 건마다 다시 한도까지 붙잡는다. 그 뒤에 새로 들어온 호출은 정상으로 보낸다.
 */
export function createCallTurn(isStuck: (error: unknown) => boolean) {
  let tail: Promise<void> = Promise.resolve();
  let lastTicket = 0;
  /** 이 번호까지는 보내지 않는다 */
  let skipUpTo = 0;
  let skipError: unknown;

  return function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const ticket = ++lastTicket;
    const result = tail.then(async () => {
      if (ticket <= skipUpTo) throw skipError;
      try {
        return await run();
      } catch (error) {
        if (isStuck(error)) {
          skipUpTo = lastTicket;
          skipError = error;
        }
        throw error;
      }
    });
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}
