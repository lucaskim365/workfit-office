import { useRef, useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { monthDay } from '@/domain/pm/rules';
import {
  ISSUE_FILES_MAX, ISSUE_NOTE_MAX, ISSUE_PRIO_LABEL, canConfirm, fileSizeText, issueFileKind, canReply, deptLabel, isCoop, issueDue, issueLate, issueNoteLabel, issueRefused, issueReply, issueSameTeam, issueTalk, issueUnack, issueWaitText,
  noteCheck, replyCheck, type ConfirmInput, type ReplyInput,
} from '@/domain/pm/issue';
import { PM_ISSUE_ACK_HOWS, type PmIssue, type PmIssueFile, type PmIssueNote } from '@/domain/pm/schema';
import type { PmDerived, usePmMutations } from '@/features/pm/usePm';
import { noticeSay, type PmNoticeResult } from '@/features/pm/issueNotify';
import { ISSUE_FILE_MAX_TEXT, ISSUE_FILES_OFF_SAY, PM_ISSUE_FILES_ON, filesBad, issueFileOpenUrl, pickedCheck, pmFileStore, type PickedFile } from '@/features/pm/issueFiles';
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
  // 댓글 첨부 (I-4) — 등록할 때 그 이슈 번호 폴더에 올림
  const [pend, setPend] = useState<PickedFile[]>([]);
  const talk = issueTalk(notes, issue.id);
  const n = text.trim().length;
  const send = async () => {
    if (busy) return;
    const e = pend.length && !text.trim() ? null : noteCheck(text);
    if (e) { setErr(e); return; }
    setBusy(true);
    try {
      const { notice, files } = await mut.addIssueNote.mutateAsync({ id: issue.id, text, notice: people.notice, files: pend });
      setPend([]);
      if (files?.bad && !files.added && !text.trim()) { setErr(files.say); return; }
      setText(''); setErr(files?.bad ? files.say : '');
      onSay(`${issue.id} 댓글 등록${files?.say ? ` · ${files.say}` : ''}${sayTail(notice)}`);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="mt-4 rounded-xl border border-border p-3 text-[0.75rem]">
      <b className="text-[0.8125rem] text-ink">대화 · 기록</b> <small className="text-ink3">— 회신 · 송수신 확인 · 상태 바꿈은 자동으로 남고, 댓글은 고치거나 지울 수 없습니다</small>
      <ol className="mt-2 space-y-1.5">
        {!talk.length && <li className="text-ink3">아직 기록이 없습니다</li>}
        {talk.map((x) => (x.sys ? (
          <li key={x.id} className="flex flex-wrap items-baseline gap-1.5 px-1 text-[0.71875rem] text-ink2">
            <Tag tone={x.sys === '회신' ? (x.text.startsWith('처리 불가') ? 'bad' : 'ok') : 'plain'}>{issueNoteLabel(x)}</Tag>
            <span className="whitespace-pre-wrap break-words">{x.text}</span>
            <span className="text-ink3">— {people.labelOf(x.by) || '(알 수 없음)'} · {when(x.at)}</span>
          </li>
        ) : (
          <li key={x.id} className="rounded-lg border border-border bg-panel px-2.5 py-1.5">
            <div className="text-[0.6875rem] text-ink3"><b className="text-ink2">{people.labelOf(x.by) || '(알 수 없음)'}</b> · {when(x.at)}</div>
            {x.text && <div className="mt-0.5 whitespace-pre-wrap break-words text-ink">{x.text}</div>}
            {x.files.length > 0 && <IssueFileList files={x.files} issueId={issue.id} people={people} onBad={setErr} />}
          </li>
        )))}
      </ol>
      {people.me ? (
        <div className="mt-2 grid gap-1.5">
          <textarea className={`${inp} min-h-[3.5rem] ${err ? 'ring-2 ring-danger' : ''}`} placeholder="댓글 (Ctrl + Enter 로 등록)" value={text} aria-label="댓글"
            onChange={(e) => { setText(e.target.value); if (err) setErr(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }} />
          {pend.length > 0 && <PickedList files={pend} onDrop={(k) => setPend((o) => o.filter((_, j) => j !== k))} />}
          <div className="flex items-center gap-2">
            {PM_ISSUE_FILES_ON && <FilePick label="파일 · 사진" already={pend.length} disabled={busy} onPick={(fs) => { setPend((o) => [...o, ...fs]); setErr(''); }} onBad={setErr} />}
            {err && <span className="text-[0.71875rem] font-bold text-danger" role="alert">{err}</span>}
            <span className="flex-1" />
            <small className={n > ISSUE_NOTE_MAX ? 'font-bold text-danger' : 'text-ink3'}>{n.toLocaleString()} / {ISSUE_NOTE_MAX.toLocaleString()}자</small>
            <Button size="sm" disabled={busy} onClick={() => void send()}>댓글 등록</Button>
          </div>
        </div>
      ) : <p className="mt-2 text-ink3">로그인하면 댓글을 달 수 있습니다</p>}
    </section>
  );
}

// ── 사진 · 파일 첨부 (설계 11장 I-4) ─────────────────────

/** 파일 고르기 버튼 — 고르자마자 크기 · 수를 확인(저장소 부르기 전, 한 파일 한도 · 한 건 개수). 막히면 onBad(안내) */
export function FilePick({ label, already, disabled, onPick, onBad }: { label: string; already: number; disabled?: boolean; onPick: (files: PickedFile[]) => void; onBad: (msg: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" multiple hidden aria-label={label} onChange={(e) => {
        const fs = Array.from(e.target.files ?? []);
        e.target.value = '';
        if (!fs.length) return;
        const bad = pickedCheck(fs, already);
        if (bad) { onBad(bad); return; }
        onPick(fs);
      }} />
      <Button size="sm" variant="secondary" disabled={disabled} onClick={() => ref.current?.click()} title={`한 파일 ${ISSUE_FILE_MAX_TEXT} · 한 건 ${ISSUE_FILES_MAX}개까지`}>📎 {label}</Button>
    </>
  );
}

/** 아직 올리지 않은 고른 파일 (등록 · 댓글 전) — ✕ 로 뺌 */
export function PickedList({ files, onDrop }: { files: readonly PickedFile[]; onDrop: (k: number) => void }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="붙일 파일">
      {files.map((f, k) => (
        <li key={`${f.name}-${k}`} className="flex items-center gap-1 rounded-full border border-border bg-panel px-2 py-0.5 text-[0.71875rem] font-normal text-ink">
          <span aria-hidden>{f.type.startsWith('image/') ? '🖼' : '📄'}</span>
          <span className="max-w-[13.75rem] truncate" title={f.name}>{f.name}</span>
          <span className="text-ink3">{fileSizeText(f.size)}</span>
          <button type="button" className="ml-0.5 text-ink3 hover:text-danger" aria-label={`${f.name} 빼기`} onClick={() => onDrop(k)}>✕</button>
        </li>
      ))}
    </ul>
  );
}

/**
 * 첨부 열기 — 저장소가 주는 새 주소(만료되는 주소면 다시 받음)로, 사진은 새 창 · 그 밖은 원본 이름으로 내려받기.
 * 주소를 못 받으면(첨부가 꺼진 모드 · http(s) · blob 아닌 주소) 열지 않고 안내 (RI-4 꼭-1 · 사소-4)
 */
async function openFile(f: PmIssueFile, issueId: string, download: boolean, onBad?: (msg: string) => void) {
  const u = await issueFileOpenUrl(f, issueId, pmFileStore);
  if (!u) { onBad?.(PM_ISSUE_FILES_ON ? `파일 [${f.name}] 을(를) 열 수 없습니다 — 주소가 올바르지 않습니다` : ISSUE_FILES_OFF_SAY); return; }
  const a = document.createElement('a');
  a.href = u;
  a.target = '_blank';
  a.rel = 'noreferrer';
  if (download) a.download = f.name;
  a.click();
}

/**
 * 첨부 목록 — 사진은 미리보기, 그 밖은 파일 아이콘 · 이름 · 크기. 이름 = 원본 그대로(한글 포함). onRemove 가 있으면 올린 사람에게 [지우기].
 * 첨부가 꺼진 모드면 미리보기도 안 함 (저장소 주소를 부르지 않게, RI-4 꼭-1) · 열 수 없으면 onBad(안내)
 */
export function IssueFileList({ files, issueId, people, onRemove, onBad, busy }: {
  files: readonly PmIssueFile[];
  issueId: string;
  people: ReturnType<typeof usePmPeople>;
  onRemove?: (f: PmIssueFile) => void;
  onBad?: (msg: string) => void;
  busy?: boolean;
}) {
  return (
    <ul className="mt-1.5 flex flex-wrap gap-2" aria-label="첨부 목록">
      {files.map((f) => (
        <li key={f.path || f.name} className="flex w-[11.25rem] flex-col overflow-hidden rounded-lg border border-border bg-panel text-[0.71875rem]">
          {PM_ISSUE_FILES_ON && issueFileKind(f) === 'image' ? (
            <button type="button" className="block h-[6.875rem] w-full bg-panel-alt" title={`${f.name} 크게 보기`} onClick={() => void openFile(f, issueId, false, onBad)}>
              <img src={f.url} alt={f.name} className="h-full w-full object-cover" loading="lazy" />
            </button>
          ) : (
            <div className="flex h-[3.25rem] items-center justify-center bg-panel-alt text-[1.375rem]" aria-hidden>📄</div>
          )}
          <div className="grid gap-0.5 px-2 py-1">
            <button type="button" className="truncate text-left font-bold text-navy hover:underline" title={`${f.name} 내려받기`} onClick={() => void openFile(f, issueId, true, onBad)}>{f.name || '(이름 없음)'}</button>
            <span className="flex items-center gap-1 text-[0.65625rem] text-ink3">
              {fileSizeText(f.size)} · {people.labelOf(f.by) || '(알 수 없음)'}{f.at ? ` · ${when(f.at)}` : ''}
              <span className="flex-1" />
              {onRemove && f.by === people.me && <button type="button" disabled={busy} className="whitespace-nowrap text-ink3 hover:text-danger" onClick={() => onRemove(f)} aria-label={`${f.name} 지우기`}>지우기</button>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * 이슈 창 안 첨부 칸 (I-4) — 첨부 목록 + [파일 · 사진 붙이기](고르면 바로 그 이슈 번호 폴더에 올리고 목록에 더함, 최신 값 위에서) · 올린 사람은 [지우기].
 * 첨부가 꺼진 모드(DB 모드 — ISSUE_FILES_DB_ON)면 칸을 숨김 — 기록이 있는 이슈만 목록(붙이기 · 지우기 · 미리보기 없음, 열면 '첨부는 아직 켜지지 않았습니다', RI-4 사소-9).
 * 로그인하지 않았으면 버튼 없음
 */
export function IssueFiles({ issue, people, mut, onSay }: {
  issue: PmIssue;
  people: ReturnType<typeof usePmPeople>;
  mut: ReturnType<typeof usePmMutations>;
  onSay: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const attach = async (fs: PickedFile[]) => {
    setBusy(true); setErr('');
    try {
      const r = await mut.attachIssueFiles.mutateAsync({ id: issue.id, files: fs });
      if (r.bad) setErr(r.say);
      if (r.added) onSay(`${issue.id} ${r.say}`);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const remove = async (f: PmIssueFile) => {
    if (!confirm(`첨부 [${f.name}] 을(를) 지울까요?`)) return;
    setBusy(true); setErr('');
    try {
      const r = await mut.removeIssueFile.mutateAsync({ id: issue.id, path: f.path });
      if (r.bad) setErr(r.say); else onSay(`${issue.id} ${r.say}`);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  if (!PM_ISSUE_FILES_ON && !issue.files.length) return null;
  return (
    <section className="mt-4 rounded-xl border border-border p-3 text-[0.75rem]">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[0.8125rem] text-ink">사진 · 파일</b>
        <small className="text-ink3">{issue.files.length} / {ISSUE_FILES_MAX}개{PM_ISSUE_FILES_ON ? ` · 한 파일 ${ISSUE_FILE_MAX_TEXT} 까지` : ''}</small>
        <span className="flex-1" />
        {PM_ISSUE_FILES_ON && people.me && <FilePick label="파일 · 사진 붙이기" already={issue.files.length} disabled={busy || issue.files.length >= ISSUE_FILES_MAX} onPick={(fs) => void attach(fs)} onBad={setErr} />}
      </div>
      {err && <p className={`mt-1.5 text-[0.71875rem] font-bold ${filesBad(err) ? 'text-danger' : 'text-ink2'}`} role="alert">{err}</p>}
      {issue.files.length ? <IssueFileList files={issue.files} issueId={issue.id} people={people} onRemove={PM_ISSUE_FILES_ON ? (f) => void remove(f) : undefined} onBad={setErr} busy={busy} /> : <p className="mt-1 text-ink3">첨부 없음</p>}
      {!PM_ISSUE_FILES_ON && <p className="mt-1 text-ink3">{ISSUE_FILES_OFF_SAY}</p>}
    </section>
  );
}

/**
 * 이슈 창 안 협조 요청 칸 (설계 11장 I-1): 요청 팀 → 수신 팀 · 우선순위 · 기한 / 처리 가능 여부 회신 (목록, 더하기만) / 송수신 확인 기록 (목록, 더하기만).
 * 회신 · 확인은 누르는 즉시 저장 — 최신 이슈 위에 한 줄 더함(저장 계층 latest). 버튼을 숨기는 것과 같이 저장 함수도 막음.
 */
const inp = 'w-full rounded border border-border bg-panel px-2 py-1.5 text-[0.78125rem] text-ink';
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
    return <p className="mt-4 rounded-lg bg-panel-alt px-3 py-2 text-[0.75rem] text-ink2">협조 칸이 없는 옛 이슈입니다. 위에서 <b>수신 팀 · 처리 우선순위</b>를 넣고 저장하면 회신 · 송수신 확인을 기록할 수 있습니다.</p>;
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
    <section className="mt-4 space-y-3 rounded-xl border border-border bg-panel-alt p-3 text-[0.75rem]">
      <div className="flex flex-wrap items-center gap-1.5">
        <b className="text-[0.8125rem] text-ink">협조 요청</b>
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
          <div className="mt-2 grid gap-2 sm:grid-cols-[auto_1fr_9.375rem_auto]">
            <div className="flex items-center gap-2" role="radiogroup" aria-label="처리 가능 여부">
              {(['가능', '불가'] as const).map((o) => (
                <label key={o} className={`flex cursor-pointer items-center gap-1 ${rErr?.[1] === 'ok' ? 'text-danger' : ''}`}><input type="radio" checked={r.ok === o} onChange={() => setR((v) => ({ ...v, ok: o }))} />처리 {o}</label>
              ))}
            </div>
            <input className={`${inp} ${rErr?.[1] === 'why' ? 'ring-2 ring-danger' : ''}`} placeholder={r.ok === '불가' ? '처리 불가 사유 (필수)' : '메모 (선택)'} value={r.why} onChange={(e) => setR((v) => ({ ...v, why: e.target.value }))} aria-label="사유 · 메모" />
            <label className="grid gap-0.5 text-[0.6875rem] text-ink3">처리 예정일{issue.prio === '통보' ? ' (가능이면 필수)' : ' (선택)'}
              <input type="date" className={`${inp} ${rErr?.[1] === 'plan' ? 'ring-2 ring-danger' : ''}`} value={r.plan} disabled={r.ok === '불가'} onChange={(e) => setR((v) => ({ ...v, plan: e.target.value }))} aria-label="처리 예정일" />
            </label>
            <Button size="sm" disabled={busy} onClick={() => void reply()}>회신</Button>
            {rErr && <span className="text-[0.71875rem] font-bold text-danger sm:col-span-4" role="alert">{rErr[0]}</span>}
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
          <div className="mt-2 grid gap-2 sm:grid-cols-[6.875rem_11.25rem_1fr_auto]">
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
