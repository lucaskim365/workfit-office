import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { History, Search, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { RoomKindPicker } from '@/features/chat/RoomKindPicker';
import { thumbCss } from './avatarStyle';
import { RoomAvatarPhoto } from '@/features/chat/RoomAvatarPhoto';
import { useSaveRoomInfo } from '@/features/chat/useChatRooms';
import { canEditRoomInfo, roomAvatar, roomAvatarPaint, roomInfoAccess, roomInfoChangeOf, type RoomInfoAccess } from '@/domain/chatRoom/roomKinds';
import { bizYearChoices } from '@/domain/chatRoom/projectFilter';
import { PL_ROLES, ROOM_ROLE_LABEL, mergePls, plInvitees, plsOf, type PlRole, type RoomPls } from '@/domain/chatRoom/projectRoles';
import { useProjectRoles } from '@/features/chat/useProjectRoles';
import { useOrgTree } from '@/features/gw/useOrgTree';
import { confirmDialog } from '@/shared/ui/dialog';
import { PlPersonPicker } from './PlPersonPicker';
import type { ChatRoom } from '@/domain/chatRoom/schema';
import { useUsers } from '@/features/user/useUsers';
import { bizCatChoices, bizCatName, bizTopOf, projectRoomName } from '@/domain/chatRoom/projectSearch';
import { MASTER_NAME_MAX, similarMasters, siblingsOf } from '@/domain/company/masters';
import { useAddBizSubCategory } from '@/features/company/useCompanies';
import { useAuth } from '@/app/auth/AuthProvider';
import { useBizCats } from './useBizCats';
import { RoomLogView } from './RoomLogView';
import { RoomInfoView } from './RoomInfoView';
import { describeRoomLogChange, plannedRoomLogChanges } from '@/domain/chatRoom/roomLog';
import { bizPartLabel } from '@/domain/chatRoom/projectSearch';
import { COMPANY_NAME_MAX, PROJECT_NO_MAX } from '@/domain/chatRoom/schema';

/** 세부 구분 고르는 칸의 '직접 입력' 값 */
const SUB_TYPING = '__typing';

/** 방 정보 창에서 고른 값 — photo: undefined=그대로, File=새 사진, null=지움 */
export interface RoomInfoValues {
  name: string;
  kind: 'group' | 'project';
  photo: File | null | undefined;
  /** 과제방 총괄PL·PL·개발PL(users.id). 빈 문자열 = 지정 안 함 */
  pls: RoomPls;
  /** 과제방 사업 연도. 빈 문자열 = 지정 안 함 */
  bizYear: string;
  /** 과제방 과제번호(정부 과제번호). 빈 문자열 = 없음 */
  projectNo: string;
  /** 과제방 기업명. 빈 문자열 = 없음 */
  companyName: string;
  /** 과제방 사업구분. 빈 문자열 = 없음 */
  bizPart: string;
}

/** 조직도를 읽기 전 — 고르는 화면이 '불러오는 중'이라 아무도 고를 수 없다 */
const NO_BLOCKED: ReadonlySet<string> = new Set();

const INPUT_CLASS =
  'w-full rounded-lg border border-border-hi bg-panel px-3 py-2 text-[0.8125rem] text-ink outline-none placeholder:text-ink3 read-only:bg-panel-alt read-only:text-ink2 focus:border-[#4ea8de]';

/** 칸 이름표 */
const LABEL_CLASS = 'mb-1 text-[0.71875rem] font-semibold text-ink2';
/** 과제방 칸 묶음 — 옅은 바탕의 상자 하나에 관련된 칸을 모은다 */
const GROUP_CLASS = 'mb-3 rounded-xl border border-border bg-panel-alt/50 px-3.5 pb-3.5 pt-3';

/** 묶음 제목 — 과제방 칸은 모두 비워 둘 수 있어, 칸마다 (선택)을 달지 않고 여기 한 번만 적는다 */
function GroupTitle({ children }: { children: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between">
      <span className="text-[0.75rem] font-bold text-ink">{children}</span>
      <span className="text-[0.65625rem] text-ink3">비워 둘 수 있어요</span>
    </div>
  );
}

/** 이름표를 왼쪽에 둔 한 줄 — 고르는 칸이 여럿일 때 세로로 길어지지 않게 */
function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <div className="w-[3.75rem] shrink-0 pt-2 text-[0.71875rem] font-semibold text-ink2">{label}</div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const SELECT_CLASS =
  'w-full rounded-lg border border-border-hi bg-panel px-3 py-2 text-[0.8125rem] text-ink outline-none focus:border-[#4ea8de] disabled:bg-panel-alt disabled:text-ink2 disabled:opacity-100';

/** 만들기 화면에서 새 방 미리보기 색(방 색은 만들 때 정해진다) */
const NEW_ROOM_COLOR = '#4ea8de';
/** 이름을 멈추고 이만큼 지나면 미리보기를 바꾼다 */
const PREVIEW_SETTLE_MS = 500;

/**
 * 방 정보 창 — 방을 만들 때와 고칠 때 같은 창(사진·종류·이름). 과제방은 과제번호·사업구분·총괄PL·PL·개발PL·사업 연도도(선택).
 * PC는 가운데 창(dialog), 휴대폰은 아래에서 올라오는 창(sheet). 항목과 규칙은 같다.
 * 권한이 없는 칸은 잠기고, 아무것도 못 바꾸면 보기 전용으로 열린다.
 */
export function RoomInfoModal({
  variant,
  mode,
  room,
  access,
  namePlaceholder,
  memberIds,
  pending,
  onSubmit,
  onClose,
  onCancel,
  startKind,
}: {
  variant: 'dialog' | 'sheet';
  mode: 'create' | 'edit';
  /** 창을 열 때 골라 둘 종류 — 메뉴의 [과제방으로 전환]처럼 종류를 바꾸러 들어올 때. 없으면 지금 방의 종류 */
  startKind?: 'group' | 'project';
  /** 고칠 때 지금 방 */
  room?: ChatRoom;
  /** 만들 때는 newRoomAccess */
  access: RoomInfoAccess;
  /** 이름을 비워 둘 때 쓸 이름(만들 때 — 참여자 이름들) */
  namePlaceholder?: string;
  /** 지금 참여자(만들 때는 나와 고른 사람들) — PL 로 고른 사람이 여기 없으면 저장할 때 함께 초대된다 */
  memberIds: string[];
  pending: boolean;
  onSubmit: (v: RoomInfoValues) => void;
  /** 창 닫기 — 오른쪽 위 X, 바깥 누르기 */
  onClose: () => void;
  /** [취소] — 없으면 창 닫기와 같다. 방 정보에서는 보는 화면으로 돌아간다 */
  onCancel?: () => void;
}) {
  const [name, setName] = useState(room?.name ?? '');
  const [kind, setKind] = useState<'group' | 'project'>(startKind ?? (room?.type === 'project' ? 'project' : 'group'));
  const [photo, setPhoto] = useState<File | null | undefined>(undefined);
  // 저장된 값 그대로 — 방을 나간 PL 도 그대로 두어야 이름만 고칠 때 PL 을 지우지 않는다('방에 없음'으로 보인다)
  const [pls, setPls] = useState<RoomPls>(() => plsOf(room ?? {}));
  const [bizYear, setBizYear] = useState(room?.bizYear ?? '');
  const [projectNo, setProjectNo] = useState(room?.projectNo ?? '');
  // 사업구분 — 기준정보에서 고른다. 두 단계라(부처협업 › K방산) 상위를 고르면 그 아래 하위를 한 번 더 고른다.
  // 저장은 번호 하나: 하위를 골랐으면 하위, 아직 모르면 상위
  const cats = useBizCats();
  const [bizPart, setBizPart] = useState(room?.bizPart ?? '');
  const bizTop = bizTopOf(cats, bizPart);
  const bizSub = bizTop === bizPart ? '' : bizPart;
  // 기준정보에 없는 번호 — 아직 읽는 중이거나, 읽었는데도 없으면 알 수 없는 값
  const bizName = (id: string) => bizCatName(cats, id) || (cats.length ? '알 수 없는 사업구분' : '불러오는 중…');
  // 지금 값이 고를 목록에 없으면(사용 안 함·예전 값) 그대로 보이게 끝에 남긴다
  const bizTops = bizCatChoices(cats, '', bizTop);
  const bizSubs = bizTop ? bizCatChoices(cats, bizTop, bizSub) : [];
  // 세부 구분이 목록에 없을 때 — '직접 입력'을 골라 이름을 적으면 저장할 때 기준정보에 하위로 등록된다(누구나).
  // 목록을 먼저 보고 고르게 하려고 고르는 칸의 맨 끝에 둔다. 맨 위 사업구분은 관리자만 추가한다
  const [subTyping, setSubTyping] = useState(false);
  const [subText, setSubText] = useState('');
  const [adding, setAdding] = useState(false);
  const { user } = useAuth();
  const addSub = useAddBizSubCategory();
  const subPeers = useMemo(() => siblingsOf([...cats], bizTop), [cats, bizTop]);
  const subSimilar = subTyping ? similarMasters(subPeers, subText) : [];
  /** 사업구분을 고른다 — 적던 새 이름은 버린다. id: 상위나 하위 번호('' = 선택 안 함) */
  const pickBiz = (id: string) => { setSubTyping(false); setSubText(''); setBizPart(id); };
  const pickSub = (id: string) => pickBiz(id || bizTop);
  // 새 과제방 — 기업명과 사업구분으로 방 이름을 채운다(이름 칸을 직접 고치면 그때부터는 건드리지 않는다)
  const [company, setCompany] = useState(room?.companyName ?? '');
  const [nameTyped, setNameTyped] = useState(false);
  const { data: users = [] } = useUsers();
  /** 변경 기록을 보는 중 — 적던 값은 그대로 두고 창 안의 내용만 바꾼다 */
  const [showLog, setShowLog] = useState(false);
  /** 저장 전 확인 — 바뀌는 것(변경 기록과 같은 말)과, 일반 대화방이 되어 과제 정보가 지워지는지 */
  const [confirming, setConfirming] = useState<{ lines: string[]; wipes: boolean } | null>(null);
  // 담당은 조직도에서 고른다 — 본부장과 본부보다 위 조직 사람(대표이사·위원회)은 빼고
  const { plBlockedIds } = useProjectRoles();
  const org = useOrgTree();
  /** 담당을 고르는 중인 역할 — 창 안의 내용이 조직도로 바뀐다 */
  const [picking, setPicking] = useState<PlRole | null>(null);
  const personOf = (id: string) => org.userById(id) ?? users.find((u) => u.id === id);
  const personName = (id: string) => personOf(id)?.name ?? '알 수 없음';
  /** 이번에 새로 정한 담당 중 방에 없는 사람 — 저장할 때 함께 초대된다 */
  const savedPls = plsOf(room ?? {});
  const inviteIds = plInvitees(Object.fromEntries(PL_ROLES.filter((r) => pls[r] !== savedPls[r]).map((r) => [r, pls[r]])), memberIds);
  /** 고른 사람을 담당으로 — 방에 없는 사람이면 초대된다고 먼저 묻는다(이미 초대하기로 한 사람은 다시 묻지 않는다) */
  const pickPl = async (role: PlRole, id: string) => {
    if (!memberIds.includes(id) && !inviteIds.includes(id) && id !== savedPls[role]) {
      const when = mode === 'create' ? '방을 만들 때 함께 초대됩니다.' : '저장하면 이 방에 초대됩니다.';
      if (!(await confirmDialog(`${personName(id)} 님은 이 방에 없습니다.\n${ROOM_ROLE_LABEL[role]}(으)로 지정하고 ${when}`, { okLabel: '지정' }))) return;
    }
    setPls((cur) => mergePls(cur, { [role]: id }));
    setPicking(null);
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const isDept = room?.type === 'dept';
  // 과제방 칸(사업 연도·PL) — 고칠 때는 언제나, 만들 때는 지정할 수 있으면(새 방은 만드는 사람이 다 정한다) 보인다
  const showProject = kind === 'project' && !isDept && (mode === 'edit' || access.pl);
  // 과제번호·사업구분 — 과제방이면 만들 때도 고칠 때도 보인다(못 고치는 사람에게는 잠겨서)
  const showProjectInfo = kind === 'project' && !isDept;
  // 새 과제방을 만들 때는 기업명·사업구분으로 방 이름을 채운다(기업명 칸은 고칠 때도 있다)
  const autoName = mode === 'create' && showProjectInfo && access.info && access.name;
  useEffect(() => {
    if (!autoName || nameTyped) return;
    // 세부 구분을 직접 적는 중이면 그 이름으로('기업명_새 세부 구분')
    const typed = subTyping ? subText.trim() : '';
    setName(!company.trim() ? '' : typed ? `${company.trim()}_${typed}` : projectRoomName(company, bizPart, cats));
  }, [autoName, nameTyped, company, bizPart, cats, subTyping, subText]);
  // 자동으로 채우는 동안에는 이름 칸을 잠근다 — [직접 입력]을 누르면 풀린다
  const nameLocked = autoName && !nameTyped;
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
  const canDropPhoto = access.photo && !pending && !showLog && !confirming && !picking; // 변경 기록·저장 확인·담당 고르기 중에는 받지 않는다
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
  const avatarOf = isDept && room ? room : { type: kind, name: shownName, color: room?.color ?? NEW_ROOM_COLOR };
  const avatar = roomAvatar(avatarOf);
  const paint = roomAvatarPaint(avatarOf);

  useEffect(() => {
    // 한글 입력 중 Esc 는 글자 조합만 끝낸다 — 창을 닫아 입력을 잃지 않게
    // 확인 중이면 Esc 는 확인만 닫는다(고르던 값은 그대로)
    // 담당을 고르는 중이면 고르는 화면만 닫는다
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !pending && !adding) { if (confirming) setConfirming(null); else if (picking) setPicking(null); else onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, pending, adding, confirming, picking]);

  /** 빠르게 두 번 눌러도 한 번만 — pending 은 다음 그리기 때에야 바뀐다 */
  const submittedRef = useRef(false);
  useEffect(() => { if (!pending) submittedRef.current = false; }, [pending]);

  /** 직접 적은 세부 구분의 번호 — 있는 것이면 그것, 없으면 기준정보에 새로 등록. null = 멈춤(알림을 띄움) */
  const typedSubId = async (): Promise<string | null> => {
    const typed = subTyping ? subText.trim() : '';
    if (!typed) return bizPart.trim();
    try {
      const got = await addSub(bizTop, typed, user?.id ?? '');
      if ('id' in got) return got.id;
      window.alert(`'${typed}'은(는) 이미 '${got.taken}'(으)로 있습니다. 세부 구분으로는 등록할 수 없습니다.`);
      return null;
    } catch {
      window.alert('세부 구분을 등록하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      return null;
    }
  };

  const submit = async () => {
    if (pending || adding || submittedRef.current) return;
    if (kind === 'project' && !name.trim() && access.kind) {
      window.alert('과제방 이름을 적어 주세요. (예: 기업명_사업구분)');
      return;
    }
    if (mode === 'edit' && access.name && !name.trim()) {
      window.alert('방 이름을 적어 주세요.');
      return;
    }
    // 고칠 때는 무엇이 바뀌는지 먼저 보여 주고 한 번 더 묻는다 — 모두에게 보이고 변경 기록에 남으므로
    if (mode === 'edit' && room) {
      const lines = plannedLines();
      if (lines.length) {
        const project = room.type === 'project' && kind === 'group';
        const filled = !!(room.plId || room.midPlId || room.devPlId || room.bizYear || room.projectNo || room.companyName || room.bizPart);
        setConfirming({ lines, wipes: project && filled });
        return;
      }
    }
    await save();
  };

  /** 지금 고른 것을 저장할 때 바뀌는 것 — 변경 기록과 같은 말 */
  const plannedLines = (): string[] => {
    if (!room) return [];
    // 세부 구분을 새로 적는 중이면 아직 번호가 없다 — 이름으로 보인다
    const NEW_SUB = '__new_sub';
    const typed = kind === 'project' && subTyping && subText.trim();
    const change = roomInfoChangeOf(room, access, {
      name,
      kind,
      photo: photo ? 'set' : photo === null ? 'clear' : 'keep',
      pls,
      bizYear,
      projectNo,
      companyName: company,
      bizPart: typed ? NEW_SUB : bizPart,
    });
    const names = {
      person: personName,
      bizPart: (id: string) => (id === NEW_SUB ? `${bizName(bizTop)} · ${subText.trim()} (새로 추가)` : bizPartLabel(id, cats)),
    };
    // 방에 없는 사람을 담당으로 정했으면 함께 초대된다는 것도 알린다
    return [...plannedRoomLogChanges(room, change).map((c) => describeRoomLogChange(c, names)), ...plInvitees(change.pls, memberIds).map((id) => `${personName(id)} 님을 이 방에 초대`)];
  };

  const save = async () => {
    if (pending || adding || submittedRef.current) return;
    setConfirming(null);
    submittedRef.current = true;
    setAdding(true);
    const part = kind === 'project' ? await typedSubId() : bizPart.trim();
    setAdding(false);
    if (part === null) {
      submittedRef.current = false;
      return;
    }
    if (subTyping) pickSub(part === bizTop ? '' : part);
    // 일반 대화방이면 PL·사업 연도를 지우는 규칙은 roomInfoChangeOf 가 맡는다
    onSubmit({ name: name.trim(), kind, photo, pls, bizYear, projectNo: projectNo.trim(), companyName: kind === 'project' ? company.trim() : '', bizPart: part });
  };

  const sheet = variant === 'sheet';
  const title = mode === 'create' ? (kind === 'project' ? '새 과제방' : '새 단체방') : '방 정보 수정';

  const nameField = (
        <div className="mb-4">
          <div className="flex items-center justify-between">
            <div className={LABEL_CLASS}>이름</div>
            {/* 새 과제방 — 이름은 기업명·사업구분으로 채워지고 잠겨 있다. 다른 이름을 쓰려면 [직접 입력]으로 푼다 */}
            {autoName && (
              <button type="button" disabled={pending} onClick={() => setNameTyped((v) => !v)} className="mb-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[#2279ac] hover:bg-panel-alt disabled:opacity-50">
                {nameLocked ? '직접 입력' : '자동으로 채우기'}
              </button>
            )}
          </div>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit(); }}
            readOnly={!access.name || nameLocked}
            placeholder={nameLocked ? '기업명을 적으면 채워집니다' : kind === 'project' ? '기업명_사업구분 (예: 다우텔레콤_K방산)' : namePlaceholder || '방 이름'}
            className="w-full rounded-lg border border-border-hi bg-panel px-3 py-2 text-[0.8125rem] text-ink outline-none placeholder:text-ink3 read-only:bg-panel-alt read-only:text-ink2 focus:border-[#4ea8de]"
          />
          {isDept && <div className="mt-1 text-[0.6875rem] text-ink3">부서방 이름은 부서 이름을 따라갑니다.</div>}
          {autoName && <div className="mt-1 text-[0.6875rem] text-ink3">{nameLocked ? '기업명과 사업구분으로 자동으로 채워집니다. (기업명_사업구분)' : '직접 적은 이름을 씁니다. 기업명·사업구분을 바꿔도 이름은 그대로입니다.'}</div>}
        </div>
  );
  /* 과제번호·사업구분 — 목록에서 찾을 때 쓴다(검색창·상세 검색) */
  const projectInfoField = (
          <div className={GROUP_CLASS}>
            <GroupTitle>과제 정보</GroupTitle>
          {/* 기업명 — 방마다 따로 저장한다. 새 과제방에서는 적는 대로 방 이름도 채운다(고칠 때는 방 이름을 건드리지 않는다) */}
          {(
            <label className="mb-2 block">
              <div className={LABEL_CLASS}>기업명</div>
              <input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                readOnly={!access.info || pending}
                maxLength={COMPANY_NAME_MAX}
                placeholder="예: 다우텔레콤"
                aria-label="기업명"
                className={INPUT_CLASS}
              />
            </label>
          )}
            {/* 과제번호 | 사업 연도(목록에서 연도별로 골라 볼 때 쓴다) */}
            <div className={`grid gap-2 ${showProject ? 'grid-cols-[1fr_7.5rem]' : ''}`}>
              <label className="min-w-0">
                <div className={LABEL_CLASS}>과제번호</div>
                <input
                  value={projectNo}
                  onChange={(e) => setProjectNo(e.target.value)}
                  readOnly={!access.info || pending}
                  maxLength={PROJECT_NO_MAX}
                  placeholder="정부 과제번호"
                  className={INPUT_CLASS}
                />
              </label>
              {showProject && (
              <label className="min-w-0">
                <div className={LABEL_CLASS}>사업 연도</div>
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
              </label>
              )}
            </div>
            {access.info && <div className="mt-1.5 text-[0.6875rem] text-ink3">과제번호는 정부 과제번호를 그대로 적어 주세요.</div>}
            <div className="mt-2">
              <label className="min-w-0">
                <div className={LABEL_CLASS}>사업구분</div>
                <select
                  value={bizTop}
                  onChange={(e) => pickBiz(e.target.value)}
                  disabled={!access.info || pending || adding}
                  aria-label="사업구분"
                  className={SELECT_CLASS}
                >
                  <option value="">선택 안 함</option>
                  {bizTops.map((p) => <option key={p} value={p}>{bizName(p)}</option>)}
                </select>
              </label>
            </div>
            {bizSubs.length > 0 && (
              <div className="mt-2">
                <div className={LABEL_CLASS}>세부 구분 <span className="font-normal text-ink3">· {bizCatName(cats, bizTop)} 아래, 모르면 비워 둡니다</span></div>
                <select
                  value={subTyping ? SUB_TYPING : bizSub}
                  onChange={(e) => {
                    if (e.target.value !== SUB_TYPING) return pickSub(e.target.value);
                    setSubTyping(true);
                    setBizPart(bizTop);
                  }}
                  disabled={!access.info || pending || adding}
                  aria-label="세부 구분"
                  className={SELECT_CLASS}
                >
                  <option value="">선택 안 함</option>
                  {bizSubs.map((p) => <option key={p} value={p}>{bizName(p)}</option>)}
                  {access.info && <option value={SUB_TYPING}>목록에 없음 — 직접 입력…</option>}
                </select>
                {subTyping && (
                  <div className="mt-1.5">
                    <input
                      value={subText}
                      onChange={(e) => setSubText(e.target.value)}
                      readOnly={pending || adding}
                      maxLength={MASTER_NAME_MAX}
                      autoFocus
                      aria-label="새 세부 구분 이름"
                      placeholder="새 세부 구분 이름"
                      className={INPUT_CLASS}
                    />
                    {subSimilar.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[0.6875rem] text-ink2">
                        <span>비슷한 것이 이미 있습니다:</span>
                        {subSimilar.map((r) => (
                          <button key={r.id} type="button" onClick={() => pickSub(r.id)} className="rounded-full border border-line bg-panel px-2 py-0.5 font-semibold text-ink hover:bg-panel-alt">
                            {r.name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-1 text-[0.6875rem] text-ink3">저장하면 {bizCatName(cats, bizTop)} 아래에 등록되어, 다른 사람도 목록에서 고를 수 있습니다.</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
  );

  return createPortal(
    <div
      className={`fixed inset-0 z-[999999] flex bg-black/40 ${sheet ? 'flex-col justify-end' : 'items-center justify-center p-4'}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !pending && !adding) onClose(); }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative max-h-[92dvh] w-full overflow-y-auto bg-panel shadow-xl ${sheet ? 'rounded-t-2xl px-5 pt-4' : 'max-w-[26.5rem] rounded-2xl px-5 pt-5'}`}
        style={sheet ? { paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' } : { paddingBottom: '1rem' }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-[#4ea8de] bg-[#f2f8fc]/95 text-[0.8125rem] font-bold text-ink">
            여기에 사진을 놓아 방 사진으로 넣기
          </div>
        )}
        {confirming ? (
          <div>
            <div className="mb-2 text-[0.875rem] font-bold text-ink">이렇게 바꿉니다</div>
            <ul className="mb-3 space-y-1 rounded-lg border border-border bg-panel-alt/40 px-3 py-2">
              {confirming.lines.map((l, i) => (
                <li key={i} className="break-words text-[0.78125rem] text-ink">· {l}</li>
              ))}
            </ul>
            {confirming.wipes && (
              <div className="mb-2 text-[0.75rem] font-semibold text-danger">일반 대화방으로 바꾸면 적어 둔 기업명·PL·사업 연도·과제번호·사업구분이 지워집니다.</div>
            )}
            <div className="mb-4 text-[0.75rem] text-ink2">이 방의 모든 사람에게 바로 보이고, [변경 기록]에 내 이름으로 남습니다.</div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={pending || adding}
                onClick={() => setConfirming(null)}
                className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-semibold text-ink2 hover:bg-panel-alt disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                autoFocus
                disabled={pending || adding}
                onClick={() => void save()}
                className={`rounded-lg px-3.5 py-2 text-[0.78125rem] font-bold text-white disabled:opacity-50 ${confirming.wipes ? 'bg-danger' : ''}`}
                style={confirming.wipes ? undefined : { background: '#4ea8de' }}
              >
                {pending || adding ? '저장 중…' : '바꾸기'}
              </button>
            </div>
          </div>
        ) : picking ? (
          <PlPersonPicker
            title={`${ROOM_ROLE_LABEL[picking]} 지정`}
            memberIds={memberIds}
            blockedIds={plBlockedIds ?? NO_BLOCKED}
            currentId={pls[picking]}
            onPick={(id) => void pickPl(picking, id)}
            onBack={() => setPicking(null)}
          />
        ) : showLog && room ? (
          <RoomLogView roomId={room.id} users={users} cats={cats} onBack={() => setShowLog(false)} />
        ) : (
        <>
        <div className="mb-4 flex items-center justify-between">
          <div className="text-[0.9375rem] font-bold text-ink">{title}</div>
          <button type="button" disabled={pending || adding} onClick={onClose} aria-label="닫기" title="닫기" className="-mr-1.5 -mt-1 grid h-8 w-8 place-items-center rounded-lg text-ink3 hover:bg-panel-alt hover:text-ink disabled:opacity-50">
            <X size={17} />
          </button>
        </div>

        {/* 사진 — 없으면 목록에 보일 기본 표시 */}
        <div className="mb-4 flex items-center gap-3">
          <div
            className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[0.875rem] text-[1.375rem] font-bold"
            style={thumbCss(paint)}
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
            <div className="text-[0.71875rem] text-ink3">{isDept ? '부서방 사진은 이 방 참여자가 바꿀 수 있어요.' : ''}</div>
          )}
        </div>

        {/* 종류 — 부서방은 부서 정보를 따라가서 없다 */}
        {!isDept && (
          <div className="mb-3">
            <div className={LABEL_CLASS}>종류</div>
            <div className={access.kind ? '' : 'pointer-events-none opacity-60'}>
              <RoomKindPicker value={kind} onChange={setKind} />
            </div>
          </div>
        )}

        {/* 이름이 늘 먼저 — 새 과제방은 이름이 잠겨 있고 아래 기업명·사업구분으로 채워진다 */}
        {nameField}
        {showProjectInfo && projectInfoField}

        {/* 총괄PL·PL·개발PL — 이름표를 왼쪽에 둔 줄로 한 묶음 */}
        {showProject && (
          <div className={GROUP_CLASS}>
            <GroupTitle>담당</GroupTitle>
            <div className="space-y-2">
        {/* 총괄PL·PL·개발PL — 한 명씩, 조직도에서 고른다. 한 사람이 여러 역할을 함께 맡아도 된다 */}
        {PL_ROLES.map((role) => {
          const id = pls[role];
          const label = ROOM_ROLE_LABEL[role];
          const who = id ? personOf(id) : undefined;
          const outside = !!id && !memberIds.includes(id);
          return (
            <FieldRow key={role} label={label}>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPicking(role)}
                  disabled={!access.pl || pending}
                  aria-label={`${label} 고르기`}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-border-hi bg-panel px-3 py-2 text-left text-[0.8125rem] text-ink outline-none hover:border-[#4ea8de] focus:border-[#4ea8de] disabled:bg-panel-alt disabled:text-ink2 disabled:hover:border-border-hi"
                >
                  {id ? (
                    <span className="min-w-0 truncate">{[who?.name ?? '알 수 없음', who?.position].filter(Boolean).join(' ')}</span>
                  ) : (
                    <span className="text-ink3">지정 안 함</span>
                  )}
                  {/* 새로 고른 사람은 저장할 때 초대되고, 전부터 있던 담당이 방을 나간 것이면 그대로 둔다 */}
                  {outside && (
                    inviteIds.includes(id)
                      ? <span className="shrink-0 rounded-full border border-[#4ea8de]/40 bg-[#f2f8fc] px-1.5 py-px text-[0.625rem] font-semibold text-[#2279ac]">초대 예정</span>
                      : <span className="shrink-0 text-[0.6875rem] text-ink3">(방에 없음)</span>
                  )}
                  {access.pl && <Search size={13} className="ml-auto shrink-0 text-ink3" aria-hidden />}
                </button>
                {id && access.pl && (
                  <button type="button" disabled={pending} onClick={() => setPls(mergePls(pls, { [role]: '' }))} aria-label={`${label} 지정 해제`} title="지정 해제" className="grid h-8 w-7 shrink-0 place-items-center rounded-lg text-ink3 hover:bg-panel-alt hover:text-ink disabled:opacity-50">
                    <X size={14} />
                  </button>
                )}
              </div>
            </FieldRow>
          );
        })}
            </div>
            {inviteIds.length > 0 && (
              <div className="mt-2 text-[0.6875rem] text-[#2279ac]">
                {inviteIds.map(personName).join(', ')} 님은 {mode === 'create' ? '방을 만들 때 함께 초대됩니다.' : '저장하면 이 방에 초대됩니다.'}
              </div>
            )}
          </div>
        )}

        {!editable && <div className="mb-3 text-[0.71875rem] text-ink3">이 방의 참여자만 방 정보를 바꿀 수 있어요.</div>}

        <div className="mt-1 flex items-center justify-end gap-2 border-t border-border pt-3">
          {/* 변경 기록 — 누가 언제 무엇을 바꿨는지(대화방에는 알리지 않는다). 보고 싶은 사람만 누른다 */}
          {mode === 'edit' && room && (
            <button type="button" onClick={() => setShowLog(true)} className="mr-auto inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[0.71875rem] font-semibold text-ink2 hover:bg-panel-alt hover:text-ink">
              <History size={13} aria-hidden /> 변경 기록
            </button>
          )}
          <button
            type="button"
            disabled={pending || adding}
            onClick={onCancel ?? onClose}
            className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-semibold text-ink2 hover:bg-panel-alt disabled:opacity-50"
          >
            {editable ? '취소' : '닫기'}
          </button>
          {editable && (
            <button
              type="button"
              disabled={pending || adding}
              onClick={submit}
              className="rounded-lg px-3.5 py-2 text-[0.78125rem] font-bold text-white disabled:opacity-50"
              style={{ background: '#4ea8de' }}
            >
              {pending ? (mode === 'create' ? '만드는 중…' : '저장 중…') : mode === 'create' ? '만들기' : '저장'}
            </button>
          )}
        </div>
        </>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * 지금 방의 정보 창(PC·휴대폰 공용) — 먼저 보는 화면(RoomInfoView)이 뜨고, [수정]을 누르면 고치는 화면으로 바뀐다.
 * 고치는 화면은 권한을 가려 열고 바뀐 것만 저장한다. 저장하면 창이 닫히고, 취소하면 보는 화면으로 돌아온다.
 */
export function EditRoomInfoModal({
  room,
  me,
  isAdmin,
  variant,
  switchKind = false,
  onClose,
}: {
  room: ChatRoom;
  me: string;
  isAdmin: boolean;
  variant: 'dialog' | 'sheet';
  /** 메뉴의 [과제방으로 전환]·[일반 대화방으로 전환]으로 열었다 — 보는 화면을 건너뛰고, 종류를 반대로 골라 둔 고치는 화면부터. 취소하면 닫는다 */
  switchKind?: boolean;
  onClose: () => void;
}) {
  const save = useSaveRoomInfo();
  const { plBlockedIds } = useProjectRoles();
  const { user } = useAuth();
  const { data: users = [] } = useUsers();
  // 고치기 시작한 때의 방과 비교한다 — 고치는 사이 다른 사람이 바꾼 이름·종류를, 내가 안 건드렸으면 되돌리지 않게.
  // null = 보는 화면
  const [opened, setOpened] = useState<ChatRoom | null>(switchKind ? room : null);
  if (!opened) {
    return <RoomInfoView room={room} variant={variant} canEdit={canEditRoomInfo(roomInfoAccess(room, me, isAdmin))} onEdit={() => setOpened(room)} onClose={onClose} />;
  }
  const access = roomInfoAccess(opened, me, isAdmin);
  const back = switchKind ? onClose : () => setOpened(null);

  const onSubmit = async (v: RoomInfoValues) => {
    const change = roomInfoChangeOf(opened, access, { ...v, photo: v.photo ? 'set' : v.photo === null ? 'clear' : 'keep' });
    if (Object.keys(change).length === 0) {
      back();
      return;
    }
    try {
      // 담당으로 정한 사람이 방에 없으면 저장하면서 함께 초대한다(최신 참여자 기준)
      const inviteIds = plInvitees(change.pls, room.members);
      const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? '알 수 없음';
      const invite = inviteIds.length ? { userIds: inviteIds, inviterName: user?.name ?? nameOf(me), nameOf } : undefined;
      await save.mutateAsync({ roomId: room.id, change, photoFile: v.photo ?? null, by: { id: me, isAdmin }, pick: { blockedIds: plBlockedIds }, invite });
      onClose(); // 저장하면 창을 닫는다(취소는 보는 화면으로)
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
      // 그사이 초대된 사람을 '초대 예정'으로 잘못 보이지 않게 최신 방 기준
      memberIds={room.members}
      pending={save.isPending}
      onSubmit={(v) => void onSubmit(v)}
      onClose={onClose}
      onCancel={back}
      startKind={switchKind ? (opened.type === 'project' ? 'group' : 'project') : undefined}
    />
  );
}
