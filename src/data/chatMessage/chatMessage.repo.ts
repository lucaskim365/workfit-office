import { collection, doc, getDocs, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '@/shared/lib/firebase';
import { databases, APPWRITE_DATABASE_ID, Query, assertAppwriteId } from '@/shared/lib/appwrite';
import { dbDriver } from '@/shared/lib/dbDriver';
import { fileStorage } from '@/shared/lib/storage';
import {
  chatMessageSchema,
  MAX_ATTACHMENT_BYTES,
  type ChatMessage,
  type Attachment,
} from '@/domain/chatMessage/schema';
import { CHAT_MESSAGE_SEED } from '@/data/seeds/chatMessage.seed';
import { applyDeletion, canDeleteMessage, DELETE_DENIED_MESSAGE, scrubReplyPreviews } from '@/domain/chatMessage/deletion';
import { compareChatMessages } from '@/domain/chatMessage/order';
import { isUnreadFor } from '@/domain/chatMessage/unread';

/**
 * 채팅 메시지 Repository — DB 접근을 캡슐화하는 유일한 계층.
 * ([[DB_이관_대비_설계원칙.md]] 원칙 1 / [[Firestore_Appwrite_이관_단계별_계획서]] Phase 1 PoC)
 *
 * 저장 백엔드(Firestore / Appwrite / in-memory)는 `VITE_DB_DRIVER` 로 결정되며,
 * 아래 ChatMessageBackend 어댑터 뒤에 격리된다. 파생 로직(방별 필터·정렬·미읽음 도출·
 * markRead 루프)은 백엔드와 무관하게 이 파일 상단 공개 메서드에 그대로 남는다.
 *   → 백엔드 교체 = 어댑터 구현 하나만 추가/변경. features·UI 무손상.
 *
 * 플랫 top-level 컬렉션(roomId 필드로 방 구분). 미설정 시 in-memory seed.
 */
const COLL = 'chatMessages';

// ─────────────────────────────────────────────────────────────
// 백엔드 어댑터 인터페이스 — 저장소 원시 연산만 정의(파생 로직 제외)
// ─────────────────────────────────────────────────────────────
interface ChatMessageBackend {
  /** 전체 메시지 로드(불량 문서는 건너뜀). */
  loadAll(): Promise<ChatMessage[]>;
  /** 한 방의 메시지만(정렬 전). 4초 폴링이 부르므로 전체를 받지 않는다. */
  listByRoom(roomId: string): Promise<ChatMessage[]>;
  /** 한 방의 메시지를 새것부터 limit 건 — before 를 주면 그 시각보다 이전 것만(시각 내림차순). */
  listNewest(roomId: string, limit: number, before?: string | null): Promise<ChatMessage[]>;
  /** 한 방에서 시각이 from 이상인 메시지 전부 — until 을 주면 그 시각 미만까지만(정렬 전). */
  listRange(roomId: string, from: string, until?: string | null): Promise<ChatMessage[]>;
  /** 한 방에서 시각이 정확히 at 인 메시지(같은 초에 저장된 사진 묶음 등). */
  listAt(roomId: string, at: string): Promise<ChatMessage[]>;
  /** 한 방에서 글에 q 가 든 메시지(시스템 메시지 제외)의 id·시각 — 본문은 받지 않는다. */
  searchText(roomId: string, q: string): Promise<{ id: string; at: string }[]>;
  /** 한 방에서 내가 보내지 않았고 아직 안 읽은 메시지. */
  listUnread(roomId: string, userId: string, since?: string): Promise<ChatMessage[]>;
  /** 한 방의 파일 첨부(attachment) 메시지 — 파일함. */
  listWithAttachment(roomId: string): Promise<ChatMessage[]>;
  /** 메시지 하나(없으면 null). */
  get(id: string): Promise<ChatMessage | null>;
  /** 내가 보내지 않았고 아직 안 읽은 메시지의 roomId 들(메시지 1건당 1개). 본문은 받지 않는다. roomIds 를 주면 그 방들만. */
  unreadRoomIds(userId: string, rooms: UnreadScope[]): Promise<string[]>;
  /** 기존 문서 갱신 우선(markRead/수정용) — 없으면 생성 폴백. */
  save(message: ChatMessage): Promise<void>;
  /** 신규 추가(append용) — 생성 우선, 이미 있으면 갱신 폴백. 신규 전송 시 불필요한 404 방지. */
  create(message: ChatMessage): Promise<void>;
  /** 특정 방의 메시지 전건 삭제. */
  deleteByRoom(roomId: string): Promise<void>;
}

/** 초대받은 방 조건을 한 번에 몇 개까지 묻나 — 조건이 주소(URL)에 실려, 약 25개부터 8KB 를 넘어 서버가 거절한다(414, 실측) */
const JOINED_ROOMS_PER_QUERY = 15;

/** 안 읽은 수를 셀 방 — since: 내가 초대된 시각(처음부터 있었으면 없음). 그 전 메시지는 세지 않는다 */
export interface UnreadScope {
  id: string;
  since?: string;
}

/** 미읽음 판정(메모리·Firestore 공용) — 규칙은 domain/chatMessage/unread */
function unreadRoomIdsOf(rows: ChatMessage[], userId: string, rooms: UnreadScope[]): string[] {
  const sinceOf = new Map(rooms.map((r) => [r.id, r.since ?? '']));
  return rows.filter((m) => sinceOf.has(m.roomId) && isUnreadFor(m, userId, sinceOf.get(m.roomId))).map((m) => m.roomId);
}

/**
 * 방 메시지 조회 — 방 전체를 받아 걸러 내는 백엔드(메모리·Firestore)용 공통 구현.
 * Appwrite 는 같은 조건을 서버 쿼리로 보낸다.
 */
abstract class FilteringBackend {
  abstract listByRoom(roomId: string): Promise<ChatMessage[]>;
  async listNewest(roomId: string, limit: number, before?: string | null) {
    const rows = (await this.listByRoom(roomId)).filter((m) => !before || m.at < before);
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  }
  async listRange(roomId: string, from: string, until?: string | null) {
    return (await this.listByRoom(roomId)).filter((m) => m.at >= from && (!until || m.at < until));
  }
  async listAt(roomId: string, at: string) {
    return (await this.listByRoom(roomId)).filter((m) => m.at === at);
  }
  async searchText(roomId: string, q: string) {
    const k = q.toLowerCase();
    return (await this.listByRoom(roomId))
      .filter((m) => m.type !== 'system' && m.text.toLowerCase().includes(k))
      .map((m) => ({ id: m.id, at: m.at }));
  }
  async listUnread(roomId: string, userId: string, since?: string) {
    return (await this.listByRoom(roomId)).filter((m) => isUnreadFor(m, userId, since));
  }
  async listWithAttachment(roomId: string) {
    return (await this.listByRoom(roomId)).filter((m) => m.attachment || m.attachments?.length);
  }
}

/** 건너뛴 문서를 한 번씩만 알린다(같은 문서를 조회마다 되풀이해 찍지 않게) */
const warnedBadRows = new Set<string>();

/**
 * 저장소 무관 안전 파싱 — 불량 문서 하나가 전체 조회를 깨지 않도록 실패분만 건너뛴다.
 * 빈 칸(null)은 기본값으로 채운다 — 칸을 나중에 만든 DB에는 예전 메시지의 그 칸이 null 로 남아 있다
 * (isEdited 가 null 인 예전 메시지가 통째로 버려져 화면에 안 보이고, 읽음 처리도 안 돼 '안 읽음 30'이 남던 일).
 */
export function parseStoredChatMessage(raw: Record<string, unknown>): ChatMessage | null {
  const parsed = chatMessageSchema.safeParse({
    ...raw,
    senderId: raw.senderId ?? '',
    senderName: raw.senderName ?? '',
    text: raw.text ?? '',
    type: raw.type ?? 'text',
    readBy: Array.isArray(raw.readBy) ? raw.readBy : [],
    isEdited: raw.isEdited ?? false,
    reactions: raw.reactions ?? {},
  });
  if (parsed.success) return parsed.data;
  const id = String(raw.id ?? '');
  if (!warnedBadRows.has(id)) {
    warnedBadRows.add(id);
    // 본문은 찍지 않는다 — 어느 칸이 왜 틀렸는지만
    console.warn('[chat] 형식이 맞지 않아 건너뛴 메시지', id, parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.code}`));
  }
  return null;
}
const safeParse = parseStoredChatMessage;

// ─────────────────────────────────────────────────────────────
// 1) In-memory 백엔드 (Firebase/Appwrite 미설정 폴백 — 기존 동작 보존)
// ─────────────────────────────────────────────────────────────
class MemoryBackend extends FilteringBackend implements ChatMessageBackend {
  private rows: ChatMessage[] = CHAT_MESSAGE_SEED.map((m) => chatMessageSchema.parse(m));
  async loadAll() {
    return this.rows;
  }
  async listByRoom(roomId: string) {
    return this.rows.filter((m) => m.roomId === roomId);
  }
  async get(id: string) {
    return this.rows.find((m) => m.id === id) ?? null;
  }
  async unreadRoomIds(userId: string, rooms: UnreadScope[]) {
    return unreadRoomIdsOf(this.rows, userId, rooms);
  }
  async save(message: ChatMessage) {
    const i = this.rows.findIndex((x) => x.id === message.id);
    if (i >= 0) this.rows[i] = message;
    else this.rows = [...this.rows, message];
  }
  async create(message: ChatMessage) {
    return this.save(message);
  }
  async deleteByRoom(roomId: string) {
    this.rows = this.rows.filter((m) => m.roomId !== roomId);
  }
}

// ─────────────────────────────────────────────────────────────
// 2) Firestore 백엔드 (현행)
// ─────────────────────────────────────────────────────────────
class FirestoreBackend extends FilteringBackend implements ChatMessageBackend {
  async loadAll() {
    const snap = await getDocs(collection(db!, COLL));
    const out: ChatMessage[] = [];
    for (const d of snap.docs) {
      const m = safeParse(d.data());
      if (m) out.push(m);
    }
    return out;
  }
  async listByRoom(roomId: string) {
    return (await this.loadAll()).filter((m) => m.roomId === roomId);
  }
  async get(id: string) {
    return (await this.loadAll()).find((m) => m.id === id) ?? null;
  }
  async unreadRoomIds(userId: string, rooms: UnreadScope[]) {
    return unreadRoomIdsOf(await this.loadAll(), userId, rooms);
  }
  async save(message: ChatMessage) {
    await setDoc(doc(db!, COLL, message.id), message);
  }
  async create(message: ChatMessage) {
    // Firestore setDoc 은 생성·덮어쓰기 겸용이라 404 노이즈가 없다.
    await setDoc(doc(db!, COLL, message.id), message);
  }
  async deleteByRoom(roomId: string) {
    const snap = await getDocs(collection(db!, COLL));
    for (const d of snap.docs) {
      if (d.data().roomId === roomId) await deleteDoc(doc(db!, COLL, d.id));
    }
  }
}

// ─────────────────────────────────────────────────────────────
// 3) Appwrite 백엔드 (이관 목표)
//    - 중첩 객체(attachment/replyTo/approvalPayload)는 Appwrite 속성으로 직접 저장이
//      까다로워 JSON 문자열 속성으로 보관하고, 읽을 때 복원한다.
//    - 문서 $id = 앱 메시지 id (upsert·삭제 대상 지정을 위해 결정적으로 매핑).
//    - 페이지네이션: listDocuments 기본 25건 → limit 100 + offset 루프로 전건 로드.
// ─────────────────────────────────────────────────────────────
type AppwriteRow = Record<string, unknown> & { $id: string };

class AppwriteBackend implements ChatMessageBackend {
  private get dbs() {
    return databases!;
  }

  /** 도메인 객체 → Appwrite 속성(중첩은 JSON 문자열). id는 $id로 별도 전달. */
  private toAttrs(m: ChatMessage): Record<string, unknown> {
    return {
      roomId: m.roomId,
      senderId: m.senderId,
      senderName: m.senderName,
      text: m.text,
      type: m.type,
      at: m.at,
      readBy: m.readBy,
      isEdited: m.isEdited,
      attachment: m.attachment ? JSON.stringify(m.attachment) : null,
      replyTo: m.replyTo ? JSON.stringify(m.replyTo) : null,
      approvalPayload: m.approvalPayload ? JSON.stringify(m.approvalPayload) : null,
      reactions: m.reactions ? JSON.stringify(m.reactions) : null,
      // 서식 메시지(rich) 칸은 format 이 있을 때만 싣는다 — 속성이 아직 없는 DB에서도 평문 메시지는 그대로 동작하게.
      // (서식 메시지를 지우면 format='plain' 으로 바뀌어 본문·첨부를 비워 쓴다)
      ...(m.format
        ? {
            format: m.format,
            body: m.format === 'rich' ? (m.body ?? null) : null,
            attachments: m.format === 'rich' && m.attachments?.length ? JSON.stringify(m.attachments) : null,
            mentions: m.format === 'rich' ? (m.mentions ?? []) : [],
          }
        : {}),
      // 삭제 정보는 삭제된 메시지에만 싣는다 — 속성이 아직 없는 DB에서도 일반 전송·읽음 처리가 깨지지 않게.
      ...(m.deletedAt ? { deletedAt: m.deletedAt, deletedBy: m.deletedBy ?? null, deletedByName: m.deletedByName ?? null } : {}),
    };
  }

  /** Appwrite row → 도메인 객체(JSON 복원 후 안전 파싱). */
  static fromRow(row: AppwriteRow): ChatMessage | null {
    const parseJson = (v: unknown) => (typeof v === 'string' && v ? JSON.parse(v) : null);
    return safeParse({
      id: row.$id,
      roomId: row.roomId,
      senderId: row.senderId,
      senderName: row.senderName,
      text: row.text,
      type: row.type,
      at: row.at,
      readBy: row.readBy,
      isEdited: row.isEdited,
      attachment: parseJson(row.attachment),
      replyTo: parseJson(row.replyTo),
      approvalPayload: parseJson(row.approvalPayload),
      reactions: parseJson(row.reactions) ?? {},
      format: row.format === 'rich' || row.format === 'plain' ? row.format : undefined,
      body: typeof row.body === 'string' ? row.body : null,
      attachments: parseJson(row.attachments) ?? undefined,
      mentions: Array.isArray(row.mentions) ? row.mentions : undefined,
      deletedAt: (row.deletedAt as string | null | undefined) ?? null,
      deletedBy: (row.deletedBy as string | null | undefined) ?? null,
      deletedByName: (row.deletedByName as string | null | undefined) ?? null,
    });
  }

  /** 조건에 맞는 문서 전건. 한 번에 1000건 — 방 하나는 대개 한 번 요청으로 끝난다(휴대폰은 요청 왕복이 길다). */
  private async loadRows(queries: string[]): Promise<AppwriteRow[]> {
    const out: AppwriteRow[] = [];
    const PAGE = 1000;
    for (let offset = 0; ; offset += PAGE) {
      const res = await this.dbs.listDocuments(APPWRITE_DATABASE_ID, COLL, [
        ...queries,
        Query.limit(PAGE),
        Query.offset(offset),
      ]);
      out.push(...(res.documents as unknown as AppwriteRow[]));
      if (res.documents.length < PAGE) break;
    }
    return out;
  }

  private parseRows(rows: AppwriteRow[]): ChatMessage[] {
    const out: ChatMessage[] = [];
    for (const row of rows) {
      const m = AppwriteBackend.fromRow(row);
      if (m) out.push(m);
    }
    return out;
  }

  async loadAll() {
    return this.parseRows(await this.loadRows([]));
  }

  async listByRoom(roomId: string) {
    return this.parseRows(await this.loadRows([Query.equal('roomId', roomId)]));
  }

  async listNewest(roomId: string, limit: number, before?: string | null) {
    const res = await this.dbs.listDocuments(APPWRITE_DATABASE_ID, COLL, [
      Query.equal('roomId', roomId),
      ...(before ? [Query.lessThan('at', before)] : []),
      Query.orderDesc('at'),
      Query.limit(limit),
    ]);
    return this.parseRows(res.documents as unknown as AppwriteRow[]);
  }

  async listRange(roomId: string, from: string, until?: string | null) {
    return this.parseRows(
      await this.loadRows([
        Query.equal('roomId', roomId),
        Query.greaterThanEqual('at', from),
        ...(until ? [Query.lessThan('at', until)] : []),
      ]),
    );
  }

  async listAt(roomId: string, at: string) {
    return this.parseRows(await this.loadRows([Query.equal('roomId', roomId), Query.equal('at', at)]));
  }

  async searchText(roomId: string, q: string) {
    const rows = await this.loadRows([
      Query.select(['$id', 'at']),
      Query.equal('roomId', roomId),
      Query.notEqual('type', 'system'),
      Query.contains('text', [q]),
    ]);
    return rows.map((r) => ({ id: r.$id, at: String(r.at) }));
  }

  /** isUnreadFor 와 같은 조건을 서버 쿼리로 */
  private unreadQueries(userId: string) {
    return [Query.notEqual('type', 'system'), Query.notEqual('senderId', userId), Query.notContains('readBy', userId)];
  }

  async listUnread(roomId: string, userId: string, since?: string) {
    return this.parseRows(
      await this.loadRows([Query.equal('roomId', roomId), ...this.unreadQueries(userId), ...(since ? [Query.greaterThanEqual('at', since)] : [])]),
    );
  }

  async listWithAttachment(roomId: string) {
    // 예전 메시지는 attachment 하나, 서식 메시지(메신저 개편 뒤 모든 전송)는 attachments 여러 개 — 둘 다 받는다
    // (예전에는 attachment 만 찾아 개편 뒤 보낸 파일·사진이 파일함에 하나도 안 나왔다)
    const [single, multi] = await Promise.all([
      this.loadRows([Query.equal('roomId', roomId), Query.isNotNull('attachment')]),
      this.loadRows([Query.equal('roomId', roomId), Query.isNotNull('attachments')]),
    ]);
    const seen = new Set(single.map((r) => r.$id));
    return this.parseRows([...single, ...multi.filter((r) => !seen.has(r.$id))]);
  }

  async get(id: string) {
    try {
      const row = await this.dbs.getDocument(APPWRITE_DATABASE_ID, COLL, assertAppwriteId(id));
      return AppwriteBackend.fromRow(row as unknown as AppwriteRow);
    } catch (e) {
      if ((e as { code?: number })?.code === 404) return null;
      throw e;
    }
  }

  async unreadRoomIds(userId: string, rooms: UnreadScope[]) {
    const base = [Query.select(['$id', 'roomId']), ...this.unreadQueries(userId)];
    const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
    // 내 방만 — 들어가 보지 않은 남의 방 메시지까지 받지 않는다. 한 쿼리 값은 100개까지.
    const whole = chunks(rooms.filter((r) => !r.since).map((r) => r.id), 100).map((ids) => Query.equal('roomId', ids));
    // 초대받아 들어간 방은 방마다 시작 시각이 달라 조건을 하나씩 붙인다
    const since = chunks(rooms.filter((r) => r.since), JOINED_ROOMS_PER_QUERY).map((part) => {
      const each = part.map((r) => Query.and([Query.equal('roomId', r.id), Query.greaterThanEqual('at', r.since!)]));
      return each.length === 1 ? each[0] : Query.or(each);
    });
    const pages = await Promise.all([...whole, ...since].map((cond) => this.loadRows([...base, cond])));
    return pages.flat().map((r) => String(r.roomId));
  }

  async save(message: ChatMessage) {
    const id = assertAppwriteId(message.id);
    const attrs = this.toAttrs(message);
    try {
      // 기존 문서 갱신(markRead 등)
      await this.dbs.updateDocument(APPWRITE_DATABASE_ID, COLL, id, attrs);
    } catch (e) {
      // 없으면 생성(append). 그 외 오류는 전파.
      if ((e as { code?: number })?.code === 404) {
        await this.dbs.createDocument(APPWRITE_DATABASE_ID, COLL, id, attrs);
      } else {
        throw e;
      }
    }
  }

  async create(message: ChatMessage) {
    const id = assertAppwriteId(message.id);
    const attrs = this.toAttrs(message);
    try {
      // 신규 전송: 생성 우선(불필요한 update 404 방지).
      await this.dbs.createDocument(APPWRITE_DATABASE_ID, COLL, id, attrs);
    } catch (e) {
      // 이미 존재(409 conflict)면 갱신으로 폴백. 그 외 오류는 전파.
      if ((e as { code?: number })?.code === 409) {
        await this.dbs.updateDocument(APPWRITE_DATABASE_ID, COLL, id, attrs);
      } else {
        throw e;
      }
    }
  }

  async deleteByRoom(roomId: string) {
    const PAGE = 100;
    for (;;) {
      const res = await this.dbs.listDocuments(APPWRITE_DATABASE_ID, COLL, [
        Query.equal('roomId', roomId),
        Query.limit(PAGE),
      ]);
      for (const row of res.documents as unknown as AppwriteRow[]) {
        await this.dbs.deleteDocument(APPWRITE_DATABASE_ID, COLL, row.$id);
      }
      if (res.documents.length < PAGE) break;
    }
  }
}

// ─────────────────────────────────────────────────────────────
// 활성 백엔드 선택 (모듈 로드 시 1회)
// ─────────────────────────────────────────────────────────────
function selectBackend(): ChatMessageBackend {
  switch (dbDriver) {
    case 'appwrite':
      return new AppwriteBackend();
    case 'firestore':
      return new FirestoreBackend();
    default:
      return new MemoryBackend();
  }
}
const backend: ChatMessageBackend = selectBackend();

/** 방·사용자별 진행 중인 읽음 처리 — 같은 방을 동시에 두 번 고쳐 쓰지 않게. */
const markReadInFlight = new Map<string, Promise<string>>();
/** 처리 중에 다시 불린 방 — 끝나면 한 번 더 돈다. */
const markReadAgain = new Set<string>();

export const chatMessageRepo = {
  /** 특정 방의 메시지를 시간 오름차순으로. */
  async listByRoom(roomId: string): Promise<ChatMessage[]> {
    const rows = await backend.listByRoom(roomId);
    return rows.sort(compareChatMessages);
  },

  /**
   * 방 메시지 한 쪽(시간 오름차순) — 최근 limit 건, before 를 주면 그 시각 이전의 limit 건.
   * 쪽 경계와 같은 시각의 메시지(같은 초에 보낸 사진 묶음)는 통째로 넣는다 — 묶음이 두 쪽으로 갈라지지 않게.
   * hasOlder: 이보다 오래된 메시지가 더 있을 수 있는지.
   */
  async listPage(roomId: string, limit: number, before?: string | null): Promise<{ messages: ChatMessage[]; hasOlder: boolean }> {
    const rows = await backend.listNewest(roomId, limit + 1, before);
    if (rows.length <= limit) return { messages: rows.sort(compareChatMessages), hasOlder: false };
    const edge = rows[limit - 1].at;
    let kept = rows.slice(0, limit);
    if (rows[limit].at === edge) kept = [...kept.filter((m) => m.at !== edge), ...(await backend.listAt(roomId, edge))];
    return { messages: kept.sort(compareChatMessages), hasOlder: true };
  },

  /** 방 메시지 중 시각이 from 이상(until 을 주면 미만)인 것 전부, 시간 오름차순. */
  async listRange(roomId: string, from: string, until?: string | null): Promise<ChatMessage[]> {
    return (await backend.listRange(roomId, from, until)).sort(compareChatMessages);
  },

  /** 방 안 검색 — 아직 받지 않은 옛 메시지까지 서버에서 찾는다. id·시각만, 시간 오름차순. */
  async searchText(roomId: string, q: string): Promise<{ id: string; at: string }[]> {
    const hits = await backend.searchText(roomId, q);
    return hits.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id, undefined, { numeric: true }));
  },

  /** 방 파일함 — 파일 첨부 메시지 전부(시간 오름차순). */
  async listWithAttachment(roomId: string): Promise<ChatMessage[]> {
    return (await backend.listWithAttachment(roomId)).sort(compareChatMessages);
  },

  /** 메시지 하나(없으면 null) — 답장 원문으로 이동할 때 시각을 알아내는 데 쓴다. */
  async get(id: string): Promise<ChatMessage | null> {
    return backend.get(id);
  },

  /** 실시간 신호에 실려 온 메시지 문서 → 메시지(Appwrite 전용). 읽을 수 없는 문서면 null. */
  fromRealtime(payload: Record<string, unknown>): ChatMessage | null {
    return dbDriver === 'appwrite' && typeof payload.$id === 'string' ? AppwriteBackend.fromRow(payload as AppwriteRow) : null;
  },

  /** 방별 미읽음 수(도출) — 규칙은 domain/chatMessage/unread */
  async unreadByRoom(userId: string, rooms: UnreadScope[]): Promise<Record<string, number>> {
    const acc: Record<string, number> = {};
    for (const roomId of await backend.unreadRoomIds(userId, rooms)) {
      acc[roomId] = (acc[roomId] ?? 0) + 1;
    }
    return acc;
  },

  /**
   * 첨부 파일 업로드 → Storage `chat/{roomId}/` 에 저장하고 첨부 메타 반환.
   * 데모 한정 10MB 제한. 저장 백엔드(Garage/Firebase)는 fileStorage 어댑터가 결정.
   */
  async uploadAttachment(roomId: string, file: File): Promise<Attachment> {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`파일이 너무 큽니다(최대 ${Math.floor(MAX_ATTACHMENT_BYTES / 1024 / 1024)}MB).`);
    }
    const meta = { name: file.name, size: file.size, mime: file.type || 'application/octet-stream' };
    // 다운로드 시 원본 파일명 보존을 위해 filename 을 넘긴다(어댑터가 Content-Disposition 처리).
    const ext = file.name.split('.').pop() || '';
    const randomHex = Math.random().toString(36).substring(2, 8);
    const path = `chat/${roomId}/${Date.now()}-${randomHex}.${ext}`;
    const url = await fileStorage.put(path, file, { contentType: meta.mime, filename: file.name });
    // 경로를 함께 남긴다 — 메시지를 삭제할 때 저장소 파일까지 지우려면 필요하다.
    return { url, ...meta, path };
  },

  /** 메시지 추가(전송). 문서 ID = 메시지 ID. 생성 우선(update 404 노이즈 없음). */
  async append(message: ChatMessage): Promise<void> {
    const valid = chatMessageSchema.parse(message);
    await backend.create(valid);
  },

  /**
   * 방 진입 시 읽음 처리 — 방의 안 읽은 메시지 readBy 에 userId 추가. since: 내가 초대된 시각(그 전 메시지는 건드리지 않는다).
   *
   * 메시지마다 문서를 고쳐 쓰므로 Appwrite 수정 한도(한 사람 분당 약 120건, 접속 상태·방 삭제 등 모든 수정 공용)에
   * 걸릴 수 있다. 그래서 ① 같은 방을 동시에 두 번 처리하지 않고(화면 중복 마운트·개발 모드 이중 실행)
   * ② 최신 메시지부터 처리하며 ③ 한도에 걸리면 오류로 끝내지 않고 멈춘다 — 나머지는 다음 진입 때 이어서.
   * 처리 중에 새 메시지가 와서 다시 불리면 끝난 뒤 한 번 더 돈다(안 그러면 그 메시지만 '1'로 남는다).
   */
  /** 돌려주는 값: 이번에 읽음으로 바꾼 메시지 중 가장 늦은 시각(at). 바꾼 게 없으면 '' */
  markRead(roomId: string, userId: string, since?: string): Promise<string> {
    const key = `${roomId}|${userId}`;
    const running = markReadInFlight.get(key);
    if (running) {
      markReadAgain.add(key);
      return running;
    }
    const job = (async () => {
      let readUpTo = '';
      try {
        for (let round = 0; round < 5; round++) {
          markReadAgain.delete(key);
          // 안 읽은 메시지만 서버에서 골라 받는다(방 전체를 받지 않는다)
          const targets = (await backend.listUnread(roomId, userId, since)).sort(compareChatMessages).reverse();
          try {
            for (let i = 0; i < targets.length; i += 5) {
              const batch = targets.slice(i, i + 5);
              await Promise.all(batch.map((m) => backend.save({ ...m, readBy: [...m.readBy, userId] })));
              for (const m of batch) if (m.at > readUpTo) readUpTo = m.at;
            }
          } catch (e) {
            if ((e as { code?: number })?.code !== 429) throw e;
            console.warn('[chat] 읽음 처리 한도 도달 — 남은 메시지는 다음에 이어서 처리합니다');
            return readUpTo;
          }
          if (!markReadAgain.has(key)) return readUpTo;
        }
        return readUpTo;
      } finally {
        // 작업 안에서 바로 정리한다 — 끝난 작업을 새 요청이 받아 가 새 메시지를 놓치는 틈이 없게
        markReadInFlight.delete(key);
        markReadAgain.delete(key);
      }
    })();
    markReadInFlight.set(key, job);
    return job;
  },

  /** 메시지 내용 수정 — 백엔드 무관(어댑터 경유). isEdited 플래그 세팅. */
  async updateText(id: string, text: string): Promise<void> {
    const cur = await backend.get(id);
    if (!cur) throw new Error(`메시지를 찾을 수 없습니다: ${id}`);
    await backend.save({ ...cur, text, isEdited: true });
  },

  /** 서식 메시지 수정 — 본문·요약·첨부·멘션을 바꾸고 isEdited. 빠진 첨부 파일은 저장소에서도 지운다. */
  async updateRich(
    id: string,
    patch: { body: string; text: string; attachments: Attachment[]; mentions: string[] },
  ): Promise<ChatMessage> {
    const cur = await backend.get(id);
    if (!cur) throw new Error(`메시지를 찾을 수 없습니다: ${id}`);
    const next: ChatMessage = { ...cur, format: 'rich', ...patch, isEdited: true };
    await backend.save(next);
    const kept = new Set(patch.attachments.map((a) => a.path).filter(Boolean));
    for (const att of cur.attachments ?? []) if (att.path && !kept.has(att.path)) await fileStorage.remove(att.path);
    return next;
  },

  /** 메시지 이모지 반응 수정 */
  async updateReactions(id: string, reactions: Record<string, string[]>): Promise<void> {
    const cur = await backend.get(id);
    if (!cur) throw new Error(`메시지를 찾을 수 없습니다: ${id}`);
    await backend.save({ ...cur, reactions });
  },

  /**
   * 메시지 삭제(모두에게서) — 규칙은 domain/chatMessage/deletion 이 단일 경계다.
   * 문서는 남기고 내용을 지우며, 이 메시지를 인용한 답장 미리보기도 지운다. 첨부는 경로가
   * 남아 있는 경우(새 업로드)에만 저장소에서도 지운다(예전 메시지는 URL만 있어 파일이 남는다).
   */
  async deleteMessage(id: string, actor: { id: string; name: string }, now: Date = new Date()): Promise<ChatMessage> {
    const cur = await backend.get(id);
    if (!cur) throw new Error(`메시지를 찾을 수 없습니다: ${id}`);
    const verdict = canDeleteMessage(cur, actor.id, now);
    if (!verdict.allowed) throw new Error(DELETE_DENIED_MESSAGE[verdict.reason]);

    const deleted = applyDeletion(cur, actor, now);
    await backend.save(deleted);
    for (const reply of scrubReplyPreviews(await backend.listByRoom(cur.roomId), id)) {
      await backend.save(reply);
    }
    if (cur.attachment?.path) await fileStorage.remove(cur.attachment.path);
    for (const att of cur.attachments ?? []) if (att.path) await fileStorage.remove(att.path);
    return deleted;
  },

  /** 특정 방의 메시지 전건 삭제 */
  async deleteByRoom(roomId: string): Promise<void> {
    await backend.deleteByRoom(roomId);
  },
};
