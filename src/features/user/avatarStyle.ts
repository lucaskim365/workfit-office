/**
 * 사람 사진이 없을 때 쓰는 색 — 사용자 ID로 정한다. 메신저·조직도·인명관리·상단 바 등 모든 화면이 같이 써서
 * 같은 사람은 어느 화면에서나 같은 색이다.
 */
export function getAvatarStyle(userId: string): { bg: string; text: string } {
  const PASTEL_PALETTE = [
    { bg: '#e0f2fe', text: '#0369a1' }, // 파스텔 스카이 블루
    { bg: '#fce7f3', text: '#be185d' }, // 파스텔 핑크
    { bg: '#dcfce7', text: '#15803d' }, // 파스텔 민트/그린
    { bg: '#fef9c3', text: '#a16207' }, // 파스텔 옐로우
    { bg: '#f3e8ff', text: '#6b21a8' }, // 파스텔 퍼플
    { bg: '#ffedd5', text: '#c2410c' }, // 파스텔 오렌지
    { bg: '#e0e7ff', text: '#3730a3' }, // 파스텔 인디고
  ];
  if (!userId) return PASTEL_PALETTE[0];
  let sum = 0;
  for (let i = 0; i < userId.length; i++) {
    sum += userId.charCodeAt(i);
  }
  return PASTEL_PALETTE[sum % PASTEL_PALETTE.length];
}

/** 사진이 없을 때 얼굴 칸에 쓰는 글자 — 이름 첫 글자(메신저와 같게). 이름이 없으면 '?' */
export const initialOf = (name: string | null | undefined): string => name?.trim()[0] ?? '?';
