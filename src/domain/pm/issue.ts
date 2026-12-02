import { addDays, diffDays } from './rules';
import { PM_ISSUE_ACK_HOWS, type PmIssue, type PmIssueConfirm, type PmIssueFile, type PmIssueNote, type PmIssueReply } from './schema';

/**
 * 이슈 — 이슈 메뉴 (화면 하나, 데모 pRisk 4188 · issueForm 3182 · esc 5938).
 * 처리 흐름 보드: 열림 → 대응 중 → 해결. 위 분류 칸은 눌러서 거르기.
 * 2차 (설계 11장 — 회사 특별지시 2 '팀간 업무협조'): 요청 팀 · 수신 팀 · 처리 우선순위 · 회신 · 송수신 확인. 순수 함수 — 오늘 · 시각 · 조직은 인자로.
 */
export const ISSUE_CATS = ['설비 통신 장애', '네트워크 단절', '현장 협조 지연', '코드 버그', '설비업체 데이터 지연', '데이터 품질', '요구사항 변경', '기타'] as const;
/** 위 분류 칸 4개 (pRisk CATS) — 나머지는 '기타'로 거름 */
export const ISSUE_TILES = ['설비 통신 장애', '현장 협조 지연', '코드 버그', '데이터 품질'] as const;
export const ISSUE_FORM_SEVS = ['긴급', '높음', '보통'] as const;
export const ISSUE_STATES = ['열림', '대응중', '해결'] as const;

export const issueOpen = (i: PmIssue) => i.status !== '해결';
/** 열린 지 며칠 (age) */
export const issueAge = (i: PmIssue, today: string) => (i.date ? diffDays(i.date, today) : 0);
const SEV: Record<string, number> = { 긴급: 0, 높음: 1, 보통: 2, 낮음: 3 };

// ── 팀간 업무협조 (11장) ──────────────────────────────

type Prio = Exclude<PmIssue['prio'], ''>;
/** 우선순위 화면 · 알림 글자 = 원문 — '긴급' 은 늘 '(1~2일 내 처리)' 까지 써서 심각도 '긴급' 과 구분 (11.2 · RI-0 틀-6) */
export const ISSUE_PRIO_LABEL: Readonly<Record<Prio, string>> = { 즉시: '즉시 처리', 당일: '당일 처리', 긴급: '긴급 (1~2일 내 처리)', 지정: '지정 일자까지 처리', 통보: '처리 일자 통보 요망' };
const PRIO_RANK: Readonly<Record<string, number>> = { 즉시: 0, 당일: 1, 긴급: 2, 지정: 3, 통보: 4 };
/** 심각도 태그 글자 — 우선순위와 같은 '긴급' 두 글자만 나오지 않게 */
export const issueSevLabel = (sev: string) => `심각도 ${sev || '보통'}`;
/** 사업 없는 이슈 (보드 사업 거르기 값) */
export const ISSUE_COMMON = '공통';

/** 협조 요청 = 수신 팀이나 우선순위가 있는 이슈. 둘 다 빈 이슈 = 옛 이슈 (지금 규칙 그대로) */
export const isCoop = (i: Pick<PmIssue, 'toDept' | 'prio'>) => !!(i.toDept || i.prio);
/** 요청 팀 = 수신 팀 ('팀 안') */
export const issueSameTeam = (i: PmIssue) => !!i.toDept && i.toDept === i.fromDept;

/** 조직 (그룹웨어 조직도 — 읽기만). 사람 목록에 없는 사람(퇴사 · 테스트 계정)은 deptsOf = [] */
export interface IssueOrg {
  /** 그 사람의 부서 id — 본직 먼저, 겸직 포함 */
  deptsOf: (userId: string) => readonly string[];
  /** 상위 부서 id (없으면 '') */
  parentOf: (deptId: string) => string;
  /** 지금 부서 이름 (없는 부서면 '') */
  deptName: (deptId: string) => string;
}
/** 부서 이름 — 빈 칸 = '미입력', 없어진 부서 = '(없는 부서)' (빈 칸으로 숨기지 않음, 0.1) */
export const deptLabel = (id: string, org: IssueOrg) => (id ? org.deptName(id) || '(없는 부서)' : '미입력');
/** d 가 top 이거나 top 아래 부서인가 (본부로 온 요청 = 산하 부서도 — 총괄 결정 12/01) */
function under(d: string, top: string, org: IssueOrg): boolean {
  const seen = new Set<string>();
  for (let x = d; x && !seen.has(x); x = org.parentOf(x)) {
    if (x === top) return true;
    seen.add(x);
  }
  return false;
}
/** 받은 요청 — 지금 수신 팀(또는 그 위 부서)이 내 부서들 중 하나 · 또는 내가 수신 담당자 */
export function issueGot(i: PmIssue, me: string, org: IssueOrg): boolean {
  if (!isCoop(i) || !me) return false;
  if (i.ownerId === me) return true;
  return !!i.toDept && org.deptsOf(me).some((d) => under(d, i.toDept, org));
}
/** 보낸 요청 — 내가 올림 · 또는 요청 팀이 내 부서들 중 하나 */
export function issueSent(i: PmIssue, me: string, org: IssueOrg): boolean {
  if (!me) return false;
  return i.by === me || (!!i.fromDept && org.deptsOf(me).includes(i.fromDept));
}
/** 회신할 수 있나 — 수신 팀 사람(본직 · 겸직 · 산하) · 수신 담당자, 요청자 본인 아님 · 해결 아님 · 수신 팀 있음 */
export function canReply(i: PmIssue, me: string, org: IssueOrg): boolean {
  if (!i.toDept || i.status === '해결' || !me || me === i.by) return false;
  return issueGot(i, me, org);
}
/** 송수신 확인을 기록할 수 있나 — 요청 쪽 · 수신 쪽 사람 */
export const canConfirm = (i: PmIssue, me: string, org: IssueOrg) => isCoop(i) && (issueGot(i, me, org) || issueSent(i, me, org));

/** 지금 회신 = 지금 수신 팀으로 온 마지막 회신 (수신 팀을 바꾸면 앞 팀 회신은 목록에만 — '회신 대기') */
export function issueReply(i: PmIssue): PmIssueReply | null {
  if (!i.toDept) return null;
  for (let k = i.replies.length - 1; k >= 0; k--) if (i.replies[k].dept === i.toDept) return i.replies[k];
  return null;
}
/** 처리 기한 — 기준일 = 등록일(at), 달력일. 정할 수 없으면 '' (빈 날짜에 addDays 를 부르지 않음) */
export function issueDue(i: PmIssue): string {
  if (!i.prio) return '';
  if (i.prio === '지정') return i.dueDate;
  if (i.prio === '통보') { const r = issueReply(i); return r?.ok === '가능' ? r.plan : ''; }
  if (!i.at) return '';
  return i.prio === '긴급' ? addDays(i.at, 2) : i.at;
}
/** 기한이 없을 때 보일 글 */
export const issueWaitText = (i: PmIssue) => (i.prio === '통보' && !issueReply(i) ? '일자 통보 대기' : '');
/** '불가' 회신 = 처리 불가 */
export const issueRefused = (i: PmIssue) => issueReply(i)?.ok === '불가';
/** 지연 = 해결 아님 · 불가 회신 아님 · 기한 < 오늘 (기한 = 오늘이면 아직) */
export function issueLate(i: PmIssue, today: string): boolean {
  if (i.status === '해결' || issueRefused(i)) return false;
  const due = issueDue(i);
  return !!due && due < today;
}
/** 송수신 확인됨 = 확인 기록 1건 이상 · 또는 지금 회신 있음 */
export const issueAck = (i: PmIssue) => i.confirms.length > 0 || !!issueReply(i);
/** 송수신 미확인 = 새 협조 요청(우선순위 있음) · 해결 아님 · 확인 · 회신 둘 다 없음 (옛 이슈는 안 셈) */
export const issueUnack = (i: PmIssue) => !!i.prio && i.status !== '해결' && !issueAck(i);

export type ReplyInput = { ok: '' | PmIssueReply['ok']; why: string; plan: string };
/** 회신 확인 — [글, 칸] 또는 null */
export function replyCheck(i: PmIssue, r: ReplyInput, today: string): [string, string] | null {
  if (!r.ok) return ['처리 가능 / 불가를 골라 주세요', 'ok'];
  if (r.ok === '불가' && !r.why.trim()) return ['처리 불가 사유를 적어 주세요', 'why'];
  if (r.ok === '가능' && i.prio === '통보' && !r.plan) return ['처리 일자 통보 요망 — 처리 예정일을 적어 주세요', 'plan'];
  if (r.ok === '가능' && r.plan && r.plan < today) return ['처리 예정일이 오늘보다 앞입니다', 'plan'];
  return null;
}
/** 회신 한 줄 더한 이슈 — '가능' 이고 열림이면 대응중. 할 수 없으면 Error (저장 함수도 막음) */
export function issueWithReply(i: PmIssue, r: ReplyInput, me: string, org: IssueOrg, at: string, today: string): PmIssue {
  if (!canReply(i, me, org)) throw new Error(i.status === '해결' ? '해결된 요청에는 회신할 수 없습니다' : !i.toDept ? '수신 팀을 정하면 회신할 수 있습니다' : '수신 팀 사람 · 수신 담당자만 회신할 수 있습니다');
  const e = replyCheck(i, r, today);
  if (e) throw new Error(e[0]);
  // 불가 회신은 처리 예정일을 묻지도 남기지도 않음 (RI-1 사소-1)
  const reply: PmIssueReply = { ok: r.ok as PmIssueReply['ok'], why: r.why.trim(), plan: r.ok === '불가' ? '' : r.plan, dept: i.toDept, by: me, at };
  return { ...i, replies: [...i.replies, reply], status: r.ok === '가능' && i.status === '열림' ? '대응중' : i.status };
}
export type ConfirmInput = { how: PmIssueConfirm['how']; withId: string; memo: string };
/** 송수신 확인 한 줄 더한 이슈 (상태는 안 바꿈) */
export function issueWithConfirm(i: PmIssue, c: ConfirmInput, me: string, org: IssueOrg, at: string): PmIssue {
  if (!canConfirm(i, me, org)) throw new Error('요청 쪽 · 수신 쪽 사람만 송수신 확인을 기록할 수 있습니다');
  if (!(PM_ISSUE_ACK_HOWS as readonly string[]).includes(c.how)) throw new Error('확인 방법(대면 · 통화 · 메신저 · 기타)을 골라 주세요');
  return { ...i, confirms: [...i.confirms, { how: c.how, withId: c.withId, by: me, at, memo: c.memo.trim() }] };
}

// ── 보드 ─────────────────────────────────────────────

export type IssueLane = '열림' | '대응중' | '해결';
export interface IssueBoard {
  lanes: Record<IssueLane, PmIssue[]>;
  /** 사업으로 거른 미해결 · 긴급/높음 · 7일 넘음 */
  nOpen: number;
  nHot: number;
  nOld: number;
  /** 분류 칸 숫자 (미해결) */
  tile: Record<string, number>;
}
/** 보기 · 거르기 (11.2 보드) — 기본 = 전체 · 거르기 없음 = 지금 보드 */
export interface IssueFilter {
  view: 'all' | 'got' | 'sent';
  me: string;
  org?: IssueOrg;
  /** '' = 전체 · 우선순위 · 'old' = 옛 이슈 */
  prio: '' | Prio | 'old';
  /** 회신: 대기 · 가능 · 불가 (협조 요청만) */
  reply: '' | 'wait' | '가능' | '불가';
  /** 송수신: 확인 · 미확인 (협조 요청만) */
  ack: '' | 'yes' | 'no';
  /** 기한 지남만 */
  late: boolean;
}
export const ISSUE_FILTER_ALL: IssueFilter = { view: 'all', me: '', prio: '', reply: '', ack: '', late: false };
function pass(i: PmIssue, f: IssueFilter, today: string): boolean {
  if (f.view === 'got' && !(f.org && issueGot(i, f.me, f.org))) return false;
  if (f.view === 'sent' && !(f.org && issueSent(i, f.me, f.org))) return false;
  if (f.prio && (f.prio === 'old' ? !!i.prio : i.prio !== f.prio)) return false;
  const r = issueReply(i);
  if (f.reply && (!isCoop(i) || (f.reply === 'wait' ? !!r : r?.ok !== f.reply))) return false;
  if (f.ack && (!isCoop(i) || (f.ack === 'yes' ? !issueAck(i) : !issueUnack(i)))) return false;
  if (f.late && !issueLate(i, today)) return false;
  return true;
}
/**
 * 보드 (pRisk) — site 'all' · 사업 id · ISSUE_COMMON(사업 없음) / cat 'all' | 분류 | '기타'(칸 4개 밖) / f 보기 · 거르기.
 * 칸 안 순서 = 지연 → 우선순위(즉시 → 통보 → 옛 이슈) → 심각도 → 오래된 순 — 옛 이슈끼리는 지금 순서. 해결 칸 = 발생일 최근 순.
 */
export function issueBoard(all: readonly PmIssue[], site: string, cat: string, today: string, f: IssueFilter = ISSUE_FILTER_ALL): IssueBoard {
  const inSite = all.filter((i) => (site === 'all' || (site === ISSUE_COMMON ? !i.projectId : i.projectId === site)) && pass(i, f, today));
  const list = inSite.filter((i) => cat === 'all' || i.cat === cat || (cat === '기타' && !(ISSUE_TILES as readonly string[]).includes(i.cat)));
  const age = (i: PmIssue) => issueAge(i, today);
  const late = (i: PmIssue) => (issueLate(i, today) ? 0 : 1);
  const pr = (i: PmIssue) => (i.prio ? PRIO_RANK[i.prio] : 5);
  const srt = (x: PmIssue, y: PmIssue) => late(x) - late(y) || pr(x) - pr(y) || (SEV[x.sev] ?? 2) - (SEV[y.sev] ?? 2) || age(y) - age(x);
  const lanes: Record<IssueLane, PmIssue[]> = {
    열림: list.filter((i) => i.status !== '해결' && i.status !== '대응중').sort(srt),
    대응중: list.filter((i) => i.status === '대응중').sort(srt),
    해결: list.filter((i) => i.status === '해결').sort((x, y) => ((y.date || '') < (x.date || '') ? -1 : (y.date || '') > (x.date || '') ? 1 : 0)),
  };
  const open = inSite.filter(issueOpen);
  const tile: Record<string, number> = { all: open.length };
  for (const c of ISSUE_TILES) tile[c] = open.filter((i) => i.cat === c).length;
  return { lanes, nOpen: open.length, nHot: open.filter((i) => i.sev === '긴급' || i.sev === '높음').length, nOld: open.filter((i) => age(i) >= 7).length, tile };
}

const issueNo = (id: string) => Number(/^I-(\d+)/.exec(id)?.[1] ?? 0) || 0;
/** 다음 번호 I-001 = 이슈 **와 댓글 기록**에 나온 번호 중 가장 큰 것 + 1 — 지운 이슈의 번호를 새 이슈가 받아 옛 기록이 붙지 않게 (11장, RI-0 2-7) */
export function nextIssueId(list: readonly PmIssue[], notes: ReadonlyArray<Pick<PmIssueNote, 'issueId'>> = []): string {
  let n = list.reduce((a, x) => Math.max(a, issueNo(x.id)), 0);
  for (const x of notes) n = Math.max(n, issueNo(x.issueId));
  return `I-${String(n + 1).padStart(3, '0')}`;
}

// ── 댓글 · 기록 줄 (11장 I-2) ─────────────────────────

/** 한 댓글 글자 수 한도 — 문서 한도(1,000,000자)와 먼 값. 넘으면 저장 계층 오류 글 대신 이 안내 (RI-0 2-11) */
export const ISSUE_NOTE_MAX = 2000;
/** 댓글 확인 — 안내 글 또는 null. 공백뿐이면 막음 · 앞뒤 공백은 안 셈 */
export function noteCheck(text: string): string | null {
  const t = text.trim();
  if (!t) return '댓글을 입력해 주세요';
  if (t.length > ISSUE_NOTE_MAX) return `댓글은 ${ISSUE_NOTE_MAX.toLocaleString('en-US')}자까지 쓸 수 있습니다 (지금 ${t.length.toLocaleString('en-US')}자)`;
  return null;
}
/** 저장 계층이 id 를 붙이기 전의 기록 줄 */
export type IssueNoteDraft = Pick<PmIssueNote, 'issueId' | 'projectId' | 'by' | 'at' | 'text' | 'sys'> & { files?: PmIssueFile[] };
const replyText = (r: PmIssueReply) => (r.ok === '불가' ? `처리 불가 · 사유: ${r.why}` : ['처리 가능', r.plan && `처리 예정일 ${r.plan}`, r.why].filter(Boolean).join(' · '));
/**
 * 저장 한 번이 만드는 기록 줄 (그 저장 안에서 같이 씀 — 막히면 0, 번호를 다시 받으면 최종 번호):
 * 새 이슈 = 등록 · 늘어난 회신마다 회신 · 늘어난 확인마다 확인 · 상태가 바뀌면 상태 ('가능' 회신의 열림 → 대응중 포함). 내용만 고친 저장 = 0.
 * by = 저장한 사람 (회신 · 확인 줄은 그 줄을 쓴 사람 · 시각), at = 저장 시각
 */
export function issueRecordNotes(before: PmIssue | null, after: PmIssue, by: string, at: string): IssueNoteDraft[] {
  const base = { issueId: after.id, projectId: after.projectId };
  if (!before) return [{ ...base, by, at, text: after.title, sys: '등록' }];
  const out: IssueNoteDraft[] = [];
  const rs = after.replies.slice(before.replies.length);
  const cs = after.confirms.slice(before.confirms.length);
  for (const r of rs) out.push({ ...base, by: r.by, at: r.at || at, text: replyText(r), sys: '회신' });
  for (const c of cs) out.push({ ...base, by: c.by, at: c.at || at, text: [c.how, c.memo].filter(Boolean).join(' · '), sys: '확인' });
  // 첨부 (I-4) — 더한 것 한 줄 · 뺀 것 한 줄 (경로로 견줌)
  const had = new Set(before.files.map((f) => f.path));
  const has = new Set(after.files.map((f) => f.path));
  const added = after.files.filter((f) => !had.has(f.path));
  const gone = before.files.filter((f) => !has.has(f.path));
  if (added.length) out.push({ ...base, by, at, text: added.map((f) => f.name).join(' · '), sys: '첨부' });
  if (gone.length) out.push({ ...base, by, at, text: `지움 · ${gone.map((f) => f.name).join(' · ')}`, sys: '첨부' });
  if ((before.status || '열림') !== (after.status || '열림')) {
    const last = rs[rs.length - 1] ?? cs[cs.length - 1];
    out.push({ ...base, by: by || last?.by || '', at: last?.at || at, text: `${before.status || '열림'} → ${after.status || '열림'}`, sys: '상태' });
  }
  return out;
}
// ── 사진 · 파일 첨부 (11장 I-4) ───────────────────────
/** 이슈 한 건 · 댓글 한 건에 붙일 수 있는 파일 수 [총괄 결정 12/01] */
export const ISSUE_FILES_MAX = 10;
const ISSUE_NO_RE = /^I-\d{3,}$/;
/**
 * 지우기 막이 [결정 12/01 사용자 — 안전장치 ①] — `pm/issues/<그 이슈 번호>/<영숫자>[.<영숫자 1~5자>]` 꼴만 통과.
 * 앞뒤 공백 · 대문자 앞머리 · `..` · `%` · 한글 · 다른 이슈 번호 · 빈 값은 거절. 저장소를 부르기 전에 (저장소 지우기는 실패해도 조용해서 잘못 지워도 알 길이 없음)
 */
export function issueFilePathOk(path: string, issueId: string): boolean {
  if (!ISSUE_NO_RE.test(issueId)) return false;
  return new RegExp(`^pm/issues/${issueId}/[A-Za-z0-9]+(\\.[A-Za-z0-9]{1,5})?$`).test(path);
}
const isDataUrl = (url: string) => url.trim().toLowerCase().startsWith('data:');
/** 첨부 주소 꼴 — `http(s):` · `blob:`(메모리 모드)만 (RI-4 사소-4 — `javascript:` 같은 주소를 기록 · 열기 둘 다 안 받음) */
export const issueFileUrlOk = (url: string) => /^(https?:\/\/|blob:)/i.test((url || '').trim());
/**
 * 첨부 목록 확인 — 안내 글 또는 null. 한 건 10개 · 주소 없음 · 파일 내용(`data:` 주소 — 저장소 미연결 환경)은 문서에 넣지 않음 · `http(s)` · `blob` 아닌 주소 · 경로 막이.
 * 저장 함수(`updateIssue` 더한 첨부 · 댓글 첨부)도 이것으로 막음 — 화면을 거치지 않아도
 */
export function issueFilesCheck(files: readonly PmIssueFile[], issueId: string): string | null {
  if (files.length > ISSUE_FILES_MAX) return `파일은 한 건에 ${ISSUE_FILES_MAX}개까지 붙일 수 있습니다`;
  for (const f of files) {
    if (isDataUrl(f.url)) return '파일 저장소가 연결되지 않은 환경입니다 — 파일을 붙일 수 없습니다';
    if (!f.url.trim()) return '파일 주소가 없습니다';
    if (!issueFileUrlOk(f.url)) return '파일 주소가 올바르지 않습니다';
    if (!issueFilePathOk(f.path, issueId)) return '첨부 경로가 이 이슈의 것이 아닙니다';
  }
  return null;
}
/** 첨부를 더한 이슈 (최신 값 저장이 최신 이슈에 더함 — 남이 방금 붙인 첨부를 덮지 않음). 안 되면 Error */
export function issueWithFiles(i: PmIssue, add: readonly PmIssueFile[]): PmIssue {
  const files = [...i.files, ...add];
  const e = files.length > ISSUE_FILES_MAX ? issueFilesCheck(files, i.id) : issueFilesCheck(add, i.id);
  if (e) throw new Error(e);
  return { ...i, files };
}
export const ISSUE_FILE_NOT_MINE = '올린 사람만 첨부를 지울 수 있습니다';
/** 첨부 하나를 뺀 이슈 — 그 이슈 기록에 있고 막이를 통과한 경로만 (기록의 경로가 바뀌어 있어도 막이에 걸림, S-47) · 올린 사람만 (RI-4 사소-2) */
export function issueWithoutFile(i: PmIssue, path: string, me: string): PmIssue {
  const f = i.files.find((x) => x.path === path);
  if (!issueFilePathOk(path, i.id) || !f) throw new Error('이 이슈의 첨부가 아닙니다 — 다시 열어 확인해 주세요');
  if (!me || f.by !== me) throw new Error(ISSUE_FILE_NOT_MINE);
  return { ...i, files: i.files.filter((x) => x.path !== path) };
}
/**
 * 'take' 저장으로 바뀌는 첨부 확인 (저장 함수 막이) — 새로 더한 것 · 내용이 바뀐 것(같은 경로에 다른 주소 등, RI-4 사소-3)은 issueFilesCheck,
 * 빠진 것은 올린 사람만 (RI-4 사소-2). 안내 글 또는 null
 */
export function issueFilesChangeCheck(before: readonly PmIssueFile[], after: readonly PmIssueFile[], issueId: string, by: string): string | null {
  if (after.length > before.length && after.length > ISSUE_FILES_MAX) return issueFilesCheck(after, issueId);
  const had = new Map(before.map((f) => [f.path, JSON.stringify(f)]));
  const e = issueFilesCheck(after.filter((f) => had.get(f.path) !== JSON.stringify(f)), issueId);
  if (e) return e;
  const keep = new Set(after.map((f) => f.path));
  return before.some((f) => !keep.has(f.path) && (!by || f.by !== by)) ? ISSUE_FILE_NOT_MINE : null;
}
/** 미리보기 종류 — 사진(주소 있음 · 0바이트 아님 · svg 아님)만 image, 그 밖은 파일 아이콘 (4-14 — 죽지 않게) */
export function issueFileKind(f: Pick<PmIssueFile, 'mime' | 'size' | 'url'>): 'image' | 'file' {
  const m = (f.mime || '').toLowerCase();
  return m.startsWith('image/') && m !== 'image/svg+xml' && f.size > 0 && !!f.url ? 'image' : 'file';
}
/** 파일 크기 글자 */
export function fileSizeText(n: number): string {
  if (!(n > 0)) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** 이슈 창 대화 줄 = 그 이슈의 댓글 · 기록 줄을 시각순 (같은 시각이면 먼저 쓴 것 먼저 — 저장소 배열은 최근이 앞) */
export function issueTalk(notes: readonly PmIssueNote[], issueId: string): PmIssueNote[] {
  return notes.map((n, k) => ({ n, k })).filter((x) => x.n.issueId === issueId)
    .sort((a, b) => (a.n.at < b.n.at ? -1 : a.n.at > b.n.at ? 1 : b.k - a.k)).map((x) => x.n);
}
/** 카드 댓글 수 = 사람이 쓴 댓글만 (기록 줄 빼고, RI-0 2-12) — 이슈 번호 → 수 */
export function issueCommentCounts(notes: readonly PmIssueNote[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const n of notes) if (!n.sys) m.set(n.issueId, (m.get(n.issueId) ?? 0) + 1);
  return m;
}
/** 대화 줄 이름 */
export const issueNoteLabel = (n: Pick<PmIssueNote, 'sys'>) => (n.sys === '확인' ? '송수신 확인' : n.sys || '댓글');
/**
 * 삭제 막기 [결정 12/01 사용자 ⓑ] — 막는 까닭 또는 null. 협조 요청은 [삭제] 없음('해결' 로만 닫음) · 댓글 · 첨부가 붙은 옛 이슈도 막음 · 그 밖의 옛 이슈는 지금처럼 삭제.
 * 기록 줄(등록 · 상태)만 있는 옛 이슈는 지움 — 기록 줄은 지우지 않고 남아 번호를 지킴(nextIssueId)
 */
export function issueDeleteBlock(i: PmIssue, notes: readonly PmIssueNote[]): string | null {
  if (isCoop(i)) return "협조 요청은 삭제하지 않습니다 — 처리가 끝나면 상태를 '해결'로 바꿔 닫아 주세요";
  if (i.files.length || notes.some((n) => n.issueId === i.id && (!n.sys || n.files.length))) return "댓글 · 첨부가 있는 이슈는 삭제하지 않습니다 — 상태를 '해결'로 바꿔 닫아 주세요";
  return null;
}
/**
 * 수정 창 다시 맞추기 — 같은 창에서 회신 · 확인을 저장한 뒤, 창이 상태 칸을 안 바꿨으면 최신 이슈의 상태로 (가능 회신 = 대응중).
 * 창에 적은 다른 칸 · 창에서 고른 상태는 그대로. 기준표도 최신 이슈로 다시 만들어야 함 (RI-1 꼭-2)
 */
export function issueFormResync<V extends { status: string }>(v: V, opened: Pick<PmIssue, 'status'>, latest: Pick<PmIssue, 'status'>): V {
  return v.status === opened.status ? { ...v, status: latest.status } : v;
}

/**
 * 다시 맞출 때의 기준표 기록 = 처음 연 값 + 회신 · 확인 저장이 바꾼 칸(상태)만 최신으로 (회신 · 확인 · 첨부 목록은 비교 칸이 아님).
 * 그 사이 남이 제목 · 내용 등 다른 칸을 고쳤으면 기준표와 달라 저장이 막힘 — 남의 고침을 창의 옛 값으로 덮지 않게 (RI-1 재확인 R-꼭-1)
 */
export const issueResyncBase = (opened: PmIssue, latest: Pick<PmIssue, 'status' | 'replies' | 'confirms' | 'files'>): PmIssue =>
  ({ ...opened, status: latest.status, replies: latest.replies, confirms: latest.confirms, files: latest.files });

// ── 그룹웨어 알림 · 푸시 (11장 I-3) ───────────────────

/** 알림 받는 사람 계산 — 조직 + 사람 목록(usePmPeople: 퇴사 '미사용' 은 이미 빠짐 · test = 테스트 계정) */
export interface IssueNoticeCtx {
  org: IssueOrg;
  people: ReadonlyArray<{ id: string; test?: boolean }>;
  /** 테스트 계정인가 — 사람 목록에 안 보이는 테스트 계정(일반 직원 화면)도 알아봄 (RI-3 사소-3) */
  isTest?: (id: string) => boolean;
}
export type IssueNoticeKind = '요청' | '회신' | '댓글';
export type IssueNoticeEvent = { kind: '요청' } | { kind: '회신'; reply: PmIssueReply } | { kind: '댓글'; text: string };
/** 그룹웨어 알림 한 줄 (종류 '시스템' · 보낸 사람은 보내는 쪽이 붙임) */
export interface IssueNotice { userId: string; title: string; text: string; link: string }
/** 이슈 창 주소 — PC 🔔 · 휴대폰(그대로 엶, mobile/notificationLink) 모두 이 주소 */
export const issueLink = (id: string) => `/gw/task?v=risk/issue&issue=${encodeURIComponent(id)}`;
const cut = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/**
 * 알림 받는 사람 (11.2 '알림' 표) — 새 요청 = 수신 담당자, 없으면 수신 팀 전원(겸직 · 본부면 산하 포함) · **즉시 처리는 담당자가 있어도 팀 전원 + 담당자** [총괄 결정 12/01] /
 * 회신 = 요청자 / 댓글 = 요청자 · 수신 담당자(없으면 수신 팀) · 관련자.
 * 빼는 사람: 나 · 사람 목록에 없는 사람(퇴사 · 모르는 id) · 테스트 계정 · 겹침. 담당자가 사람 목록에 없으면(퇴사 · 모르는 id) 담당자 없음으로 보고 팀에.
 * 담당자가 테스트 계정이면 보내는 사람의 화면과 상관없이 그 사람만 빠짐 — 팀으로 퍼지지 않음 (RI-3 사소-3).
 */
export function issueNoticeTargets(kind: IssueNoticeKind, i: PmIssue, me: string, ctx: IssueNoticeCtx): string[] {
  const known = new Map(ctx.people.map((p) => [p.id, p]));
  const team = () => (i.toDept ? ctx.people.filter((p) => ctx.org.deptsOf(p.id).some((d) => under(d, i.toDept, ctx.org))).map((p) => p.id) : []);
  const owner = i.ownerId && (known.has(i.ownerId) || ctx.isTest?.(i.ownerId)) ? i.ownerId : '';
  const recv = () => (owner ? [owner] : team());
  const raw = kind === '회신' ? [i.by]
    : kind === '요청' ? (i.prio === '즉시' ? [...team(), owner] : recv())
    : [i.by, ...recv(), ...i.watchIds];
  return [...new Set(raw)].filter((id) => id && id !== me && known.has(id) && !known.get(id)!.test && !ctx.isTest?.(id));
}
/** 알림 줄 — 받는 사람마다 1줄 (댓글도 댓글마다 1줄 [총괄 결정 12/01]). 우선순위는 원문 글자 (심각도 '긴급' 과 구분, 1-9) */
export function issueNotices(ev: IssueNoticeEvent, i: PmIssue, me: string, ctx: IssueNoticeCtx): IssueNotice[] {
  const t = cut(i.title, 60);
  const [title, text] = ev.kind === '요청'
    ? ['업무협조 요청', `[${i.prio ? ISSUE_PRIO_LABEL[i.prio] : '처리 우선순위 미입력'}] ${t}${i.fromDept ? ` · ${deptLabel(i.fromDept, ctx.org)}` : ''}`]
    : ev.kind === '회신'
      ? ['협조 회신', ev.reply.ok === '불가' ? `불가 · ${t} · 사유: ${cut(ev.reply.why, 60)}` : `가능 · ${t}`]
      : ['이슈 댓글', `${t} — ${cut(ev.text, 40)}`];
  return issueNoticeTargets(ev.kind, i, me, ctx).map((userId) => ({ userId, title, text, link: issueLink(i.id) }));
}
/** 수정 창 저장이 '새 협조 요청' 인가 — 옛 이슈가 협조 요청이 됨 · 수신 팀을 바꿔 다시 요청 (그 밖의 고침은 알림 없음, 3-9) */
export const issueEditNotice = (before: PmIssue, after: PmIssue) => isCoop(after) && (!isCoop(before) || before.toDept !== after.toDept);

/** 부서 고르기 목록 — 조직도 나무 순서, depth = 들여쓰기 */
export interface DeptOpt { id: string; name: string; depth: number }
/**
 * 부서 → 고르기 목록. recv(수신 팀) = 조직도 맨 위 부서(= 회사 전체, 예: 대표이사)를 뺌 — 실수로 전 직원에게 가지 않게 [결정 12/01 사용자].
 * 맨 위 부서 = 위 부서가 없고 아래 부서가 있는 부서가 **딱 하나**일 때 그 하나 (여럿이면 본부들이라 안 뺌). 뺀 뒤 그 아래 부서는 들여쓰기 한 단계 당김.
 * keep = 이미 고른 값은 맨 위 부서여도 보임 (옛 이슈 값을 지우지 않음 — 그때는 들여쓰기 그대로).
 */
export function deptOptions(depts: ReadonlyArray<{ id: string; name: string; parentId: string | null; order: number }>, o: { recv?: boolean; keep?: string } = {}): DeptOpt[] {
  const ids = new Set(depts.map((d) => d.id));
  const parent = (d: { parentId: string | null }) => (d.parentId && ids.has(d.parentId) ? d.parentId : null);
  const kids = (pid: string | null) => depts.filter((d) => parent(d) === pid).sort((a, b) => a.order - b.order);
  const out: DeptOpt[] = [];
  const walk = (pid: string | null, depth: number) => { for (const d of kids(pid)) { if (out.some((x) => x.id === d.id)) continue; out.push({ id: d.id, name: d.name, depth }); walk(d.id, depth + 1); } };
  walk(null, 0);
  if (!o.recv) return out;
  const tops = depts.filter((d) => !parent(d) && depts.some((x) => parent(x) === d.id));
  if (tops.length !== 1 || tops[0].id === o.keep) return out;
  const top = tops[0].id;
  const under = (id: string) => { for (let x: string | null = id, n = 0; x && n < 50; n++) { const d = depts.find((y) => y.id === x); x = d ? parent(d) : null; if (x === top) return true; } return false; };
  return out.filter((x) => x.id !== top).map((x) => (under(x.id) ? { ...x, depth: Math.max(0, x.depth - 1) } : x));
}

/** 입력 확인 칸 (등록 · 수정 창) */
export interface IssueCheckInput { title: string; ownerId: string; date: string; status: string; action: string; projectId: string; fromDept?: string; toDept?: string; prio?: string; dueDate?: string }
/**
 * 입력 확인 (issueForm validate) — [글, 칸] 또는 null.
 * 새 등록 · 원래 협조 요청 · 협조 칸을 하나라도 넣은 옛 이슈 = 수신 팀 · 우선순위 둘 다 필수 · '지정' 이면 일자 필수 · 새로 등록할 때 지정 일자 < 오늘 막음.
 * 사업 · 대응(수신) 담당자 · 요청 팀은 선택 (11장 — 옛 이슈도 풂). 발생일 · 제목 · 해결이면 조치는 지금처럼 필수.
 */
export function issueCheck(v: IssueCheckInput, o: { isNew?: boolean; wasCoop?: boolean; today?: string } = {}): [string, string] | null {
  if (!v.title.trim()) return ['이슈 제목을 입력해 주세요', 'title'];
  // 새 등록 · 원래 협조 요청이었던 이슈 = 둘 다 필수 (RI-1 꼭-1). 원래 옛 이슈만 둘 다 비워도 됨
  if (o.isNew || o.wasCoop || isCoop({ toDept: v.toDept ?? '', prio: (v.prio ?? '') as PmIssue['prio'] })) {
    if (!v.toDept) return ['수신 팀을 골라 주세요', 'toDept'];
    if (!v.prio) return ['처리 우선순위를 골라 주세요', 'prio'];
    if (v.prio === '지정' && !v.dueDate) return ['지정 일자를 입력해 주세요', 'dueDate'];
    if (v.prio === '지정' && o.isNew && o.today && v.dueDate && v.dueDate < o.today) return ['지정 일자가 오늘보다 앞입니다', 'dueDate'];
  }
  if (!v.date) return ['발생일을 입력해 주세요', 'date'];
  if (v.status === '해결' && !v.action.trim()) return ['해결 처리 시 조치 내용을 입력해야 합니다', 'action'];
  return null;
}
