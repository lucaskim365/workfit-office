/** 녹화로 생긴 테스터A(U024) 일정 지우기 — 개발 DB 전용. --list 면 보기만 */
import fs from 'node:fs';
const DEV = '6a8288390007f641306d';
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split(/\r?\n/).map((l) => /^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
if (env.VITE_APPWRITE_PROJECT_ID !== DEV) throw new Error('개발 프로젝트 아님');
const H = { 'X-Appwrite-Project': DEV, 'X-Appwrite-Key': env.APPWRITE_API_KEY };
const B = `${env.VITE_APPWRITE_ENDPOINT}/databases/workfit/collections`;
const q = (m, a, v) => `queries[]=${encodeURIComponent(JSON.stringify(a ? { method: m, attribute: a, values: v } : { method: m, values: v }))}`;
const U = 'U024';
const targets = [
  ['workPlanItems', 'ownerUserId'], ['workPlans', 'ownerUserId'], ['outsideWorks', 'ownerUserId'],
  ['calendarEvents', 'ownerUserId'], ['resourceReservations', 'requesterUserId'],
];
export async function cleanup(list = false) {
  let n = 0;
  for (const [c, f] of targets) {
    const d = await (await fetch(`${B}/${c}/documents?${q('equal', f, [U])}&${q('limit', null, [500])}`, { headers: H })).json();
    for (const doc of d.documents ?? []) {
      if (list) { console.log(c, doc.$id, doc.date ?? doc.startDate ?? doc.startAt, doc.title ?? doc.content ?? doc.destination ?? ''); continue; }
      await fetch(`${B}/${c}/documents/${doc.$id}`, { method: 'DELETE', headers: H }); n++;
    }
  }
  if (!list) console.log('지움', n);
}
if (process.argv[1]?.endsWith('rec-cleanup.mjs')) await cleanup(process.argv.includes('--list'));

/** 녹화 동안만 테스터A 에게 '외근·출장 직접 등록' 권한 — 끝나면 revoke */
const ASG = 'ASG-rec-u024-outside';
export async function grantOutside() {
  const body = { documentId: ASG, data: { id: ASG, roleId: 'ROLE-OUTSIDE-DIRECT', targetType: 'USER', targetId: U, targetSub: false, positionMode: 'EQ', scopeType: 'ALL', scopeDeptIds: '[]', scopeSub: true, regBy: 'admin', regAt: new Date().toISOString() } };
  const r = await fetch(`${B}/authAssignments/documents`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok && r.status !== 409) throw new Error('권한 주기 실패 ' + r.status + (await r.text()));
}
export async function revokeOutside() {
  await fetch(`${B}/authAssignments/documents/${ASG}`, { method: 'DELETE', headers: H });
}

/** 영상 배경용 — 테스트 부서 다른 사람들의 이번 주 일정(있으면 건너뜀). 테스터A 것이 아니라 cleanup 이 지우지 않는다 */
export async function seedTesters() {
  const now = new Date().toISOString();
  const rows = [
    ['U025', '2026-12-14', '09:30', '10:30', '주간 회의'], ['U025', '2026-12-14', '14:00', '15:00', '거래처 통화'],
    ['U025', '2026-12-15', '10:00', '12:00', '사업계획 초안'], ['U025', '2026-12-16', '13:00', '14:00', '품질 회의'],
    ['U025', '2026-12-16', '15:00', '16:00', '자료 취합'], ['U025', '2026-12-18', '09:00', '10:00', '월말 정산'],
    ['U026', '2026-12-14', '11:00', '12:00', '도면 검토'], ['U026', '2026-12-15', '13:30', '15:00', '현장 확인'],
    ['U026', '2026-12-16', '09:00', '10:00', '샘플 발송'], ['U026', '2026-12-17', '10:00', '11:30', '교육 자료 검토'],
    ['U026', '2026-12-19', '10:00', '13:00', '주말 근무'],
    ['U027', '2026-12-14', '15:00', '16:00', '발주 확인'], ['U027', '2026-12-15', '09:30', '10:00', '시스템 점검'],
    ['U027', '2026-12-17', '14:00', '15:30', '계약서 검토'], ['U027', '2026-12-18', '11:00', '12:00', '보고서 정리'],
    ['U014', '2026-12-15', '10:00', '11:00', '설비 점검'], ['U014', '2026-12-17', '16:00', '17:00', '견적서 작성'],
    ['U029', '2026-12-16', '10:00', '11:00', '시스템 점검'],
  ];
  const seq = {};
  let n = 0;
  for (const [owner, date, s, e, title] of rows) {
    seq[date] = (seq[date] ?? 0) + 1;
    const id = `WI-${date.replaceAll('-', '')}-08${String(seq[date]).padStart(2, '0')}`;
    const ex = await fetch(`${B}/workPlanItems/documents/${id}`, { headers: H });
    if (ex.ok) continue;
    const data = { id, ownerUserId: owner, date, allDay: false, startTime: s, endTime: e, tagId: 'WT-0001', title, memo: '', routine: null, createdBy: owner, createdAt: now, updatedAt: now };
    const r = await fetch(`${B}/workPlanItems/documents`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ documentId: id, data }) });
    if (!r.ok) throw new Error(`시험 일정 넣기 실패 ${id} ${r.status}`);
    n++;
  }
  if (n) console.log('테스트 부서 시험 일정', n, '건 넣음');
}
