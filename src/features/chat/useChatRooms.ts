import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { chatRoomRepo, type CreateRoomInput } from '@/data/chatRoom/chatRoom.repo';
import { chatMessageRepo } from '@/data/chatMessage/chatMessage.repo';
import { fileStorage } from '@/shared/lib/storage';
import { dataUrlToBlob, resizeImage } from '@/features/user/useUploadAvatar';
import { appendSystemMessage } from '@/data/chatMessage/systemMessage';
import { postRoomNotice } from '@/data/chatRoom/roomNotice';
import { describeRoomInfoChange, type RoomInfoChange } from '@/domain/chatRoom/roomKinds';
import { describeRoomPlChange, type RoomPls } from '@/domain/chatRoom/projectRoles';
import { ownerNotice } from '@/domain/chatRoom/roomOwner';
import { CHAT_THREAD_KEY } from './useChatThread';
import { chatPollInterval, useChatRealtime } from './chatRealtime';

/**
 * 채팅방 목록 데이터 훅 — 화면이 repository 대신 호출하는 React 바인딩.
 * ([[data-layer-pattern]] 정본 패턴 / [[메신저_개발_계획서.md]] Phase 1)
 */
export const CHAT_ROOMS_KEY = 'chatRooms';
export const CHAT_UNREAD_KEY = 'chatUnread';

/** 내가 참여한 방 목록(최근 메시지순). */
export function useChatRooms(userId?: string) {
  useChatRealtime();
  return useQuery({
    queryKey: [CHAT_ROOMS_KEY, userId ?? null],
    queryFn: () => chatRoomRepo.list(userId),
    enabled: !!userId,
    refetchInterval: chatPollInterval, // 언제 다시 받는지는 chatRealtime.ts
  });
}

/** 방별 미읽음 수 맵(도출). 내가 참여한 방만 센다(방 목록은 같은 화면이 이미 받아 둔 캐시를 쓴다). */
export function useUnreadCounts(userId?: string) {
  useChatRealtime();
  const qc = useQueryClient();
  return useQuery({
    queryKey: [CHAT_UNREAD_KEY, userId ?? null],
    queryFn: async () => {
      const rooms = await qc.ensureQueryData({
        queryKey: [CHAT_ROOMS_KEY, userId ?? null],
        queryFn: () => chatRoomRepo.list(userId),
      });
      return chatMessageRepo.unreadByRoom(userId!, rooms.map((r) => ({ id: r.id, since: r.joinedAt[userId!] })));
    },
    enabled: !!userId,
    refetchInterval: chatPollInterval, // 언제 다시 받는지는 chatRealtime.ts
  });
}

/** 신규 방 생성(1:1/그룹). 생성된 방을 반환 → 화면이 즉시 그 방을 연다. */
export function useCreateRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRoomInput) => chatRoomRepo.create(input),
    // 목록이 새 방을 포함한 뒤 resolve 되도록 refetch 완료까지 await(생성 직후 열기 시 깜빡임 방지).
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
    },
  });
}

/** 나와의 채팅 열기 — 없으면 만들고, 목록이 그 방을 받은 뒤 방 번호를 돌려준다(화면이 바로 연다). */
export function useOpenSelfRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => chatRoomRepo.openSelfRoom(userId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
    },
  });
}

/** 방 사진 — 목록·방 머리에만 쓰는 작은 사진이라 한 크기(256px)만 저장한다 */
const ROOM_PHOTO_PX = 256;

/**
 * 방 사진 올리기 — 저장 주소를 돌려준다. 매번 새 주소로 올리고, 예전 사진 파일은 지우지 않는다
 * (파일 저장소를 개발·운영이 같이 쓴다).
 */
async function uploadRoomPhoto(roomId: string, file: File): Promise<string> {
  const blob = await dataUrlToBlob(await resizeImage(file, ROOM_PHOTO_PX, ROOM_PHOTO_PX));
  // 서명 API 가 허용한 폴더(chat/방/)에 둔다 — 새 폴더(room-photos/)는 서명 API 에서 거절된다
  const url = await fileStorage.put(`chat/${roomId}/room-photo-${Date.now()}.jpg`, blob, { contentType: 'image/jpeg' });
  // 파일 저장소가 없으면 사진 자체(data URL)가 돌아온다 — 방 정보에 넣기엔 너무 커서 막는다
  if (url.startsWith('data:')) throw new Error('파일 저장소가 설정되지 않아 방 사진을 올릴 수 없습니다.');
  return url;
}

/** 새 단체방·과제방 — 방을 만든 뒤 사진을 올리고 PL·사업 연도·과제번호·사업구분(과제방)을 지정한다. 둘이 실패해도 방은 남고, photoError·plError 로 알린다. */
export function useCreateGroupRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      photo,
      pls,
      bizYear,
      projectNo,
      bizPart,
      ...input
    }: CreateRoomInput & { photo?: File | null; pls?: RoomPls; bizYear?: string; projectNo?: string; bizPart?: string }) => {
      const room = await chatRoomRepo.create(input);
      let photoError: string | null = null;
      if (photo) {
        try {
          await chatRoomRepo.updateInfo(room.id, { photoUrl: await uploadRoomPhoto(room.id, photo) });
        } catch (e) {
          photoError = (e as Error)?.message || String(e);
        }
      }
      let plError: string | null = null;
      if (input.type === 'project' && (bizYear || projectNo?.trim() || bizPart?.trim() || Object.values(pls ?? {}).some(Boolean))) {
        try {
          await chatRoomRepo.updateInfo(room.id, { pls, bizYear, projectNo, bizPart });
        } catch (e) {
          plError = (e as Error)?.message || String(e);
        }
      }
      return { room, photoError, plError };
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
    },
  });
}

export interface SaveRoomInfoVars {
  roomId: string;
  /** 바뀐 칸만 — 빠진 칸은 그대로 둔다 */
  change: RoomInfoChange;
  /** change.photo === 'set' 일 때 올릴 사진 */
  photoFile?: File | null;
  userName: string;
  /** users.id → 이름(PL 지정 안내에 쓴다) */
  nameOf: (id: string) => string;
  /** 저장하는 사람 — 저장 직전에 최신 방으로 권한을 다시 본다 */
  by: { id: string; isAdmin: boolean; canAssignPl: boolean };
}

/**
 * 방 정보 저장(이름·종류·사진·PL·사업 연도·과제번호·사업구분) — 바뀐 것만 한 번에 저장한다. 이름·종류·PL 이 바뀌면 대화방에 한 줄씩 남기고, 사진·연도·과제번호·사업구분만 바꾸면 남기지 않는다.
 */
export function useSaveRoomInfo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, change, photoFile, userName, nameOf, by }: SaveRoomInfoVars) => {
      let photoUrl: string | undefined;
      if (change.photo === 'set') {
        if (!photoFile) throw new Error('올릴 사진이 없습니다.');
        photoUrl = await uploadRoomPhoto(roomId, photoFile);
      } else if (change.photo === 'cleared') photoUrl = '';
      await chatRoomRepo.updateInfo(roomId, {
        name: change.name,
        type: change.kind,
        photoUrl,
        pls: change.pls,
        bizYear: change.year,
        projectNo: change.projectNo,
        bizPart: change.bizPart,
      }, by);
      // 방 정보는 이미 바뀌었다 — 안내 메시지가 실패해도 실패로 알리지 않는다
      for (const text of [describeRoomInfoChange(userName, change), ...describeRoomPlChange(userName, change, nameOf)]) {
        if (!text) continue;
        try {
          await postRoomNotice(roomId, text);
        } catch (e) {
          console.warn('Room info system message skipped:', (e as Error)?.message || e);
        }
      }
    },
    onSuccess: (_data, { roomId }) => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY, roomId] });
    },
  });
}

interface InviteVars {
  roomId: string;
  /** 초대할 users.id */
  userIds: string[];
  inviterName: string;
  inviteeNames: string[];
}

/** 그룹 초대 — 방 members 확장 + "○○님이 △△님을 초대했습니다" 시스템 메시지. */
export function useInviteMembers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, userIds, inviterName, inviteeNames }: InviteVars) => {
      await chatRoomRepo.addMembers(roomId, userIds);
      await postRoomNotice(roomId, `${inviterName}님이 ${inviteeNames.join(', ')}님을 초대했습니다`);
    },
    onSuccess: (_data, { roomId }) => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY, roomId] });
    },
  });
}

/** 방 나가기(탈퇴) — members 에서 제거 + "○○님이 나갔습니다" 시스템 메시지. 대화는 보존. */
export function useLeaveRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, userId, userName, nameOf }: { roomId: string; userId: string; userName: string; nameOf: (id: string) => string }) => {
      await postRoomNotice(roomId, `${userName}님이 나갔습니다`);
      const { newOwner } = await chatRoomRepo.leave(roomId, userId);
      await noteNewOwner(roomId, newOwner, nameOf);
      // 업무는 그대로 둔다 — 방을 나가도 보낸 업무·받은 업무는 남는다
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_UNREAD_KEY] });
    },
  });
}

/**
 * 단체방 내보내기 — 관리자·과제방 PL 은 누구든, 방장은 본부장·PL 이 아닌 사람만(canKickMember). headIds = 본부장.
 * 초대·이름 변경과 같이 "○○님이 △△님을 내보냈습니다" 시스템 메시지를 남긴다. 대화는 보존.
 */
export function useKickMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, targetId, targetName, kicker, headIds, nameOf }: { roomId: string; targetId: string; targetName: string; kicker: { id: string; name: string; isAdmin: boolean }; headIds: ReadonlySet<string> | null; nameOf: (id: string) => string }) => {
      const { newOwner } = await chatRoomRepo.kick(roomId, kicker, targetId, headIds);
      // 내보내진 사람의 업무도 그대로 둔다(방을 나가도 업무는 남는다)
      // 이미 내보냈다 — 안내 한 줄이 실패해도 실패로 알리지 않는다
      await postRoomNotice(roomId, `${kicker.name}님이 ${targetName}님을 내보냈습니다`).catch((e) => console.warn('[chat] 내보내기 안내 실패', e));
      await noteNewOwner(roomId, newOwner, nameOf);
    },
    onSuccess: (_data, { roomId }) => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY, roomId] });
      qc.invalidateQueries({ queryKey: [CHAT_UNREAD_KEY] });
    },
  });
}

/** 방장이 이어받았으면 대화방에 한 줄 남긴다 — 이미 바뀌었으니 안내가 실패해도 실패로 알리지 않는다 */
async function noteNewOwner(roomId: string, newOwner: string, nameOf: (id: string) => string): Promise<void> {
  if (!newOwner) return;
  await postRoomNotice(roomId, ownerNotice.succeeded(nameOf(newOwner))).catch((e) => console.warn('[chat] 방장 안내 실패', e));
}

/** 방장 넘기기 — 방장 본인과 관리자(canTransferOwner). "○○님이 방장을 △△님에게 넘겼습니다" 를 남긴다. */
export function useTransferOwner() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, targetId, targetName, actor }: { roomId: string; targetId: string; targetName: string; actor: { id: string; name: string; isAdmin: boolean } }) => {
      await chatRoomRepo.transferOwner(roomId, actor, targetId);
      await postRoomNotice(roomId, targetId === actor.id ? ownerNotice.taken(actor.name) : ownerNotice.passed(actor.name, targetName)).catch((e) => console.warn('[chat] 방장 안내 실패', e));
    },
    onSuccess: (_data, { roomId }) => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY, roomId] });
    },
  });
}

/**
 * 방 삭제(소프트/아카이브) — 관리자 전용. 목록에서 숨기되 대화(chatMessages)는 보존.
 * 삭제 이력을 보존 로그에 남기도록 시스템 메시지도 추가(어드민 감사용).
 */
export function useDeleteRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, adminId, adminName }: { roomId: string; adminId: string; adminName: string }) => {
      await appendSystemMessage(roomId, `관리자 ${adminName}님이 이 방을 삭제했습니다`);
      await chatRoomRepo.softDelete(roomId, adminId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_UNREAD_KEY] });
    },
  });
}
