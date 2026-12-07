import { useState, type ReactNode } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { isDone } from '@/domain/pm/rules';
import { ISSUE_CATS, ISSUE_FILES_MAX, ISSUE_FORM_SEVS, ISSUE_PRIO_LABEL, ISSUE_STATES, isCoop, issueCheck, issueDeleteBlock, issueFormResync, issueResyncBase, type DeptOpt } from '@/domain/pm/issue';
import { pmStore } from '@/data/pm/pmStoreInstance';
import { PM_ISSUE_PRIOS, type PmIssue, type PmIssueInput } from '@/domain/pm/schema';
import type { PmDerived, usePmMutations } from '@/features/pm/usePm';
import { NOTICE_FAIL, noticeSay } from '@/features/pm/issueNotify';
import type { usePmPeople } from '../../usePmPeople';
import { PARTIAL_LOCK_MSG, usePmPartialLock } from '@/features/pm/pmSaveBus';
import { pmBase, type PmBases } from '@/data/pm/pm.store';
import { FilePick, IssueCoopPanel, IssueFiles, IssueTalk, PickedList } from './IssueDetail';
import { ISSUE_FILE_MAX_TEXT, PM_ISSUE_FILES_ON, filesBad, type PickedFile } from '@/features/pm/issueFiles';

/**
 * 이슈 등록 · 수정 창 (데모 issueForm 3182) + 2차 팀간 업무협조 칸 (설계 11장 I-1).
 * 협조 요청 = 요청 팀 · 수신 팀 · 처리 우선순위 · (지정 일자) — 수신 팀 · 우선순위 필수, 사업 · 수신 담당자 · 요청 팀은 선택.
 * 수정 창은 회신 · 송수신 확인 목록을 넘기지 않음(저장 계층이 그대로 둠). 회신 · 확인은 아래 칸(IssueCoopPanel)에서 바로 저장. 댓글 · 기록 줄은 그 아래 대화 줄(IssueTalk, I-2).
 * 협조 요청은 [삭제] 없음 · 댓글 · 첨부가 붙은 옛 이슈는 삭제 막음 [결정 12/01 ⓑ].
 * 이슈 화면 · 통합 사업 현황 [+ 이슈 등록] · 내 업무 [+ 이슈] · 사업별 [+ 하자 · AS 접수] · 🔔 · 검색에서 같이 씀.
 */
const inp = 'w-full rounded border border-border bg-panel px-2 py-1.5 text-[0.78125rem] text-ink';
const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
type V = PmIssueInput & Pick<PmIssue, 'fromDept' | 'toDept' | 'prio' | 'dueDate'>;
/** 수정 창이 저장할 때 비교할 칸 — 회신 · 확인 · 첨부 목록은 따로 더하기만이라 뺌. '가능' 회신은 상태도 바꾸므로 같은 창에서 회신하면 기준표를 다시 만듦(resync) */
const BASE_KEYS = ['projectId', 'title', 'cat', 'sev', 'status', 'ownerId', 'watchIds', 'by', 'date', 'at', 'equip', 'taskId', 'desc', 'action', 'esc', 'fromDept', 'toDept', 'prio', 'dueDate'] as const;

function F({ label, req, full, bad, help, children }: { label: string; req?: boolean; full?: boolean; bad?: boolean; help?: string; children: ReactNode }) {
  return (
    <label className={`grid gap-1 text-[0.71875rem] font-bold text-ink2 ${full ? 'sm:col-span-2' : ''}`}>
      <span>{label}{req && <span className="text-danger"> *</span>}</span>
      <div className={bad ? 'rounded ring-2 ring-danger' : ''}>{children}</div>
      {help && <small className="font-normal text-ink3">{help}</small>}
    </label>
  );
}

export function IssueFormModal({ issue, site, d, people, mut, shortOf, onDone, onClose }: {
  issue: PmIssue | null;
  /** 새로 등록할 때 사업 (하자 · AS 접수 · 이슈 화면 사업 거르기) — 없으면 '공통' */
  site: string;
  d: PmDerived;
  people: ReturnType<typeof usePmPeople>;
  mut: ReturnType<typeof usePmMutations>;
  shortOf: (id: string) => string;
  /** 저장 · 삭제 뒤 안내 글 */
  onDone: (msg: string) => void;
  onClose: () => void;
}) {
  const projects = [...d.snap.projects].sort((a, b) => Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, '')));
  const isNew = !issue;
  const lock = usePmPartialLock() && isNew;
  const [v, setV] = useState<V>(() => {
    if (issue) { const { id: _i, by: _b, at: _a, esc: _e, replies: _r, confirms: _c, files: _f, ...x } = issue; return x; }
    // 새 이슈: 사업 기본 = 공통 (사업 화면에서 열면 그 사업 — 11장 RI-0 1-44), 요청 팀 = 내 본직 부서
    return {
      projectId: site && site !== '공통' ? site : '', cat: '설비 통신 장애', title: '', equip: '', taskId: '', sev: '보통', ownerId: '', date: d.today, watchIds: [], status: '열림', desc: '', action: '',
      fromDept: people.myDeptId, toDept: '', prio: '', dueDate: '',
    };
  });
  // 기준표 (F5) — 폼 처음 값. 회신 · 확인 · 첨부 칸은 비교하지 않음. 같은 창에서 회신 · 확인을 저장하면 최신 이슈로 다시 맞춤 (RI-1 꼭-2)
  const [base, setBase] = useState<PmBases>(() => (issue ? [pmBase('issues', issue.id, issue, BASE_KEYS)] : []));
  const [opened, setOpened] = useState(issue);
  const resync = () => {
    const latest = issue ? pmStore().peek().snap.issues.find((x) => x.id === issue.id) : undefined;
    if (!latest || !opened) return;
    // 기준표 = 처음 연 값 + 회신 · 확인이 바꾼 상태만 — 그 사이 남이 다른 칸을 고쳤으면 [저장]이 막힘 (R-꼭-1)
    const next = issueResyncBase(opened, latest);
    setV((o) => issueFormResync(o, opened, latest));
    setBase([pmBase('issues', next.id, next, BASE_KEYS)]);
    setOpened(next);
  };
  const [err, setErr] = useState<[string, string] | null>(null);
  const [say, setSay] = useState('');
  // 새 이슈에 붙일 파일 (I-4) — 등록이 끝나 최종 번호를 받은 뒤 그 번호 폴더에 올림
  const [pend, setPend] = useState<PickedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof V>(k: K, x: V[K]) => setV((o) => ({ ...o, [k]: x }));
  const p = d.snap.projects.find((x) => x.id === v.projectId);
  const equips = p ? [...p.lines, ...p.equip] : [];
  // 연관 업무: 그 사업의 안 끝난 업무 (지금 고른 것은 끝났어도 보임 — siteTaskOpts). 공통이면 없음
  const tasks = v.projectId ? d.snap.tasks.filter((t) => t.projectId === v.projectId && (!isDone(d.liveMap.get(t.id) ?? { status: t.status, pct: t.actualPct }) || t.id === issue?.taskId)) : [];
  // 수신 담당자 = 수신 팀(산하 포함) 사람 — 옛 담당자는 목록에 없어도 보이고 남음
  const owners = v.toDept ? people.peopleOfDept(v.toDept) : people.people;
  const ownerOpts = v.ownerId && !owners.some((u) => u.id === v.ownerId) ? [{ id: v.ownerId, label: people.labelOf(v.ownerId) }, ...owners] : owners;
  const save = async () => {
    const e = issueCheck(v, { isNew, wasCoop: !!issue && isCoop(issue), today: d.today });
    if (e) { setErr(e); return; }
    const x: PmIssueInput = v;
    // 저장이 끝난 뒤 그룹웨어 알림 (11장 I-3) — 보낸 수 · 실패 수를 안내 글 끝에
    const tail = (n: Parameters<typeof noticeSay>[0]) => (noticeSay(n) ? ` · ${noticeSay(n)}` : '');
    if (issue) { const r = await mut.updateIssue.mutateAsync({ id: issue.id, x, base, notice: people.notice }); onDone(`${issue.id} 수정 완료${tail(r.notice)}`); }
    else {
      if (busy) return;
      setBusy(true);
      try {
        const { issue: i, notice, files } = await mut.addIssue.mutateAsync({ x, notice: people.notice, files: pend });
        onDone(`${v.sev === '긴급' ? `${i.id} 긴급 이슈 — 윗선에 보고됨` : isCoop(i) ? `${i.id} 협조 요청 등록` : `${i.id} 이슈 등록`}${files?.say ? ` · ${files.say}` : ''}${tail(notice)}`);
      } finally { setBusy(false); }
    }
    onClose();
  };
  // 삭제 [결정 12/01 사용자 ⓑ, 11장 I-2] — 협조 요청은 [삭제] 없음('해결' 로 닫음) · 댓글 · 첨부가 붙은 옛 이슈는 누르면 안내 · 그 밖의 옛 이슈만 지움 (저장 함수도 막음)
  const delCoop = !!issue && isCoop(issue);
  const del = async () => {
    if (!issue) return;
    const why = issueDeleteBlock(issue, d.snap.issueNotes);
    if (why) { setErr([why, '']); return; }
    if (!confirm(`${issue.id}를 삭제할까요?`)) return;
    try { await mut.removeIssue.mutateAsync(issue.id); } catch (e) { setErr([(e as Error).message, '']); return; }
    onDone(`${issue.id} 삭제됨`);
    onClose();
  };
  const bad = (f: string) => err?.[1] === f;
  const toggleWatch = (id: string) => set('watchIds', v.watchIds.includes(id) ? v.watchIds.filter((x) => x !== id) : [...v.watchIds, id]);
  const deptSel = (val: string, on: (id: string) => void, empty: string, label: string, opts: DeptOpt[]) => (
    <select className={inp} value={val} onChange={(e) => on(e.target.value)} aria-label={label}>
      <option value="">{empty}</option>
      {val && !opts.some((o) => o.id === val) && <option value={val}>(없는 부서)</option>}
      {opts.map((o) => <option key={o.id} value={o.id}>{'　'.repeat(o.depth)}{o.name}</option>)}
    </select>
  );
  const coopOld = !!issue && !isCoop(issue);
  return (
    <Modal open onClose={onClose} width={760} title={isNew ? '이슈 · 협조 요청 등록' : `이슈 수정 — ${issue.id}`}
      footer={(
        <div className="flex w-full items-center gap-2">
          {!isNew && !delCoop && <Button variant="secondary" onClick={() => void del()}>삭제</Button>}
          {delCoop && <small className="text-[0.71875rem] text-ink3" title="회사 지시 '팀간 업무협조' 기록(요청 · 회신 · 송수신 확인 · 댓글)이 지워지지 않게">협조 요청은 삭제하지 않고 상태를 '해결'로 바꿔 닫습니다</small>}
          <span className="flex-1 text-right text-[0.75rem] font-bold text-danger" role="alert">{lock ? PARTIAL_LOCK_MSG : err?.[0]}</span>
          <Button variant="secondary" onClick={onClose}>취소</Button>
          <Button disabled={lock || busy} onClick={() => void save()}>{isNew ? (busy && pend.length ? '올리는 중…' : '등록') : '저장'}</Button>
        </div>
      )}>
      {isNew && <p className="mb-3 rounded-lg bg-panel-alt px-3 py-2 text-[0.75rem] text-ink2">다른 팀에 협조를 요청하면 <b>수신 팀 · 처리 우선순위</b>를 고르세요 (회사 지시 '팀간 업무협조'). 수신 팀이 처리 가능 여부를 회신합니다. 심각도 <b>긴급</b>으로 등록하면 PM과 담당자에게 바로 보고(에스컬레이션)됩니다.</p>}
      {!isNew && issue.esc && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-[0.75rem] font-bold text-danger">윗선에 보고된 이슈입니다</p>}
      {say && (say.includes(NOTICE_FAIL) || filesBad(say)
        ? <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-[0.75rem] font-bold text-danger" role="alert">{say}</p>
        : <p className="mb-3 rounded-lg bg-blue-soft px-3 py-2 text-[0.75rem] font-bold text-ink" role="status">{say}</p>)}
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="요청 팀" help={people.myDeptId ? '기본 = 내 본직 부서' : '내 부서가 없어 비어 있습니다 — 그대로 등록할 수 있습니다'}>
          {deptSel(v.fromDept, (id) => set('fromDept', id), '부서 없음', '요청 팀', people.deptOpts)}
        </F>
        <F label="수신 팀" req={!coopOld || !!(v.toDept || v.prio)} bad={bad('toDept')} help={coopOld ? '옛 이슈 — 비워 두면 지금처럼 저장, 넣으면 우선순위도 필수' : '본부를 고르면 산하 팀 사람도 받습니다'}>
          {deptSel(v.toDept, (id) => setV((o) => ({ ...o, toDept: id, ownerId: id === o.toDept ? o.ownerId : '' })), '— 고르세요 —', '수신 팀', people.recvDeptOpts(issue?.toDept ?? ''))}
        </F>
        <F label="처리 우선순위" req={!coopOld || !!(v.toDept || v.prio)} bad={bad('prio')}>
          <select className={inp} value={v.prio} onChange={(e) => set('prio', e.target.value as V['prio'])} aria-label="처리 우선순위">
            <option value="">— 고르세요 —</option>
            {PM_ISSUE_PRIOS.map((x) => <option key={x} value={x}>{ISSUE_PRIO_LABEL[x]}</option>)}
          </select>
        </F>
        <F label="지정 일자" req={v.prio === '지정'} bad={bad('dueDate')} help={v.prio === '지정' ? '이 날까지 처리 요망' : '우선순위가 \'지정 일자까지 처리\' 일 때만 씀'}>
          <input type="date" className={inp} value={v.dueDate} disabled={v.prio !== '지정'} onChange={(e) => set('dueDate', e.target.value)} aria-label="지정 일자" />
        </F>
        <F label="수신 담당자 (대응 담당자)" help={v.toDept ? '수신 팀 사람 — 비우면 수신 팀 전체가 받음' : '선택'}>
          <select className={inp} value={v.ownerId} onChange={(e) => set('ownerId', e.target.value)} aria-label="수신 담당자">
            <option value="">— 없음 —</option>
            {ownerOpts.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
        </F>
        <F label="사업" help="사업과 무관한 팀간 협조는 '공통'">
          <select className={inp} value={v.projectId} onChange={(e) => setV((o) => ({ ...o, projectId: e.target.value, equip: '', taskId: '' }))} aria-label="사업">
            <option value="">공통 (사업 없음)</option>
            {projects.map((x) => <option key={x.id} value={x.id}>{shortOf(x.id)}</option>)}
          </select>
        </F>
        <F label="협조 요청 사항 (제목)" req full bad={bad('title')}><input className={inp} value={v.title} onChange={(e) => set('title', e.target.value)} /></F>
        <F label="이슈 분류">
          <select className={inp} value={v.cat} onChange={(e) => set('cat', e.target.value)}>{[...new Set([...ISSUE_CATS, v.cat])].map((x) => <option key={x}>{x}</option>)}</select>
        </F>
        <F label="심각도" help="문제가 얼마나 큰가 (우선순위 = 얼마나 빨리)">
          <select className={inp} value={v.sev} onChange={(e) => set('sev', e.target.value as V['sev'])}>{[...new Set([...ISSUE_FORM_SEVS, v.sev])].map((x) => <option key={x}>{x}</option>)}</select>
        </F>
        <F label="발생 라인 / 설비" help={!v.projectId ? '공통 — 사업을 고르면 고를 수 있음' : equips.length ? '사업 정보에 등록한 라인 · 설비' : '사업 정보에 등록한 라인 · 설비 — 아직 없음'}>
          <select className={inp} value={v.equip} disabled={!v.projectId} onChange={(e) => set('equip', e.target.value)}>
            <option value="">-</option>
            {[...new Set([...equips, ...(v.equip ? [v.equip] : [])])].map((x) => <option key={x}>{x}</option>)}
          </select>
        </F>
        <F label="연관 업무">
          <select className={inp} value={v.taskId} disabled={!v.projectId} onChange={(e) => set('taskId', e.target.value)}>
            <option value="">-</option>
            {tasks.map((t) => <option key={t.id} value={t.id}>{t.code} · {trunc(t.name, 50)}</option>)}
          </select>
        </F>
        <F label="발생일" req bad={bad('date')}><input type="date" className={inp} value={v.date} onChange={(e) => set('date', e.target.value)} /></F>
        <F label="상태">
          <select className={inp} value={v.status} onChange={(e) => set('status', e.target.value)}>{[...new Set([...ISSUE_STATES, v.status])].map((x) => <option key={x}>{x}</option>)}</select>
        </F>
        <div className="grid gap-1 text-[0.71875rem] font-bold text-ink2 sm:col-span-2">
          <span>관련자 <small className="font-normal text-ink3">— 같이 확인해야 할 사람 · 내 업무 처리할 일과 🔔 알림에 뜹니다</small></span>
          <div className="flex max-h-[6.875rem] flex-wrap gap-1.5 overflow-y-auto rounded border border-border p-2">
            {people.people.map((u) => (
              <label key={u.id} className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[0.71875rem] font-normal ${v.watchIds.includes(u.id) ? 'border-navy bg-blue-soft text-ink' : 'border-border text-ink2'}`}>
                <input type="checkbox" className="h-3 w-3" checked={v.watchIds.includes(u.id)} onChange={() => toggleWatch(u.id)} />{u.label}
              </label>
            ))}
          </div>
        </div>
        <F label="협조 요청 내용 / 현상" full><textarea className={`${inp} min-h-[4.375rem]`} value={v.desc} onChange={(e) => set('desc', e.target.value)} /></F>
        <F label="조치 내용" full bad={bad('action')} help="해결로 바꿀 때는 꼭 적어 주세요"><textarea className={`${inp} min-h-[4.375rem]`} value={v.action} onChange={(e) => set('action', e.target.value)} /></F>
        {isNew && PM_ISSUE_FILES_ON && (
          <div className="grid gap-1.5 text-[0.71875rem] font-bold text-ink2 sm:col-span-2">
            <span className="flex items-center gap-2">사진 · 파일 <small className="font-normal text-ink3">— 한 파일 {ISSUE_FILE_MAX_TEXT} · {ISSUE_FILES_MAX}개까지, 등록하면 이슈 번호가 정해진 뒤 올라갑니다</small><span className="flex-1" />
              <FilePick label="파일 · 사진 고르기" already={pend.length} disabled={busy} onPick={(fs) => { setPend((o) => [...o, ...fs]); if (err?.[1] === 'files') setErr(null); }} onBad={(m) => setErr([m, 'files'])} />
            </span>
            {pend.length > 0 && <PickedList files={pend} onDrop={(k) => setPend((o) => o.filter((_, j) => j !== k))} />}
          </div>
        )}
      </div>
      {issue && <IssueCoopPanel issue={issue} d={d} people={people} mut={mut} onSay={setSay} onSaved={resync} />}
      {issue && <IssueFiles issue={issue} people={people} mut={mut} onSay={setSay} />}
      {issue && <IssueTalk issue={issue} notes={d.snap.issueNotes} people={people} mut={mut} onSay={setSay} />}
    </Modal>
  );
}
