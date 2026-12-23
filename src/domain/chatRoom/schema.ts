import { z } from 'zod';

/**
 * 채팅방(ChatRoom) 도메인 스키마 — 단일 진실 공급원(SSOT).
 * 사내 메신저(퀵 도크)의 대화방 마스터. ([[메신저_개발_계획서.md]] §5.1)
 *
 * type: group(그룹) / direct(1:1) / notice(공지·읽기전용).
 *   그룹방 = type:'group' + members.length ≥ 3, 1:1 = 'direct'(정확히 2명), 나와의 채팅 = 'self'(나 한 명, selfRoom.ts),
 *   과제방 = 'project'(단체방과 같게 쓰고 목록에서만 따로 걸러 봄, roomKinds.ts).
 * members: 참여자 users.id 배열(FK). 그룹초대 = members 에 append.
 * lastMessage: 목록 표시·정렬용 비정규화(매번 메시지를 훑지 않도록).
 */
export const CHAT_ROOM_TYPES = ['group', 'direct', 'notice', 'dept', 'self', 'project'] as const;
export type ChatRoomType = (typeof CHAT_ROOM_TYPES)[number];

/** 방 목록 표시용 마지막 메시지 요약(비정규화). */
export const lastMessageSchema = z.object({
  text: z.string(),
  at: z.string(),
  senderId: z.string(),
});
export type LastMessage = z.infer<typeof lastMessageSchema>;

/** 과제번호·사업구분 글자 수 한도 — DB 칸 길이(64)와 같다 */
export const PROJECT_NO_MAX = 64;
export const BIZ_PART_MAX = 64;
export const COMPANY_NAME_MAX = 64;

export const chatRoomSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1, '방 이름은 필수입니다'),
  type: z.enum(CHAT_ROOM_TYPES),
  deptId: z.string().nullable().default(null),
  members: z.array(z.string()).default([]),
  color: z.string().default('#e6960c'),
  lastMessage: lastMessageSchema.nullable().default(null),
  createdAt: z.string().default(''),
  createdBy: z.string().default(''),
  /**
   * 소프트 삭제(아카이브) 표시. 빈 문자열 = 활성. 값이 있으면 삭제 시각(관리자 삭제).
   * ⚠ 삭제해도 chatMessages(대화 내용)는 보존 — 어드민 감사/조회용. 목록에서만 숨김.
   */
  deletedAt: z.string().default(''),
  /** 삭제를 실행한 관리자 users.id(감사 추적용). */
  deletedBy: z.string().default(''),
  /**
   * 방 사진(목록용 작은 사진 주소). 빈 문자열 = 없음 → 기본 표시(과제방 기업명 첫 글자, 단체방 👥).
   * 그 방 참여자·관리자가 바꾼다. 방 전체 저장(save)에는 싣지 않고 patch 로만 쓴다(옛 값으로 덮지 않게).
   */
  photoUrl: z.string().default(''),
  /**
   * 과제방 총괄PL(users.id) — 한 명. 빈 문자열 = 지정 안 함. 과제방에서만 쓴다.
   * 누가 지정하는지는 roomInfoAccess, 규칙은 projectRoles. photoUrl 처럼 patch 로만 쓴다.
   */
  plId: z.string().default(''),
  /** 과제방 PL(users.id) — 한 명. plId 와 같은 규칙 */
  midPlId: z.string().default(''),
  /** 과제방 개발PL(users.id) — 한 명. plId 와 같은 규칙 */
  devPlId: z.string().default(''),
  /** 과제방 사업 연도('2027'). 빈 문자열 = 지정 안 함. 방을 만든 해와 다를 수 있어 사람이 고른다. patch 로만 쓴다 */
  bizYear: z.string().default(''),
  /** 과제방 과제번호(정부 과제번호를 그대로, 예: 'RS-2027-00123414'). 빈 문자열 = 없음. bizYear 처럼 patch 로만 쓴다 */
  projectNo: z.string().default(''),
  /**
   * 과제방 기업명(도입기업) — 지금은 글자 그대로 적는다. 빈 문자열 = 없음. 과제방에서만 쓰고 patch 로만 쓴다.
   * 나중에 기업관리(companies)가 붙으면 등록된 기업에서 고르게 바꾼다(그때 기업 번호 칸을 따로 둔다)
   */
  companyName: z.string().default(''),
  /** 과제방 사업구분('정부일반'·'K방산' 등, 회사마다 자유롭게). 빈 문자열 = 없음. bizYear 처럼 patch 로만 쓴다 */
  bizPart: z.string().default(''),
  /** 과제 종료 시각(현지 시각). 빈 문자열 = 진행 중. 과제방에서만, patch 로만 쓴다. 종료된 과제방은 읽을 수만 있다(메시지를 보내지 못한다) */
  endedAt: z.string().default(''),
  /**
   * 나중에 초대된 사람의 초대 시각(users.id → 메시지 at 과 같은 형식). 처음부터 있던 사람은 없다.
   * 초대 전 메시지를 안 읽음으로 세지 않는 데 쓴다. photoUrl 처럼 patch 로만 쓴다.
   */
  joinedAt: z.record(z.string(), z.string()).default({}),
});

export type ChatRoom = z.infer<typeof chatRoomSchema>;
