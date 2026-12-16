/**
 * 개발 DB 전용 — 이번 주(2026-12-14~20) 업무계획 시험 데이터 넣기·지우기.
 *   node scripts/seed-dev-workplan-week.mjs            미리보기
 *   node scripts/seed-dev-workplan-week.mjs --apply    넣기(만든 ID 를 기록 파일에 남김)
 *   node scripts/seed-dev-workplan-week.mjs --clean    기록 파일에 있는 것만 지우기
 * 운영 프로젝트에서는 절대 실행되지 않는다.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEV_PROJECT = '6a8288390007f641306d';
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)
  .map((l) => /^\s*([A-Z0-9_]+)\s*=\s*"?([^"#]*)"?/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
if (env.VITE_APPWRITE_PROJECT_ID !== DEV_PROJECT) throw new Error('개발 프로젝트가 아니면 실행하지 않습니다.');
const H = { 'X-Appwrite-Project': DEV_PROJECT, 'X-Appwrite-Key': env.APPWRITE_API_KEY, 'Content-Type': 'application/json' };
const BASE = `${env.VITE_APPWRITE_ENDPOINT}/databases/workfit/collections`;
const MANIFEST = path.join(os.tmpdir(), 'workfit-dev-workplan-seed-2026-12-14.json');
const mode = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--clean') ? 'clean' : 'dry';

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok && !(method === 'DELETE' && r.status === 404)) throw new Error(`${method} ${url} → ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json().catch(() => null);
}

if (mode === 'clean') {
  const m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  for (const [coll, id] of m) { await api('DELETE', `${BASE}/${coll}/documents/${id}`); }
  console.log(`지움 ${m.length}건`); fs.renameSync(MANIFEST, MANIFEST + '.cleaned'); process.exit(0);
}

// 고정 씨앗 난수 — 다시 돌려도 같은 모양
let seed = 20261214; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const DATES = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
const ME = 'U012';
const OTHERS = ['U001', 'U003', 'U006', 'U008', 'U009', 'U010', 'U011', 'U017', 'U020', 'U021', 'U022', 'U028', 'U032', 'U034', 'U035', 'U036', 'U037'];
const TAGS = ['WT-0001', 'WT-0002', 'WT-0003', 'WT-0004', 'WT-0005'];
const TITLES = ['주간 회의', '고객사 미팅 준비', '견적서 작성', '설비 점검', '보고서 정리', '현장 확인', '교육 자료 검토', '발주 확인', '거래처 통화', '도면 검토',
  '월말 정산', '시스템 점검', '품질 회의', '샘플 발송', '계약서 검토', '사업계획 초안', '자료 취합', '외부 손님 응대'];
const now = new Date().toISOString();
const items = []; const counters = {};
const nextId = (pfx, date) => { const k = pfx + date; counters[k] = (counters[k] ?? 0) + 1; return `${pfx}-${date.replaceAll('-', '')}-${String(counters[k]).padStart(4, '0')}`; };
const hhmm = (h, m = 0) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
function item(owner, date, o = {}) {
  const allDay = o.allDay ?? false; const sh = o.start ?? 9 + Math.floor(rnd() * 8);
  items.push(['workPlanItems', {
    id: nextId('WI', date), ownerUserId: owner, date, allDay,
    startTime: allDay ? null : hhmm(sh, o.sm ?? pick([0, 0, 30])),
    endTime: allDay ? null : (o.noEnd ? null : hhmm(Math.min(sh + (o.len ?? 1 + Math.floor(rnd() * 2)), 23))),
    tagId: o.tag ?? pick(TAGS), title: o.title ?? pick(TITLES), memo: o.memo ?? '', routine: null,
    createdBy: owner, createdAt: now, updatedAt: now,
  }]);
}

// 내 일정 — 평일 여러 건, 한 칸에 7건(모두 보이기 확인), 종료 미정, 종일, 긴 제목, 주말 근무
for (const d of DATES.slice(0, 5)) for (let i = 0; i < 2 + Math.floor(rnd() * 2); i++) item(ME, d);
for (let i = 0; i < 4; i++) item(ME, '2026-12-16', { start: 13 + i });
item(ME, '2026-12-15', { start: 15, noEnd: true, title: '종료 시각 미정 작업' });
item(ME, '2026-12-17', { allDay: true, title: '종일 — 외부 교육 참석', tag: 'WT-0003' });
item(ME, '2026-12-18', { start: 10, title: '아주 긴 제목 확인용: 스마트공장 구축 사업 2차년도 중간 점검 보고서 작성 및 관련 부서 의견 취합', memo: '메모 첫 줄\n메모 둘째 줄' });
item(ME, '2026-12-19', { start: 10, len: 4, title: '주말 근무 — 서버 이전', tag: 'WT-0004' });

// 다른 사람 — 사람마다 0~3건/일, 일부 주말 근무, 한 사람은 비워 둠(미작성 확인)
for (const u of OTHERS) {
  if (u === 'U037') continue;
  for (const d of DATES.slice(0, 5)) { const n = Math.floor(rnd() * 4); for (let i = 0; i < n; i++) item(u, d, { allDay: rnd() < 0.12 }); }
  if (rnd() < 0.25) item(u, pick(DATES.slice(5)), { start: 9, len: 3, title: '주말 근무' });
}
item('U020', '2026-12-16', { start: 9 }); item('U020', '2026-12-16', { start: 9, sm: 30 }); item('U020', '2026-12-16', { start: 11 }); item('U020', '2026-12-16', { start: 14 }); item('U020', '2026-12-16', { start: 16 });

// 하루 메모, 중요 일정
const plans = [
  [ME, '2026-12-15', '오늘 할 일\n- 견적 회신\n- 도면 확인'],
  ['U009', '2026-12-16', '오후 현장 이동'],
  ['U020', '2026-12-18', '금요일 마감 건 정리'],
  ['__COMPANY__', '2026-12-17', '전사 안전교육 (14시, 대회의실)'],
].map(([o, d, c]) => ['workPlans', { id: nextId('WP', d), ownerUserId: o, date: d, content: c, createdAt: now, updatedAt: now }]);

// 외근·출장 — 여러 날 출장(주 넘어감 포함), 시간 외근
const ow = (o, cat, sub, s, e, x = {}) => ['outsideWorks', {
  id: nextId('OW', s), ownerUserId: o, category: cat, subType: sub, startDate: s, endDate: e, allDay: x.allDay ?? true,
  startTime: x.st ?? null, endTime: x.et ?? null, destination: x.dest ?? '고객사', purpose: x.purpose ?? '시험 데이터',
  companionUserIds: x.comp ?? [], transportation: '자차', contact: '', memo: '', linkedApprovalDocId: null, createdAt: now, updatedAt: now,
}];
const outs = [
  ow('U010', 'TRIP', '국내출장', '2026-12-15', '2026-12-17', { dest: '부산 협력사', comp: ['U011'] }),
  ow('U022', 'TRIP', '해외출장', '2026-12-18', '2026-12-22', { dest: '베트남 공장' }),
  ow('U009', 'OUTSIDE', '시간 외근', '2026-12-16', '2026-12-16', { allDay: false, st: '14:00', et: '17:00', dest: '시청' }),
  ow(ME, 'OUTSIDE', '종일 외근', '2026-12-18', '2026-12-18', { dest: '고객사 현장' }),
];

// 회의(참석자에 나 포함) — 알림 함수가 다시 보내지 않게 reminded:true
const cal = [['calendarEvents', {
  id: 'CAL-20261216-0901', ownerUserId: 'U020', title: '시험 회의 — 업무계획 점검', date: '2026-12-16', allDay: false,
  startTime: '10:00', endTime: '11:00', memo: `[CAL_META:${JSON.stringify({ eventType: 'MEETING', attendeeUserIds: [ME, 'U021'] })}]`,
  visibility: 'COMPANY', deptId: null, projectId: null, createdAt: now, updatedAt: now, reminded: true, location: '소회의실',
  reservationId: null, attendeeUserIds: [], eventType: null,
}]];

const all = [...items, ...plans, ...outs, ...cal];
// 이미 있는 ID 와 겹치지 않는지 확인
for (const [c, doc] of all) {
  const r = await fetch(`${BASE}/${c}/documents/${doc.id}`, { headers: H });
  if (r.ok) throw new Error(`이미 있는 ID: ${c}/${doc.id} — 중단`);
}
const by = all.reduce((a, [c]) => ((a[c] = (a[c] ?? 0) + 1), a), {});
console.log('넣을 건수', by, '내 일정', items.filter(([, d]) => d.ownerUserId === ME).length);
if (mode === 'dry') { console.log('미리보기만 했습니다. --apply 로 넣기'); process.exit(0); }
const done = [];
try {
  for (const [c, doc] of all) { await api('POST', `${BASE}/${c}/documents`, { documentId: doc.id, data: doc }); done.push([c, doc.id]); }
} finally { fs.writeFileSync(MANIFEST, JSON.stringify(done, null, 1)); console.log(`넣음 ${done.length}건, 기록 ${MANIFEST}`); }
