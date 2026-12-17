import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { RoomKindPicker } from '@/features/chat/RoomKindPicker';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { useSaveRoomInfo } from '@/features/chat/useChatRooms';
import { canEditRoomInfo, roomAvatar, roomInfoAccess, roomInfoChangeOf, type RoomInfoAccess } from '@/domain/chatRoom/roomKinds';
import { bizYearChoices } from '@/domain/chatRoom/projectFilter';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { useUsers } from '@/features/user/useUsers';

/** 방 정보 창에서 고른 값 — photo: undefined=그대로, File=새 사진, null=지움 */
export interface RoomInfoValues {
  name: string;
  kind: 'group' | 'project';
  photo: File | null | undefined;
  /** 과제방 총괄PL(users.id). 빈 문자열 = 지정 안 함. 고를 사람 목록(plCandidates)을 안 준 창에서는 PL 칸이 없다 */
  plId?: string;
  /** 과제방 PL(users.id) 여러 명 */
  midPlIds?: string[];
  /** 과제방 개발PL(users.id) 여러 명 */
  devPlIds?: string[];
  /** 과제방 사업 연도. 빈 문자열 = 지정 안 함 */
  bizYear: string;
}

/** PL 로 고를 수 있는 사람 — 이 방 참여자 */
export interface PlCandidate {
  id: string;
  /** 고르는 칸에 보일 글 — 이름 직급 */
  label: string;
}

/**
 * PL 후보 — 참여자 중 재직자, 이름 순. keepIds(이미 지정된 PL)는 퇴직했거나 방에 없어도 남긴다
 * — 고르는 칸이 '지정 안 함'으로 잘못 보이지 않게.
 */
export function plCandidatesOf(
  memberIds: string[],
  users: { id: string; name: string; position?: string | null; status?: string }[],
  keepIds: string[] = [],
): PlCandidate[] {
  const list = memberIds
    .map((id) => users.find((u) => u.id === id))
    .filter((u): u is NonNullable<typeof u> => !!u && (u.status === '사용' || keepIds.includes(u.id)))
    .map((u) => ({ id: u.id, label: [u.name, u.position].filter(Boolean).join(' ') }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ko'));
  for (const keepId of keepIds) {
    if (list.some((c) => c.id === keepId)) continue;
    list.push({ id: keepId, label: `${users.find((u) => u.id === keepId)?.name ?? '알 수 없음'} (방에 없음)` });
  }
  return list;
}

const SELECT_CLASS =
  'w-full rounded-lg border border-border-hi bg-panel px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-[#4ea8de] disabled:bg-panel-alt disabled:text-ink2 disabled:opacity-100';

/** 만들기 화면에서 새 방 미리보기 색(방 색은 만들 때 정해진다) */
const NEW_ROOM_COLOR = '#4ea8de';
/** 이름을 멈추고 이만큼 지나면 미리보기를 바꾼다 */
const PREVIEW_SETTLE_MS = 500;

/**
 * 방 정보 창 — 방을 만들 때와 고칠 때 같은 창(사진·종류·이름). 과제방은 총괄PL·PL·개발PL·사업 연도도(선택).
 * PC는 가운데 창(dialog), 휴대폰은 아래에서 올라오는 창(sheet). 항목과 규칙은 같다.
 * 권한이 없는 칸은 잠기고, 아무것도 못 바꾸면 보기 전용으로 열린다.
 */
export function RoomInfoModal({
  variant,
  mode,
  room,
  access,
  namePlaceholder,
  plCandidates,
  pending,
  onSubmit,
  onClose,
}: {
  variant: 'dialog' | 'sheet';
  mode: 'create' | 'edit';
  /** 고칠 때 지금 방 */
  room?: ChatRoom;
  /** 만들 때는 다 열린 값(ROOM_INFO_ALL) */
  access: RoomInfoAccess;
  /** 이름을 비워 둘 때 쓸 이름(만들 때 — 참여자 이름들) */
  namePlaceholder?: string;
  /** PL 로 고를 사람들(참여자). 주면 과제방일 때 PL 칸이 보인다 */
  plCandidates?: PlCandidate[];
  pending: boolean;
  onSubmit: (v: RoomInfoValues) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(room?.name ?? '');
  const [kind, setKind] = useState<'group' | 'project'>(room?.type === 'project' ? 'project' : 'group');
  const [photo, setPhoto] = useState<File | null | undefined>(undefined);
  // 저장된 값 그대로 — 방을 나간 PL 도 그대로 두어야 이름만 고칠 때 PL 을 지우지 않는다(후보에 '방에 없음'으로 보인다)
  const [plId, setPlId] = useState(room?.plId ?? '');
  const [pickedDevPls, setPickedDevPls] = useState<string[]>(room?.devPlIds ?? []);
  const [pickedMidPls, setPickedMidPls] = useState<string[]>(room?.midPlIds ?? []);
  // 한 사람은 한 역할만 — 총괄PL, PL, 개발PL 순
  const midPlIds = pickedMidPls.filter((id) => id !== plId);
  const devPlIds = pickedDevPls.filter((id) => id !== plId && !midPlIds.includes(id));
  const toggleIn = (set: typeof setPickedMidPls) => (id: string) => set((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const [bizYear, setBizYear] = useState(room?.bizYear ?? '');
  const showPl = kind === 'project' && !!plCandidates;
  const fileRef = useRef<HTMLInputElement>(null);
  const isDept = room?.type === 'dept';
  const editable = canEditRoomInfo(access);

  // 고른 사진 미리보기 — 창을 닫거나 다른 사진을 고르면 주소를 돌려준다
  const pickedUrl = useMemo(() => (photo ? URL.createObjectURL(photo) : ''), [photo]);
  useEffect(() => () => { if (pickedUrl) URL.revokeObjectURL(pickedUrl); }, [pickedUrl]);
  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      window.alert('사진 파일만 넣을 수 있어요.');
      return;
    }
    setPhoto(file);
  };

  // 사진 끌어 넣기 — 창 어디에 놓아도 된다. 사진을 못 바꾸는 사람이 놓아도 여기서 막는다
  // (안 막으면 뒤의 대화창 입력칸으로 들어가거나, 브라우저가 그 파일을 열어 버린다)
  const canDropPhoto = access.photo && !pending;
  const [dragging, setDragging] = useState(false);
  const onDragOver = (e: DragEvent) => {
    e.stopPropagation();
    if (!e.dataTransfer.types.includes('Files')) return; // 글자를 끄는 것은 그대로 둔다(이름 칸에 놓기)
    e.preventDefault();
    e.dataTransfer.dropEffect = canDropPhoto ? 'copy' : 'none';
    setDragging(canDropPhoto);
  };
  const onDragLeave = (e: DragEvent) => {
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    e.stopPropagation();
    setDragging(false);
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    if (canDropPhoto) pickPhoto(e.dataTransfer.files[0]);
  };
  const previewPhoto = photo === undefined ? room?.photoUrl ?? '' : pickedUrl;

  // 기본 표시 미리보기 — 이름·종류를 바꾸면 바로 바뀐다(목록에 보일 모양)
  // 이름을 치는 동안은 그대로 두고, 손을 멈추면 바꾼다 — 한 글자마다 색이 바뀌지 않게
  const [settledName, setSettledName] = useState(name);
  useEffect(() => {
    const t = setTimeout(() => setSettledName(name), PREVIEW_SETTLE_MS);
    return () => clearTimeout(t);
  }, [name]);
  const shownName = settledName.trim() || namePlaceholder || '';
  const avatar = isDept && room ? roomAvatar(room) : roomAvatar({ type: kind, name: shownName, color: room?.color ?? NEW_ROOM_COLOR });

  useEffect(() => {
    // 한글 입력 중 Esc 는 글자 조합만 끝낸다 — 창을 닫아 입력을 잃지 않게
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !pending) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, pending]);

  /** 빠르게 두 번 눌러도 한 번만 — pending 은 다음 그리기 때에야 바뀐다 */
  const submittedRef = useRef(false);
  useEffect(() => { if (!pending) submittedRef.current = false; }, [pending]);

  const submit = () => {
    if (pending || submittedRef.current) return;
    if (kind === 'project' && !name.trim() && access.kind) {
      window.alert('과제방 이름을 적어 주세요. (예: 기업명_사업구분)');
      return;
    }
    if (mode === 'edit' && access.name && !name.trim()) {
      window.alert('방 이름을 적어 주세요.');
      return;
    }
    submittedRef.current = true;
    // 일반 대화방이면 PL·사업 연도를 지우는 규칙은 roomInfoChangeOf 가 맡는다
    onSubmit({ name: name.trim(), kind, photo, plId: plCandidates ? plId : undefined, midPlIds: plCandidates ? midPlIds : undefined, devPlIds: plCandidates ? devPlIds : undefined, bizYear });
  };

  const sheet = variant === 'sheet';
  const title = mode === 'create' ? (kind === 'project' ? '새 과제방' : '새 단체방') : '방 정보';

  return createPortal(
    <div
      className={`fixed inset-0 z-[999999] flex bg-black/40 ${sheet ? 'flex-col justify-end' : 'items-center justify-center p-4'}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !pending) onClose(); }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative max-h-[92dvh] w-full overflow-y-auto bg-panel shadow-xl ${sheet ? 'rounded-t-2xl px-5 pt-4' : 'max-w-sm rounded-xl px-5 pt-4'}`}
        style={sheet ? { paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' } : { paddingBottom: '1rem' }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-[#4ea8de] bg-[#f2f8fc]/95 text-[0.8125rem] font-bold text-ink">
            여기에 사진을 놓아 방 사진으로 넣기
          </div>
        )}
        <div className="mb-3 text-[0.875rem] font-bold text-ink">{title}</div>

        {/* 사진 — 없으면 목록에 보일 기본 표시 */}
        <div className="mb-4 flex items-center gap-3">
          <div
            className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[0.875rem] text-[1.375rem] font-bold"
            style={{ background: avatar.color + '22', color: avatar.color }}
          >
            {avatar.label}
            <RoomAvatarPhoto url={previewPhoto} />
          </div>
          {access.photo ? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={pending}
                onClick={() => fileRef.current?.click()}
                className="rounded-lg border border-border px-2.5 py-1.5 text-[0.75rem] font-semibold text-ink hover:bg-panel-alt disabled:opacity-50"
              >
                사진 {previewPhoto ? '바꾸기' : '넣기'}
              </button>
              {previewPhoto && (
                <button
                  type="button"
                  disabled={pending}
                  // 방금 고른 사진이면 고르기만 취소(원래 사진으로), 원래 사진이면 지운다
                  onClick={() => setPhoto(photo ? undefined : null)}
                  className="rounded-lg border border-border px-2.5 py-1.5 text-[0.75rem] text-ink2 hover:bg-panel-alt disabled:opacity-50"
                >
                  {photo && room?.photoUrl ? '원래 사진으로' : '지우기'}
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  pickPhoto(file);
                }}
              />
              {!sheet && <div className="w-full text-[0.6875rem] text-ink3">사진 파일을 이 창에 끌어다 놓아도 돼요.</div>}
            </div>
          ) : (
            <div className="text-[0.71875rem] text-ink3">{isDept ? '부서방 사진은 관리자가 바꿀 수 있어요.' : ''}</div>
          )}
        </div>

        {/* 종류 — 부서방은 부서 정보를 따라가서 없다 */}
        {!isDept && (
          <div className="mb-3">
            <div className="mb-1 text-[0.71875rem] font-semibold text-ink2">종류</div>
            <div className={access.kind ? '' : 'pointer-events-none opacity-60'}>
              <RoomKindPicker value={kind} onChange={setKind} />
            </div>
          </div>
        )}

        <div className="mb-4">
          <div className="mb-1 text-[0.71875rem] font-semibold text-ink2">이름</div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); }}
            readOnly={!access.name}
            placeholder={kind === 'project' ? '기업명_사업구분 (예: 다우텔레콤_K방산)' : namePlaceholder || '방 이름'}
            className="w-full rounded-lg border border-border-hi bg-panel px-3 py-2 text-[0.8125rem] text-ink outline-none placeholder:text-ink3 read-only:bg-panel-alt read-only:text-ink2 focus:border-[#4ea8de]"
          />
          {isDept && <div className="mt-1 text-[0.6875rem] text-ink3">부서방 이름은 부서 이름을 따라갑니다.</div>}
        </div>

        {/* 사업 연도 — 과제방만(선택). 목록에서 연도별로 골라 볼 때 쓴다 */}
        {kind === 'project' && !isDept && (
          <div className="mb-4">
            <div className="mb-1 text-[0.71875rem] font-semibold text-ink2">사업 연도 <span className="font-normal text-ink3">(선택)</span></div>
            <select
              value={bizYear}
              onChange={(e) => setBizYear(e.target.value)}
              disabled={!access.pl || pending}
              aria-label="사업 연도"
              className={SELECT_CLASS}
            >
              <option value="">지정 안 함</option>
              {bizYearChoices(new Date().getFullYear(), room?.bizYear).map((y) => <option key={y} value={y}>{y}년</option>)}
            </select>
          </div>
        )}

        {/* 총괄PL — 과제방만, 참여자 중 한 명(선택) */}
        {showPl && (
          <div className="mb-4">
            <div className="mb-1 text-[0.71875rem] font-semibold text-ink2">총괄PL <span className="font-normal text-ink3">(선택)</span></div>
            <select
              value={plId}
              onChange={(e) => setPlId(e.target.value)}
              disabled={!access.pl || pending}
              aria-label="총괄PL"
              className={SELECT_CLASS}
            >
              <option value="">지정 안 함</option>
              {plCandidates!.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
        )}

        {/* PL·개발PL — 과제방만, 참여자 중 여러 명씩(선택). 한 사람은 한 역할만이라 앞에서 고른 사람은 뒤 목록에서 뺀다 */}
        {showPl && (
          <>
            <PlChips label="PL" candidates={plCandidates!.filter((c) => c.id !== plId)} picked={midPlIds} disabled={!access.pl || pending} onToggle={toggleIn(setPickedMidPls)} />
            <PlChips
              label="개발PL"
              candidates={plCandidates!.filter((c) => c.id !== plId && !midPlIds.includes(c.id))}
              picked={devPlIds}
              disabled={!access.pl || pending}
              onToggle={toggleIn(setPickedDevPls)}
            />
          </>
        )}

        {!editable && <div className="mb-3 text-[0.71875rem] text-ink3">방장(만든 사람)과 관리자만 바꿀 수 있어요.</div>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-semibold text-ink2 hover:bg-panel-alt disabled:opacity-50"
          >
            {editable ? '취소' : '닫기'}
          </button>
          {editable && (
            <button
              type="button"
              disabled={pending}
              onClick={submit}
              className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-bold text-white disabled:opacity-50"
              style={{ background: '#4ea8de' }}
            >
              {pending ? (mode === 'create' ? '만드는 중…' : '저장 중…') : mode === 'create' ? '만들기' : '저장'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** 여러 명을 고르는 PL 칸 — 누르면 켜지고 다시 누르면 꺼진다 */
function PlChips({
  label,
  candidates,
  picked,
  disabled,
  onToggle,
}: {
  label: string;
  candidates: PlCandidate[];
  picked: string[];
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="mb-4">
      <div className="mb-1 text-[0.71875rem] font-semibold text-ink2">{label} <span className="font-normal text-ink3">(선택 · 여러 명)</span></div>
      <div role="group" aria-label={label} className="content-scroll flex max-h-[5.5rem] flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border-hi p-2">
        {candidates.length === 0 && <span className="text-[0.71875rem] text-ink3">고를 사람이 없어요.</span>}
        {candidates.map((c) => {
          const on = picked.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onToggle(c.id)}
              className={`rounded-full border px-2.5 py-1 text-[0.75rem] font-semibold ${
                on ? 'border-emerald-600 bg-emerald-100 text-emerald-700' : 'border-border text-ink2 enabled:hover:bg-panel-alt'
              }`}
            >
              {on ? '✓ ' : ''}{c.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 지금 방의 정보 창 — 권한을 가려 열고, 바뀐 것만 저장한다(PC·휴대폰 공용) */
export function EditRoomInfoModal({
  room,
  me,
  meName,
  isAdmin,
  variant,
  onClose,
}: {
  room: ChatRoom;
  me: string;
  meName: string;
  isAdmin: boolean;
  variant: 'dialog' | 'sheet';
  onClose: () => void;
}) {
  const save = useSaveRoomInfo();
  const { data: users = [] } = useUsers();
  // 연 때의 방과 비교한다 — 창을 연 사이 다른 사람이 바꾼 이름·종류를, 내가 안 건드렸으면 되돌리지 않게
  const [opened] = useState(room);
  const access = roomInfoAccess(opened, me, isAdmin);
  // PL 후보 — 지금 참여자(그사이 초대된 사람도 고를 수 있게 최신 방 기준)
  const plCandidates = useMemo(() => plCandidatesOf(room.members, users, [opened.plId, ...opened.midPlIds, ...opened.devPlIds].filter(Boolean)), [room.members, users, opened]);

  const onSubmit = async (v: RoomInfoValues) => {
    const change = roomInfoChangeOf(opened, access, { ...v, photo: v.photo ? 'set' : v.photo === null ? 'clear' : 'keep' });
    if (Object.keys(change).length === 0) {
      onClose();
      return;
    }
    try {
      const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? '';
      await save.mutateAsync({ roomId: room.id, change, photoFile: v.photo ?? null, userName: meName, nameOf });
      onClose();
    } catch (e) {
      window.alert(`방 정보를 저장하지 못했습니다: ${(e as Error)?.message || e}`);
    }
  };

  return (
    <RoomInfoModal
      variant={variant}
      mode="edit"
      room={opened}
      access={access}
      plCandidates={plCandidates}
      pending={save.isPending}
      onSubmit={(v) => void onSubmit(v)}
      onClose={onClose}
    />
  );
}
