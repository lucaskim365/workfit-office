import { z } from 'zod';

export const notificationSchema = z.object({
  id: z.string(),
  userId: z.string(), // 알림 대상자
  type: z.enum(['결재', '메신저', '시스템', '일정']),
  title: z.string(),
  text: z.string(),
  senderName: z.string(),
  linkUrl: z.string().nullable().optional(),
  read: z.boolean().default(false),
  createdAt: z.string(),
});

export type LiveNotification = z.infer<typeof notificationSchema>;

/** 메신저 업무 알림의 머리말 — 이 글자로 시작하는 메신저 알림은 내용을 그대로 보인다 */
export const TICKET_NOTICE_PREFIX = '[업무] ';

/**
 * 알림에 보일 글 — 메신저 알림은 대화 내용을 감추고 안내 문구만 보인다.
 * 업무 알림(등록·완료·재촉)은 새 메시지가 아니라 업무 소식이므로 내용을 그대로 보인다.
 */
export function notificationBody(n: { type: string; text: string; title?: string }): string {
  return n.type === '메신저' && !isTicketNotice(n) ? '새로운 메시지가 도착했습니다.' : n.text;
}

/**
 * 메신저 업무 알림인가(요청·완료·취소).
 * 머리말만 보면 "[업무] …"로 시작하는 일반 메시지의 멘션 알림까지 걸린다 — 멘션 알림(제목이 '…언급했습니다')은 뺀다.
 */
export function isTicketNotice(n: { type: string; text: string; title?: string }): boolean {
  return n.type === '메신저' && n.text.startsWith(TICKET_NOTICE_PREFIX) && !(n.title ?? '').endsWith('언급했습니다');
}

/** 알림센터에 쌓아 보일 알림 — 새 메시지 알림(메신저)은 빼고, 업무 알림은 넣는다 */
export const inNotificationCenter = (n: { type: string; text: string; title?: string }): boolean => n.type !== '메신저' || isTicketNotice(n);

export const NOTIFICATION_TYPE_META = {
  결재:   { icon: '🖋️', color: '#6c5ce7', channel: 'workfit_approvals' },
  메신저: { icon: '💬', color: '#16b8cf', channel: 'workfit_messages' },
  일정:   { icon: '📅', color: '#16b8cf', channel: 'workfit_general' },
  시스템: { icon: '📢', color: '#16b8cf', channel: 'workfit_general' },
} as const;
