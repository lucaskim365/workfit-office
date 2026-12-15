import { useUpdateRoomName, useSetProjectRoom, useSetRoomPhoto } from '@/features/chat/useChatRooms';
import { canEditRoomPhoto, canToggleProjectRoom, isGroupLike } from '@/domain/chatRoom/roomKinds';
import type { ChatRoom } from '@/domain/chatRoom/schema';

/**
 * 방 관리 동작 — 방 이름 바꾸기 · 방 사진 바꾸기/지우기 · 과제방 지정/해제.
 * 방 목록 우클릭 메뉴와 방 안 메뉴가 같은 규칙·같은 확인 창을 쓰도록 한곳에 둔다(PC).
 */
export function useRoomActions(me: string, meName: string, isAdmin: boolean) {
  const updateRoomName = useUpdateRoomName();
  const setProject = useSetProjectRoom();
  const setRoomPhoto = useSetRoomPhoto();

  /** 이름 바꾸기 — 단체방·과제방을 만든 사람 */
  const canRename = (room: ChatRoom) => isGroupLike(room.type) && room.createdBy === me;
  const canEditPhoto = (room: ChatRoom) => canEditRoomPhoto(room, me, isAdmin);
  const canToggleProject = (room: ChatRoom) => canToggleProjectRoom(room, me, isAdmin);

  const rename = async (room: ChatRoom) => {
    if (!canRename(room)) {
      window.alert('채팅방을 생성한 사람만 이름을 변경할 수 있습니다.');
      return;
    }
    const newName = window.prompt('새로운 대화방 이름을 입력하세요:', room.name);
    if (!newName || !newName.trim() || newName === room.name) return;
    try {
      await updateRoomName.mutateAsync({ roomId: room.id, name: newName.trim(), userName: meName });
    } catch {
      window.alert('방 이름 변경에 실패했습니다.');
    }
  };

  /** file=null 이면 지운다(확인 후) */
  const changePhoto = async (room: ChatRoom, file: File | null) => {
    if (setRoomPhoto.isPending) return;
    if (!file && !window.confirm('방 사진을 지우고 기본 표시로 되돌릴까요?')) return;
    try {
      await setRoomPhoto.mutateAsync({ roomId: room.id, file, userName: meName });
    } catch (e) {
      window.alert(`방 사진을 바꾸지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };

  const toggleProject = async (room: ChatRoom) => {
    if (setProject.isPending) return;
    const toProject = room.type !== 'project';
    const msg = toProject
      ? `'${room.name}' 방을 과제방으로 지정할까요?\n참여자 모두의 목록에서 [과제]로 모여 보입니다. 이름·참여자·대화는 그대로입니다.`
      : `'${room.name}' 방을 일반 단체방으로 되돌릴까요?`;
    if (!window.confirm(msg)) return;
    try {
      await setProject.mutateAsync({ roomId: room.id, project: toProject });
    } catch (e) {
      window.alert(`바꾸지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };

  return {
    canRename,
    canEditPhoto,
    canToggleProject,
    rename,
    changePhoto,
    toggleProject,
    photoPending: setRoomPhoto.isPending,
  };
}
