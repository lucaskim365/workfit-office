import { useCreateRoom } from '@/features/chat/useChatRooms';

/**
 * 그 사람과의 1:1 대화를 연다 — 같은 두 사람의 방이 있으면 저장소가 그 방을 돌려준다.
 * 사람 명함의 [1:1 대화]와 방 명함 참여자 줄의 💬가 같이 쓴다.
 */
export function useStartDirect(me: string, meName: string, onOpenRoom: (roomId: string) => void) {
  const createRoom = useCreateRoom();
  const start = async (user: { id: string; name: string }) => {
    if (createRoom.isPending || user.id === me) return;
    try {
      const room = await createRoom.mutateAsync({ name: `${meName}, ${user.name}`, type: 'direct', members: [me, user.id], createdBy: me });
      onOpenRoom(room.id);
    } catch (e) {
      window.alert(`대화방을 열지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };
  return { start, pending: createRoom.isPending };
}
