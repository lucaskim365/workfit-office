import { z } from 'zod';

/**
 * 메신저 업무(`chatTickets`) — 대화방에서 한 말을 업무로 등록한 것.
 * 일반 대화방·과제방 모두에서, 메시지를 쓴 사람이 자기 메시지를 [업무로 등록]하고 받는 사람을 고른다.
 * 메시지는 그대로 두고 이 문서가 그 메시지를 가리킨다(messageId) — 말풍선 아래에 업무 표시가 붙는다.
 * 받는 사람은 저마다 [완료]를 누르고(doneIds), 모두 누르면 업무가 완료된다 — 등록한 사람이 누가 처리했는지 본다.
 * 완료·취소·수정은 대화방에 말을 남기지 않고 알림으로 알린다. 업무는 방을 나가도 남는다.
 * 프로젝트 관리 티켓(pmTickets)과는 따로다 — 나중에 이으면 linkRef 에 그쪽 번호를 적는다.
 */

/** 진행 — 요청 → 완료(받는 사람 모두 완료). 등록한 사람은 끝나기 전에 취소할 수 있다 */
export const TICKET_STATUSES = ['open', 'done', 'canceled'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = { open: '요청', done: '완료', canceled: '취소' };

export const TICKET_PRIOS = ['urgent', 'high', 'normal'] as const;
export type TicketPrio = (typeof TICKET_PRIOS)[number];

/** 제목·내용 글자 수 한도 — DB 칸 길이와 같다 */
export const TICKET_TITLE_MAX = 200;
export const TICKET_BODY_MAX = 4000;

const day = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, '날짜 형식이 아닙니다');

export const chatTicketSchema = z.object({
  id: z.string().min(1),
  /** 메시지가 있는 대화방 */
  roomId: z.string().min(1),
  /** 업무로 등록한 메시지 — 한 메시지에 업무는 하나 */
  messageId: z.string().default(''),
  /** 등록할 때의 메시지 글(앞 200자) — 메시지가 지워져도 업무 내용이 남는다 */
  title: z.string().min(1).max(TICKET_TITLE_MAX),
  /** 메시지 글이 제목보다 길 때의 전체 글 */
  body: z.string().max(TICKET_BODY_MAX).default(''),
  /** 등록한 사람(users.id) = 그 메시지를 쓴 사람 */
  issuerId: z.string().min(1),
  /** 받는 사람(users.id) — 한 명 이상 */
  assigneeIds: z.array(z.string()).min(1),
  /** 대화방 전체에게 보낸 업무 — 받는 사람은 등록할 때의 참여자(나 빼고)로 적어 둔다 */
  toAll: z.boolean().default(false),
  /** 완료를 누른 받는 사람들 — 받는 사람 모두가 들어오면 업무가 완료된다 */
  doneIds: z.array(z.string()).default([]),
  /** 사람마다 완료를 누른 시각 — '사람번호|시각'(doneIds 와 같은 사람들). 이 칸이 생기기 전에 완료한 사람은 없다 */
  doneAts: z.array(z.string()).default([]),
  /** 기한('2027-01-15'). 빈 문자열 = 없음 */
  due: day.default(''),
  prio: z.enum(TICKET_PRIOS).default('normal'),
  // 예전 '진행 중'(doing)은 없앴다 — 남아 있는 것은 요청으로 읽는다
  status: z.preprocess((v) => (v === 'doing' ? 'open' : v), z.enum(TICKET_STATUSES)).default('open'),
  createdAt: z.string(),
  updatedAt: z.string().default(''),
  updatedBy: z.string().default(''),
  /** 업무가 완료된(모두 완료한) 시각과 마지막으로 완료한 사람 */
  doneAt: z.string().default(''),
  doneBy: z.string().default(''),
  /** 다른 업무 기능과 이을 때의 번호(예: 프로젝트 관리 티켓). 지금은 비어 있다 */
  linkRef: z.string().default(''),
});
export type ChatTicket = z.infer<typeof chatTicketSchema>;
