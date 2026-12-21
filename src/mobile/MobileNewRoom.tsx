import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/app/auth/AuthProvider';
import { useCreateGroupRoom, useCreateRoom } from '@/features/chat/useChatRooms';
import { useUsers } from '@/features/user/useUsers';
import { MobileMemberPicker } from './MobileMemberPicker';
import { useMobileBack } from './useMobileBack';
import { RoomInfoModal, type RoomInfoValues } from '@/features/chat/RoomInfoModal';
import { useProjectRoles } from '@/features/chat/useProjectRoles';
import { newRoomAccess } from '@/domain/chatRoom/roomKinds';

/**
 * 모바일 새 대화 만들기 — 조직도에서 멤버 다중 선택.
 * 1명 선택 → 1:1(direct) 바로 시작, 2명↑ → 방 정보 창에서 종류(일반/과제)·사진·이름을 정해 만든다. 생성 후 해당 방으로 이동.
 */
export default function MobileNewRoom() {
  const { user } = useAuth();
  const me = user!.id;
  const nav = useNavigate();
  const back = useMobileBack('/m/chat');
  const { data: users = [] } = useUsers();
  const create = useCreateRoom();
  const createGroup = useCreateGroupRoom();
  const { canAssignPl } = useProjectRoles(me);
  const [selected, setSelected] = useState<string[]>([]);
  /** 여럿을 고르면 방 정보 창(종류·사진·이름)을 띄운다 — 1:1은 바로 시작 */
  const [infoOpen, setInfoOpen] = useState(false);

  const isGroup = selected.length >= 2;
  const pending = create.isPending || createGroup.isPending;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const pickedNames = users.filter((u) => selected.includes(u.id)).map((u) => u.name);

  const startDirect = async () => {
    if (selected.length !== 1 || pending) return;
    const room = await create.mutateAsync({ name: pickedNames[0] ?? '새 대화', type: 'direct', members: [me, ...selected] });
    nav(`/m/room/${room.id}`, { replace: true });
  };

  const createGroupRoom = async (v: RoomInfoValues) => {
    if (pending) return;
    try {
      const { room, photoError, plError } = await createGroup.mutateAsync({
        name: v.name || pickedNames.join(', '),
        type: v.kind,
        members: [me, ...selected],
        photo: v.photo ?? null,
        pls: v.pls,
        bizYear: v.bizYear,
        projectNo: v.projectNo,
        bizPart: v.bizPart,
      });
      if (photoError) window.alert(`방은 만들었지만 사진을 올리지 못했습니다: ${photoError}\n방 정보 수정에서 다시 넣어 주세요.`);
      if (plError) window.alert(`방은 만들었지만 과제 정보(PL·사업 연도·과제번호·사업구분)를 저장하지 못했습니다: ${plError}\n방 정보 수정에서 다시 지정해 주세요.`);
      nav(`/m/room/${room.id}`, { replace: true });
    } catch (e) {
      window.alert(`방을 만들지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };

  return (
    <div className="flex h-full flex-col" style={{ background: '#f2f8fc' }}>
      <header className="m-header flex shrink-0 items-center gap-2 px-2 py-3 text-white">
        <button onClick={back} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[1.125rem] hover:bg-white/10">←</button>
        <span className="text-[0.9375rem] font-bold">새 대화</span>
        <button
          onClick={() => (isGroup ? setInfoOpen(true) : void startDirect())}
          disabled={!selected.length || pending}
          className="ml-auto rounded-lg px-3 py-1.5 text-[0.78125rem] font-bold text-white transition-opacity disabled:opacity-40"
          style={{ background: '#4ea8de' }}
        >
          {pending ? '생성 중…' : isGroup ? `다음 (${selected.length})` : '대화 시작'}
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-white" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <MobileMemberPicker exclude={[me]} selected={selected} onToggle={toggle} />
      </div>

      {infoOpen && isGroup && (
        <RoomInfoModal
          variant="sheet"
          mode="create"
          access={newRoomAccess(canAssignPl)}
          namePlaceholder={pickedNames.join(', ')}
          memberIds={[me, ...selected]}
          pending={createGroup.isPending}
          onSubmit={(v) => void createGroupRoom(v)}
          onClose={() => setInfoOpen(false)}
        />
      )}
    </div>
  );
}
