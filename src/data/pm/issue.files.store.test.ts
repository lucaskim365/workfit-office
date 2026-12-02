import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { IssueOrg } from '@/domain/pm/issue';
import type { PmIssue, PmIssueInput } from '@/domain/pm/schema';
import { MAX_ATTACHMENT_BYTES } from '@/domain/chatMessage/schema';
import { addIssueWithFiles, noteIssueNotify, type IssueNoticeOpts } from '@/features/pm/usePm';
import {
  ISSUE_FILE_MAX_BYTES, ISSUE_FILE_MAX_TEXT, ISSUE_FILES_DB_ON, ISSUE_FILES_OFF_SAY, attachIssueFiles, detachIssueFile, issueFileOpenUrl, issueFilePath, issueFilesOn, memoryFileStore, pickFileStore, pmFileStore,
  type PickedFile, type PmFileStore,
} from '@/features/pm/issueFiles';
import type { PmNoticeRepo } from '@/features/pm/issueNotify';
import { createPmStore } from './pm.store';
import { seededDb } from './pmTestStores';

/**
 * 이슈 개선 I-4 (설계 11장 '첨부' · 통과 조건 RI-0 4-1 ~ 4-15 · S-36 · S-45 ~ S-52) — 사진 · 파일 첨부.
 * 파일 저장소는 가짜(주입)만 — 실제 저장소 올리기 · 지우기 0. PM 저장은 메모리판 · 가짜 DB.
 */
const TODAY = '2026-12-02';
const AT = `${TODAY}T10:00:00`;
const ORG: IssueOrg = { deptsOf: (u) => ({ u1: ['D10'], u2: ['D20'], u3: ['D20'] }[u] ?? []), parentOf: () => '', deptName: (d) => ({ D10: '개발팀', D20: '영업팀' }[d] ?? '') };
const OLD: PmIssueInput = { projectId: 'P2', title: '통신 끊김', cat: '기타', sev: '높음', status: '열림', ownerId: 'u2', watchIds: [], date: '2026-11-20', equip: '', taskId: '', desc: '', action: '' };
const COOP: PmIssueInput = { ...OLD, projectId: '', title: '견적 검토 요청', ownerId: '', date: TODAY, fromDept: 'D10', toDept: 'D20', prio: '긴급' };
const noRepo: PmNoticeRepo = { async create(x) { return x; } };
const nopt: IssueNoticeOpts = { org: ORG, people: ['u1', 'u2', 'u3'].map((id) => ({ id })), senderName: '김개발', repo: async () => noRepo };

/** 고른 파일 (브라우저 File 과 같은 모양) */
const pick = (name: string, size: number, type = 'application/octet-stream'): PickedFile => {
  const b = new Blob([new Uint8Array(Math.min(size, 16))], { type });
  Object.defineProperty(b, 'size', { value: size });
  Object.defineProperty(b, 'name', { value: name });
  return b as PickedFile;
};
/** 가짜 파일 저장소 — 부른 것을 모두 적음. failAt = 몇 번째 올리기(1부터)를 실패시킬지 · url = 돌려줄 주소 */
function fakeStore(o: { failAt?: number[]; url?: (path: string) => string; sign?: (path: string) => string } = {}) {
  const puts: Array<{ path: string; filename?: string; contentType?: string }> = [];
  const removes: string[] = [];
  const signs: Array<[string, string]> = [];
  let n = 0;
  let loads = 0;
  const store: PmFileStore = {
    async put(path, _data, opts) { n++; if (o.failAt?.includes(n)) throw new Error('서명 URL 발급 실패 (403)'); puts.push({ path, filename: opts?.filename, contentType: opts?.contentType }); return o.url ? o.url(path) : `https://files/${path}`; },
    async remove(path) { removes.push(path); },
    async getSignUrl(path, d) { signs.push([path, String(d)]); return o.sign ? o.sign(path) : `https://signed/${path}?t=1`; },
  };
  return { store, puts, removes, signs, load: async () => { loads++; return store; }, calls: () => n, loads: () => loads };
}
const PATH_RE = /^pm\/issues\/I-\d{3,}\/[A-Za-z0-9]{12}(\.[a-z0-9]{1,5})?$/;

test('4-1 · S-45 크기: 10,485,760 바이트 통과 · 10,485,761 바이트 막음 — 막을 때 저장소 부르기 0 · 한도는 메신저 상수', async () => {
  assert.equal(ISSUE_FILE_MAX_BYTES, MAX_ATTACHMENT_BYTES);
  assert.equal(ISSUE_FILE_MAX_BYTES, 10_485_760);
  const src = readFileSync(join(process.cwd(), 'src/features/pm/issueFiles.ts'), 'utf8');
  assert.match(src, /import \{ MAX_ATTACHMENT_BYTES \} from '@\/domain\/chatMessage\/schema'/);
  assert.ok(!/1024\s*\*\s*1024|10_?485_?760/.test(src), '한도 숫자를 다시 적지 않음');
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const f = fakeStore();
  const big = await attachIssueFiles(s, i.id, [pick('큰파일.zip', 10_485_761)], 'u1', f.load, AT);
  assert.equal(f.calls(), 0, '저장소 부르기 0');
  assert.deepEqual([big.added, big.bad], [0, true]);
  assert.equal(big.say, '파일 [큰파일.zip] 이(가) 너무 큽니다 — 한 파일 10MB 까지');
  const ok = await attachIssueFiles(s, i.id, [pick('딱10MB.bin', 10_485_760)], 'u1', f.load, AT);
  assert.deepEqual([ok.added, ok.bad, f.calls()], [1, false, 1]);
  // 여럿 중 하나라도 크면 아무것도 안 올림 (저장소 부르기 전에)
  const mix = await attachIssueFiles(s, i.id, [pick('a.png', 5), pick('b.zip', 10_485_761)], 'u1', f.load, AT);
  assert.deepEqual([mix.added, f.calls()], [0, 1]);
});

test('4-2 · 4-10 · S-46 경로 = pm/issues/<번호>/<무작위 12자리>.<확장자> — 한글 · 공백 · .. · 원본 이름이 경로에 안 들어감, 원본 이름은 기록 · 올릴 때 파일 이름 값으로', async () => {
  for (const [name, ext] of [['견적서(최종).xlsx', '.xlsx'], ['../../chat/a.png', '.png'], ['사진 01.JPG', '.jpg'], ['README', ''], ['a.tar.gz', '.gz'], ['이상한.확장자', ''], ['x.toolongext', ''], ['.env', '.env'], ['끝점.', '']] as const) {
    const p = issueFilePath('I-012', name);
    assert.match(p, PATH_RE, name);
    assert.ok(p.startsWith('pm/issues/I-012/'), name);
    assert.ok(p.endsWith(ext) && (ext ? true : !/\.[^/]*$/.test(p)), `${name} → ${p}`);
    assert.ok(!/[가-힣\s]|\.\./.test(p), `${name} → ${p}`);
  }
  assert.throws(() => issueFilePath('../x', 'a.png'), /이슈 번호/);
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const f = fakeStore();
  const r = await attachIssueFiles(s, i.id, [pick('견적서(최종).xlsx', 2048, 'application/vnd.ms-excel')], 'u1', f.load, AT);
  assert.equal(r.added, 1);
  const rec = s.peek().snap.issues.find((x) => x.id === i.id)!.files[0];
  assert.deepEqual({ ...rec, path: '' }, { name: '견적서(최종).xlsx', size: 2048, mime: 'application/vnd.ms-excel', path: '', url: `https://files/${rec.path}`, by: 'u1', at: AT }, '4-9 기록 한 줄 = 이름 · 크기 · 종류 · 경로 · 주소 · 누가 · 언제');
  assert.match(rec.path, PATH_RE);
  assert.deepEqual(f.puts[0], { path: rec.path, filename: '견적서(최종).xlsx', contentType: 'application/vnd.ms-excel' }, '내려받는 이름 = 원본 이름 그대로');
  assert.equal(r.say, '파일 1개 첨부');
});

test('4-3 · S-48 같은 이름 파일을 두 번 · 한 번에 여러 개: 경로가 달라 둘 다 남음', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const f = fakeStore();
  await attachIssueFiles(s, i.id, [pick('a.png', 5, 'image/png'), pick('a.png', 5, 'image/png')], 'u1', f.load, AT);
  await attachIssueFiles(s, i.id, [pick('a.png', 5, 'image/png')], 'u1', f.load, AT);
  const files = s.peek().snap.issues.find((x) => x.id === i.id)!.files;
  assert.equal(files.length, 3);
  assert.equal(new Set(files.map((x) => x.path)).size, 3);
  assert.deepEqual(f.puts.map((x) => x.path), files.map((x) => x.path));
});

test('4-4 · S-36 새 이슈 등록 창의 파일: 저장해 최종 번호를 받은 뒤 그 번호 폴더에 올림 — 번호를 다시 받아도(I-001 → I-002) 남의 폴더에 안 들어감 (가짜 DB)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const B = createPmStore(TODAY, { db });
  await A.refresh(); await B.refresh();
  const fa = fakeStore();
  const fb = fakeStore();
  const a = await addIssueWithFiles(A, { ...COOP, title: 'A 요청' }, 'u1', nopt, [pick('a.png', 5, 'image/png')], fa.load);
  const b = await addIssueWithFiles(B, { ...COOP, title: 'B 요청' }, 'u3', nopt, [pick('견적서(최종).xlsx', 9), pick('b.pdf', 9)], fb.load);
  assert.deepEqual([a.issue.id, b.issue.id], ['I-001', 'I-002']);
  assert.ok(fb.puts.every((x) => x.path.startsWith('pm/issues/I-002/')), JSON.stringify(fb.puts));
  assert.deepEqual([b.files?.added, b.files?.bad], [2, false]);
  const C = createPmStore(TODAY, { db });
  await C.refresh();
  const got = C.peek().snap.issues.find((x) => x.id === 'I-002')!;
  assert.deepEqual(got.files.map((x) => x.name), ['견적서(최종).xlsx', 'b.pdf'], 'DB 에 첨부 목록이 남음');
  assert.ok(got.files.every((x) => x.path.startsWith('pm/issues/I-002/')));
  assert.deepEqual(C.peek().snap.issues.find((x) => x.id === 'I-001')!.files.map((x) => x.name), ['a.png'], '남의 I-001 엔 내 파일 없음');
  assert.ok(C.peek().snap.issueNotes.some((n) => n.issueId === 'I-002' && n.sys === '첨부' && n.text === '견적서(최종).xlsx · b.pdf'), '첨부 기록 줄도 최종 번호');
  // 파일 없이 등록 = 저장소 부르기 0 · 지금과 같음
  const none = await addIssueWithFiles(A, COOP, 'u1', nopt, [], fa.load);
  assert.equal(none.files, null);
  assert.equal(fa.calls(), 1);
});

test('4-5 · S-50 올리기가 거절되면 멈춤: 첫 파일 거절 → 기록 0 · 반쪽 기록 0 · 다시 안 올림 / 둘째 거절 → 앞 것만 남고 나머지는 안 올림 · 실패한 것만 안내', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const f1 = fakeStore({ failAt: [1] });
  const r1 = await attachIssueFiles(s, i.id, [pick('a.png', 5), pick('b.png', 5)], 'u1', f1.load, AT);
  assert.equal(f1.calls(), 1, '거절 뒤 멈춤 — 둘째도 안 올리고 다시도 안 올림');
  assert.deepEqual([r1.added, r1.bad, r1.say], [0, true, '파일 2개를 올리지 못했습니다 (a.png, b.png) — 서명 URL 발급 실패 (403)']);
  assert.deepEqual(s.peek().snap.issues.find((x) => x.id === i.id)!.files, []);
  assert.ok(!s.peek().snap.issueNotes.some((n) => n.issueId === i.id && n.sys === '첨부'), '기록 줄도 0');
  const f2 = fakeStore({ failAt: [2] });
  const r2 = await attachIssueFiles(s, i.id, [pick('a.png', 5), pick('b.png', 5), pick('c.png', 5)], 'u1', f2.load, AT);
  assert.equal(f2.calls(), 2);
  assert.deepEqual([r2.added, r2.bad, r2.say], [1, true, '파일 1개 첨부 · 파일 2개를 올리지 못했습니다 (b.png, c.png) — 서명 URL 발급 실패 (403)']);
  const files = s.peek().snap.issues.find((x) => x.id === i.id)!.files;
  assert.deepEqual(files.map((x) => x.name), ['a.png']);
  assert.ok(files.every((x) => x.url && x.path), '주소 없는 반쪽 기록 0');
  // 저장소를 아예 못 불러옴 → 기록 0
  const r3 = await attachIssueFiles(s, i.id, [pick('d.png', 5)], 'u1', async () => { throw new Error('불러오기 실패'); }, AT);
  assert.deepEqual([r3.added, r3.bad], [0, true]);
});

test('4-6 파일은 올라갔는데 문서 저장이 막힘(남이 방금 지운 이슈 · 가짜 DB): 올린 파일을 한 번 지우려 하고 안내', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const B = createPmStore(TODAY, { db });
  await A.refresh();
  const i = await A.addIssue(OLD, 'u1');
  await B.refresh();
  await B.removeIssue(i.id);
  const f = fakeStore();
  const r = await attachIssueFiles(A, i.id, [pick('a.png', 5), pick('b.png', 5)], 'u1', f.load, AT);
  assert.equal(f.calls(), 2);
  assert.deepEqual(f.removes, f.puts.map((x) => x.path), '올린 파일만 · 한 번씩');
  assert.deepEqual([r.added, r.bad], [0, true]);
  assert.match(r.say, /^첨부 기록을 저장하지 못했습니다 — 올린 파일 2개를 지웠습니다/);
});

test('4-7 · 4-8 · S-47 첨부 지우기: 그 이슈 기록에 있고 막이를 통과한 경로만 — 다른 이슈 경로 · 기록에 없는 경로 · 바뀐 경로는 저장소 지우기 0', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const j = await s.addIssue({ ...OLD, title: '다른 이슈' }, 'u1');
  const f = fakeStore();
  await attachIssueFiles(s, i.id, [pick('a.png', 5), pick('b.png', 5)], 'u1', f.load, AT);
  await attachIssueFiles(s, j.id, [pick('j.png', 5)], 'u1', f.load, AT);
  const cur = () => s.peek().snap.issues.find((x) => x.id === i.id)!;
  const [a] = cur().files;
  const jPath = s.peek().snap.issues.find((x) => x.id === j.id)!.files[0].path;
  for (const p of [jPath, `pm/issues/${i.id}/zzzzzzzzzzzz.png`, 'chat/r1/a.png', '', 'pm/issues/../chat/r1/a.png']) {
    const r = await detachIssueFile(s, i.id, p, 'u1', f.load);
    assert.equal(r.bad, true, p);
  }
  assert.deepEqual(f.removes, [], '저장소 지우기 0');
  assert.equal(cur().files.length, 2);
  // 기록의 경로 값이 바뀌어 있음 (S-47) → 막이에 걸려 지우기 0 · 기록 그대로
  const bent: PmIssue = { ...cur(), files: [...cur().files, { ...a, path: 'chat/r1/a.png' }] };
  await assert.rejects(s.updateIssue(i.id, bent, 'take', 'u1'), /첨부 경로가 이 이슈의 것이 아닙니다/, '저장 함수도 밖 경로 기록을 막음');
  const rb = await detachIssueFile(s, i.id, 'chat/r1/a.png', 'u1', f.load);
  assert.equal(rb.bad, true);
  assert.deepEqual(f.removes, []);
  // 맞는 경로 = 기록을 먼저 빼고 저장소 지우기 1번
  const ok = await detachIssueFile(s, i.id, a.path, 'u1', f.load);
  assert.deepEqual([ok.bad, ok.say], [false, `첨부 지움 — ${a.name}`]);
  assert.deepEqual(f.removes, [a.path]);
  assert.ok(!cur().files.some((x) => x.path === a.path));
  assert.ok(s.peek().snap.issueNotes.some((n) => n.issueId === i.id && n.sys === '첨부' && n.text === `지움 · ${a.name}`));
});

test('4-7 문서 저장이 막혀 기록을 못 빼면 저장소 파일도 안 지움 (가짜 DB — 남이 방금 지운 이슈)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  const B = createPmStore(TODAY, { db });
  await A.refresh();
  const i = await A.addIssue(OLD, 'u1');
  const f = fakeStore();
  await attachIssueFiles(A, i.id, [pick('a.png', 5)], 'u1', f.load, AT);
  const p = A.peek().snap.issues.find((x) => x.id === i.id)!.files[0].path;
  await B.refresh();
  // 같은 사람(u1)이 다른 창 B 에서 먼저 지움 → A 화면은 아직 그 경로가 있음 (RI-4 사소-2: 남의 첨부는 못 지움)
  const r0 = await detachIssueFile(B, i.id, p, 'u1', f.load);
  assert.equal(r0.bad, false);
  const r = await detachIssueFile(A, i.id, p, 'u1', f.load);
  assert.equal(r.bad, true, '최신 기록엔 없음 → 막힘');
  assert.deepEqual(f.removes, [p], '저장소 지우기는 B 의 한 번뿐');
});

test('4-9 · S-51 저장소가 연결 안 된 환경(주소 대신 파일 내용 data: 를 돌려줌): 기록하지 않고 안내 · 멈춤', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const f = fakeStore({ url: () => 'data:image/png;base64,AAAA' });
  const r = await attachIssueFiles(s, i.id, [pick('a.png', 5), pick('b.png', 5)], 'u1', f.load, AT);
  assert.equal(f.calls(), 1, '첫 파일에서 멈춤');
  assert.deepEqual([r.added, r.bad, r.say], [0, true, '파일 저장소가 연결되지 않은 환경입니다 — 파일을 붙일 수 없습니다']);
  assert.deepEqual(s.peek().snap.issues.find((x) => x.id === i.id)!.files, []);
  // 저장 함수도 data: 주소를 막음 (화면을 거치지 않아도)
  const x = s.peek().snap.issues.find((v) => v.id === i.id)!;
  await assert.rejects(s.updateIssue(i.id, { ...x, files: [{ name: 'a.png', size: 5, mime: 'image/png', path: `pm/issues/${i.id}/abcdefabcdef.png`, url: 'data:,x', by: 'u1', at: AT }] }, 'take', 'u1'), /연결되지 않은/);
  assert.deepEqual(s.peek().snap.issues.find((v) => v.id === i.id)!.files, []);
});

test('4-11 한 건 10개: 이슈 · 댓글 한 건에 10개까지 — 넘으면 저장소 부르기 전에 막음 (이미 붙은 수 포함)', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const f = fakeStore();
  const eleven = Array.from({ length: 11 }, (_, k) => pick(`f${k}.png`, 5));
  const r = await attachIssueFiles(s, i.id, eleven, 'u1', f.load, AT);
  assert.deepEqual([r.added, r.bad, f.calls()], [0, true, 0]);
  assert.equal(r.say, '파일은 한 건에 10개까지 붙일 수 있습니다 (지금 0개 · 고른 11개)');
  await attachIssueFiles(s, i.id, eleven.slice(0, 8), 'u1', f.load, AT);
  const r2 = await attachIssueFiles(s, i.id, eleven.slice(0, 3), 'u1', f.load, AT);
  assert.deepEqual([r2.added, r2.bad, f.calls()], [0, true, 8]);
  const n = await noteIssueNotify(s, i.id, '사진 많음', 'u2', nopt, eleven, f.load);
  assert.equal(n.files?.bad, true);
  assert.equal(f.calls(), 8, '댓글도 10개 넘으면 저장소 부르기 0');
});

test('댓글 첨부 (설계 11장 — 댓글 문서의 files): 이슈 문서 쓰기 0 · 댓글 문서 1건에 첨부 · 사진만 있는 댓글도 됨 · 댓글 저장이 막히면 올린 파일 지움 (가짜 DB)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  await A.refresh();
  const i = await A.addIssue(COOP, 'u1');
  const f = fakeStore();
  const w0 = db.stats.writes;
  const r = await noteIssueNotify(A, i.id, '현장 사진입니다', 'u2', nopt, [pick('현장.jpg', 50, 'image/jpeg'), pick('견적서(최종).xlsx', 9)], f.load);
  assert.equal(db.stats.writes - w0, 1, '쓰기 1건 = 댓글 문서');
  const note = A.peek().snap.issueNotes.find((n) => n.issueId === i.id && !n.sys)!;
  assert.deepEqual(note.files.map((x) => x.name), ['현장.jpg', '견적서(최종).xlsx']);
  assert.ok(note.files.every((x) => x.path.startsWith(`pm/issues/${i.id}/`) && x.by === 'u2'));
  assert.deepEqual(A.peek().snap.issues.find((x) => x.id === i.id)!.files, [], '이슈 첨부 목록은 그대로');
  assert.deepEqual([r.files?.added, r.files?.bad], [2, false]);
  // 사진만 (글 없음)
  const r2 = await noteIssueNotify(A, i.id, '', 'u2', nopt, [pick('b.png', 5, 'image/png')], f.load);
  assert.equal(r2.files?.added, 1);
  assert.equal(A.peek().snap.issueNotes.filter((n) => n.issueId === i.id && !n.sys).length, 2);
  // 글도 파일도 없음 → 지금처럼 막힘
  await assert.rejects(noteIssueNotify(A, i.id, '  ', 'u2', nopt, [], f.load), /댓글을 입력해 주세요/);
  // 로그인 안 함 → 올리기 전에 막힘 (저장소 부르기 0)
  const g = fakeStore();
  await assert.rejects(noteIssueNotify(A, i.id, '글', '', nopt, [pick('c.png', 5)], g.load), /로그인/);
  assert.equal(g.calls(), 0);
  // RI-4 C-8: 올린 뒤 댓글 저장이 막힘(가짜 DB 쓰기 실패) → 올린 것만 한 번씩 지움 · 댓글 0 · 안내에 지운 수
  const h = fakeStore();
  const before = A.peek().snap.issueNotes.filter((n) => n.issueId === i.id && !n.sys).length;
  db.failAt(1);
  await assert.rejects(noteIssueNotify(A, i.id, '글', 'u2', nopt, [pick('c.png', 5), pick('d.png', 5)], h.load), /올린 파일 2개를 지웠습니다/);
  assert.equal(h.puts.length, 2);
  assert.deepEqual(h.removes, h.puts.map((x) => x.path));
  assert.equal((await createPmStore(TODAY, { db }).refresh()).snap.issueNotes.filter((n) => n.issueId === i.id && !n.sys).length, before);
  // 댓글 첨부가 붙은 옛 이슈 = 삭제 막음 (4-12)
  const o = await A.addIssue(OLD, 'u1');
  await noteIssueNotify(A, o.id, '', 'u1', nopt, [pick('d.png', 5)], f.load);
  await assert.rejects(A.removeIssue(o.id), /댓글 · 첨부가 있는 이슈는 삭제하지 않습니다/);
});

test('4-12 · S-37 첨부 붙은 옛 이슈: 삭제 막음 · 사업을 지우면 \'공통\' 으로 남고 첨부 · 파일 그대로 (저장소 지우기 0)', async () => {
  const s = createPmStore(TODAY);
  const pid = s.peek().snap.projects[0].id;
  const i = await s.addIssue({ ...OLD, projectId: pid }, 'u1');
  const f = fakeStore();
  await attachIssueFiles(s, i.id, [pick('a.png', 5)], 'u1', f.load, AT);
  await assert.rejects(s.removeIssue(i.id), /댓글 · 첨부가 있는 이슈는 삭제하지 않습니다/);
  await s.removeProject(pid, 'u1', TODAY);
  const left = s.peek().snap.issues.find((x) => x.id === i.id)!;
  assert.deepEqual([left.projectId, left.files.length], ['', 1]);
  assert.deepEqual(f.removes, []);
});

test('4-14 0바이트 · 확장자 없는 파일 · 사진 아닌 파일도 올리고 기록됨', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const f = fakeStore();
  const r = await attachIssueFiles(s, i.id, [pick('빈파일.txt', 0, 'text/plain'), pick('README', 3, ''), pick('도면.dwg', 3, '')], 'u1', f.load, AT);
  assert.equal(r.added, 3);
  const files = s.peek().snap.issues.find((x) => x.id === i.id)!.files;
  assert.deepEqual(files.map((x) => [x.name, x.size, x.mime]), [['빈파일.txt', 0, 'text/plain'], ['README', 3, 'application/octet-stream'], ['도면.dwg', 3, 'application/octet-stream']]);
});

test('S-52 첨부 열기: 저장소가 주는 새 주소(만료되는 주소면 경로로 다시 받음) · 못 받으면 기록의 주소 · 막이에 걸린 경로는 다시 받지 않음', async () => {
  const f = fakeStore();
  const rec = { name: 'a.png', size: 5, mime: 'image/png', path: 'pm/issues/I-012/abcdefabcdef.png', url: 'https://old/a', by: 'u1', at: AT };
  assert.equal(await issueFileOpenUrl(rec, 'I-012', f.load), 'https://signed/pm/issues/I-012/abcdefabcdef.png?t=1');
  const broken: PmFileStore = { ...f.store, async getSignUrl() { throw new Error('403'); } };
  assert.equal(await issueFileOpenUrl(rec, 'I-012', async () => broken), 'https://old/a');
  assert.equal(await issueFileOpenUrl({ ...rec, path: 'chat/r1/a.png' }, 'I-012', async () => { throw new Error('부르면 안 됨'); }), 'https://old/a');
  // 지운 첨부는 기록에 없어 목록에 안 나옴 (4-7 테스트) — 메모리 모드는 지우면 주소도 끊김
  const p = 'pm/issues/I-012/zzzzzzzzzzzz.png';
  const u = await memoryFileStore.put(p, pick('z.png', 3, 'image/png'), { filename: 'z.png' });
  assert.ok(u.startsWith('blob:'), u);
  assert.ok(memoryFileStore.files.has(p));
  await memoryFileStore.remove(p);
  assert.ok(!memoryFileStore.files.has(p));
});

test('4-15 · 11.3-3 메모리 모드는 가짜 저장소(blob: 주소) — 실제 fileStorage 는 불러오지도 않음 / DB 모드 첨부는 코드 상수 하나로 꺼 둠', async () => {
  assert.equal(ISSUE_FILES_DB_ON, false, 'DB 모드 첨부 = 꺼 둠 (운영 저장 설정을 사용자가 확인한 뒤 켜는 한 줄은 따로)');
  assert.equal(issueFilesOn('memory'), true);
  assert.equal(issueFilesOn('appwrite'), false);
  let loaded = 0;
  const loadReal = async () => { loaded++; return fakeStore().store; };
  const mem = await pickFileStore('memory', loadReal)();
  assert.equal(mem, memoryFileStore);
  assert.equal(mem.fake, true);
  assert.equal(loaded, 0, '메모리 모드 = 실제 저장소 불러오기 0');
  await assert.rejects(pickFileStore('appwrite', loadReal)(), (e: Error) => e.message === ISSUE_FILES_OFF_SAY);
  assert.equal(loaded, 0, 'DB 모드 · 꺼짐 = 실제 저장소 불러오기 0 (RI-4 꼭-1)');
  await pickFileStore('appwrite', loadReal, true)();
  assert.equal(loaded, 1, '켠 뒤에만 실제 저장소');
  assert.equal(await pmFileStore(), memoryFileStore, '테스트 · 개발 서버 기본(VITE_PM_DRIVER 없음) = 가짜');
  // 메모리 모드로 올린 기록 = blob: 주소 · 문서에 data: 없음
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const r = await attachIssueFiles(s, i.id, [pick('견적서(최종).xlsx', 9)], 'u1', pmFileStore, AT);
  assert.equal(r.added, 1);
  const rec = s.peek().snap.issues.find((x) => x.id === i.id)!.files[0];
  assert.ok(rec.url.startsWith('blob:'), rec.url);
  assert.ok(s.peek().snap.issues.every((x) => x.files.every((f) => !f.url.trim().toLowerCase().startsWith('data:'))), '문서에 파일 내용(data:) 없음');
  assert.equal(r.say, '파일 1개 첨부 (메모리 모드 — 실제 저장소에 올리지 않음)');
  // 실제 저장소는 늦게 불러오기만 (import 문 없음) · storage.ts 를 부르는 PM 파일은 issueFiles.ts 하나
  const src = readFileSync(join(process.cwd(), 'src/features/pm/issueFiles.ts'), 'utf8');
  assert.ok(!/^import[^\n]*shared\/lib\/storage/m.test(src));
  assert.match(src, /await import\('@\/shared\/lib\/storage'\)/);
});

test('4-13 storage.ts 를 부르는 PM 코드는 issueFiles.ts 하나 · 저장소에 넘기는 경로는 issueFilePath 로 만든 pm/issues/ 경로뿐', () => {
  const roots = ['src/features/pm', 'src/data/pm', 'src/domain/pm', 'src/modules/gw/pm'].map((r) => join(process.cwd(), r));
  const files: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n)) files.push(p); } };
  roots.forEach(walk);
  const users = files.filter((p) => /shared\/lib\/storage|fileStorage/.test(readFileSync(p, 'utf8'))).map((p) => p.replace(/\\/g, '/').replace(/^.*\/src\//, 'src/'));
  assert.deepEqual(users, ['src/features/pm/issueFiles.ts']);
  const src = readFileSync(join(process.cwd(), 'src/features/pm/issueFiles.ts'), 'utf8');
  // put 은 issueFilePath 로 만든 경로로만, remove 는 막이(issueFilePathOk)를 거친 뒤에만
  for (const m of src.matchAll(/\.put\(([^,]+),/g)) assert.equal(m[1].trim(), 'path', m[0]);
  assert.ok(/const path = issueFilePath\(/.test(src));
  for (const m of src.matchAll(/\.remove\(([^)]+)\)/g)) assert.equal(m[1].trim(), 'p', m[0]);
});

test('첨부 실패 안내는 빨강 · 오래 (pmMsgBad) — 성공 안내는 아님', async () => {
  const { pmMsgBad } = await import('@/features/pm/issueOpener');
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  const bads = [
    await attachIssueFiles(s, i.id, [pick('a.png', 5)], 'u1', fakeStore({ failAt: [1] }).load, AT),
    await attachIssueFiles(s, i.id, [pick('a.png', 10_485_761)], 'u1', fakeStore().load, AT),
    await attachIssueFiles(s, i.id, [pick('a.png', 5)], 'u1', fakeStore({ url: () => 'data:,x' }).load, AT),
    await attachIssueFiles(s, i.id, Array.from({ length: 11 }, () => pick('a.png', 5)), 'u1', fakeStore().load, AT),
    await detachIssueFile(s, i.id, 'chat/r1/a.png', 'u1', fakeStore().load),
  ];
  for (const r of bads) assert.equal(pmMsgBad(`${i.id} 이슈 등록 · ${r.say}`), true, r.say);
  const ok = await attachIssueFiles(s, i.id, [pick('a.png', 5)], 'u1', fakeStore().load, AT);
  assert.equal(pmMsgBad(`${i.id} 이슈 등록 · ${ok.say}`), false);
});

// ═══ RI-4 반영 (검토 시험 A-2 · C-5 ~ C-8 · D-5 · E-1 · F-3 ~ F-5) ═══════════════
const recOf = async (db: ReturnType<typeof seededDb>, id: string) => (await createPmStore(TODAY, { db }).refresh()).snap.issues.find((x: PmIssue) => x.id === id)!;

test('RI-4 꼭-1 DB 모드 · 첨부 꺼짐: 올리기 · 지우기 · 여는 주소 받기 전부 실제 저장소를 불러오지 않음 (막는 곳 = 저장소 고르기 하나)', async () => {
  assert.equal(issueFilesOn('appwrite'), false);
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  await attachIssueFiles(s, i.id, [pick('a.png', 5, 'image/png'), pick('b.png', 5, 'image/png')], 'u1', fakeStore().load, AT); // 켰던 때 남은 첨부 기록
  const real = fakeStore();
  const off = pickFileStore('appwrite', real.load); // DB 모드 화면이 받는 저장소 (pmFileStore 와 같은 식)
  const [fa, fb] = s.peek().snap.issues.find((x) => x.id === i.id)!.files;
  assert.equal(await issueFileOpenUrl(fa, i.id, off), '', '열기 = 빈 주소 (화면은 안내)');
  const r = await detachIssueFile(s, i.id, fb.path, 'u1', off);
  assert.deepEqual([r.bad, r.say], [true, ISSUE_FILES_OFF_SAY]);
  assert.equal(s.peek().snap.issues.find((x) => x.id === i.id)!.files.length, 2, '기록도 그대로');
  const up = await attachIssueFiles(s, i.id, [pick('c.png', 5)], 'u1', off, AT);
  assert.deepEqual([up.added, up.bad], [0, true]);
  assert.ok(up.say.includes(ISSUE_FILES_OFF_SAY), up.say);
  await noteIssueNotify(s, i.id, '글', 'u1', nopt, [pick('d.png', 5)], off).catch(() => null);
  assert.deepEqual([real.loads(), real.puts.length, real.removes.length, real.signs.length], [0, 0, 0, 0]);
  // 훅은 따로 막지 않음 — 꺼짐 확인은 저장소 고르기 하나 (pmFileStore = pickFileStore(PM_DRIVER, …))
  const src = readFileSync(join(process.cwd(), 'src/features/pm/usePm.ts'), 'utf8');
  assert.ok(!/PM_ISSUE_FILES_ON \?/.test(src));
});

test('RI-4 꼭-2 붙이기 저장이 일부만 됨(이슈 문서는 써지고 기록 줄에서 끊김): 다시 읽은 기록에 경로가 있으면 파일을 지우지 않음 — 죽은 첨부 0 (C-5)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  await A.refresh();
  const i = await A.addIssue(OLD, 'u1');
  const f = fakeStore();
  db.failAt(2);
  const r = await attachIssueFiles(A, i.id, [pick('a.png', 5), pick('b.png', 5)], 'u1', f.load, AT);
  const left = (await recOf(db, i.id)).files.map((x) => x.path);
  assert.equal(left.length, 2);
  assert.deepEqual(f.removes, [], '기록에 남은 파일은 저장소에서 안 지움');
  assert.deepEqual(A.peek().snap.issues.find((x) => x.id === i.id)!.files.map((x) => x.path), left, '화면도 다시 읽은 값');
  assert.equal(r.added, 2);
  assert.match(r.say, /^첨부는 저장됨 \(파일 2개\)/);
});

test('RI-4 꼭-2 새 이슈 등록 창 길도 같음 (C-6) · 다시 읽기도 실패하면 지우지 않음 · 통째로 막히면 지금처럼 지움', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  await A.refresh();
  const f = fakeStore();
  db.failAt(4);
  const a = await addIssueWithFiles(A, COOP, 'u1', nopt, [pick('a.png', 5)], f.load);
  assert.equal((await recOf(db, a.issue.id)).files.length, 1);
  assert.deepEqual(f.removes, []);
  // 저장도 다시 읽기도 실패 → 확인 못 함 = 지우지 않음 (주인 없는 파일이 죽은 첨부보다 안전)
  const B = createPmStore(TODAY, { db });
  await B.refresh();
  const k = await B.addIssue(OLD, 'u1');
  const blind = { ...B, refresh: async () => { throw new Error('다시 읽기 실패'); } } as typeof B;
  const g = fakeStore();
  db.failAt(1);
  const r = await attachIssueFiles(blind, k.id, [pick('c.png', 5)], 'u1', g.load, AT);
  assert.deepEqual([g.puts.length, g.removes.length, r.bad], [1, 0, true]);
  assert.match(r.say, /^첨부 기록이 저장됐는지 확인하지 못했습니다 — 올린 파일 1개는 지우지 않았습니다/);
  // 통째로 막힘(기록 없음) → 지움
  const h = fakeStore();
  db.failAt(1);
  const r2 = await attachIssueFiles(B, k.id, [pick('d.png', 5)], 'u1', h.load, AT);
  assert.deepEqual(h.removes, h.puts.map((x) => x.path));
  assert.match(r2.say, /^첨부 기록을 저장하지 못했습니다 — 올린 파일 1개를 지웠습니다/);
});

test('RI-4 꼭-2 댓글 길: 저장 뒤 오류가 와도 댓글 기록에 경로가 있으면 지우지 않음 · 다시 읽기 실패면 지우지 않음', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(COOP, 'u1');
  const late = { ...s, latest: (async (...a: Parameters<typeof s.latest>) => { await s.latest(...a); throw new Error('응답 끊김'); }) as typeof s.latest } as typeof s;
  const f = fakeStore();
  await assert.rejects(noteIssueNotify(late, i.id, '사진', 'u2', nopt, [pick('a.png', 5)], f.load), /댓글 · 첨부는 저장됨/);
  assert.deepEqual(f.removes, []);
  assert.equal(s.peek().snap.issueNotes.filter((n) => n.issueId === i.id && !n.sys)[0].files.length, 1);
  const blind = { ...s, latest: (async () => { throw new Error('끊김'); }) as typeof s.latest, refresh: async () => { throw new Error('다시 읽기 실패'); } } as typeof s;
  const g = fakeStore();
  await assert.rejects(noteIssueNotify(blind, i.id, '사진', 'u2', nopt, [pick('b.png', 5)], g.load), /올린 파일 1개는 지우지 않았습니다/);
  assert.deepEqual(g.removes, []);
});

test('RI-4 꼭-2 거울 — 첨부 지우기가 일부만 저장(기록은 빠짐): 저장소 파일도 지움 · 기록이 남았으면 안 지움 (C-7)', async () => {
  const db = seededDb(TODAY);
  const A = createPmStore(TODAY, { db });
  await A.refresh();
  const i = await A.addIssue(OLD, 'u1');
  const f = fakeStore();
  await attachIssueFiles(A, i.id, [pick('a.png', 5), pick('b.png', 5)], 'u1', f.load, AT);
  const [p, q] = A.peek().snap.issues.find((x) => x.id === i.id)!.files.map((x) => x.path);
  db.failAt(2);
  const r = await detachIssueFile(A, i.id, p, 'u1', f.load);
  assert.equal((await recOf(db, i.id)).files.length, 1);
  assert.deepEqual(f.removes, [p], '기록이 빠졌으면 파일도 지움 (주인 없는 파일 0)');
  assert.match(r.say, /^첨부 지움 — a\.png/);
  db.failAt(1);
  const r2 = await detachIssueFile(A, i.id, q, 'u1', f.load);
  assert.equal(r2.bad, true);
  assert.deepEqual(f.removes, [p], '기록이 남았으면 안 지움');
});

test('RI-4 사소-2 첨부 지우기 = 올린 사람만 — detachIssueFile · updateIssue 저장 함수도 막음 (E-1)', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(COOP, 'u1');
  const f = fakeStore();
  await attachIssueFiles(s, i.id, [pick('a.png', 5)], 'u1', f.load, AT);
  const cur = s.peek().snap.issues.find((x) => x.id === i.id)!;
  const r = await detachIssueFile(s, i.id, cur.files[0].path, 'u3', f.load);
  assert.deepEqual([r.bad, r.say, f.removes.length], [true, '올린 사람만 첨부를 지울 수 있습니다', 0]);
  await assert.rejects(s.updateIssue(i.id, { ...cur, files: [] }, 'take', 'u3'), /올린 사람만 첨부를 지울 수 있습니다/);
  assert.equal(s.peek().snap.issues.find((x) => x.id === i.id)!.files.length, 1);
  await s.updateIssue(i.id, { ...cur, files: [] }, 'take', 'u1');
  assert.equal(s.peek().snap.issues.find((x) => x.id === i.id)!.files.length, 0);
});

test('RI-4 사소-3 · 사소-4 저장 함수: 이미 있는 첨부의 주소를 data: 로 바꾸기 · http(s) · blob 이 아닌 주소 막음 (D-5 · F-4)', async () => {
  const s = createPmStore(TODAY);
  const i = await s.addIssue(OLD, 'u1');
  await attachIssueFiles(s, i.id, [pick('a.png', 5)], 'u1', fakeStore().load, AT);
  const cur = s.peek().snap.issues.find((x) => x.id === i.id)!;
  await assert.rejects(s.updateIssue(i.id, { ...cur, files: cur.files.map((v) => ({ ...v, url: 'data:image/png;base64,AAAA' })) }, 'take', 'u1'), /파일 저장소가 연결되지 않은/);
  const js = { name: 'x.png', size: 1, mime: 'image/png', path: `pm/issues/${i.id}/bbbbbbbbbbbb.png`, url: 'javascript:alert(1)', by: 'u1', at: AT };
  await assert.rejects(s.updateIssue(i.id, { ...cur, files: [...cur.files, js] }, 'take', 'u1'), /파일 주소가 올바르지 않습니다/);
  await assert.rejects(s.updateIssue(i.id, cur, 'take', 'u1', '', [{ ...js, url: 'ftp://x/a' }]), /파일 주소가 올바르지 않습니다/);
  assert.ok(s.peek().snap.issues.find((x) => x.id === i.id)!.files.every((v) => v.url.startsWith('https://')));
  // 저장소가 http(s) · blob 이 아닌 주소를 주면 기록하지 않음 (올린 그 파일은 한 번 지움)
  const g = fakeStore({ url: () => 'javascript:alert(1)' });
  const r = await attachIssueFiles(s, i.id, [pick('c.png', 5)], 'u1', g.load, AT);
  assert.deepEqual([r.added, r.bad, g.removes], [0, true, g.puts.map((x) => x.path)]);
  // 열기: 기록의 주소가 http(s) · blob 이 아니면 빈 주소 (새 창으로 안 엶)
  const broken: PmFileStore = { ...g.store, async getSignUrl() { throw new Error('403'); } };
  assert.equal(await issueFileOpenUrl({ ...js, path: 'chat/x.png' }, i.id, g.load), '');
  assert.equal(await issueFileOpenUrl(js, i.id, async () => broken), '');
  assert.equal(await issueFileOpenUrl({ ...js, url: 'blob:http://x/1' }, i.id, async () => broken), 'blob:http://x/1');
});

test('RI-4 사소-5 · 사소-6 열기: inline / 내려받기 = 미리보기 기준(issueFileKind) · 주소 꼴이 아닌 값이면 기록의 주소 (F-3 · F-5)', async () => {
  const f = fakeStore();
  const base = { name: 'a', size: 5, by: 'u1', at: AT, url: 'https://files/x' };
  await issueFileOpenUrl({ ...base, path: 'pm/issues/I-001/cccccccccccc.svg', mime: 'image/svg+xml' }, 'I-001', f.load);
  await issueFileOpenUrl({ ...base, path: 'pm/issues/I-001/dddddddddddd.html', mime: 'text/html' }, 'I-001', f.load);
  await issueFileOpenUrl({ ...base, path: 'pm/issues/I-001/eeeeeeeeeeee.png', mime: 'image/png', size: 0 }, 'I-001', f.load);
  await issueFileOpenUrl({ ...base, path: 'pm/issues/I-001/ffffffffffff.png', mime: 'image/png' }, 'I-001', f.load);
  assert.deepEqual(f.signs.map((x) => x[1]), ['attachment', 'attachment', 'attachment', 'inline']);
  const g = fakeStore({ sign: (p) => p }); // storage.ts dataurl 어댑터처럼 경로 글자를 그대로 돌려줌
  assert.equal(await issueFileOpenUrl({ ...base, path: 'pm/issues/I-001/aaaaaaaaaaaa.xlsx', mime: '' }, 'I-001', g.load), 'https://files/x');
});

test('RI-4 사소-8 한도 글자도 상수에서 계산 — 화면 파일에 MB 숫자를 다시 적지 않음', () => {
  assert.equal(ISSUE_FILE_MAX_TEXT, '10MB');
  for (const f of ['src/modules/gw/pm/views/issue/IssueDetail.tsx', 'src/modules/gw/pm/views/issue/IssueFormModal.tsx']) {
    assert.ok(!/\d+\s?MB/.test(readFileSync(join(process.cwd(), f), 'utf8')), f);
  }
});
