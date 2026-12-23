import { z } from 'zod';
import type { ChatRoom } from './schema';
import { ROOM_ROLE_LABEL, mergePls, plsOf } from './projectRoles';
import type { RoomInfoChange } from './roomKinds';

/**
 * 방 변경 기록(`chatRoomLogs`) — 방 정보를 누가 언제 무엇을 바꿨는지 방마다 모아 둔다.
 * 대화방에는 알리지 않고, 방 정보 창의 [변경 기록]을 누른 사람만 본다(채팅처럼 옛 기록이 위, 최신이 맨 아래).
 * 남기는 것: 방 이름·종류·사진·기업명·사업구분·과제번호·사업 연도·총괄PL·PL·개발PL·과제 종료(종료·다시 진행은 대화방에도 한 줄 남는다).
 * 남기지 않는 것: 초대·나감·내보냄(대화방에 글로 남는다), 방을 새로 만들 때 적은 값, 관리자 일괄 작업.
 */

export const ROOM_LOG_FIELDS = ['name', 'type', 'photo', 'company', 'bizPart', 'projectNo', 'bizYear', 'lead', 'mid', 'dev', 'ended'] as const;
export type RoomLogField = (typeof ROOM_LOG_FIELDS)[number];

/** 한 칸의 바뀜 — 사람은 users.id, 사업구분은 기준정보 번호, 사진은 주소(예전 사진은 지우지 않으므로 나중에 보여 줄 수 있다) */
export const roomLogChangeSchema = z.object({
  field: z.enum(ROOM_LOG_FIELDS),
  from: z.string().default(''),
  to: z.string().default(''),
});
export type RoomLogChange = z.infer<typeof roomLogChangeSchema>;

export const chatRoomLogSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  /** 바꾼 시각(서버 기준 현지 시각) */
  at: z.string().min(1),
  /** 바꾼 사람(users.id) */
  by: z.string().min(1),
  /** 한 번 저장할 때 바뀐 칸들 */
  changes: z.array(roomLogChangeSchema).min(1),
});
export type ChatRoomLog = z.infer<typeof chatRoomLogSchema>;

type LogRoom = Pick<ChatRoom, 'name' | 'type' | 'photoUrl' | 'bizPart' | 'projectNo' | 'bizYear' | 'plId' | 'midPlId' | 'devPlId'> & Partial<Pick<ChatRoom, 'endedAt' | 'companyName'>>;

/** 기록할 칸 ↔ 방 문서의 칸 */
const COLUMN: Record<RoomLogField, keyof LogRoom> = {
  name: 'name',
  type: 'type',
  photo: 'photoUrl',
  bizPart: 'bizPart',
  projectNo: 'projectNo',
  company: 'companyName',
  bizYear: 'bizYear',
  lead: 'plId',
  mid: 'midPlId',
  dev: 'devPlId',
  ended: 'endedAt',
};

/** 저장 전 방과 저장할 칸(patch)을 견줘 실제로 바뀐 것만 — 같은 값을 다시 적은 것은 빼고, 순서는 ROOM_LOG_FIELDS */
export function roomLogChanges(before: LogRoom, fields: Partial<LogRoom>): RoomLogChange[] {
  const out: RoomLogChange[] = [];
  for (const field of ROOM_LOG_FIELDS) {
    const col = COLUMN[field];
    const to = fields[col];
    if (to === undefined) continue;
    const from = before[col] ?? '';
    if (String(to) !== String(from)) out.push({ field, from: String(from), to: String(to) });
  }
  return out;
}

export interface RoomLogNames {
  /** users.id → 이름 */
  person: (id: string) => string;
  /** 사업구분 번호 → 이름(상위 · 하위) */
  bizPart: (id: string) => string;
}

/** 한 칸의 바뀜을 한 마디로 — 예: "방 이름 'A' → 'B'", "총괄PL 홍길동 지정", "방 사진 바꿈" */
export function describeRoomLogChange(c: RoomLogChange, names: RoomLogNames): string {
  const { from, to } = c;
  switch (c.field) {
    case 'name':
      return `방 이름 '${from}' → '${to}'`;
    case 'type':
      return to === 'project' ? '과제방으로 바꿈' : '일반 대화방으로 바꿈';
    case 'ended':
      return to ? '과제 종료' : '과제를 다시 진행 중으로 바꿈';
    case 'photo':
      return !from ? '방 사진 넣음' : !to ? '방 사진 지움' : '방 사진 바꿈';
    case 'lead':
    case 'mid':
    case 'dev': {
      const role = ROOM_ROLE_LABEL[c.field];
      if (!to) return `${role} ${names.person(from)} 해제`;
      if (!from) return `${role} ${names.person(to)} 지정`;
      return `${role} ${names.person(from)} → ${names.person(to)}`;
    }
    default: {
      const label = c.field === 'bizPart' ? '사업구분' : c.field === 'projectNo' ? '과제번호' : c.field === 'company' ? '기업명' : '사업 연도';
      const show = (v: string) => (c.field === 'bizPart' ? names.bizPart(v) || v : v);
      if (!to) return `${label} 지움`;
      if (!from) return `${label} ${show(to)}`;
      return `${label} ${show(from)} → ${show(to)}`;
    }
  }
}

/**
 * 한 칸의 바뀜을 화면이 꾸밀 수 있게 나눈 것 — 무엇(label)이 예전 값(from)에서 새 값(to)으로.
 * 값이 따로 없는 것(사진·과제 종료)은 note 한 마디만. 한 줄 글(describeRoomLogChange)과 같은 뜻이다.
 */
export interface RoomLogParts {
  label: string;
  from: string;
  to: string;
  note: string;
}
const KIND_LABEL = (type: string) => (type === 'project' ? '과제방' : type ? '일반 대화방' : '');
export function roomLogChangeParts(c: RoomLogChange, names: RoomLogNames): RoomLogParts {
  const { from, to } = c;
  switch (c.field) {
    case 'name':
      return { label: '방 이름', from, to, note: '' };
    case 'type':
      return { label: '종류', from: KIND_LABEL(from), to: KIND_LABEL(to), note: '' };
    case 'ended':
      return { label: '과제', from: '', to: '', note: to ? '종료' : '다시 진행 중으로' };
    case 'photo':
      return { label: '방 사진', from: '', to: '', note: !from ? '넣음' : !to ? '지움' : '바꿈' };
    case 'lead':
    case 'mid':
    case 'dev':
      return { label: ROOM_ROLE_LABEL[c.field], from: from ? names.person(from) : '', to: to ? names.person(to) : '', note: to ? '' : '해제' };
    default: {
      const label = c.field === 'bizPart' ? '사업구분' : c.field === 'projectNo' ? '과제번호' : c.field === 'company' ? '기업명' : '사업 연도';
      const show = (v: string) => (v && c.field === 'bizPart' ? names.bizPart(v) || v : v);
      return { label, from: show(from), to: show(to), note: to ? '' : '지움' };
    }
  }
}

/** 한 건(한 번 저장)을 한 줄로 */
export const describeRoomLog = (log: Pick<ChatRoomLog, 'changes'>, names: RoomLogNames): string =>
  log.changes.map((c) => describeRoomLogChange(c, names)).join(' · ');

/**
 * 저장하기 전에 보여 줄 '이렇게 바꿉니다' — 방 정보 창에서 고른 것(roomInfoChangeOf)을 저장소가 실제로 쓸 칸으로 옮겨
 * 변경 기록과 같은 말로 보인다. 일반 대화방이 되면 PL·연도·과제번호·사업구분이 모두 지워지는 것까지.
 * 새 사진은 아직 주소가 없어 NEW_PHOTO 로 둔다(넣음·바꿈만 가리면 된다).
 */
export const NEW_PHOTO = '(새 사진)';
export function plannedRoomLogChanges(room: LogRoom, change: RoomInfoChange): RoomLogChange[] {
  const fields: Partial<LogRoom> = {};
  if (change.name !== undefined) fields.name = change.name;
  if (change.kind) fields.type = change.kind;
  if (change.photo) fields.photoUrl = change.photo === 'set' ? NEW_PHOTO : '';
  if ((change.kind ?? room.type) !== 'project') {
    Object.assign(fields, { plId: '', midPlId: '', devPlId: '', bizYear: '', projectNo: '', companyName: '', bizPart: '', endedAt: '' });
  } else {
    if (change.pls) {
      const next = mergePls(plsOf(room), change.pls);
      Object.assign(fields, { plId: next.lead, midPlId: next.mid, devPlId: next.dev });
    }
    if (change.year !== undefined) fields.bizYear = change.year;
    if (change.projectNo !== undefined) fields.projectNo = change.projectNo;
    if (change.companyName !== undefined) fields.companyName = change.companyName;
    if (change.bizPart !== undefined) fields.bizPart = change.bizPart;
  }
  return roomLogChanges(room, fields);
}
