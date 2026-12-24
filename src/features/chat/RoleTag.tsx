import { ROOM_ROLE_LABEL, type RoomRole } from '@/domain/chatRoom/projectRoles';

/** 역할마다 색 — 바꿀 때는 여기만 고친다 */
const COLOR: Record<RoomRole, string> = {
  head: 'text-[#6d28d9]',
  lead: 'text-[#e2607a]',
  mid: 'text-[#2e9e75]',
  dev: 'text-[#4389de]',
  member: 'text-[#8a93a3]',
};

/**
 * 과제방 역할 표식 — 이름 바로 뒤, 살짝 오른쪽 위에 작고 둥근 테두리로(배경색 없이).
 * 여러 역할을 맡은 사람은 맡은 만큼 나란히(총괄PL · PL). 역할이 없으면(과제방이 아닌 방, 본부보다 위 조직 사람) 그리지 않는다.
 */
export function RoleTag({ roles }: { roles: readonly RoomRole[] | undefined }) {
  if (!roles?.length) return null;
  return (
    <>
      {roles.map((role) => (
        <span
          key={role}
          className={`relative -top-[0.65em] ml-0.5 inline-block shrink-0 whitespace-nowrap rounded-full border border-current px-[0.5em] chat-text-[0.46875rem] font-bold leading-[1.35] ${COLOR[role]}`}
        >
          {ROOM_ROLE_LABEL[role]}
        </span>
      ))}
    </>
  );
}
