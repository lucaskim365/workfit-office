import { NOTICE_FAIL } from './issueNotify';
import { filesBad } from './issueFiles';

/** 열린 이슈 창: id = 수정, null = 새로 (site = 미리 고를 사업). null = 이슈 창 없음 */
export type IssueWin = { id: string | null; site: string } | null;

/** 이슈를 열지 못함(다시 읽기 실패) — 알림 실패처럼 빨강 · 10초 (RI-3 새사소-2) */
export const OPEN_FAIL = '이슈를 열지 못했습니다';
/** 빨강 · 오래 보일 안내인가 — 알림 실패 · 열지 못함 · 첨부 실패 (I-4) */
export const pmMsgBad = (msg: string) => msg.includes(NOTICE_FAIL) || msg.includes(OPEN_FAIL) || filesBad(msg);

export interface IssueOpenerDeps {
  /** 지금 화면에 떠 있는 이슈 창 */
  current(): IssueWin;
  /** 화면 목록에 있는 번호인가 */
  inList(id: string): boolean;
  /** 다시 읽고 판정 (usePm.issueOpenCheck) */
  check(id: string, fresh: boolean): Promise<'open' | 'gone' | 'fail'>;
  show(w: IssueWin): void;
  say(msg: string): void;
  /** '여는 중…' 표시 (null = 끔) */
  busy(id: string | null): void;
}

/**
 * 이슈 창 여는 일 (11장 I-3, RI-3 꼭-1 · 꼭-3 [총괄 결정 12/02 ㉮]).
 * - 이슈 창이 떠 있으면 다른 번호(알림 · 주소 · 카드)로 **바꾸지 않음** — 쓰던 내용을 지키고 안내만. 창의 번호 · 입력값 · 기준표가 다른 이슈로 바뀌는 길 0.
 * - fresh(🔔 · 주소로 들어옴)거나 목록에 없는 번호면 한 번 다시 읽은 뒤 엶 — 기다리는 동안 '여는 중'.
 * - 마지막 요청만 유효: 기다리는 사이 다른 이슈를 열거나(open) 다른 창을 열면(stop) 늦게 끝난 다시 읽기는 아무것도 안 함.
 */
export function issueOpener(dep: IssueOpenerDeps) {
  let seq = 0;
  const stop = () => { seq++; dep.busy(null); };
  const open = (id: string | null, site = '', fresh = false): Promise<void> | void => {
    const cur = dep.current();
    if (cur) {
      if (!fresh && cur.id === id) return;
      dep.say(fresh ? `${id ?? '새'} 이슈 알림이 왔습니다 — 지금 창을 닫은 뒤 다시 눌러 주세요` : `${id ?? '새'} 이슈를 열려면 지금 이슈 창을 먼저 닫아 주세요`);
      return;
    }
    const my = ++seq;
    if (!id || (!fresh && dep.inList(id))) { dep.busy(null); dep.show({ id, site }); return; }
    dep.busy(id);
    return dep.check(id, fresh).then((r) => {
      if (my !== seq) return; // 그 사이 다른 요청 · 다른 창 → 늦게 끝난 읽기는 창을 바꾸지 않음
      dep.busy(null);
      if (dep.current()) return;
      if (r === 'open') { dep.show({ id, site }); return; }
      dep.say(r === 'gone' ? `${id} 이슈를 찾을 수 없습니다 — 지워졌거나 없는 번호입니다` : `${id} ${OPEN_FAIL} — 연결을 확인하고 다시 눌러 주세요`);
    });
  };
  return { open, stop };
}
