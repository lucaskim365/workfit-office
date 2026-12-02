import { PM_DRIVER } from '@/data/pm/pmStoreInstance';
import type { IssueNotice } from '@/domain/pm/issue';

/**
 * 이슈 그룹웨어 알림 · 푸시 보내기 (설계 11장 I-3) — 기존 알림 길의 `create` 하나만 부름 (종류 '시스템').
 * 받는 사람 · 글 계산은 `issue.ts` 의 순수 함수(issueNotices). 저장이 끝난 뒤 부름(usePm.ts) — 여기서는 보내기 · 실패 세기만.
 * 알림을 꺼 둔 사람도 줄은 만듦 — 토스트 · 푸시 거르기는 지금 규칙(푸시 함수)이 함. 여기서 설정을 읽어 건너뛰지 않음 (3-10).
 *
 * 메모리 / DB 모드 (★ 사용자 허락 전에는 실제 DB 에 알림 줄을 쓰지 않음, 11.3-2):
 * - PM 메모리 모드(`VITE_PM_DRIVER` 없음 — 개발 서버 · 테스트 기본) → **가짜 보내기**(`memoryNoticeRepo`): 메모리에 적고 콘솔에 찍기만.
 *   그룹웨어 알림 저장소(개발 · 운영 DB 일 수 있음)는 불러오지도 않음.
 * - PM DB 모드(`VITE_PM_DRIVER=appwrite`) → 그때만 실제 알림 저장소를 불러와 `create`.
 */
export interface PmNoticeInput { userId: string; type: '시스템'; title: string; text: string; senderName: string; linkUrl: string }
export interface PmNoticeRepo {
  create(x: PmNoticeInput): Promise<unknown>;
  /** 가짜 보내기 (메모리 모드) */
  fake?: boolean;
}
/** 보낸 수 · 실패한 수 (화면 안내). none = 협조 요청인데 받는 사람이 0명 (RI-3 사소-2 — '알림 받는 사람 없음') */
export interface PmNoticeResult { sent: number; failed: number; fake: boolean; none?: true }

/** 받는 사람마다 1줄. 실패해도 나머지는 보내고 실패 수를 돌려줌 · 스스로 다시 보내지 않음 (3-7 · S-44). 0명이면 알림 저장소를 부르지도 않음 */
export async function sendIssueNotices(list: readonly IssueNotice[], senderName: string, load: () => Promise<PmNoticeRepo>): Promise<PmNoticeResult> {
  if (!list.length) return { sent: 0, failed: 0, fake: false };
  let repo: PmNoticeRepo;
  try { repo = await load(); } catch { return { sent: 0, failed: list.length, fake: false }; }
  const rs = await Promise.allSettled(list.map((n) => repo.create({ userId: n.userId, type: '시스템', title: n.title, text: n.text, senderName, linkUrl: n.link })));
  const failed = rs.filter((r) => r.status === 'rejected').length;
  return { sent: rs.length - failed, failed, fake: !!repo.fake };
}

/** 메모리 모드 가짜 보내기 기록 — 최근 이만큼만 (끝없이 쌓이지 않게, RI-3 사소-5) */
const MEMORY_ROWS = 200;
/** 메모리 모드 가짜 보내기 — rows(최근 200줄)에 적고 콘솔에 찍기만. failNext = 다음 n번 실패 (메모리 모드 화면 확인용 — '알림을 보내지 못했습니다' 안내) */
export const memoryNoticeRepo = {
  fake: true as const,
  rows: [] as PmNoticeInput[],
  failNext: 0,
  async create(x: PmNoticeInput) {
    if (this.failNext > 0) { this.failNext--; throw new Error('메모리 모드 — 알림 실패 시험'); }
    this.rows.push(x);
    if (this.rows.length > MEMORY_ROWS) this.rows.splice(0, this.rows.length - MEMORY_ROWS);
    console.info('[PM 메모리 모드] 알림 (실제로 보내지 않음)', x.userId, x.title, x.text, x.linkUrl);
    return x;
  },
};

/** 모드에 맞는 알림 저장소 — 메모리 모드는 실제 저장소를 불러오지 않음 */
export function pickNoticeRepo(driver: 'appwrite' | 'memory', loadReal: () => Promise<PmNoticeRepo>): () => Promise<PmNoticeRepo> {
  return driver === 'appwrite' ? loadReal : async () => memoryNoticeRepo;
}
/** 화면이 쓰는 알림 저장소 (PM 스위치와 같은 값) */
export const pmNoticeRepo = pickNoticeRepo(PM_DRIVER, async () => (await import('@/data/notification/notification.repo')).notificationRepo);

/** 실패 안내 글 — 화면이 이 글이 든 안내를 빨강 · 오래 보여 줌 */
export const NOTICE_FAIL = '알림을 보내지 못했습니다';
/** 화면 안내 글 — 실패하면 '알림을 보내지 못했습니다 (n명)' (조용히 지나가지 않음, 3-7) */
export function noticeSay(r: PmNoticeResult): string {
  if (r.failed) return `${NOTICE_FAIL} (${r.failed}명)`;
  if (r.none) return '알림 받는 사람 없음';
  if (!r.sent) return '';
  return `알림 ${r.sent}명${r.fake ? ' (메모리 모드 — 실제로 보내지 않음)' : ''}`;
}
