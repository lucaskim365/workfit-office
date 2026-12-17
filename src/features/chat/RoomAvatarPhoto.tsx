import { useState } from 'react';

/**
 * 방 사진 — 아바타 칸 위에 덮는다. 사진이 없거나 못 불러오면 아무것도 그리지 않아 밑의 기본 표시가 보인다.
 * 가로·세로로 긴 로고도 잘리지 않게 전체를 보이고, 남는 자리는 흰색으로 채운다.
 * (사람 사진은 ChatAvatarPhoto) 아바타 칸은 relative overflow-hidden 이어야 한다.
 */
export function RoomAvatarPhoto({ url }: { url?: string | null }) {
  const [failedUrl, setFailedUrl] = useState('');
  if (!url || url === failedUrl) return null;
  return <img src={url} alt="" loading="lazy" onError={() => setFailedUrl(url)} className="absolute inset-0 h-full w-full bg-white object-contain" />;
}
