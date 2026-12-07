import { useEffect, useRef, useState, type ReactNode } from 'react';
import { issueOpenCheck, PM_REREAD_FRESH_MS, usePmSiteMutations, useRefetchPmSnapshot, type PmDerived, type usePmMutations } from '@/features/pm/usePm';
import { usePmAccess } from '@/features/pm/usePmAccess';
import { SiteFormModal } from '../master/SiteFormModal';
import type { usePmPeople } from '../../usePmPeople';
import { TaskDetailModal } from '../wbs/TaskDetailModal';
import { IssueModal } from './IssueModal';
import { TicketDetailModal } from './TicketDetailModal';
import { IssueFormModal } from '../issue/IssueFormModal';
import { issueOpener, pmMsgBad, type IssueWin } from '@/features/pm/issueOpener';

/**
 * 업무 상세 · 티켓 발행 · 티켓 상세 창을 한곳에서 — 업무 목록·간트·일정 변동·티켓 목록이 같이 쓴다.
 * 업무 창에서 [티켓 발행] → 발행 창, 티켓 번호 → 티켓 창, 티켓 창의 업무 이름 → 업무 창.
 * 이슈 등록 · 수정 창(5단계) · 사업 등록 · 정보 수정 창(6단계)도 여기 — 여러 화면에서 그 자리에서 엶 (데모 issueNew · issueEdit · asAdd · siteNew · siteEdit).
 */
export function usePmModals({ d, people, mut, shortOf, onEditTask, onIssued }: {
  d: PmDerived | null;
  people: ReturnType<typeof usePmPeople>;
  mut: ReturnType<typeof usePmMutations>;
  shortOf: (id: string) => string;
  /** 업무 창 [수정] (업무 목록만) */
  onEditTask?: (id: string) => void;
  onIssued?: () => void;
}): { openTask: (id: string) => void; openTicket: (no: string) => void; issue: (ids: string[]) => void; openIssue: (id: string | null, site?: string, o?: { fresh?: boolean }) => void; openSite: (id: string | null, presetTpl?: string) => void; node: ReactNode } {
  const [taskId, setTaskId] = useState<string | null>(null);
  const [ticketNo, setTicketNo] = useState<string | null>(null);
  const [issueIds, setIssueIds] = useState<string[] | null>(null);
  /** 이슈 창: id = 수정, null = 새로 (site = 미리 고를 사업) */
  const [iss, setIss] = useState<IssueWin>(null);
  /** 다시 읽고 열기를 기다리는 번호 ('여는 중…', RI-3 새사소-1) */
  const [opening, setOpening] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  // 그룹웨어 알림을 못 보냈거나 이슈를 열지 못했으면 빨강 · 오래 (조용히 지나가지 않게, 11장 I-3 · RI-3 새사소-2)
  const msgBad = pmMsgBad(msg);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), msgBad ? 10000 : 3500); return () => clearTimeout(t); }, [msg, msgBad]);
  /** 사업 창: id = 수정, null = 새로 등록 (presetTpl = 템플릿으로 새 사업) */
  const [siteF, setSiteF] = useState<{ id: string | null; tpl?: string } | null>(null);
  const smut = usePmSiteMutations(people.me);
  const access = usePmAccess();
  const refetch = useRefetchPmSnapshot();
  // 떠 있는 이슈 창 (번호가 목록에서 사라지면 창도 안 뜸 — 그때는 '떠 있음' 으로 보지 않음)
  const issShown: IssueWin = iss && d && (iss.id === null || d.snap.issues.some((x) => x.id === iss.id)) ? iss : null;
  /** 여는 일(issueOpener)이 읽는 지금 값 — 늦게 끝난 다시 읽기도 지금 화면을 봄 */
  const live = useRef({ d, refetch, iss: issShown });
  useEffect(() => { live.current = { d, refetch, iss: issShown }; });
  const showIss = (w: IssueWin) => { live.current.iss = w; setIss(w); };
  /**
   * 이슈 창 열기. fresh = 🔔 · 주소로 들어옴. 화면 목록에 없는 번호(방금 남이 등록)거나 fresh 면 한 번 다시 읽은 뒤 열고('여는 중…'),
   * 다시 읽어도 없을 때만 '찾을 수 없습니다' 안내 (11장 I-3, RI-3 꼭-1 · 3-11).
   * 이슈 창이 떠 있으면 다른 번호로 바꾸지 않고 안내만 · 기다리는 사이 다른 창을 열면 늦게 끝난 읽기는 무시 (RI-3 꼭-3 [총괄 결정 12/02 ㉮])
   */
  const openIssue = (id: string | null, site = '', o: { fresh?: boolean } = {}) => {
    if (!live.current.iss) { setTaskId(null); setTicketNo(null); }
    void opener.open(id, site, !!o.fresh);
  };
  // 다시 읽고 판정 = issueOpenCheck(…refetch…). 목록에 없는 번호는 늘 새로 읽음(방금 등록된 이슈 — 꼭-1) ·
  // 목록에 있는 번호는 방금(3초 안) 읽은 목록이면 그대로 — PM 을 처음 열며 알림 주소로 들어와도 읽기 한 번 (새사소-1)
  const [opener] = useState(() => issueOpener({
    current: () => live.current.iss,
    inList: (id) => !!live.current.d?.snap.issues.some((x) => x.id === id),
    check: (id, fresh) => {
      const { d, refetch } = live.current;
      const known = !!d?.snap.issues.some((x) => x.id === id);
      return issueOpenCheck(id, d?.snap, () => refetch(known ? PM_REREAD_FRESH_MS : 0), fresh);
    },
    show: showIss,
    say: setMsg,
    busy: setOpening,
  }));
  // 다른 창을 열면 기다리던 이슈 열기는 그만 (늦게 끝나도 창을 바꾸지 않음)
  const openSite = (id: string | null, presetTpl?: string) => { opener.stop(); setTaskId(null); setTicketNo(null); setSiteF({ id, tpl: presetTpl }); };
  const openTask = (id: string) => { opener.stop(); setTicketNo(null); setTaskId(id); };
  const openTicket = (no: string) => { opener.stop(); setTaskId(null); setTicketNo(no); };
  const issue = (ids: string[]) => { opener.stop(); setTaskId(null); setIssueIds(ids); };
  const node = d && (
    <>
      {taskId && (
        <TaskDetailModal
          id={taskId}
          d={d}
          people={people}
          mut={mut}
          shortOf={shortOf}
          onClose={() => setTaskId(null)}
          onEdit={() => { const id = taskId; setTaskId(null); onEditTask?.(id); }}
          onIssue={(id) => issue([id])}
          onOpenTicket={openTicket}
        />
      )}
      {ticketNo && (
        <TicketDetailModal no={ticketNo} d={d} people={people} mut={mut} onClose={() => setTicketNo(null)} onOpenTicket={openTicket} onOpenTask={openTask} />
      )}
      {issShown && (
        // key = 이슈 번호: 창이 닫혔다 다른 이슈로 열리면 입력값 · 기준표를 새로 만듦 (앞 이슈 값으로 남의 이슈를 저장하는 길 0, RI-3 꼭-3)
        <IssueFormModal issue={issShown.id ? d.snap.issues.find((x) => x.id === issShown.id)! : null} key={issShown.id ?? 'new'} site={issShown.site} d={d} people={people} mut={mut} shortOf={shortOf}
          onDone={setMsg} onClose={() => showIss(null)} />
      )}
      {siteF && (siteF.id === null || d.snap.projects.some((x) => x.id === siteF.id)) && (
        <SiteFormModal s={siteF.id ? d.snap.projects.find((x) => x.id === siteF.id)! : null} presetTpl={siteF.tpl} d={d} people={people} mut={mut} smut={smut} money={access.money} shortOf={shortOf}
          onDone={setMsg} onClose={() => setSiteF(null)} />
      )}
      {opening && !msg && <div role="status" className="fixed bottom-6 right-6 z-[60] rounded-lg bg-navy px-4 py-2.5 text-[0.78125rem] font-bold text-white shadow-lg">{opening} 이슈 여는 중…</div>}
      {msg && <div role={msgBad ? 'alert' : 'status'} className={`fixed bottom-6 right-6 z-[60] rounded-lg px-4 py-2.5 text-[0.78125rem] font-bold text-white shadow-lg ${msgBad ? 'bg-danger' : 'bg-navy'}`}>{msg}</div>}
      {issueIds && <IssueModal ids={issueIds} d={d} people={people} mut={mut} shortOf={shortOf} onClose={() => setIssueIds(null)} onIssued={() => onIssued?.()} />}
    </>
  );
  return { openTask, openTicket, issue, openIssue, openSite, node };
}
