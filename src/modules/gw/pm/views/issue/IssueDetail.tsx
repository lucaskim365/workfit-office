import { useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { monthDay } from '@/domain/pm/rules';
import {
  ISSUE_NOTE_MAX, ISSUE_PRIO_LABEL, canConfirm, canReply, deptLabel, isCoop, issueDue, issueLate, issueNoteLabel, issueRefused, issueReply, issueSameTeam, issueTalk, issueUnack, issueWaitText,
  noteCheck, replyCheck, type ConfirmInput, type ReplyInput,
} from '@/domain/pm/issue';
import { PM_ISSUE_ACK_HOWS, type PmIssue, type PmIssueNote } from '@/domain/pm/schema';
import type { PmDerived, usePmMutations } from '@/features/pm/usePm';
import { noticeSay, type PmNoticeResult } from '@/features/pm/issueNotify';
import type { usePmPeople } from '../../usePmPeople';
import { Tag } from '../wbs/parts';

/**
 * 이슈 창 대화 줄 (설계 11장 I-2) — 회신 · 송수신 확인 · 상태 기록 줄과 사람이 쓴 댓글을 시각순으로.
 * 댓글 = 새 'note' 문서 1건 (막히지 않음) · 고치기 · 지우기 없음 · 해결된 이슈 · 옛 이슈에도 됨 · 글자 그대로 보임(태그를 실행하지 않음, 줄바꿈 유지).
 * 로그인하지 않았으면 쓰는 칸이 없음.
 */
export function IssueTalk({ issue, notes, people, mut, onSay }: {
  issue: PmIssue;
  notes: readonly PmIssueNote[];
  people: ReturnType<typeof usePmPeople>;
  mut: ReturnType<typeof usePmMutations>;
  onSay: (msg: string) => void;
}) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const talk = issueTalk(notes, issue.id);
  const n = text.trim().length;
  const send = async () => {
    if (busy) return;
    const e = noteCheck(text);
    if (e) { setErr(e); return; }
    setBusy(true);
    try {
      const { notice } = await mut.addIssueNote.mutateAsync({ id: issue.id, text, notice: people.notice });
      setText(''); setErr('');
      onSay(`${issue.id} 댓글 등록${sayTail(notice)}`);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="mt-4 rounded-xl border border-border p-3 text-[12px]">
      <b className="text-[13px] text-ink">대화 · 기록</b> <small className="text-ink3">— 회신 · 송수신 확인 · 상태 바꿈은 자동으로 남고, 댓글은 고치거나 지울 수 없습니다</small>
      <ol className="mt-2 space-y-1.5">
        {!talk.length && <li className="text-ink3">아직 기록이 없습니다</li>}
        {talk.map((x) => (x.sys ? (
          <li key={x.id} className="flex flex-wrap items-baseline gap-1.5 px-1 text-[11.5px] text-ink2">
            <Tag tone={x.sys === '회신' ? (x.text.startsWith('처리 불가') ? 'bad' : 'ok') : 'plain'}>{issueNoteLabel(x)}</Tag>
            <span className="whitespace-pre-wrap break-words">{x.text}</span>
            <span className="text-ink3">— {people.labelOf(x.by) || '(알 수 없음)'} · {when(x.at)}</span>
          </li>
        ) : (
          <li key={x.id} className="rounded-lg border border-border bg-panel px-2.5 py-1.5">
            <div className="text-[11px] text-ink3"><b className="text-ink2">{people.labelOf(x.by) || '(알 수 없음)'}</b> · {when(x.at)}</div>
            <div className="mt-0.5 whitespace-pre-wrap break-words text-ink">{x.text}</div>
          </li>
        )))}
      </ol>
      {people.me ? (
        <div className="mt-2 grid gap-1.5">
          <textarea className={`${inp} min-h-[56px] ${err ? 'ring-2 ring-danger' : ''}`} placeholder="댓글 (Ctrl + Enter 로 등록)" value={text} aria-label="댓글"
            onChange={(e) => { setText(e.target.value); if (err) setErr(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }} />
          <div className="flex items-center gap-2">
            {err && <span className="text-[11.5px] font-bold text-danger" role="alert">{err}</span>}
            <span className="flex-1" />
            <small className={n > ISSUE_NOTE_MAX ? 'font-bold text-danger' : 'text-ink3'}>{n.toLocaleString()} / {ISSUE_NOTE_MAX.toLocaleString()}자</small>
            <Button size="sm" disabled={busy} onClick={() => void send()}>댓글 등록</Button>
          </div>
        </div>
      ) : <p className="mt-2 text-ink3">로그인하면 댓글을 달 수 있습니다</p>}
    </section>
  );
}

/**
 * 이슈 창 안 협조 요청 칸 (설계 11장 I-1): 요청 팀 → 수신 팀 · 우선순위 · 기한 / 처리 가능 여부 회신 (목록, 더하기만) / 송수신 확인 기록 (목록, 더하기만).
 * 회신 · 확인은 누르는 즉시 저장 — 최신 이슈 위에 한 줄 더함(저장 계층 latest). 버튼을 숨기는 것과 같이 저장 함수도 막음.
 */
const inp = 'w-full rounded border border-border bg-panel px-2 py-1.5 text-[12.5px] text-ink';
/** 그룹웨어 알림 결과 (11장 I-3) — 안내 글 끝에 ' · 알림 n명' / ' · 알림을 보내지 못했습니다 (n명)' */
const sayTail = (n: PmNoticeResult) => (noticeSay(n) ? ` · ${noticeSay(n)}` : '');
const when = (at: string) => (at ? `${monthDay(at.slice(0, 10))} ${at.slice(11, 16)}` : '');

export function IssueCoopPanel({ issue, d, people, mut, onSay, onSaved }: {
  issue: PmIssue;
  d: PmDerived;
  people: ReturnType<typeof usePmPeople>;
  mut: ReturnType<typeof usePmMutations>;
  onSay: (msg: string) => void;
  /** 회신 · 확인이 저장된 뒤 — 같은 창의 상태 값 · 기준표를 최신 이슈로 다시 맞춤 (RI-1 꼭-2) */
  onSaved: () => void;
}) {
  const { org, me } = people;
  const [r, setR] = useState<ReplyInput>({ ok: '', why: '', plan: '' });
  const [rErr, setRErr] = useState<[string, string] | null>(null);
  const [c, setC] = useState<ConfirmInput>({ how: '통화', withId: '', memo: '' });
  const [busy, setBusy] = useState(false);
  if (!isCoop(issue)) {
    return <p className="mt-4 rounded-lg bg-panel-alt px-3 py-2 text-[12px] text-ink2">협조 칸이 없는 옛 이슈입니다. 위에서 <b>수신 팀 · 처리 우선순위</b>를 넣고 저장하면 회신 · 송수신 확인을 기록할 수 있습니다.</p>;
  }
  const cur = issueReply(issue);
  const due = issueDue(issue);
  const late = issueLate(issue, d.today);
  const okReply = canReply(issue, me, org);
  const okConfirm = canConfirm(issue, me, org);
  const reply = async () => {
    const e = replyCheck(issue, r, d.today);
    if (e) { setRErr(e); return; }
    setBusy(true);
    try {
      const { notice } = await mut.replyIssue.mutateAsync({ id: issue.id, r, notice: people.notice });
      onSaved();
      onSay(`${issue.id} 회신 — 처리 ${r.ok}${sayTail(notice)}`);
      setR({ ok: '', why: '', plan: '' }); setRErr(null);
    } catch (x) { setRErr([(x as Error).message, '']); } finally { setBusy(false); }
  };
  const confirm = async () => {
    setBusy(true);
    try {
      await mut.confirmIssue.mutateAsync({ id: issue.id, c, org });
      onSaved();
      onSay(`${issue.id} 송수신 확인 기록 (${c.how})`);
      setC({ how: '통화', withId: '', memo: '' });
    } catch (x) { onSay((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="mt-4 space-y-3 rounded-xl border border-border bg-panel-alt p-3 text-[12px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <b className="text-[13px] text-ink">협조 요청</b>
        <span className="text-ink2">{deptLabel(issue.fromDept, org) === '미입력' ? '요청 팀 미입력' : deptLabel(issue.fromDept, org)} → {deptLabel(issue.toDept, org)}</span>
        {issueSameTeam(issue) && <Tag>팀 안</Tag>}
        <Tag tone={issue.prio === '즉시' ? 'bad' : issue.prio === '당일' ? 'warn' : 'plain'}>{issue.prio ? ISSUE_PRIO_LABEL[issue.prio] : '우선순위 미입력'}</Tag>
        <span className="flex-1" />
        {issueRefused(issue) ? <Tag tone="bad">처리 불가</Tag> : due ? <Tag tone={late ? 'bad' : 'plain'}>{late ? '기한 지남 · ' : '기한 '}{monthDay(due)}</Tag> : <Tag tone="warn">{issueWaitText(issue) || '기한 미입력'}</Tag>}
        {issueUnack(issue) && <Tag tone="bad" title="회신도 송수신 확인 기록도 없습니다 — 대면 · 통화로 받았는지 확인해 주세요">송수신 미확인</Tag>}
      </div>

      <div>
        <b className="text-ink">처리 가능 여부 회신</b> <small className="text-ink3">— 수신 팀 사람 · 수신 담당자가 회신 · 다시 회신하면 한 줄 더 남음</small>
        <ul className="mt-1 space-y-1">
          {issue.replies.length === 0 && <li className="text-ink3">아직 회신 없음</li>}
          {issue.replies.map((x, k) => (
            <li key={k} className={`rounded border border-border bg-panel px-2 py-1 ${x === cur ? '' : 'opacity-60'}`}>
              <Tag tone={x.ok === '불가' ? 'bad' : 'ok'}>처리 {x.ok}</Tag> {x.ok === '불가' ? `사유: ${x.why}` : x.plan ? `처리 예정일 ${monthDay(x.plan)}` : ''}{x.ok === '가능' && x.why ? ` · ${x.why}` : ''}
              <span className="ml-1.5 text-ink3">{people.labelOf(x.by)} · {when(x.at)}{x.dept !== issue.toDept ? ` · 앞 수신 팀(${deptLabel(x.dept, org)})` : x === cur ? ' · 지금 회신' : ''}</span>
            </li>
          ))}
        </ul>
        {okReply ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-[auto_1fr_150px_auto]">
            <div className="flex items-center gap-2" role="radiogroup" aria-label="처리 가능 여부">
              {(['가능', '불가'] as const).map((o) => (
                <label key={o} className={`flex cursor-pointer items-center gap-1 ${rErr?.[1] === 'ok' ? 'text-danger' : ''}`}><input type="radio" checked={r.ok === o} onChange={() => setR((v) => ({ ...v, ok: o }))} />처리 {o}</label>
              ))}
            </div>
            <input className={`${inp} ${rErr?.[1] === 'why' ? 'ring-2 ring-danger' : ''}`} placeholder={r.ok === '불가' ? '처리 불가 사유 (필수)' : '메모 (선택)'} value={r.why} onChange={(e) => setR((v) => ({ ...v, why: e.target.value }))} aria-label="사유 · 메모" />
            <label className="grid gap-0.5 text-[11px] text-ink3">처리 예정일{issue.prio === '통보' ? ' (가능이면 필수)' : ' (선택)'}
              <input type="date" className={`${inp} ${rErr?.[1] === 'plan' ? 'ring-2 ring-danger' : ''}`} value={r.plan} disabled={r.ok === '불가'} onChange={(e) => setR((v) => ({ ...v, plan: e.target.value }))} aria-label="처리 예정일" />
            </label>
            <Button size="sm" disabled={busy} onClick={() => void reply()}>회신</Button>
            {rErr && <span className="text-[11.5px] font-bold text-danger sm:col-span-4" role="alert">{rErr[0]}</span>}
            {issue.prio === '통보' && <small className="text-ink3 sm:col-span-4">처리 일자 통보 요망 — '처리 가능' 이면 처리 예정일을 꼭 적어 주세요</small>}
          </div>
        ) : (
          <p className="mt-1 text-ink3">{issue.status === '해결' ? '해결된 요청 — 회신하지 않습니다' : !issue.toDept ? '수신 팀을 정하면 회신할 수 있습니다' : me === issue.by ? '요청한 사람은 회신하지 않습니다 — 수신 팀이 회신합니다' : '수신 팀 사람 · 수신 담당자만 회신할 수 있습니다'}</p>
        )}
      </div>

      <div>
        <b className="text-ink">송수신 확인</b> <small className="text-ink3">— 대면 · 통화 등으로 주고받았음을 확인한 기록 (요청 쪽 · 수신 쪽 누구나)</small>
        <ul className="mt-1 space-y-1">
          {issue.confirms.length === 0 && <li className="text-ink3">아직 확인 기록 없음{cur ? ' — 회신이 있어 받은 것으로 봄' : ''}</li>}
          {issue.confirms.map((x, k) => (
            <li key={k} className="rounded border border-border bg-panel px-2 py-1">
              <Tag>{x.how}</Tag> {x.withId ? `상대 ${people.labelOf(x.withId)}` : '상대 미입력'}{x.memo ? ` · ${x.memo}` : ''}
              <span className="ml-1.5 text-ink3">{people.labelOf(x.by)} · {when(x.at)}</span>
            </li>
          ))}
        </ul>
        {okConfirm ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-[110px_180px_1fr_auto]">
            <select className={inp} value={c.how} onChange={(e) => setC((v) => ({ ...v, how: e.target.value as ConfirmInput['how'] }))} aria-label="확인 방법">
              {PM_ISSUE_ACK_HOWS.map((h) => <option key={h}>{h}</option>)}
            </select>
            <select className={inp} value={c.withId} onChange={(e) => setC((v) => ({ ...v, withId: e.target.value }))} aria-label="상대">
              <option value="">상대 미입력</option>
              {people.people.filter((p) => p.id !== me).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <input className={inp} placeholder="메모 (선택)" value={c.memo} onChange={(e) => setC((v) => ({ ...v, memo: e.target.value }))} aria-label="확인 메모" />
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void confirm()}>송수신 확인 기록</Button>
          </div>
        ) : <p className="mt-1 text-ink3">요청 쪽 · 수신 쪽 사람만 기록할 수 있습니다</p>}
      </div>
    </section>
  );
}
