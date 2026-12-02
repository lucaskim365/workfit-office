import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { latestSnapshot, pmBase, PmDbSaveError, PmLatestError, type PmBases, type PmMake, type PmSnapshot, type PmStore } from '@/data/pm/pm.store';
import { pmStore } from '@/data/pm/pmStoreInstance';
import { doneInfoOf, liveOf, todayStr, type FilterCtx, type Live } from '@/domain/pm/rules';
import type { PmAgreementChange, PmDoc, PmPlanItem, PmProject, PmSubtask, PmTask, PmTaskDone, PmTaskFunctions } from '@/domain/pm/schema';
import { isDrop, lastUpdate, siteBrief, siteCtxOf, siteStage, type SiteBrief, type SiteCtx, type SiteInputs, type SiteStage } from '@/domain/pm/site';
import { setTicketProg, taskTicketIndex, ticketDoneInfo, type PmTicket } from '@/domain/pm/ticket';
import { docOf, type DocState } from '@/domain/pm/doc';
import {
  isCoop, issueEditNotice, issueNotices, issueReply, issueWithConfirm, issueWithReply, noteCheck, type ConfirmInput, type IssueNoticeCtx, type IssueNoticeEvent, type IssueOrg, type ReplyInput,
} from '@/domain/pm/issue';
import type { PmIssue, PmIssueFile, PmIssueInput } from '@/domain/pm/schema';
import { clearPmSaveError, reportPmSaveError } from './pmSaveBus';
import { pmNoticeRepo, sendIssueNotices, type PmNoticeRepo, type PmNoticeResult } from './issueNotify';
import { attachIssueFiles, detachIssueFile, pickedCheck, pmFileStore, settleUploaded, uploadIssueFiles, uploadSay, type IssueFilesResult, type PickedFile, type PmFileStore } from './issueFiles';
import { nowLocalIso } from '@/shared/lib/datetime';

/**
 * PM 화면 훅. 저장소 전체를 한 번에 읽는다 (업무 338건 — 작음).
 * 다시 읽기 (설계 5.7.3 ②, K1): 마지막으로 읽은 지 30초가 지난 뒤 이 훅을 쓰는 화면이 새로 붙을 때 (그룹웨어 기본과 같음).
 * 저장 성공 · 실패 때는 다시 읽지 않고 저장소가 가진 상태를 바로 넣음 (요청 0 — 실패 · 충돌이면 저장소가 이미 DB 를 다시 읽어 둠).
 */
const KEY = ['pm'] as const;
/** PM 저장 (진행 표시가 그룹웨어 다른 저장을 세지 않게 — 사소 3) */
export const PM_MUTATION_KEY = ['pm', 'save'] as const;
const SNAP_KEY = [...KEY, 'snapshot'] as const;
/** 화면 목록(스냅숏) 캐시 키 — 시험용 */
export const PM_SNAP_KEY = SNAP_KEY;

export function usePmSnapshot() {
  // 네트워크가 끊겼다 다시 붙을 때 저절로 다시 읽지 않음 (7-6 N4): 수정 창을 연 채 다시 읽으면 저장 계층이 '마지막으로 아는 내용'을
  // 남이 고친 값으로 바꿔, 옛 값으로 채워진 창의 저장이 ①(내용 비교)에 안 걸리고 남의 변경을 덮음 (시험: B 진행률 60 → A 창 저장으로 50).
  // 다른 다시 읽기 길(화면이 새로 붙음 · 다른 저장 실패 · K3)은 수정 창이 연 때 기록(기준표, pm.store PmBase)을 같이 넘겨 막음 (F5, 설계 5.7.17).
  return useQuery({ queryKey: SNAP_KEY, queryFn: () => latestSnapshot(pmStore()), staleTime: 30_000, refetchOnReconnect: false });
}

/** 티켓 진행률 (G2) — 차례 때 최신 티켓에서 계산, 접수 · 진행 중이 아니면 안 씀 (M2, 화면 입력 막힘 조건과 같음) */
export function ticketProgMake(no: string, pct: number, me: string): PmMake<[PmTicket]> {
  return (snap) => {
    const x = snap.tickets.find((t) => t.no === no);
    if (!x) throw new PmLatestError(`티켓 ${no} 을(를) 찾을 수 없습니다`);
    if (!(x.status === '접수' || x.status === '진행중')) throw new PmLatestError(`티켓 ${no} 이(가) 지금 '${x.status}' 이라 진행률을 바꾸지 않았습니다`);
    return x.prog === pct ? null : [setTicketProg(x, pct, me, todayStr())];
  };
}

/**
 * 이슈 한 건을 최신 값에서 바꿈 (회신 · 송수신 확인 — 더하기만, 두 사람이 동시에 해도 덮지 않음, 11장).
 * me = 저장한 사람 (기록 줄), note = 댓글 (I-2 — 이슈는 그대로 넘겨 이슈 문서 쓰기 0, 댓글 문서 1건만) · files = 댓글 첨부 (I-4 — 이미 올린 파일의 기록)
 */
function issueMake(id: string, f: (i: PmIssue) => PmIssue, me: string, note = '', files: PmIssueFile[] = []): PmMake<[string, PmIssue, 'take', string, string, PmIssueFile[]]> {
  return (snap) => {
    const i = snap.issues.find((x) => x.id === id);
    if (!i) throw new PmLatestError(`이슈 ${id} 을(를) 찾을 수 없습니다`);
    try { return [id, f(i), 'take', me, note, files]; } catch (e) { throw new PmLatestError((e as Error).message); }
  };
}
export const issueReplyMake = (id: string, r: ReplyInput, me: string, org: IssueOrg, at: string, today: string) => issueMake(id, (i) => issueWithReply(i, r, me, org, at, today), me);
export const issueConfirmMake = (id: string, c: ConfirmInput, me: string, org: IssueOrg, at: string) => issueMake(id, (i) => issueWithConfirm(i, c, me, org, at), me);
/**
 * 댓글 달기 (설계 11장 `addIssueNote`, I-2) — 새 저장 함수를 만들지 않고 `updateIssue` 다섯째 인자 + 최신 값 저장(latest).
 * 새 저장 함수면 기존 테스트 '저장 함수 90개' 기대값이 바뀜(N-2). 확인 글(공백 · 2,000자 · 로그인)은 저장 전에 같은 글로
 */
export const issueNoteMake = (id: string, text: string, me: string, files: PmIssueFile[] = []) => {
  const make = issueMake(id, (i) => i, me, text, files);
  return (snap: PmSnapshot) => {
    // 사진 · 파일만 있는 댓글은 글이 비어도 됨 (I-4)
    const e = files.length && !text.trim() ? null : noteCheck(text);
    if (e) throw new PmLatestError(e);
    if (!me) throw new PmLatestError('로그인한 사람만 댓글을 달 수 있습니다');
    return make(snap);
  };
};

// ── 그룹웨어 알림 (11장 I-3) — 저장이 끝난 뒤, 돌려받은 최종 번호로 보냄 ──
/** 알림 계산 · 보내기에 필요한 것 — 조직 · 사람 목록(usePmPeople.notice) + 알림 저장소(모드별, issueNotify.pmNoticeRepo) */
export type IssueNoticeOpts = IssueNoticeCtx & { senderName: string; repo: () => Promise<PmNoticeRepo> };
/** 화면이 넘기는 것 (usePmPeople().notice) — 알림 저장소는 훅이 모드에 맞게 붙임 */
export type IssueNoticeHook = IssueNoticeCtx & { senderName: string };
/**
 * 저장 뒤 알림 단계 — 계산 · 보내기에서 무엇이 나도 '알림 실패' 로 끝남(저장 실패처럼 끝나 다시 눌러 이슈가 2건 되지 않게, RI-3 사소-1).
 * 계산이 던지면 받는 사람 수를 몰라 1명으로 셈. pick 이 사건 · 이슈를 못 주면 보낼 것 없음(0줄).
 * 협조 요청인데 받는 사람이 0명이면 none ('알림 받는 사람 없음', RI-3 사소-2)
 */
async function noticeAfter(n: IssueNoticeOpts, me: string, pick: () => [IssueNoticeEvent | null, PmIssue | undefined]): Promise<PmNoticeResult> {
  try {
    const [ev, i] = pick();
    if (!ev || !i) return { sent: 0, failed: 0, fake: false };
    const list = issueNotices(ev, i, me, n);
    if (!list.length) return isCoop(i) ? { sent: 0, failed: 0, fake: false, none: true } : { sent: 0, failed: 0, fake: false };
    return await sendIssueNotices(list, n.senderName, n.repo);
  } catch {
    return { sent: 0, failed: 1, fake: false };
  }
}
const issueNow = (s: PmStore, id: string) => s.peek().snap.issues.find((x) => x.id === id);
/** 새 이슈 등록 → 협조 요청이면 수신 쪽에 알림. 번호를 다시 받아도 저장이 끝난 뒤 한 번 (3-5 · 3-6) */
export async function addIssueNotify(s: PmStore, x: PmIssueInput, me: string, n: IssueNoticeOpts) {
  const issue = await s.addIssue(x, me);
  return { issue, notice: await noticeAfter(n, me, () => [isCoop(issue) ? { kind: '요청' } : null, issue]) };
}
/** 수정 창 저장 → 옛 이슈가 협조 요청이 되거나 수신 팀을 바꿨을 때만 새 요청 알림 (내용 · 상태만 고침 = 0, 3-9) */
export async function updateIssueNotify(s: PmStore, base: PmBases, id: string, x: PmIssueInput, me: string, n: IssueNoticeOpts) {
  // 다른 이슈의 기준표로 이 번호를 저장 = 창이 연 이슈와 저장할 번호가 다름 → 막음 (남의 이슈를 덮고 틀린 알림이 나가지 않게, RI-3 꼭-3 · 검토 시험 H).
  // PM 저장 실패 종류라 화면 공통 안내가 이유를 띄움 (RI-3 2차사소-2)
  const issueBases = base.filter((b) => b.field === 'issues');
  if (issueBases.length && !issueBases.some((b) => b.id === id)) throw new PmDbSaveError(`${id} 이슈가 아닌 창의 값입니다 — 창을 닫고 다시 열어 주세요`);
  const before = issueNow(s, id);
  await s.withBase(base).updateIssue(id, x, 'keep', me);
  return { notice: await noticeAfter(n, me, () => { const after = issueNow(s, id); return [before && after && issueEditNotice(before, after) ? { kind: '요청' } : null, after]; }) };
}
/** 회신 → 요청자에게 */
export async function replyIssueNotify(s: PmStore, id: string, r: ReplyInput, me: string, at: string, today: string, n: IssueNoticeOpts) {
  await s.latest('updateIssue', issueReplyMake(id, r, me, n.org, at, today));
  return { notice: await noticeAfter(n, me, () => { const i = issueNow(s, id); const reply = i ? issueReply(i) : null; return [reply && { kind: '회신', reply }, i]; }) };
}
/**
 * 댓글 → 요청자 · 수신 담당자(없으면 수신 팀) · 관련자, 댓글마다 1줄.
 * 댓글 첨부 (I-4): 확인(크기 · 10개 · 글 · 로그인) → 그 이슈 번호 폴더에 올림 → 댓글 문서 1건에 첨부 기록 (이슈 문서 쓰기 0).
 * 댓글 저장이 막히면 다시 읽어 댓글 기록에 없는 파일만 한 번 지우려 함 · 다시 읽기도 실패하면 안 지움 (RI-4 꼭-2).
 * 올리기가 거절되면 올라간 것만 붙여 댓글을 저장 · 글도 올라간 파일도 없으면 저장 안 함
 */
export async function noteIssueNotify(s: PmStore, id: string, text: string, me: string, n: IssueNoticeOpts, list: readonly PickedFile[] = [], load: () => Promise<PmFileStore> = pmFileStore): Promise<{ notice: PmNoticeResult; files: IssueFilesResult | null }> {
  if (!list.length) {
    await s.latest('updateIssue', issueNoteMake(id, text, me));
    return { notice: await noticeAfter(n, me, () => [{ kind: '댓글', text }, issueNow(s, id)]), files: null };
  }
  const none: PmNoticeResult = { sent: 0, failed: 0, fake: false };
  const e = text.trim() ? noteCheck(text) : null;
  if (e) throw new PmLatestError(e);
  if (!me) throw new PmLatestError('로그인한 사람만 댓글을 달 수 있습니다');
  const pe = pickedCheck(list, 0);
  if (pe) return { notice: none, files: { added: 0, bad: true, say: pe } };
  const up = await uploadIssueFiles(id, list, me, nowLocalIso(), load);
  const files = uploadSay(up);
  if (!up.files.length && !text.trim()) return { notice: none, files };
  try {
    await s.latest('updateIssue', issueNoteMake(id, text, me, up.files));
  } catch (x) {
    if (!up.files.length) throw x;
    const msg = (x as Error).message;
    const r = await settleUploaded(s, id, up, x, (snap) => snap.issueNotes.filter((v) => v.issueId === id).flatMap((v) => v.files ?? []));
    if (r.unknown) throw new PmLatestError(`${msg} — 댓글이 저장됐는지 확인하지 못해 올린 파일 ${up.files.length}개는 지우지 않았습니다`);
    if (r.kept) throw new PmLatestError(`${msg} — 댓글 · 첨부는 저장됨 (올린 파일은 지우지 않았습니다)`);
    throw new PmLatestError(`${msg} — 올린 파일 ${up.files.length}개를 지웠습니다`);
  }
  return { notice: await noticeAfter(n, me, () => [{ kind: '댓글', text: text.trim() || `파일 ${up.files.length}개` }, issueNow(s, id)]), files };
}
/** 새 이슈 + 등록 창에서 고른 파일 (I-4) — 등록이 끝나 최종 번호를 받은 뒤 그 번호 폴더에 올리고 첨부 목록 더하기. 올리기가 실패해도 이슈는 저장된 채 안내 */
export async function addIssueWithFiles(s: PmStore, x: PmIssueInput, me: string, n: IssueNoticeOpts, list: readonly PickedFile[], load: () => Promise<PmFileStore>) {
  const r = await addIssueNotify(s, x, me, n);
  return { ...r, files: list.length ? await attachIssueFiles(s, r.issue.id, list, me, load) : null };
}

/**
 * 주소 · 🔔 로 연 이슈 번호 판정 (RI-3 꼭-1 · 3-11) — 화면 목록은 30초 · 화면이 새로 붙을 때만 다시 읽어서 방금 등록된 이슈가 아직 없을 수 있음.
 * 목록에 없거나 알림 · 주소로 들어왔으면(fresh — 최신 댓글 · 회신이 보이게) 한 번 다시 읽고 판정: 있으면 'open' · 다시 읽어도 없으면 'gone'(안내) ·
 * 다시 읽기가 실패하면 목록에 있으면 'open', 없으면 'fail'(없다고 단정하지 않음). 메모리 · DB 모드 같은 길(latestSnapshot)
 */
export async function issueOpenCheck(id: string, shown: PmSnapshot | null | undefined, reread: () => Promise<PmSnapshot>, fresh: boolean): Promise<'open' | 'gone' | 'fail'> {
  const has = (s: PmSnapshot | null | undefined) => !!s?.issues.some((x) => x.id === id);
  if (has(shown) && !fresh) return 'open';
  try {
    return has(await reread()) ? 'open' : 'gone';
  } catch {
    return has(shown) ? 'open' : 'fail';
  }
}
/** 방금 읽은 목록이면 다시 안 읽는 시간 — PM 을 처음 열며 알림 주소로 들어와도 읽기 한 번 (RI-3 새사소-1) */
export const PM_REREAD_FRESH_MS = 3_000;
/** 화면 목록을 다시 읽음 (캐시에도 넣음 — 화면이 새 목록으로 다시 그려짐). 마지막으로 읽은 지 freshMs 안이면 캐시 그대로 */
export function refetchPmSnapshot(qc: QueryClient, load: () => Promise<PmSnapshot> = () => latestSnapshot(pmStore()), freshMs = PM_REREAD_FRESH_MS) {
  return qc.fetchQuery({ queryKey: SNAP_KEY, queryFn: load, staleTime: freshMs });
}
export function useRefetchPmSnapshot() {
  const qc = useQueryClient();
  return (freshMs = PM_REREAD_FRESH_MS) => refetchPmSnapshot(qc, undefined, freshMs);
}

/** 저장 뒤 화면에 저장소 상태를 넣음 — 읽은 시각은 그대로라 30초 세기가 이어짐 */
export function applyPmSnapshot(qc: QueryClient) {
  qc.setQueryData(SNAP_KEY, pmStore().peek().snap, { updatedAt: qc.getQueryState(SNAP_KEY)?.dataUpdatedAt });
}

/** 화면에서 여러 번 쓰는 파생값 — 업무별 상태·실적(티켓 반영), 완료 기록, 세부 작업 묶음, 티켓 색인 */
export interface PmDerived {
  snap: PmSnapshot;
  today: string;
  liveMap: Map<string, Live>;
  doneMap: Map<string, PmTaskDone>;
  fnMap: Map<string, PmTaskFunctions>;
  subsByTask: Map<string, PmSubtask[]>;
  taskMap: Map<string, PmTask>;
  /** 업무 ID → 업무 티켓 (취소·세부·옛 티켓 제외) */
  taskTicket: Map<string, PmTicket>;
  ticketMap: Map<string, PmTicket>;
  ctx: FilterCtx;
  /** 산출물 상태 (4단계, 데모 docOf) — 고른 기록 → 업무 티켓 파일 → 미작성 */
  docOf: (t: PmTask) => DocState;
}

export function usePmDerived(nameOf?: (id: string) => string): PmDerived | null {
  const q = usePmSnapshot();
  const snap = q.data;
  return useMemo(() => (snap ? derivePm(snap, nameOf) : null), [snap, nameOf]);
}

/** 파생값 계산 (순수 함수) — 화면 훅과 최신 값 저장(G2, 저장소 지금 상태에서)이 같은 계산 한 벌을 씀 */
export function derivePm(snap: PmSnapshot, nameOf?: (id: string) => string): PmDerived {
  {
    const today = todayStr();
    const taskTicket = taskTicketIndex(snap.tickets);
    const ticketMap = new Map(snap.tickets.map((x) => [x.no, x]));
    const liveMap = new Map(snap.tasks.map((t) => [t.id, liveOf(t, taskTicket.get(t.id))]));
    const doneMap = new Map(snap.done.map((d) => [d.id, d]));
    const fnMap = new Map(snap.functions.map((f) => [f.id, f]));
    const subsByTask = new Map<string, PmSubtask[]>();
    for (const s of [...snap.subtasks].sort((a, b) => a.order - b.order)) {
      const a = subsByTask.get(s.taskId) ?? [];
      a.push(s);
      subsByTask.set(s.taskId, a);
    }
    const taskMap = new Map(snap.tasks.map((t) => [t.id, t]));
    const ctx: FilterCtx = {
      today,
      liveMap,
      ticketed: new Set(taskTicket.keys()),
      // 언제·누가 완료: 직접 완료 기록 → 업무 티켓 승인 → 변경 이력 (doneInfo)
      doneInfo: (t) => {
        const l = liveMap.get(t.id) ?? liveOf(t);
        const own = d0(t, l);
        if (own && own.date) return own;
        const tk = ticketDoneInfo(taskTicket.get(t.id));
        return tk ? { date: tk.date, by: tk.by, prevPct: null, ticketNo: tk.ticketNo } : own;
      },
      nameOf,
    };
    function d0(t: PmTask, l: Live) { return doneInfoOf(t, l, doneMap, snap!.logs); }
    const docMap = new Map(snap.docs.map((x) => [x.id, x]));
    const docState = (t: PmTask) => docOf(t, docMap, taskTicket.get(t.id));
    return { snap, today, liveMap, doneMap, fnMap, subsByTask, taskMap, taskTicket, ticketMap, ctx, docOf: docState };
  }
}

function useApply() {
  const qc = useQueryClient();
  return () => applyPmSnapshot(qc);
}

export function usePmMutations(me: string, nameOf?: (id: string) => string) {
  const done = useApply();
  const s = pmStore();
  const nm = nameOf ?? ((x: string) => x);
  const useM = <A, R = unknown>(fn: (a: A) => Promise<R>) => useMutation({ mutationKey: PM_MUTATION_KEY, mutationFn: fn, onSuccess: () => { clearPmSaveError(); done(); }, onError: (e) => { reportPmSaveError(e); done(); } });
  return {
    addTask: useM((t: PmTask) => s.addTask(t, me)),
    updateTask: useM(({ id, next, base }: { id: string; next: PmTask; base: PmBases }) => s.withBase(base).updateTask(id, next, me, nameOf)),
    // G1: 화면 값으로 통째 쓰는 저장 — 표 = 저장 누를 때 화면의 그 기록 (화면이 저장소보다 늦은 몇 초 동안 남의 변경을 덮지 않게)
    bulkUpdate: useM(({ items, base }: { items: Array<{ next: PmTask; summary: string }>; base: PmBases }) => s.withBase(base).bulkUpdate(items, me)),
    setProgress: useM(({ id, pct, why }: { id: string; pct: number; why: string }) => s.setProgress(id, pct, why, me)),
    addSubtask: useM(({ taskId, text, assigneeId, due, est }: { taskId: string; text: string; assigneeId: string; due: string; est?: number }) => s.addSubtask(taskId, text, assigneeId, due, me, todayStr(), est ?? 0)),
    updateSubtask: useM(({ id, patch }: { id: string; patch: Partial<Omit<PmSubtask, 'id' | 'taskId' | 'doneDate' | 'doneBy'>> }) => s.updateSubtask(id, patch, me)),
    removeSubtask: useM((id: string) => s.removeSubtask(id)),
    // 업무계획 (3-6)
    // G2: 그날 업무계획은 값 대신 '최신에서 만드는 함수'만 받음 (usePmPlan planDayEdit)
    setPlanDay: useM(({ make }: { make: PmMake<[string, string, PmPlanItem[]]> }) => s.latest('setPlanDay', make)),
    resetBaseline: useM(({ projectId, label }: { projectId: string; label: string }) => s.resetBaseline(projectId, label, me)),
    // 티켓
    issueTickets: useM((list: PmTicket[]) => s.issueTickets(list)),
    moveTicket: useM(({ no, to, cmt }: { no: string; to: PmTicket['status']; cmt: string }) => s.moveTicket(no, to, cmt, me, nm)),
    putTicket: useM(({ x, base }: { x: PmTicket; base: PmBases }) => s.withBase(base).putTicket(x)),
    // G2: 티켓 진행률(끌기 · 화살표 키) — 차례 때 최신 티켓에서 계산, 접수 · 진행 중이 아니면 안 씀 (M2)
    ticketProg: useM(({ no, pct }: { no: string; pct: number }) => s.latest('putTicket', ticketProgMake(no, pct, me))),
    commentTicket: useM(({ no, text }: { no: string; text: string }) => s.commentTicket(no, text, me)),
    addTicketFile: useM(({ no, name }: { no: string; name: string }) => s.addTicketFile(no, name, me)),
    removeTicketFile: useM(({ no, index }: { no: string; index: number }) => s.removeTicketFile(no, index, me)),
    // 6단계: 사업 등록 · 수정 · 삭제
    addProject: useM(({ p, tpl, keepPeople }: { p: PmProject; tpl: string; keepPeople: boolean }) => s.addProject(p, tpl, keepPeople, me)),
    updateProject: useM(({ p, base }: { p: PmProject; base: PmBases }) => s.withBase(base).updateProject(p, me)),
    removeProject: useM((id: string) => s.removeProject(id, me)),
    // 6-2: 기준정보
    setTlinks: useM((pairs: Array<[string, string | null]>) => s.setTlinks(pairs)),
    addStdToProject: useM(({ projectId, rows, note }: { projectId: string; rows: Array<{ stdId: string; code?: string; start?: string; end?: string }>; note: string }) => s.addStdToProject(projectId, rows, note, me)),
    stdFromTask: useM((taskId: string) => s.stdFromTask(taskId)),
    saveCode: useM(({ c, base }: { c: Parameters<typeof s.saveCode>[0]; base: PmBases }) => s.withBase(base).saveCode(c, me)),
    removeCode: useM((id: string) => s.removeCode(id)),
    moveStage: useM(({ id, dir }: { id: string; dir: -1 | 1 }) => s.moveStage(id, dir)),
    moveStd: useM(({ id, dir }: { id: string; dir: -1 | 1 }) => s.moveStd(id, dir)),
    saveStd: useM(({ x, base }: { x: Parameters<typeof s.saveStd>[0]; base: PmBases }) => s.withBase(base).saveStd(x)),
    removeStd: useM((id: string) => s.removeStd(id)),
    saveOrg: useM(({ o, base }: { o: Parameters<typeof s.saveOrg>[0]; base: PmBases }) => s.withBase(base).saveOrg(o)),
    removeOrg: useM((id: string) => s.removeOrg(id)),
    // 6-4 지원 기준 · 단가 · 품목 · 단가
    saveMoneyCfg: useM(({ c, base }: { c: Parameters<typeof s.saveMoneyCfg>[0]; base: PmBases }) => s.withBase(base).saveMoneyCfg(c)),
    saveFundRule: useM(({ r, base }: { r: Parameters<typeof s.saveFundRule>[0]; base: PmBases }) => s.withBase(base).saveFundRule(r)),
    removeFundRule: useM((id: string) => s.removeFundRule(id)),
    saveItem: useM(({ it, base }: { it: Parameters<typeof s.saveItem>[0]; base: PmBases }) => s.withBase(base).saveItem(it)),
    removeItem: useM((id: string) => s.removeItem(id)),
    // 6-5 견적 작성
    // 새 견적: 저장이 끝나면 표에 새 계약 줄을 더함 (같은 표로 그 계약을 또 저장해도 안 막힘 — M4). 재원 줄은 저장소가 새 기록으로 바꿈
    saveQuote: useM(async ({ E, src, base }: { E: Parameters<typeof s.saveQuote>[0]; src: string; base: PmBases }) => {
      const r = await s.withBase(base).saveQuote(E, src);
      if (!base.some((b) => b.field === 'contracts')) base.push(pmBase('contracts', r.c.id, r.c));
      return r;
    }),
    removeContract: useM((id: string) => s.removeContract(id)),
    registerItems: useM(({ lines, src, date }: { lines: Parameters<typeof s.registerItems>[0]; src: string; date: string }) => s.registerItems(lines, src, date)),
    // 6-6 사업별 수익 · 손익
    saveFund: useM(({ f, base }: { f: Parameters<typeof s.saveFund>[0]; base: PmBases }) => s.withBase(base).saveFund(f)),
    savePay: useM(({ p, base }: { p: Parameters<typeof s.savePay>[0]; base: PmBases }) => s.withBase(base).savePay(p)),
    removePay: useM((id: string) => s.removePay(id)),
    saveCost: useM(({ c, base }: { c: Parameters<typeof s.saveCost>[0]; base: PmBases }) => s.withBase(base).saveCost(c)),
    removeCost: useM((id: string) => s.removeCost(id)),
    saveOh: useM(({ m: mo, amt, memo, def, base }: { m: string; amt: number | null; memo: string; def: number | null; base: PmBases }) => s.withBase(base).saveOh(mo, amt, memo, def, me)),
    completeTasks: useM(({ ids, note }: { ids: string[]; note: string }) => s.completeTasks(ids, note, me)),
    setTaskDates: useM(({ items, note, base }: { items: Array<{ id: string; start: string; end: string }>; note: string; base: PmBases }) => s.withBase(base).setTaskDates(items, note, me)),
    // 5단계: 이슈 (여러 화면에서 등록 창을 열어서 여기 둠)
    // 등록 · 수정 · 회신 · 댓글은 저장이 끝난 뒤 그룹웨어 알림 (11장 I-3) — 돌려받는 notice = 보낸 수 · 실패 수 (화면 안내)
    // 새 이슈의 파일 (I-4) = 등록이 끝나 최종 번호를 받은 뒤 올림. 첨부가 꺼진 모드(DB 모드 — ISSUE_FILES_DB_ON)는 훅이 거르지 않고 저장소 고르기(pmFileStore)가 거절 — 실제 저장소 0
    addIssue: useM(({ x, notice, files = [] }: { x: PmIssueInput; notice: IssueNoticeHook; files?: PickedFile[] }) => addIssueWithFiles(s, x, me, { ...notice, repo: pmNoticeRepo }, files, pmFileStore)),
    updateIssue: useM(({ id, x, base, notice }: { id: string; x: PmIssueInput; base: PmBases; notice: IssueNoticeHook }) => updateIssueNotify(s, base, id, x, me, { ...notice, repo: pmNoticeRepo })),
    removeIssue: useM((id: string) => s.removeIssue(id)),
    escalateIssue: useM((id: string) => s.escalateIssue(id, me)),
    // 2차: 댓글 (11장 I-2 — 새 'note' 문서 1건, 막히지 않음)
    addIssueNote: useM(({ id, text, notice, files = [] }: { id: string; text: string; notice: IssueNoticeHook; files?: PickedFile[] }) => noteIssueNotify(s, id, text, me, { ...notice, repo: pmNoticeRepo }, files, pmFileStore)),
    // 2차: 이슈 첨부 더하기 · 지우기 (11장 I-4 — 최신 값 위에서 목록 칸 고침, 새 저장 함수 없음)
    attachIssueFiles: useM(({ id, files }: { id: string; files: PickedFile[] }) => attachIssueFiles(s, id, files, me, pmFileStore)),
    removeIssueFile: useM(({ id, path }: { id: string; path: string }) => detachIssueFile(s, id, path, me, pmFileStore)),
    // 2차: 협조 요청 회신 · 송수신 확인 (11장 — 최신 값 위에 한 줄 더함). 송수신 확인은 그룹웨어 알림 없음 (3-9)
    replyIssue: useM(({ id, r, notice }: { id: string; r: ReplyInput; notice: IssueNoticeHook }) => replyIssueNotify(s, id, r, me, nowLocalIso(), todayStr(), { ...notice, repo: pmNoticeRepo })),
    confirmIssue: useM(({ id, c, org }: { id: string; c: ConfirmInput; org: IssueOrg }) => s.latest('updateIssue', issueConfirmMake(id, c, me, org, nowLocalIso()))),
    // 5단계: 회의록 · 액션 아이템
    addMeeting: useM((x: Parameters<typeof s.addMeeting>[0]) => s.addMeeting(x, me)),
    updateMeeting: useM(({ id, x, base }: { id: string; x: Parameters<typeof s.updateMeeting>[1]; base: PmBases }) => s.withBase(base).updateMeeting(id, x)),
    removeMeeting: useM((id: string) => s.removeMeeting(id)),
    addAction: useM((x: Parameters<typeof s.addAction>[0]) => s.addAction(x, me)),
    updateAction: useM(({ id, x, base }: { id: string; x: Parameters<typeof s.updateAction>[1]; base: PmBases }) => s.withBase(base).updateAction(id, x, me)),
    removeAction: useM((id: string) => s.removeAction(id)),
    setActionDone: useM(({ id, done }: { id: string; done: boolean }) => s.setActionDone(id, done, me)),
    // 5단계: 주간 진행률 · 보고서
    setReport: useM(({ projectId, week, patch }: { projectId: string; week: string; patch: { note?: string; req?: string } }) => s.setReport(projectId, week, patch, me)),
    sendUpdRequest: useM(({ whoId, projectId }: { whoId: string; projectId: string }) => s.sendUpdRequest(whoId, projectId, me)),
  };
}

// ── 사업 현황 (3단계) ─────────────────────────────────

export interface PmSiteRow {
  p: PmProject;
  c: SiteCtx;
  b: SiteBrief;
  stage: SiteStage;
}

/** 사업마다 기한·단계·신호 계산 (통합 사업 현황·사업별 화면). 업무가 없고 협약 시작일도 없는 사업은 뺌 (데모 sitesAll) */
export function usePmSites(d: PmDerived | null): { rows: PmSiteRow[]; all: PmSiteRow[] } | null {
  return useMemo(() => {
    if (!d) return null;
    const { snap, today, liveMap } = d;
    const X: SiteInputs = {
      tasks: snap.tasks, liveMap, plans: snap.plans, gov: snap.gov, planChecks: snap.planChecks, govLinks: snap.govLinks,
      agreements: snap.agreements, baselines: snap.baselines, issues: snap.issues, reports: snap.reports,
    };
    const all = snap.projects
      .map((p) => {
        const c = siteCtxOf(p, X, today);
        const tkDates = snap.tickets.filter((x) => x.projectId === p.id).flatMap((x) => x.hist.map((h) => h.date));
        const upd = lastUpdate(snap.baseDate, snap.logs.filter((l) => l.projectId === p.id), tkDates, today);
        return { p, c, b: siteBrief(c, upd), stage: siteStage(c) };
      })
      .filter((r) => r.c.ts.length || r.p.start)
      // 사업 번호 순 (데모 S.sites 순서: P2 신광 · P3 효광 · P4 한일 …)
      .sort((a, b) => Number(a.p.id.replace(/\D/g, '')) - Number(b.p.id.replace(/\D/g, '')));
    return { all, rows: all.filter((r) => !isDrop(r.p)) };
  }, [d]);
}

export function usePmSiteMutations(me: string) {
  const done = useApply();
  const s = pmStore();
  const useM = <A, R = unknown>(fn: (a: A) => Promise<R>) => useMutation({ mutationKey: PM_MUTATION_KEY, mutationFn: fn, onSuccess: () => { clearPmSaveError(); done(); }, onError: (e) => { reportPmSaveError(e); done(); } });
  return {
    checkDeadlines: useM(({ items, date, bulk }: { items: Array<{ projectId: string; kind: 'gov' | 'plan'; id: string }>; date: string; bulk: boolean }) => s.checkDeadlines(items, date, me, bulk)),
    uncheckDeadline: useM(({ projectId, kind, id }: { projectId: string; kind: 'gov' | 'plan'; id: string }) => s.uncheckDeadline(projectId, kind, id)),
    setGovResult: useM(({ projectId, itemId, x, base }: { projectId: string; itemId: string; x: Parameters<typeof s.setGovResult>[2]; base: PmBases }) => s.withBase(base).setGovResult(projectId, itemId, x, me)),
    removeGovResult: useM(({ projectId, itemId }: { projectId: string; itemId: string }) => s.removeGovResult(projectId, itemId)),
    setFixItemState: useM(({ projectId, itemId, fixId, action, note }: { projectId: string; itemId: string; fixId: string; action: '조치 완료' | '확인' | '반려' | '조치 전'; note: string }) => s.setFixItemState(projectId, itemId, fixId, action, note, me)),
    saveAgreement: useM(({ x, base }: { x: PmAgreementChange; base: PmBases }) => s.withBase(base).saveAgreement(x, me)),
    removeAgreement: useM((id: string) => s.removeAgreement(id)),
    setGovLink: useM(({ projectId, itemId, taskIds, base }: { projectId: string; itemId: string; taskIds: string[] | null; base: PmBases }) => s.withBase(base).setGovLink(projectId, itemId, taskIds)),
    setTaskDates: useM(({ items, note, base }: { items: Array<{ id: string; start: string; end: string }>; note: string; base: PmBases }) => s.withBase(base).setTaskDates(items, note, me)),
    setBidResult: useM(({ projectId, v }: { projectId: string; v: '' | '선정' | '탈락' }) => s.setBidResult(projectId, v, me)),
    // 팀 현황 (3-4)
    setLoadMax: useM((v: number) => s.setLoadMax(v)),
    // 내 업무 (3-5)
    setLater: useM(({ taskId, on }: { taskId: string; on: boolean }) => s.setLater(me, taskId, on)),
    markNoChange: useM((taskIds: string[]) => s.markNoChange(taskIds, me)),
    approveMilestone: useM(({ taskId, byName }: { taskId: string; byName: string }) => s.approveMilestone(taskId, me, byName)),
    setActionDone: useM(({ id, done }: { id: string; done: boolean }) => s.setActionDone(id, done, me)),
    // 업무계획 (3-6)
    ensureCarryFrom: useM((date: string) => s.ensureCarryFrom(date)),
    addPlanRep: useM(({ wd, text }: { wd: number[]; text: string }) => s.addPlanRep(me, wd, text)),
    removePlanRep: useM((index: number) => s.removePlanRep(me, index)),
    savePdfDraft: useM((x: { date: string; dept: string; name: string; rows: Array<[string, string, string]>; at: string }) => s.savePdfDraft({ ...x, who: me })),
    removePdfDraft: useM((date: string) => s.removePdfDraft(me, date)),
    // 3-7: 성과지표 · 알림 · 즐겨찾기
    saveKpiDef: useM(({ x, base }: { x: Parameters<typeof s.saveKpiDef>[0]; base: PmBases }) => s.withBase(base).saveKpiDef(x)),
    removeKpiDef: useM((id: string) => s.removeKpiDef(id)),
    saveKpiMeas: useM(({ x, base }: { x: Parameters<typeof s.saveKpiMeas>[0]; base: PmBases }) => s.withBase(base).saveKpiMeas(x, me)),
    removeKpiMeas: useM((id: string) => s.removeKpiMeas(id)),
    addAiMeas: useM((x: Parameters<typeof s.addAiMeas>[0]) => s.addAiMeas(x, me)),
    setSeen: useM(({ txt, on }: { txt: string; on: boolean }) => s.setSeen(me, txt, on)),
    toggleFav: useM((f: { v: string; k: string }) => s.toggleFav(me, f)),
    // 4단계: 산출물
    setDoc: useM(({ taskId, st }: { taskId: string; st: PmDoc['st'] }) => s.setDoc(taskId, st, me)),
    uploadDoc: useM(({ taskId, name }: { taskId: string; name: string }) => s.uploadDoc(taskId, name, me)),
    // 4단계: 요구사항(CR)
    addCr: useM((x: Parameters<typeof s.addCr>[0]) => s.addCr(x, me)),
    updateCr: useM(({ id, x, base }: { id: string; x: Parameters<typeof s.updateCr>[1]; base: PmBases }) => s.withBase(base).updateCr(id, x)),
    removeCr: useM((id: string) => s.removeCr(id)),
    // 검토 창은 열 때 본 일정 · 비용 영향으로 승인하므로 그 CR 표를 같이 (M2)
    reviewCr: useM(({ id, decision, comment, base }: { id: string; decision: '승인' | '반려'; comment: string; base: PmBases }) => s.withBase(base).reviewCr(id, decision, comment, me)),
    linkCrTask: useM(({ id, taskId }: { id: string; taskId: string }) => s.linkCrTask(id, taskId)),
  };
}
