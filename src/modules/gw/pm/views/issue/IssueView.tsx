import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/shared/ui/Button';
import { monthDay, shortName } from '@/domain/pm/rules';
import {
  ISSUE_COMMON, ISSUE_FILTER_ALL, ISSUE_PRIO_LABEL, ISSUE_TILES, deptLabel, isCoop, issueAge, issueBoard, issueCommentCounts, issueDue, issueLate, issueOpen, issueRefused, issueReply, issueSameTeam, issueSevLabel,
  issueUnack, issueWaitText, type IssueFilter, type IssueLane,
} from '@/domain/pm/issue';
import { PM_ISSUE_PRIOS, type PmIssue } from '@/domain/pm/schema';
import { usePmDerived, usePmMutations } from '@/features/pm/usePm';
import { usePmPeople } from '../../usePmPeople';
import { usePmModals } from '../ticket/usePmModals';
import { Avatar, EmptyHint, ProjectTag, Tag } from '../wbs/parts';
import { ScreenHead } from '../dash/parts';

/**
 * 이슈 메뉴의 화면 (하나뿐, 데모 pRisk 4188) — 처리 흐름 보드: 열림 → 대응 중 → 해결. 위 분류 칸은 눌러서 거르기.
 * 2차 팀간 업무협조 (설계 11장 I-1): 보기 [받은 요청 | 보낸 요청 | 전체] (기본 = 받은 요청) · 우선순위 · 회신 · 송수신 · 기한 지남 · 사업(공통 포함) 거르기.
 * 칸 안 순서 = 지연 → 우선순위 → 심각도 → 오래된 순 (옛 이슈끼리는 지금 순서).
 * 주소 `?issue=I-001` = 그 이슈 창 (🔔 · 검색 · 내 업무에서), `?issue=new` = 등록 창 (검색 '이슈 등록'). `&k=` = 사업 거르기.
 */
const inp = 'rounded border border-border bg-panel px-2 py-1 text-[0.75rem] text-ink';
const LANES: ReadonlyArray<readonly [IssueLane, string, string, string]> = [
  ['열림', '들어온 이슈', '아직 손대지 않음', 'border-t-amber'],
  ['대응중', '대응 중', '담당자가 처리하는 중', 'border-t-blue'],
  ['해결', '해결', '최근 해결된 것', 'border-t-ok'],
];
const LANE_EMPTY: Record<IssueLane, string> = { 열림: '새 이슈가 없어요', 대응중: '처리 중인 이슈가 없어요', 해결: '아직 해결된 이슈가 없어요' };
const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function IssueView() {
  const people = usePmPeople();
  const d = usePmDerived(people.nameOf);
  const mut = usePmMutations(people.me, people.nameOf);
  const [params, setParams] = useSearchParams();
  const [cat, setCat] = useState('all');
  const [allDone, setAllDone] = useState(false);
  const [say, setSay] = useState('');
  const [f, setF] = useState<Omit<IssueFilter, 'me' | 'org'>>({ ...ISSUE_FILTER_ALL, view: 'got' });
  const setFv = <K extends keyof IssueFilter>(k: K, x: IssueFilter[K]) => setF((o) => ({ ...o, [k]: x }));
  const shortOf = (id: string) => { if (!id) return ISSUE_COMMON; const p = d?.snap.projects.find((x) => x.id === id); return p ? shortName(p, d!.snap.projects) : id; };
  const modals = usePmModals({ d, people, mut, shortOf });
  const projects = useMemo(() => (d ? [...d.snap.projects].sort((a, b) => Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, ''))) : []), [d]);
  const site = params.get('k') ?? 'all';

  // 주소의 issue 값이 바뀔 때마다 그 이슈 창 (같은 화면에서 알림을 다시 눌러도) — 열고 나면 주소에서 지움
  const issP = params.get('issue') ?? '';
  const ready = !!d;
  useEffect(() => {
    if (!ready || !issP) return;
    // 🔔 · 주소로 들어옴 = 목록을 한 번 다시 읽고 엶 (방금 등록된 이슈 · 최신 댓글 — RI-3 꼭-1)
    modals.openIssue(issP === 'new' ? null : issP, '', { fresh: true });
    const n = new URLSearchParams(params); n.delete('issue'); setParams(n, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issP, ready]);

  const head = (
    <ScreenHead title="이슈" desc="현장 · 개발 이슈와 팀간 업무협조 요청을 올리고 해결까지 추적합니다. 협조 요청은 수신 팀 · 처리 우선순위를 고르고, 수신 팀이 처리 가능 여부를 회신합니다. 대면 · 통화로 주고받았으면 송수신 확인을 남기세요.">
      <Button onClick={() => modals.openIssue(null, site !== 'all' && site !== ISSUE_COMMON ? site : '')}>+ 이슈 등록</Button>
    </ScreenHead>
  );
  if (!d) return <>{head}<EmptyHint title="이슈를 불러오는 중입니다" /></>;
  const B = issueBoard(d.snap.issues, site, cat, d.today, { ...f, me: people.me, org: people.org });
  const nGot = issueBoard(d.snap.issues, 'all', 'all', d.today, { ...ISSUE_FILTER_ALL, view: 'got', me: people.me, org: people.org });
  const gotOpen = nGot.lanes.열림.length + nGot.lanes.대응중.length;
  const shown = B.lanes.열림.length + B.lanes.대응중.length + B.lanes.해결.length;
  // 카드 댓글 수 = 사람이 쓴 댓글만 (기록 줄 빼고, 11장 I-2)
  const talks = issueCommentCounts(d.snap.issueNotes);
  const pickSite = (k: string) => { const n = new URLSearchParams(params); if (k === 'all') n.delete('k'); else n.set('k', k); setParams(n); };
  const esc = async (i: PmIssue) => {
    await mut.escalateIssue.mutateAsync(i.id);
    setSay(`${i.id} 긴급 보고 — PM · 담당 ${people.labelOf(i.ownerId) || '미정'}에게 알림`);
  };
  const tile = (c: string, n: number) => (
    <button key={c} type="button" onClick={() => setCat((x) => (x === c && c !== 'all' ? 'all' : c))} title={c === 'all' ? '전체 미해결' : `${c}만 보기 (다시 누르면 전체)`}
      className={`min-w-[9.375rem] flex-1 rounded-xl border px-4 py-2.5 text-left ${cat === c ? 'border-navy bg-blue-soft' : 'border-border bg-panel hover:border-teal'}`}>
      <small className="block text-[0.71875rem] text-ink3">{c === 'all' ? '전체 미해결' : c}</small>
      <b className="text-[1.375rem] font-extrabold text-ink">{n}<em className="ml-0.5 text-[0.75rem] not-italic text-ink3">건</em></b>
    </button>
  );
  const card = (i: PmIssue) => {
    const t = i.taskId ? d.taskMap.get(i.taskId) : undefined;
    const age = issueAge(i, d.today);
    const sv = i.sev === '긴급' ? 'bad' : i.sev === '높음' ? 'warn' : 'plain';
    return (
      <div key={i.id} role="button" tabIndex={0} onClick={() => modals.openIssue(i.id)} onKeyDown={(e) => { if (e.key === 'Enter') modals.openIssue(i.id); }}
        className={`cursor-pointer rounded-lg border bg-panel px-3 py-2.5 text-[0.75rem] shadow-sm hover:border-teal ${sv === 'bad' ? 'border-danger/40' : sv === 'warn' ? 'border-amber/40' : 'border-border'}`}>
        <div className="flex items-center gap-1.5">
          <ProjectTag>{shortOf(i.projectId)}</ProjectTag><Tag tone={sv} title="심각도">{isCoop(i) ? issueSevLabel(i.sev) : i.sev || '보통'}</Tag>
          {i.prio && <Tag tone={i.prio === '즉시' ? 'bad' : i.prio === '당일' ? 'warn' : 'navy'} title="처리 우선순위">{ISSUE_PRIO_LABEL[i.prio]}</Tag>}
          {i.esc && <Tag tone="bad" title="윗선에 보고됨 (에스컬레이션)">보고됨</Tag>}
          <span className="flex-1" /><span className="text-[0.6875rem] text-ink3">{i.id}</span>
        </div>
        <div className="mt-1.5 font-bold text-ink">{i.title}</div>
        {isCoop(i) ? <CoopLine i={i} today={d.today} dept={(x) => deptLabel(x, people.org)} /> : <div className="mt-1 text-[0.6875rem] text-ink3">수신 팀 · 우선순위 미입력 (옛 이슈)</div>}
        {t && <div className="mt-0.5 truncate text-[0.6875rem] text-ink3">↳ {t.code} {trunc(t.name, 26)}</div>}
        <div className="mt-1.5 flex items-center gap-2 text-[0.6875rem] text-ink2">
          <span>{i.cat || '분류 없음'}</span>
          <span className={`rounded-full bg-panel-alt px-1.5 ${talks.get(i.id) ? 'text-ink2' : 'text-ink3'}`} title="댓글 수 (회신 · 확인 · 상태 기록 줄은 안 셈) — 0건이어도 자리를 둠 (0.1-5)">💬 {talks.get(i.id) ?? 0}</span>
          <span className="flex-1" />
          {issueOpen(i) ? <span className={age >= 7 ? 'font-bold text-danger' : 'text-ink3'}>{age ? `${age}일째` : '오늘'}</span> : <span className="font-bold text-ok">해결</span>}
          {i.ownerId ? <span className="flex items-center gap-1" title={people.labelOf(i.ownerId)}><Avatar name={people.nameOf(i.ownerId) || '?'} userId={i.ownerId} />{people.nameOf(i.ownerId)}</span> : <Tag tone="warn">담당 없음</Tag>}
        </div>
        {issueOpen(i) && !i.esc && (
          <div className="mt-2 text-right">
            <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); void esc(i); }} title="긴급으로 바꾸고 PM · 담당자에게 알림 (에스컬레이션)">윗선 보고</Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {head}
      {say && <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-[0.75rem] font-bold text-danger">{say}</div>}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="보기">
        {([['got', `받은 요청${gotOpen ? ` ${gotOpen}` : ''}`, '우리 팀(본직 · 겸직 · 산하)이 받은 협조 요청 · 내가 수신 담당자인 요청'], ['sent', '보낸 요청', '우리 팀이 요청했거나 내가 올린 이슈'], ['all', '전체', '모든 이슈 (지금 보드)']] as const).map(([k, l, tip]) => (
          <button key={k} type="button" role="tab" aria-selected={f.view === k} title={tip} onClick={() => setFv('view', k)}
            className={`rounded-full border px-3 py-1 text-[0.75rem] font-bold ${f.view === k ? 'border-navy bg-navy text-white' : 'border-border bg-panel text-ink2 hover:border-teal'}`}>{l}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {tile('all', B.tile.all)}
        {ISSUE_TILES.map((c) => tile(c, B.tile[c]))}
      </div>
      {!d.snap.issues.length ? (
        <section className="rounded-xl border border-border bg-panel px-6 py-10 text-center shadow-sm">
          <h3 className="text-[0.9375rem] font-bold text-ink">아직 등록된 이슈가 없어요</h3>
          <p className="mx-auto mt-2 max-w-[35rem] text-[0.75rem] leading-relaxed text-ink2">현장이나 개발에서 막히는 일이 생기면 바로 올려 두세요. 담당자 · 연관 업무를 붙이면 해결까지 여기서 따라갑니다.</p>
          <div className="my-4 flex items-center justify-center gap-2 text-[0.75rem] text-ink2">
            <Step n={1}>이슈 등록</Step><span className="text-ink3">→</span><Step n={2}>담당자가 대응</Step><span className="text-ink3">→</span><Step n={3}>해결 · 기록</Step>
          </div>
          <Button onClick={() => modals.openIssue(null)}>+ 첫 이슈 등록</Button>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[0.75rem] text-ink2">사업
              <select className={inp} value={site} onChange={(e) => pickSite(e.target.value)} aria-label="사업">
                <option value="all">전체 사업</option>
                <option value={ISSUE_COMMON}>공통 (사업 없음)</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{shortOf(p.id)}</option>)}
              </select>
            </label>
            <select className={inp} value={f.prio} onChange={(e) => setFv('prio', e.target.value as IssueFilter['prio'])} aria-label="우선순위">
              <option value="">우선순위 전체</option>
              {PM_ISSUE_PRIOS.map((x) => <option key={x} value={x}>{ISSUE_PRIO_LABEL[x]}</option>)}
              <option value="old">옛 이슈 (우선순위 없음)</option>
            </select>
            <select className={inp} value={f.reply} onChange={(e) => setFv('reply', e.target.value as IssueFilter['reply'])} aria-label="회신">
              <option value="">회신 전체</option><option value="wait">회신 대기</option><option value="가능">처리 가능</option><option value="불가">처리 불가</option>
            </select>
            <select className={inp} value={f.ack} onChange={(e) => setFv('ack', e.target.value as IssueFilter['ack'])} aria-label="송수신">
              <option value="">송수신 전체</option><option value="yes">확인됨</option><option value="no">미확인</option>
            </select>
            <label className="flex items-center gap-1 text-[0.75rem] text-ink2"><input type="checkbox" checked={f.late} onChange={(e) => setFv('late', e.target.checked)} />기한 지남만</label>
            {B.nHot > 0 && <Tag tone="bad">긴급 · 높음 {B.nHot}</Tag>}
            {B.nOld > 0 && <Tag tone="warn">7일 넘음 {B.nOld}</Tag>}
            <span className="flex-1" />
            <span className="text-[0.6875rem] text-ink3">카드를 누르면 내용 · 상태를 고칩니다</span>
          </div>
          {shown === 0 && (
            <p className="rounded-lg border border-dashed border-border bg-panel px-3 py-3 text-center text-[0.75rem] text-ink2">
              {f.view === 'got' ? '받은 협조 요청이 없습니다 — 다른 팀이 우리 팀에 협조를 요청하면 여기에 나옵니다. [보낸 요청] · [전체]도 볼 수 있습니다.' : f.view === 'sent' ? '보낸 요청이 없습니다 — [+ 이슈 등록]으로 다른 팀에 협조를 요청하면 여기에 나옵니다.' : '조건에 맞는 이슈가 없습니다 — 위 거르기를 바꿔 보세요.'}
            </p>
          )}
          <div className="grid gap-3 lg:grid-cols-3">
            {LANES.map(([k, nm, sub, top]) => {
              const L = B.lanes[k];
              const more = k === '해결' && L.length > 6 && !allDone;
              return (
                <section key={k} className={`rounded-xl border border-t-4 border-border bg-panel-alt ${top}`}>
                  <div className="flex items-center gap-2 px-3 py-2.5">
                    <b className="text-[0.8125rem] text-ink">{nm}</b><span className="rounded-full bg-panel px-2 text-[0.71875rem] font-bold text-ink2">{L.length}</span>
                    <span className="flex-1" /><small className="text-[0.6875rem] text-ink3">{sub}</small>
                  </div>
                  <div className="space-y-2 px-3 pb-3">
                    {(more ? L.slice(0, 6) : L).map(card)}
                    {!L.length && <div className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-[0.71875rem] text-ink3">{LANE_EMPTY[k]}</div>}
                    {more && <Button size="sm" variant="secondary" onClick={() => setAllDone(true)}>나머지 {L.length - 6}건 더 보기</Button>}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
      {modals.node}
    </div>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return <span className="flex items-center gap-1.5 rounded-full border border-border bg-panel-alt px-2.5 py-1"><b className="grid h-4 w-4 place-items-center rounded-full bg-navy text-[0.625rem] text-white">{n}</b>{children}</span>;
}

/** 카드의 협조 줄 — 요청 팀 → 수신 팀 · 기한 · 회신 · 송수신 (빈 칸은 '미입력') */
function CoopLine({ i, today, dept }: { i: PmIssue; today: string; dept: (id: string) => string }) {
  const due = issueDue(i);
  const late = issueLate(i, today);
  const r = issueReply(i);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-[0.6875rem] text-ink2">
      <span>{dept(i.fromDept) === '미입력' ? '요청 팀 미입력' : dept(i.fromDept)} → {dept(i.toDept)}</span>
      {issueSameTeam(i) && <Tag>팀 안</Tag>}
      {issueRefused(i) ? <Tag tone="bad" title={r?.why}>처리 불가 · {r && r.why.length > 24 ? `${r.why.slice(0, 24)}…` : r?.why}</Tag> : due ? <Tag tone={late ? 'bad' : 'plain'}>{late ? '기한 지남 ' : '기한 '}{monthDay(due)}</Tag> : <Tag tone="warn">{issueWaitText(i) || '기한 미입력'}</Tag>}
      {r ? (r.ok === '가능' && <Tag tone="ok">처리 가능</Tag>) : <Tag tone="warn">회신 대기</Tag>}
      {issueUnack(i) && <Tag tone="bad" title="회신도 송수신 확인 기록도 없음">송수신 미확인</Tag>}
    </div>
  );
}
