import { formatPhoneTyping } from '@/domain/company/inputFormat';

/**
 * 조직도·비상연락망에 보이는 임원 표시값.
 * 임원의 DB 사번은 로그인 ID 로 쓰이므로 바꾸지 않고, 화면에 보이는 값만 정한다.
 */
const EXECUTIVE_DISPLAY: Record<string, { empNo: string; email?: string }> = {
  U001: { empNo: '0001', email: 'ceo@workfit.kr' }, // 대표이사
  U019: { empNo: '0002' }, // 부위원장
};

interface ContactUser {
  id: string;
  empNo?: string | null;
}

/** 화면에 보일 사번 */
export function displayEmpNo(user: ContactUser): string {
  return EXECUTIVE_DISPLAY[user.id]?.empNo ?? user.empNo ?? '';
}

/** 비공개 대상이어도 보일 사번이 정해져 있는가 */
export function hasDisplayEmpNo(user: ContactUser): boolean {
  return Boolean(EXECUTIVE_DISPLAY[user.id]);
}

/** 비공개 대상이어도 공개하는 이메일. 없으면 null */
export function publicEmailOf(user: ContactUser): string | null {
  return EXECUTIVE_DISPLAY[user.id]?.email ?? null;
}

/**
 * 연락처 비공개 대상 — 대표이사·부위원장만(2026-12-14 결정).
 * 이 두 사람은 전화번호를 보이지 않고, 비어 있는 칸도 '비공개'로 적는다. 나머지는 비어 있으면 '-'.
 */
export function isPrivateContact(user: ContactUser): boolean {
  return Boolean(EXECUTIVE_DISPLAY[user.id]);
}

/** 연락처·이메일이 비어 있을 때 칸에 적을 글자 */
export function emptyContactText(user: ContactUser): string {
  return isPrivateContact(user) ? '비공개' : '-';
}

/**
 * 전화번호 표시 모양 — 휴대폰 000-0000-0000, 서울 02-000(0)-0000, 지역 000-000(0)-0000.
 * 숫자·하이픈 외 글자(내선·괄호·+82 등)가 섞이면 적힌 그대로 둔다.
 */
export function formatPhone(raw: string | null | undefined): string {
  const v = (raw ?? '').trim();
  if (!v) return '';
  return formatPhoneTyping(v.replace(/\s+/g, ''));
}
