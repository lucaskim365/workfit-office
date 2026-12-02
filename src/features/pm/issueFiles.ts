import { MAX_ATTACHMENT_BYTES } from '@/domain/chatMessage/schema';
import { ISSUE_FILES_MAX, issueFilePathOk, issueWithFiles, issueWithoutFile } from '@/domain/pm/issue';
import type { PmIssue, PmIssueFile } from '@/domain/pm/schema';
import { PmLatestError, type PmMake, type PmStore } from '@/data/pm/pm.store';
import { PM_DRIVER } from '@/data/pm/pmStoreInstance';
import { nowLocalIso } from '@/shared/lib/datetime';

/**
 * 이슈 사진 · 파일 첨부 (설계 11장 I-4) — 기존 파일 저장소의 `put` · `remove` 만 부름 (`storage.ts` · 서명 서버는 안 고침).
 * 경로 = `pm/issues/<최종 이슈 번호>/<무작위 12자리>.<확장자>` — 한글 · 공백 · `..` · 원본 이름이 경로에 안 들어감 (원본 이름은 기록 · 내려받는 이름으로).
 * 크기 한도 = 메신저 상수 그대로 · 한 건 10개 (issue.ts) — 넘으면 저장소를 부르기 전에 막음.
 * 올리기가 거절되면 멈춤(다시 안 올림) · 주소 대신 파일 내용(`data:`)이 오면 기록하지 않음 · 기록 저장이 막히면 올린 파일을 한 번 지우려 함.
 * 지우기는 막이(`issueFilePathOk`)를 거친 그 이슈 기록의 경로만.
 *
 * 메모리 / DB 모드 (★ 사용자 허락 전에는 실제 저장소에 올리지도 지우지도 않음, 11.3-3):
 * - PM 메모리 모드(`VITE_PM_DRIVER` 없음 — 개발 서버 · 테스트 기본) → **가짜 저장소**(`memoryFileStore`): 브라우저 메모리 · `blob:` 주소. 실제 `fileStorage` 는 불러오지도 않음.
 * - PM DB 모드(`appwrite`) → 그때만 실제 `fileStorage` 를 늦게 불러옴. 단 첨부 버튼은 `ISSUE_FILES_DB_ON` 하나로 꺼 둠 (4-15).
 */

/** 한 파일 크기 한도 — 메신저 상수를 같이 씀 (다시 적지 않음) */
export const ISSUE_FILE_MAX_BYTES = MAX_ATTACHMENT_BYTES;
/**
 * DB 모드 첨부 켜기 — **꺼 둠**. 운영 저장 설정(`VITE_STORAGE_DRIVER` 등)을 사용자가 확인하고 개발에서 한 장 올려 본 뒤 이 한 줄만 true 로 따로 커밋 [결정 12/01 사용자 10-②③].
 * 메모리 모드는 늘 켜짐 (가짜 저장소 — 화면 확인용)
 */
export const ISSUE_FILES_DB_ON = false;
export const issueFilesOn = (driver: 'appwrite' | 'memory') => driver === 'memory' || ISSUE_FILES_DB_ON;
/** 화면 첨부 버튼 (PM 스위치와 같은 값) */
export const PM_ISSUE_FILES_ON = issueFilesOn(PM_DRIVER);

/** 저장소 — `fileStorage` 의 쓰는 부분만 (테스트는 가짜를 넘김) */
export interface PmFileStore {
  put(path: string, data: Blob, opts?: { contentType?: string; filename?: string }): Promise<string>;
  remove(path: string): Promise<void>;
  getSignUrl?(path: string, disposition?: 'inline' | 'attachment'): Promise<string>;
  /** 가짜 저장소 (메모리 모드) */
  fake?: boolean;
}
/** 고른 파일 (브라우저 File) */
export type PickedFile = Blob & { readonly name: string };

/** 메모리 모드 가짜 저장소 — 브라우저 메모리 · `blob:` 주소 (새로 고침하면 사라짐, 메모리 PM 데이터와 같음). failNext = 다음 n번 실패 (화면 확인용) */
export const memoryFileStore = {
  fake: true as const,
  files: new Map<string, { url: string; name: string; size: number }>(),
  failNext: 0,
  async put(path: string, data: Blob, opts?: { contentType?: string; filename?: string }): Promise<string> {
    if (this.failNext > 0) { this.failNext--; throw new Error('메모리 모드 — 올리기 실패 시험'); }
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(data) : `blob:pm-memory/${path}`;
    this.files.set(path, { url, name: opts?.filename ?? '', size: data.size });
    console.info('[PM 메모리 모드] 첨부 (실제 저장소에 올리지 않음)', path, opts?.filename, data.size);
    return url;
  },
  async remove(path: string): Promise<void> {
    const f = this.files.get(path);
    if (f && f.url.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(f.url);
    this.files.delete(path);
  },
  async getSignUrl(path: string): Promise<string> { return this.files.get(path)?.url ?? ''; },
};

/** 모드에 맞는 저장소 — 메모리 모드는 실제 저장소를 불러오지 않음 */
export function pickFileStore(driver: 'appwrite' | 'memory', loadReal: () => Promise<PmFileStore>): () => Promise<PmFileStore> {
  return driver === 'appwrite' ? loadReal : async () => memoryFileStore;
}
/** 화면이 쓰는 저장소 (PM 스위치와 같은 값) — 실제 저장소는 DB 모드에서만 늦게 불러옴 */
export const pmFileStore = pickFileStore(PM_DRIVER, async () => (await import('@/shared/lib/storage')).fileStorage);

// ── 경로 · 확인 ──────────────────────────────────────

const RAND_CH = 'abcdefghijklmnopqrstuvwxyz0123456789';
function rand12(): string {
  const a = new Uint8Array(12);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => RAND_CH[b % RAND_CH.length]).join('');
}
/** 확장자 — 영숫자 5자까지(소문자), 아니면 없음 */
function extOf(name: string): string {
  const k = name.lastIndexOf('.');
  const e = k >= 0 ? name.slice(k + 1).toLowerCase() : '';
  return /^[a-z0-9]{1,5}$/.test(e) ? e : '';
}
/** 저장 경로 — 원본 이름은 확장자만 봄. 막이(issueFilePathOk)를 통과하지 않으면 Error (번호 모양이 틀림) */
export function issueFilePath(issueId: string, name: string): string {
  const ext = extOf(name);
  const p = `pm/issues/${issueId}/${rand12()}${ext ? `.${ext}` : ''}`;
  if (!issueFilePathOk(p, issueId)) throw new Error('이슈 번호가 올바르지 않아 파일 경로를 만들 수 없습니다');
  return p;
}
/** 고른 파일 확인 — 저장소를 부르기 전에 (크기 · 수, 이미 붙은 수 포함). 안내 글 또는 null */
export function pickedCheck(list: readonly PickedFile[], already: number): string | null {
  const big = list.find((f) => f.size > ISSUE_FILE_MAX_BYTES);
  if (big) return `파일 [${big.name}] 이(가) 너무 큽니다 — 한 파일 ${Math.floor(ISSUE_FILE_MAX_BYTES / 1024 / 1024)}MB 까지`;
  if (already + list.length > ISSUE_FILES_MAX) return `파일은 한 건에 ${ISSUE_FILES_MAX}개까지 붙일 수 있습니다 (지금 ${already}개 · 고른 ${list.length}개)`;
  return null;
}
const NOT_CONNECTED = '파일 저장소가 연결되지 않은 환경입니다 — 파일을 붙일 수 없습니다';
const isDataUrl = (url: string) => url.trim().toLowerCase().startsWith('data:');

// ── 올리기 · 지우기 ──────────────────────────────────

/** 올린 결과 — 화면 안내 */
export interface IssueFilesResult { added: number; bad: boolean; say: string }
export interface Uploaded { files: PmIssueFile[]; failed: string[]; why: string; store: PmFileStore | null }
const fail = (say: string): IssueFilesResult => ({ added: 0, bad: true, say });

/**
 * 하나씩 올림 — 거절(서명 서버 거절 · 끊김)되면 거기서 멈춤(나머지 안 올림 · 다시 안 올림). `data:` 주소면 기록하지 않고 멈춤.
 * 돌려주는 files = 주소까지 받은 것만 (반쪽 기록 없음)
 */
export async function uploadIssueFiles(issueId: string, list: readonly PickedFile[], me: string, at: string, load: () => Promise<PmFileStore>): Promise<Uploaded> {
  const files: PmIssueFile[] = [];
  let store: PmFileStore;
  try { store = await load(); } catch (e) { return { files, failed: list.map((f) => f.name), why: (e as Error).message || '파일 저장소를 불러오지 못했습니다', store: null }; }
  for (let k = 0; k < list.length; k++) {
    const f = list[k];
    const path = issueFilePath(issueId, f.name);
    const mime = f.type || 'application/octet-stream';
    let url: string;
    try {
      url = await store.put(path, f, { contentType: mime, filename: f.name });
    } catch (e) {
      return { files, failed: list.slice(k).map((x) => x.name), why: (e as Error).message || '올리기 실패', store };
    }
    if (!url || isDataUrl(url)) return { files, failed: list.slice(k).map((x) => x.name), why: NOT_CONNECTED, store };
    files.push({ name: f.name, size: f.size, mime, path, url, by: me, at });
  }
  return { files, failed: [], why: '', store };
}
/** 기록 저장이 막힌 뒤 올린 파일을 한 번씩 지우려 함 (막이를 거친 그 이슈 경로만, 실패해도 조용함) */
export async function dropUploaded(issueId: string, up: Uploaded): Promise<void> {
  if (!up.store) return;
  for (const f of up.files) {
    const p = f.path;
    if (!issueFilePathOk(p, issueId)) continue;
    try { await up.store.remove(p); } catch { /* 한 번만 — 다시 안 함 */ }
  }
}
/** 안내 글 — '파일 n개 첨부 (메모리 모드…)' · '파일 n개를 올리지 못했습니다 (이름…) — 이유' · 저장소 미연결 */
export function uploadSay(up: Uploaded): IssueFilesResult {
  const parts: string[] = [];
  if (up.files.length) parts.push(`파일 ${up.files.length}개 첨부${up.store?.fake ? ' (메모리 모드 — 실제 저장소에 올리지 않음)' : ''}`);
  if (up.failed.length) parts.push(up.why === NOT_CONNECTED ? NOT_CONNECTED : `파일 ${up.failed.length}개를 올리지 못했습니다 (${up.failed.join(', ')}) — ${up.why}`);
  return { added: up.files.length, bad: up.failed.length > 0, say: parts.join(' · ') };
}
/** 화면 안내 글 */
export const filesSay = (r: IssueFilesResult) => r.say;
/** 첨부가 막히거나 실패한 안내인가 — 화면이 빨강 · 오래 보여 줌 (조용히 지나가지 않게) */
export const filesBad = (msg: string) => /올리지 못했습니다|첨부 기록을 저장하지 못했습니다|파일 저장소가 연결되지 않은|너무 큽니다 — 한 파일|개까지 붙일 수 있습니다|이 이슈의 첨부가 아닙니다/.test(msg);

/** 최신 이슈에서 만드는 첨부 저장 (latest — 남이 방금 붙인 첨부 · 회신을 덮지 않음) */
function fileMake(id: string, f: (i: PmIssue) => PmIssue, me: string): PmMake<[string, PmIssue, 'take', string]> {
  return (snap) => {
    const i = snap.issues.find((x) => x.id === id);
    if (!i) throw new PmLatestError(`이슈 ${id} 을(를) 찾을 수 없습니다`);
    try { return [id, f(i), 'take', me]; } catch (e) { throw new PmLatestError((e as Error).message); }
  };
}

/**
 * 이슈에 파일 붙이기 — 확인(크기 · 수) → 그 이슈 번호 폴더에 올림 → 첨부 목록 더하기(latest + updateIssue 'take', 새 저장 함수 없음).
 * 새 이슈는 등록이 끝나 최종 번호를 받은 뒤 부름 (usePm.addIssueWithFiles — 번호를 다시 받아도 남의 폴더에 안 들어감, 4-4).
 * 기록 저장이 막히면 올린 파일을 한 번 지우려 하고 안내 (4-6)
 */
export async function attachIssueFiles(s: PmStore, id: string, list: readonly PickedFile[], me: string, load: () => Promise<PmFileStore>, at = nowLocalIso()): Promise<IssueFilesResult> {
  if (!list.length) return { added: 0, bad: false, say: '' };
  const cur = s.peek().snap.issues.find((x) => x.id === id);
  if (!cur) return fail(`이슈 ${id} 을(를) 찾을 수 없습니다`);
  const pe = pickedCheck(list, cur.files.length);
  if (pe) return fail(pe);
  const up = await uploadIssueFiles(id, list, me, at, load);
  if (up.files.length) {
    try {
      await s.latest('updateIssue', fileMake(id, (i) => issueWithFiles(i, up.files), me));
    } catch (e) {
      await dropUploaded(id, up);
      return fail(`첨부 기록을 저장하지 못했습니다 — 올린 파일 ${up.files.length}개를 지웠습니다 (${(e as Error).message})`);
    }
  }
  return uploadSay(up);
}

/** 첨부 하나 지우기 — 그 이슈 기록에 있고 막이를 통과한 경로만. 기록을 먼저 빼고(막히면 파일도 안 지움) 저장소에서 지움 */
export async function detachIssueFile(s: PmStore, id: string, path: string, me: string, load: () => Promise<PmFileStore>): Promise<IssueFilesResult> {
  const cur = s.peek().snap.issues.find((x) => x.id === id);
  const f = cur?.files.find((x) => x.path === path);
  if (!f || !issueFilePathOk(path, id)) return fail('이 이슈의 첨부가 아닙니다 — 다시 열어 확인해 주세요');
  try {
    await s.latest('updateIssue', fileMake(id, (i) => issueWithoutFile(i, path), me));
  } catch (e) {
    return fail((e as Error).message);
  }
  try {
    const store = await load();
    const p = path;
    if (issueFilePathOk(p, id)) await store.remove(p);
  } catch { /* 저장소 지우기는 조용함 — 기록은 이미 빠짐 */ }
  return { added: 0, bad: false, say: `첨부 지움 — ${f.name}` };
}

/** 첨부 열기 주소 — 저장소가 새 주소를 주면 그것(만료되는 주소면 경로로 다시 받음, S-52), 못 받으면 기록의 주소. 막이에 걸린 경로는 저장소를 안 부름 */
export async function issueFileOpenUrl(f: Pick<PmIssueFile, 'path' | 'url' | 'mime'>, issueId: string, load: () => Promise<PmFileStore>): Promise<string> {
  if (!issueFilePathOk(f.path, issueId)) return f.url;
  try {
    const store = await load();
    const u = store.getSignUrl ? await store.getSignUrl(f.path, (f.mime || '').startsWith('image/') ? 'inline' : 'attachment') : '';
    return u && !isDataUrl(u) ? u : f.url;
  } catch {
    return f.url;
  }
}
