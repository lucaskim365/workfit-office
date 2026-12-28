import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '@/shared/lib/firebase';
import { databases, APPWRITE_DATABASE_ID, Query, assertAppwriteId } from '@/shared/lib/appwrite';
import { dbDriver } from '@/shared/lib/dbDriver';
import { nowLocalIso } from '@/shared/lib/datetime';
import { serverNowLocalIso } from '@/shared/lib/serverClock';
import { BIZ_PART_MAX, COMPANY_NAME_MAX, PROJECT_NO_MAX, chatRoomSchema, type ChatRoom, type ChatRoomType, type LastMessage } from '@/domain/chatRoom/schema';
import { CHAT_ROOM_SEED } from '@/data/seeds/chatRoom.seed';
import { departmentRepo } from '@/data/department/department.repo';
import { userRepo } from '@/data/user/user.repo';
import { deptIdOfRoom, isDeptRoomSyncDue, planDeptRoomSync } from '@/domain/chatRoom/deptRoom';
import { appendSystemMessage } from '@/data/chatMessage/systemMessage';
import { SELF_ROOM_NAME, selfRoomIdOf } from '@/domain/chatRoom/selfRoom';
import { canKickMember, isProjectRoom, roomInfoAccess } from '@/domain/chatRoom/roomKinds';
import { roomLogChanges } from '@/domain/chatRoom/roomLog';
import { chatRoomLogRepo } from './chatRoomLog.repo';
import { NO_PLS, PL_ROLES, changedPlFields, mergePls, plsOf, type RoomPls } from '@/domain/chatRoom/projectRoles';

/**
 * 채팅방 Repository — DB 접근을 캡슐화하는 유일한 계층.
 * ([[DB_이관_대비_설계원칙.md]] 원칙 1 / [[Firestore_Appwrite_이관_단계별_계획서]] Phase 1 PoC)
 *
 * 저장 백엔드(Firestore / Appwrite / in-memory)는 `VITE_DB_DRIVER` 로 결정되며,
 * 아래 ChatRoomBackend 어댑터 뒤에 격리된다. 파생 로직(부서방 개설·이름 따라가기·1:1 중복 방지·
 * 채번·멤버 관리·정렬)은 백엔드와 무관하게 공개 메서드에 그대로 남는다.
 */
const COLL = 'chatRooms';

/** 신규 방 색상 팔레트(생성 순서대로 순환). 시드 색과 톤 일치. */
const ROOM_COLORS = ['#e6960c', '#3a6ee0', '#17a89a', '#e0483b', '#8b5cf6', '#1f2f55', '#d9488b', '#0ea5a0'];

/** 저장소 무관 안전 파싱 — 불량 문서 하나가 전체 조회를 깨지 않도록 실패분만 건너뛴다. */
function safeParseRoom(raw: Record<string, unknown>): ChatRoom | null {
  const p = chatRoomSchema.safeParse(raw);
  return p.success ? p.data : null;
}

// ─────────────────────────────────────────────────────────────
// 백엔드 어댑터 인터페이스 — 저장소 원시 연산만(파생 로직 제외)
// ─────────────────────────────────────────────────────────────
interface ChatRoomBackend {
  loadAll(): Promise<ChatRoom[]>;
  /** id 기준 upsert(생성/갱신 공용). */
  save(room: ChatRoom): Promise<void>;
  /** 없을 때만 만든다 — 이미 있으면 그대로 둔다(덮어쓰지 않음). */
  createIfAbsent(room: ChatRoom): Promise<void>;
  /** 새로 만든다 — 같은 ID가 이미 있으면 던진다(덮어쓰지 않음). */
  createNew(room: ChatRoom): Promise<void>;
  /** 일부 칸만 저장 — 다른 칸(참여자·마지막 메시지 등)을 옛 값으로 덮지 않게. */
  patch(id: string, fields: RoomPatch): Promise<void>;
}

/** 부분 저장할 수 있는 칸 */
type RoomPatch = Partial<Pick<ChatRoom, 'name' | 'type' | 'lastMessage' | 'photoUrl' | 'plId' | 'midPlId' | 'devPlId' | 'bizYear' | 'projectNo' | 'companyName' | 'bizPart' | 'endedAt' | 'joinedAt' | 'members'>>;

const roomExists = (id: string) => new Error(`이미 있는 방 번호입니다: ${id}`);

// 1) In-memory (미설정 폴백)
class MemoryBackend implements ChatRoomBackend {
  private rows: ChatRoom[] = CHAT_ROOM_SEED.map((r) => chatRoomSchema.parse(r));
  async loadAll() {
    return this.rows;
  }
  async save(room: ChatRoom) {
    const i = this.rows.findIndex((x) => x.id === room.id);
    // 방 사진·PL·사업 연도·초대 시각은 patch 로만 — 방 전체 저장은 저장돼 있던 값을 그대로 둔다(다른 백엔드와 같게)
    if (i >= 0) {
      const { photoUrl, plId, midPlId, devPlId, bizYear, projectNo, companyName, bizPart, endedAt, joinedAt } = this.rows[i];
      this.rows[i] = { ...room, photoUrl, plId, midPlId, devPlId, bizYear, projectNo, companyName, bizPart, endedAt, joinedAt };
    }
    else this.rows = [...this.rows, room];
  }
  async createIfAbsent(room: ChatRoom) {
    if (!this.rows.some((x) => x.id === room.id)) this.rows = [...this.rows, room];
  }
  async createNew(room: ChatRoom) {
    if (this.rows.some((x) => x.id === room.id)) throw roomExists(room.id);
    this.rows = [...this.rows, room];
  }
  async patch(id: string, fields: RoomPatch) {
    this.rows = this.rows.map((x) => (x.id === id ? { ...x, ...fields } : x));
  }
}

// 2) Firestore (현행)
class FirestoreBackend implements ChatRoomBackend {
  async loadAll() {
    const snap = await getDocs(collection(db!, COLL));
    const out: ChatRoom[] = [];
    for (const d of snap.docs) {
      const m = safeParseRoom(d.data());
      if (m) out.push(m);
    }
    return out;
  }
  async save(room: ChatRoom) {
    // 방 사진·PL·사업 연도·초대 시각은 patch 로만 — 방 전체 저장은 저장돼 있던 값을 그대로 둔다(merge 라 빠진 칸은 남는다)
    const { photoUrl: _photo, plId: _pl, midPlId: _midPl, devPlId: _devPl, bizYear: _year, projectNo: _no, companyName: _company, bizPart: _part, endedAt: _ended, joinedAt: _joined, ...rest } = room;
    await setDoc(doc(db!, COLL, room.id), rest, { merge: true });
  }
  async createIfAbsent(room: ChatRoom) {
    const ref = doc(db!, COLL, room.id);
    if (!(await getDoc(ref)).exists()) await setDoc(ref, room);
  }
  async createNew(room: ChatRoom) {
    const ref = doc(db!, COLL, room.id);
    if ((await getDoc(ref)).exists()) throw roomExists(room.id);
    await setDoc(ref, room);
  }
  async patch(id: string, fields: RoomPatch) {
    await updateDoc(doc(db!, COLL, id), fields);
  }
}

// 3) Appwrite (이관 목표) — 중첩 lastMessage 는 JSON 문자열, $id = 방 id
type AppwriteRow = Record<string, unknown> & { $id: string };

class AppwriteBackend implements ChatRoomBackend {
  private get dbs() {
    return databases!;
  }
  private toAttrs(r: ChatRoom): Record<string, unknown> {
    return {
      id: r.id, // chatRooms 스키마에 id 속성(required) 존재 → $id와 동일값 저장
      name: r.name,
      type: r.type,
      members: r.members,
      color: r.color,
      createdAt: r.createdAt,
      createdBy: r.createdBy,
      deletedAt: r.deletedAt,
      deletedBy: r.deletedBy,
      lastMessage: r.lastMessage ? JSON.stringify(r.lastMessage) : null,
      // photoUrl·plId·midPlId·devPlId·bizYear·projectNo·bizPart·endedAt·joinedAt 은 싣지 않는다 — patch 로만 쓴다(방 전체 저장이 옛 값으로 덮지 않게, 칸이 아직 없는 DB 에서도 저장되게)
    };
  }
  private fromRow(row: AppwriteRow): ChatRoom | null {
    const parseJson = (v: unknown) => (typeof v === 'string' && v ? JSON.parse(v) : null);
    return safeParseRoom({
      id: row.$id,
      name: row.name,
      type: row.type,
      members: row.members,
      color: row.color,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      deletedAt: row.deletedAt,
      deletedBy: row.deletedBy,
      lastMessage: parseJson(row.lastMessage),
      photoUrl: typeof row.photoUrl === 'string' ? row.photoUrl : '',
      plId: typeof row.plId === 'string' ? row.plId : '',
      midPlId: typeof row.midPlId === 'string' ? row.midPlId : '',
      devPlId: typeof row.devPlId === 'string' ? row.devPlId : '',
      bizYear: typeof row.bizYear === 'string' ? row.bizYear : '',
      projectNo: typeof row.projectNo === 'string' ? row.projectNo : '',
      companyName: typeof row.companyName === 'string' ? row.companyName : '',
      bizPart: typeof row.bizPart === 'string' ? row.bizPart : '',
      endedAt: typeof row.endedAt === 'string' ? row.endedAt : '',
      joinedAt: parseJson(row.joinedAt) ?? {},
    });
  }
  async loadAll() {
    const out: ChatRoom[] = [];
    const PAGE = 100;
    for (let offset = 0; ; offset += PAGE) {
      const res = await this.dbs.listDocuments(APPWRITE_DATABASE_ID, COLL, [
        Query.limit(PAGE),
        Query.offset(offset),
      ]);
      for (const row of res.documents as unknown as AppwriteRow[]) {
        const m = this.fromRow(row);
        if (m) out.push(m);
      }
      if (res.documents.length < PAGE) break;
    }
    return out;
  }
  async save(room: ChatRoom) {
    const id = assertAppwriteId(room.id);
    const attrs = this.toAttrs(room);
    try {
      await this.dbs.updateDocument(APPWRITE_DATABASE_ID, COLL, id, attrs);
    } catch (e) {
      if ((e as { code?: number })?.code === 404) {
        await this.dbs.createDocument(APPWRITE_DATABASE_ID, COLL, id, attrs);
      } else {
        throw e;
      }
    }
  }
  async createIfAbsent(room: ChatRoom) {
    try {
      await this.dbs.createDocument(APPWRITE_DATABASE_ID, COLL, assertAppwriteId(room.id), this.toAttrs(room));
    } catch (e) {
      if ((e as { code?: number })?.code !== 409) throw e; // 이미 있음(다른 탭·기기가 먼저 만듦) — 그대로 둔다
    }
  }
  async createNew(room: ChatRoom) {
    try {
      await this.dbs.createDocument(APPWRITE_DATABASE_ID, COLL, assertAppwriteId(room.id), this.toAttrs(room));
    } catch (e) {
      if ((e as { code?: number })?.code === 409) throw roomExists(room.id);
      throw e;
    }
  }
  async patch(id: string, fields: RoomPatch) {
    const attrs: Record<string, unknown> = {};
    if (fields.name !== undefined) attrs.name = fields.name;
    if (fields.type !== undefined) attrs.type = fields.type;
    if (fields.lastMessage !== undefined) attrs.lastMessage = fields.lastMessage ? JSON.stringify(fields.lastMessage) : null;
    if (fields.photoUrl !== undefined) attrs.photoUrl = fields.photoUrl;
    if (fields.plId !== undefined) attrs.plId = fields.plId;
    if (fields.midPlId !== undefined) attrs.midPlId = fields.midPlId;
    if (fields.devPlId !== undefined) attrs.devPlId = fields.devPlId;
    if (fields.bizYear !== undefined) attrs.bizYear = fields.bizYear;
    if (fields.projectNo !== undefined) attrs.projectNo = fields.projectNo;
    if (fields.companyName !== undefined) attrs.companyName = fields.companyName;
    if (fields.bizPart !== undefined) attrs.bizPart = fields.bizPart;
    if (fields.endedAt !== undefined) attrs.endedAt = fields.endedAt;
    if (fields.joinedAt !== undefined) attrs.joinedAt = JSON.stringify(fields.joinedAt);
    if (fields.members !== undefined) attrs.members = fields.members;
    await this.dbs.updateDocument(APPWRITE_DATABASE_ID, COLL, assertAppwriteId(id), attrs);
  }
}

function selectBackend(): ChatRoomBackend {
  switch (dbDriver) {
    case 'appwrite':
      return new AppwriteBackend();
    case 'firestore':
      return new FirestoreBackend();
    default:
      return new MemoryBackend();
  }
}
const backend: ChatRoomBackend = selectBackend();

/**
 * 초대 시각 적기 — 참여자에 넣기 전에 먼저 적는다(넣은 직후 옛 메시지가 안 읽음으로 잠깐 뜨지 않게).
 * 적지 못해도 초대는 그대로 한다. 이미 있던 사람은 건드리지 않고, 나간 사람의 옛 기록은 이때 치운다.
 */
async function recordJoin(room: ChatRoom, userIds: string[]): Promise<void> {
  const added = userIds.filter((uid) => !room.members.includes(uid));
  if (added.length === 0) return;
  try {
    await backend.patch(room.id, { joinedAt: joinedAtWith(room, added) });
  } catch (e) {
    console.warn('[chat] 초대 시각을 적지 못함 — 초대 전 메시지도 안 읽음으로 보일 수 있습니다', e);
  }
}

/** 새로 들어오는 사람(added)의 초대 시각을 더한 기록 — 나간 사람의 옛 기록은 치운다 */
function joinedAtWith(room: ChatRoom, added: readonly string[]): ChatRoom['joinedAt'] {
  const now = serverNowLocalIso();
  const kept = Object.entries(room.joinedAt).filter(([uid]) => room.members.includes(uid));
  return Object.fromEntries([...kept, ...added.map((uid) => [uid, now])]);
}

/** 참여자 집합이 같은지(순서 무관) — 1:1 방 중복 판정용. */
function sameMembers(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

/** 최신 메시지가 위로 오도록 lastMessage.at 내림차순 정렬. */
function sortByRecent(rows: ChatRoom[]): ChatRoom[] {
  return [...rows].sort((a, b) => (b.lastMessage?.at ?? '').localeCompare(a.lastMessage?.at ?? ''));
}

/** 신규 방 채번 'RM-000X' — 기존 최대 번호 + 1. (user.repo nextId 패턴)
 *  ⚠ 데모 한정: 동시 생성 시 충돌 가능(counters 미사용). 시연 규모에선 무영향. */
function nextId(rows: ChatRoom[]): string {
  const max = rows.reduce((m, r) => {
    const n = Number(r.id.replace(/\D/g, ''));
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `RM-${String(max + 1).padStart(4, '0')}`;
}

/** 신규 방 생성 입력(시스템 필드 제외). */
export interface CreateRoomInput {
  name: string;
  type: ChatRoomType;
  /** "나"를 포함한 전체 참여자 users.id. */
  members: string[];
  createdBy?: string;
}

// 부서방 동기화 마지막 실행 시각 — 접속 때 한 번, 그 뒤 30분마다(isDeptRoomSyncDue)
let lastDeptSyncAt = 0;

/** 총괄PL·PL·개발PL 을 고를 때의 규칙 — 본부장과 본부보다 위 조직 사람(대표이사·위원회 등)은 PL 로 고르지 않는다. 조직도를 아직 못 읽었으면 null */
export interface PlPick {
  blockedIds: ReadonlySet<string> | null;
}

export const chatRoomRepo = {
  /**
   * 방 목록. memberId 지정 시 그 사용자가 참여한 방만.
   * 기본은 소프트삭제된 방 제외. includeDeleted=true 는 어드민 감사 조회용(삭제방 포함).
   */
  async list(memberId?: string, opts?: { includeDeleted?: boolean }): Promise<ChatRoom[]> {
    let rows = await backend.loadAll();

    // 부서방: 방 없는 부서에 한 번 개설 + 부서명 변경 시 이름 따라가기만 (참여자는 직접 관리).
    // 부서를 저장한 관리자 화면이 바로 맞추고(syncDeptRooms), 여기서는 접속 때 한 번·30분마다 놓친 것만 메운다
    if (isDeptRoomSyncDue(lastDeptSyncAt, Date.now())) rows = await this.syncDeptRooms(rows);

    if (!opts?.includeDeleted) rows = rows.filter((r) => !r.deletedAt);
    const scoped = memberId ? rows.filter((r) => r.members.includes(memberId)) : rows;
    return sortByRecent(scoped);
  },

  /**
   * 부서방 맞추기 — 방 없는 부서에 방을 만들고, 부서 이름이 바뀌면 방 이름을 따라 바꾼다.
   * 실패해도 던지지 않는다(방 목록 표시·부서 저장은 그대로). 맞춘 뒤의 방 목록을 돌려준다.
   */
  async syncDeptRooms(current?: ChatRoom[]): Promise<ChatRoom[]> {
    lastDeptSyncAt = Date.now();
    const rows = current ?? (await backend.loadAll());
    try {
      const depts = await departmentRepo.list();
      const users = await userRepo.listIncludingTestAccounts();
      const plan = planDeptRoomSync({
        depts,
        users,
        rooms: rows,
        now: nowLocalIso(),
        pickColor: (id) => ROOM_COLORS[Math.abs(id.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0)) % ROOM_COLORS.length],
      });
      for (const room of plan.create) {
        await backend.save(room);
        rows.push(room);
      }
      for (const { roomId, name } of plan.rename) {
        if (!(await this.applyDeptRoomRename(roomId, name))) continue;
        const idx = rows.findIndex((r) => r.id === roomId);
        if (idx >= 0) rows[idx] = { ...rows[idx], name };
        await appendSystemMessage(roomId, `부서명 변경으로 방 이름이 ${name}으로 바뀌었습니다`);
      }
    } catch (e) {
      // Appwrite 일시적 지연이나 한도 초과 시에도 조회 목록 표시 자체는 정상 유지
      console.warn('Background dept room sync skipped:', (e as Error)?.message || e);
    }
    return rows;
  },

  /**
   * 나와의 채팅방 열기 — [나와의 채팅]을 처음 누를 때 만든다(사람마다 하나, 방 번호가 정해져 있어 두 번 생기지 않는다).
   * 이미 있으면(다른 탭·기기가 먼저 만든 방 포함) 그대로 두고 방 번호만 돌려준다.
   */
  async openSelfRoom(userId: string): Promise<string> {
    const room = chatRoomSchema.parse({
      id: selfRoomIdOf(userId),
      name: SELF_ROOM_NAME,
      type: 'self',
      members: [userId],
      color: ROOM_COLORS[1],
      lastMessage: null,
      createdAt: nowLocalIso(),
      createdBy: userId,
    });
    await backend.createIfAbsent(room);
    return room.id;
  },

  async get(id: string): Promise<ChatRoom | null> {
    // 삭제방도 조회 가능해야 함(삭제 직후 시스템 메시지 append 등) → includeDeleted.
    const rows = await this.list(undefined, { includeDeleted: true });
    return rows.find((r) => r.id === id) ?? null;
  },

  /** 등록/수정(upsert). 문서 ID = 방 ID. 신규 방 생성·시드 적재 공용. */
  async save(room: ChatRoom): Promise<void> {
    const valid = chatRoomSchema.parse(room);
    await backend.save(valid);
  },

  /** 신규 방 생성. 1:1(direct)은 동일 참여자 조합이 이미 있으면 그 방을 재사용(중복 방지). */
  async create(input: CreateRoomInput): Promise<ChatRoom> {
    const all = await this.list(undefined, { includeDeleted: true });
    if (input.type === 'direct' && input.members.length === 2) {
      // 재사용은 살아있는 방만.
      const existing = all.find((r) => !r.deletedAt && r.type === 'direct' && sameMembers(r.members, input.members));
      if (existing) return existing;
    }

    const roomId =
      input.type === 'direct' && input.members.length === 2
        ? `RM-DIR-${[...input.members].sort().join('-')}`
        : nextId(all);

    const room = chatRoomSchema.parse({
      id: roomId,
      name: input.name,
      type: input.type,
      members: input.members,
      color: ROOM_COLORS[all.length % ROOM_COLORS.length],
      lastMessage: null,
      createdAt: nowLocalIso(),
      createdBy: input.createdBy || input.members[0] || '',
    });
    // 1:1 방은 정해진 번호라 지운 방이 있으면 그 자리에 다시 쓴다(예전 그대로).
    // 번호를 매기는 방은 새로 만들기만 한다 — 이 화면이 못 읽은 방(예: 새 버전이 만든 종류)과 번호가 겹쳐도 덮어쓰지 않게
    if (input.type === 'direct' && input.members.length === 2) await this.save(room);
    else await backend.createNew(room);
    return room;
  },

  /**
   * 방 정보(이름·종류·사진·PL·사업 연도·과제번호·사업구분) 저장 — 준 칸만 저장한다. 그사이 바뀐 참여자·마지막 메시지를 옛 값으로 덮지 않게.
   * 종류는 단체방 ↔ 과제방만, 사진은 1:1·나와의 채팅에 넣지 않는다. 사진 지우기는 빈 문자열.
   * PL(총괄PL·PL·개발PL)은 과제방에서 참여자 중에 한 명씩(비우면 해제), 한 사람이 여러 역할을 맡아도 된다. 일반 대화방으로 바꾸면 PL·사업 연도·과제번호·사업구분도 지운다.
   * 예전 사진 파일은 지우지 않는다. 누가 바꿀 수 있는지는 화면이 roomInfoAccess 로 가리고,
   * by 를 주면 최신 방으로 한 번 더 본다(창을 열어 둔 사이 방에서 나갔을 수 있다). 방을 새로 만들 때는 by 없이 쓴다.
   * pick 을 주면 새로 정한 PL 이 본부장이나 본부보다 위 조직 사람이 아닌지도 본다(화면의 고르는 창과 같은 규칙). 방을 만들 때도 pick 을 준다.
   * 조직도를 아직 못 읽었으면(blockedIds=null) 새 PL 지정은 거절한다.
   * invite: 새 PL 로 정한 사람 중 방에 없어 함께 초대할 사람 — 권한·종류·PL 검사를 모두 통과한 뒤에, 참여자와 PL 을 한 번에 저장한다
   * (창을 열어 둔 사이 방에서 나간 사람이 초대만 해 놓거나, 초대만 되고 PL 은 빠지는 일이 없게). 실제로 초대한 사람을 돌려준다 — 안내 글은 부르는 쪽이 남긴다.
   */
  async updateInfo(
    id: string,
    info: { name?: string; type?: 'group' | 'project'; photoUrl?: string; pls?: Partial<RoomPls>; bizYear?: string; projectNo?: string; companyName?: string; bizPart?: string },
    by?: { id: string; isAdmin: boolean },
    pick?: PlPick,
    invite: readonly string[] = [],
  ): Promise<string[]> {
    const room = await this.get(id);
    if (!room) throw new Error(`대화방을 찾을 수 없습니다: ${id}`);
    if (by) {
      const can = roomInfoAccess(room, by.id, by.isAdmin);
      const denied =
        (info.name !== undefined && !can.name) ||
        (info.type !== undefined && !can.kind) ||
        (info.photoUrl !== undefined && !can.photo) ||
        ((info.pls !== undefined || info.bizYear !== undefined) && !can.pl) ||
        ((info.projectNo !== undefined || info.companyName !== undefined || info.bizPart !== undefined) && !can.info);
      if (denied) throw new Error('이 방 정보를 바꿀 권한이 없습니다. 방에서 나갔을 수 있으니 창을 닫고 다시 열어 주세요.');
    }
    const fields: RoomPatch = {};
    if (info.name !== undefined) {
      const name = info.name.trim();
      if (!name) throw new Error('방 이름을 비울 수 없습니다');
      fields.name = name;
    }
    if (info.type !== undefined) {
      if (room.type !== 'group' && room.type !== 'project') throw new Error('단체방만 과제방으로 바꿀 수 있습니다');
      fields.type = info.type;
    }
    if (info.photoUrl !== undefined) {
      if (room.type === 'direct' || room.type === 'self') throw new Error('1:1 방과 나와의 채팅에는 방 사진을 넣지 않습니다.');
      fields.photoUrl = info.photoUrl;
    }
    const nextType = fields.type ?? room.type;
    const pls = plsOf(room);
    const assigned = Object.values(info.pls ?? {}).filter(Boolean);
    // 함께 초대할 사람 — 이번에 PL 로 정한, 방에 없는 사람만(그 밖의 사람은 이 길로 넣지 않는다)
    const joining = [...new Set(invite.filter((m) => assigned.includes(m) && !room.members.includes(m)))];
    if (nextType !== 'project') {
      if (assigned.length || info.bizYear || info.projectNo?.trim() || info.companyName?.trim() || info.bizPart?.trim()) {
        throw new Error('PL·사업 연도·기업명·과제번호·사업구분은 과제방에서만 지정할 수 있습니다.');
      }
      Object.assign(fields, changedPlFields(pls, NO_PLS));
      if (room.bizYear) fields.bizYear = '';
      if (room.projectNo) fields.projectNo = '';
      if (room.companyName) fields.companyName = '';
      if (room.bizPart) fields.bizPart = '';
      if (room.endedAt) fields.endedAt = ''; // 종료도 과제방의 것
    } else {
      if (assigned.some((m) => !room.members.includes(m) && !joining.includes(m))) throw new Error('PL은 이 방 참여자 중에서 지정해 주세요.');
      if (pick) {
        // 이미 있던 담당은 그대로 두고, 이번에 새로 정한 사람만 본다
        const fresh = PL_ROLES.filter((r) => info.pls?.[r] && info.pls[r] !== pls[r]);
        if (fresh.length && !pick.blockedIds) throw new Error('조직도를 아직 읽지 못했습니다. 잠시 뒤 다시 저장해 주세요.');
        if (fresh.some((r) => pick.blockedIds!.has(info.pls![r]!))) throw new Error('본부장과 본부보다 위 조직(대표이사·위원회 등) 소속은 PL로 지정하지 않습니다.');
      }
      Object.assign(fields, changedPlFields(pls, mergePls(pls, info.pls ?? {})));
      if (info.bizYear !== undefined && info.bizYear !== room.bizYear) {
        if (info.bizYear && !/^\d{4}$/.test(info.bizYear)) throw new Error('사업 연도는 네 자리로 적어 주세요.');
        fields.bizYear = info.bizYear;
      }
      const projectNo = info.projectNo?.trim();
      if (projectNo !== undefined && projectNo !== room.projectNo) {
        if (projectNo.length > PROJECT_NO_MAX) throw new Error(`과제번호는 ${PROJECT_NO_MAX}자까지 적을 수 있습니다.`);
        fields.projectNo = projectNo;
      }
      const companyName = info.companyName?.trim();
      if (companyName !== undefined && companyName !== room.companyName) {
        if (companyName.length > COMPANY_NAME_MAX) throw new Error(`기업명은 ${COMPANY_NAME_MAX}자까지 적을 수 있습니다.`);
        fields.companyName = companyName;
      }
      const bizPart = info.bizPart?.trim();
      if (bizPart !== undefined && bizPart !== room.bizPart) {
        if (bizPart.length > BIZ_PART_MAX) throw new Error(`사업구분은 ${BIZ_PART_MAX}자까지 적을 수 있습니다.`);
        fields.bizPart = bizPart;
      }
    }
    if (Object.keys(fields).length === 0) return [];
    if (joining.length) {
      fields.members = [...room.members, ...joining];
      fields.joinedAt = joinedAtWith(room, joining);
    }
    await backend.patch(id, fields);
    // 사람이 바꾼 것은 방의 변경 기록에 남긴다(방을 새로 만들 때·관리자 일괄 작업은 by 가 없어 남기지 않는다).
    // 방 정보는 이미 바뀌었으니 기록이 실패해도 저장을 실패로 만들지 않는다
    if (by) await chatRoomLogRepo.add(id, by.id, roomLogChanges(room, fields)).catch((e) => console.warn('[chat] 변경 기록 실패', e));
    return joining;
  },

  /**
   * 과제 종료·다시 진행 — 과제방에서, 참여자 누구나와 관리자(방 정보와 같은 권한). 종료된 방은 읽을 수만 있다.
   * 이미 그 상태면 아무것도 하지 않고 false 를 돌려준다(두 사람이 거의 같이 눌렀을 때 안내 글이 두 번 남지 않게).
   * 변경 기록에 남긴다. 대화방 안내 글은 부르는 쪽(useSetProjectEnded)이 남긴다.
   */
  async setProjectEnded(id: string, ended: boolean, by: { id: string; isAdmin: boolean }): Promise<boolean> {
    const room = await this.get(id);
    if (!room) throw new Error(`대화방을 찾을 수 없습니다: ${id}`);
    if (!isProjectRoom(room)) throw new Error('과제방만 종료할 수 있습니다.');
    if (!roomInfoAccess(room, by.id, by.isAdmin).info) throw new Error('이 방의 과제를 종료할 권한이 없습니다. 방에서 나갔을 수 있으니 창을 닫고 다시 열어 주세요.');
    if (!!room.endedAt === ended) return false;
    const fields: RoomPatch = { endedAt: ended ? serverNowLocalIso() : '' };
    await backend.patch(id, fields);
    await chatRoomLogRepo.add(id, by.id, roomLogChanges(room, fields)).catch((e) => console.warn('[chat] 변경 기록 실패', e));
    return true;
  },

  /** 그룹초대 — 기존 방 members 에 userIds 추가(중복 제거). */
  async addMembers(id: string, userIds: string[]): Promise<void> {
    const room = await this.get(id);
    if (!room) throw new Error(`대화방을 찾을 수 없습니다: ${id}`);
    const merged = Array.from(new Set([...room.members, ...userIds]));
    await recordJoin(room, userIds);
    await this.save({ ...room, members: merged });
  },

  /** 내보내기 — 단체방·과제방은 참여자 누구나, 부서방은 관리자(canKickMember). 최신 방으로 다시 확인한다. */
  async kick(id: string, actor: { id: string; isAdmin: boolean }, targetId: string): Promise<void> {
    const room = await this.get(id);
    if (!room) throw new Error(`대화방을 찾을 수 없습니다: ${id}`);
    if (!canKickMember(room, actor.id, actor.isAdmin, targetId)) throw new Error('이 사람을 내보낼 수 없습니다. 내가 방에서 나갔거나 그 사람이 이미 나갔을 수 있으니 창을 닫고 다시 열어 주세요.');
    await this.leave(id, targetId);
  },

  /** 방 나가기(탈퇴) — members 에서 userId 제거. 대화 내용은 보존. */
  async leave(id: string, userId: string): Promise<void> {
    const room = await this.get(id);
    if (!room) throw new Error(`대화방을 찾을 수 없습니다: ${id}`);
    await this.save({ ...room, members: room.members.filter((m) => m !== userId) });
  },

  /**
   * 방 소프트 삭제(아카이브) — 관리자 전용. deletedAt/deletedBy 만 세팅하고
   * 문서·chatMessages 는 그대로 보존한다(어드민 감사/조회용). 목록에서만 숨김.
   */
  async softDelete(id: string, adminId: string): Promise<void> {
    const room = await this.get(id);
    if (!room) throw new Error(`대화방을 찾을 수 없습니다: ${id}`);
    await this.save({ ...room, deletedAt: nowLocalIso(), deletedBy: adminId });
  },

  /**
   * 부서명 변경을 방 이름에 반영 — 저장 직전에 그 방을 다시 읽는다. 여러 브라우저가 동시에 동기화해도
   * 이미 바뀌었으면 건너뛰고(메시지 중복 방지), 그사이 바뀐 참여자 등은 최신 값 그대로 둔다. 반영했으면 true.
   */
  async applyDeptRoomRename(roomId: string, name: string): Promise<boolean> {
    const fresh = (await backend.loadAll()).find((r) => r.id === roomId);
    if (!fresh || fresh.name === name) return false;
    await backend.save({ ...fresh, name });
    return true;
  },

  /**
   * 퇴사자 정리 — 살아있는 여럿이 쓰는 방(부서방·단체방·공지방)에서 그 사람들을 뺀다. 안내 메시지는 남기지 않는다.
   * 1:1 방은 남은 사람이 지난 대화를 계속 볼 수 있게 그대로 두고, 나와의 채팅·지운 방(보관)도 건드리지 않는다.
   * 방마다 한 번만 저장하고, 실제로 뺀 방과 사람을 돌려준다. 대화 내용은 그대로 남는다.
   * dryRun 이면 저장하지 않고 뺄 방과 사람만 돌려준다(실행 전 확인용).
   */
  async removeMembersFromSharedRooms(
    userIds: string[],
    opts: { dryRun?: boolean } = {},
  ): Promise<{ roomId: string; removed: string[] }[]> {
    const targets = new Set(userIds);
    if (targets.size === 0) return [];
    const result: { roomId: string; removed: string[] }[] = [];
    for (const r of await backend.loadAll()) {
      if (r.type === 'direct' || r.type === 'self' || r.deletedAt) continue;
      const removed = r.members.filter((m) => targets.has(m));
      if (removed.length === 0) continue;
      if (!opts.dryRun) await this.save({ ...r, members: r.members.filter((m) => !targets.has(m)) });
      result.push({ roomId: r.id, removed });
    }
    return result;
  },

  /**
   * 부서 발령 — 그 부서의 살아있는 부서방에 그 사람을 넣는다. 넣었으면 방 ID, 이미 있거나 방이 없으면 null.
   * 이전 부서방에서는 빼지 않는다(인수인계 등으로 계속 쓸 수 있게 — 나가기는 본인이 한다).
   * 방이 아직 없으면 다음 개설 때 부서원으로 들어가므로 여기서 만들지 않는다.
   */
  async addMemberToDeptRoom(deptId: string, userId: string): Promise<string | null> {
    const room = (await backend.loadAll()).find((r) => !r.deletedAt && deptIdOfRoom(r) === deptId);
    if (!room || room.members.includes(userId)) return null;
    await recordJoin(room, [userId]);
    await backend.save({ ...room, members: [...room.members, userId] });
    return room.id;
  },

  /** 부서 삭제 — 그 부서방을 일반 단체방으로 바꾼다(이름·참여자·대화 유지). 바뀐 방 ID 목록을 돌려준다. */
  async detachDeptRoom(deptId: string): Promise<string[]> {
    const rows = await this.list(undefined, { includeDeleted: true });
    const targets = rows.filter((r) => deptIdOfRoom(r) === deptId);
    for (const r of targets) await this.save({ ...r, type: 'group', deptId: null });
    return targets.map((r) => r.id);
  },

  /** 새 메시지 전송 시 목록 표시용 lastMessage 갱신. */
  async updateLastMessage(id: string, last: LastMessage): Promise<void> {
    const room = await this.get(id);
    if (!room) throw new Error(`대화방을 찾을 수 없습니다: ${id}`);
    // 마지막 메시지 칸만 저장 — 그사이 바뀐 종류(과제방 지정)·참여자를 옛 값으로 덮지 않게
    await backend.patch(id, { lastMessage: last });
  },
};
