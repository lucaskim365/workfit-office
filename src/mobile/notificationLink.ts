/** PM 이슈 알림 링크(`/gw/task?v=risk/issue…`)인가 — 휴대폰에 PM 화면이 없어 PC 화면 주소 그대로 연다 (/m/task 는 업무계획, PMS 설계 11장 I-3) */
const isPmIssueLink = (url: URL) => url.pathname === '/gw/task' && url.searchParams.get('v') === 'risk/issue';

/** 알림 저장소의 웹 주소를 모바일에서 제공하는 화면으로 연결한다. */
export function mobileNotificationLink(link: string | null | undefined): string | null {
  if (!link?.startsWith('/') || link.startsWith('//')) return null;
  try {
    const url = new URL(link, 'https://workfit.local');
    if (url.origin !== 'https://workfit.local') return null;
    if (url.pathname === '/gw/approval') {
      const docId = url.searchParams.get('doc');
      return docId ? `/m/approval/${encodeURIComponent(docId)}` : '/m/approval';
    }
    if (isPmIssueLink(url)) return `${url.pathname}${url.search}${url.hash}`;
    // 메신저 업무 알림(/?openChat=<방>) → 그 대화방
    const chatRoom = url.pathname === '/' ? url.searchParams.get('openChat') : null;
    if (chatRoom) return `/m/room/${encodeURIComponent(chatRoom)}`;
    // 방 없이 메신저만 여는 알림(/?view=messenger — 나간 방의 업무 알림) → 대화 목록
    if (url.pathname === '/' && url.searchParams.get('view') === 'messenger') return '/m/chat';
    const path = url.pathname.replace(/^\/gw(?=\/|$)/, '/m');
    const target = path === '/m/work-plan' ? '/m/task' : path;
    if (!/^\/m(?:\/|$)/.test(target)) return null;
    return `${target}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/**
 * 서비스워커가 열린 휴대폰 앱에 넘긴 주소(푸시 배너 누름) → 앱 안에서 갈 주소. 같은 출처의 /m 주소와 PM 이슈 링크만 받고 그 밖은 버린다(null — 지금 화면 유지).
 * PM 이슈 링크 예외 = [총괄 결정 12/02 ㉮] (PMS 설계 11장 I-3, RI-3 꼭-2)
 */
export function mobileOpenLinkTarget(linkUrl: string, origin: string): string | null {
  try {
    const target = new URL(linkUrl, origin);
    if (target.origin !== origin || !(/^\/m(?:\/|$)/.test(target.pathname) || isPmIssueLink(target))) return null;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return null;
  }
}
