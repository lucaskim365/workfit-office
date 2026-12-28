import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROOM_LOG_KEY } from './useRoomLog';
import { chatRoomRepo, type CreateRoomInput, type PlPick } from '@/data/chatRoom/chatRoom.repo';
import { useProjectRoles } from './useProjectRoles';
import { chatMessageRepo } from '@/data/chatMessage/chatMessage.repo';
import { fileStorage } from '@/shared/lib/storage';
import { dataUrlToBlob, resizeImage } from '@/features/user/useUploadAvatar';
import { appendSystemMessage } from '@/data/chatMessage/systemMessage';
import { postRoomNotice } from '@/data/chatRoom/roomNotice';
import type { RoomInfoChange } from '@/domain/chatRoom/roomKinds';
import type { RoomPls } from '@/domain/chatRoom/projectRoles';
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
  const { plBlockedIds } = useProjectRoles();
  return useMutation({
    mutationFn: async ({
      photo,
      pls,
      bizYear,
      projectNo,
      companyName,
      bizPart,
      ...input
    }: CreateRoomInput & { photo?: File | null; pls?: RoomPls; bizYear?: string; projectNo?: string; companyName?: string; bizPart?: string }) => {
      // 과제방 PL 로 고른 사람은 방에 없어도 함께 넣는다(PL 은 그 방 참여자여야 한다)
      const members = input.type === 'project' ? [...new Set([...input.members, ...Object.values(pls ?? {}).filter(Boolean)])] : input.members;
      const room = await chatRoomRepo.create({ ...input, members });
      let photoError: string | null = null;
      if (photo) {
        try {
          await chatRoomRepo.updateInfo(room.id, { photoUrl: await uploadRoomPhoto(room.id, photo) });
        } catch (e) {
          photoError = (e as Error)?.message || String(e);
        }
      }
      let plError: string | null = null;
      if (input.type === 'project' && (bizYear || projectNo?.trim() || companyName?.trim() || bizPart?.trim() || Object.values(pls ?? {}).some(Boolean))) {
        try {
          await chatRoomRepo.updateInfo(room.id, { pls, bizYear, projectNo, companyName, bizPart }, undefined, { blockedIds: plBlockedIds });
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
  /** 저장하는 사람 — 저장 직전에 최신 방으로 권한을 다시 본다 */
  by: { id: string; isAdmin: boolean };
  /** PL 고르는 규칙 — 저장소에서도 한 번 더 본다 */
  pick: PlPick;
  /** PL 로 정한 사람이 방에 없을 때 — 저장하면서 함께 초대한다(초대 안내 글도 남긴다). nameOf: 초대한 사람 이름 */
  invite?: { userIds: string[]; inviterName: string; nameOf: (id: string) => string };
}

/**
 * 방 정보 저장(이름·종류·사진·PL·사업 연도·과제번호·사업구분) — 바뀐 것만 한 번에 저장한다.
 * 방 정보를 바꾼 것은 대화방에 알리지 않고, 방에 없는 사람을 PL 로 정해 함께 초대한 것만 알린다("○○님이 △△님을 초대했습니다").
 * 초대는 저장소가 권한을 다시 본 뒤에 한다.
 */
export function useSaveRoomInfo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, change, photoFile, by, pick, invite }: SaveRoomInfoVars) => {
      let photoUrl: string | undefined;
      if (change.photo === 'set') {
        if (!photoFile) throw new Error('올릴 사진이 없습니다.');
        photoUrl = await uploadRoomPhoto(roomId, photoFile);
      } else if (change.photo === 'cleared') photoUrl = '';
      const invited = await chatRoomRepo.updateInfo(roomId, {
        name: change.name,
        type: change.kind,
        photoUrl,
        pls: change.pls,
        bizYear: change.year,
        projectNo: change.projectNo,
        companyName: change.companyName,
        bizPart: change.bizPart,
      }, by, pick, invite?.userIds);
      // 방 정보를 바꿔도 대화방에는 알리지 않는다(사람이 들고 나는 일만 남긴다). 방 정보는 이미 저장됐으니 안내 글이 실패해도 저장을 실패로 만들지 않는다
      if (invite && invited.length) {
        await postRoomNotice(roomId, `${invite.inviterName}님이 ${invited.map(invite.nameOf).join(', ')}님을 초대했습니다`).catch((e) => console.warn('[chat] 초대 안내 글 실패', e));
      }
    },
    // 저장이 중간에 실패해도 일부는 바뀌었을 수 있어 늘 다시 읽는다. 대화는 초대 안내 글이 생겼을 수 있을 때만
    onSettled: (_data, _error, { roomId, invite }) => {
      qc.invalidateQueries({ queryKey: [ROOM_LOG_KEY, roomId] });
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      if (invite?.userIds.length) qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY, roomId] });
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
    mutationFn: async ({ roomId, userId, userName }: { roomId: string; userId: string; userName: string }) => {
      await postRoomNotice(roomId, `${userName}님이 나갔습니다`);
      await chatRoomRepo.leave(roomId, userId);
      // 업무는 그대로 둔다 — 방을 나가도 보낸 업무·받은 업무는 남는다
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_UNREAD_KEY] });
    },
  });
}

/**
 * 과제 종료·다시 진행 — 대화방에 "○○님이 과제를 종료하였습니다" 한 줄을 남긴다(방 정보 변경 가운데 이것만 — 그 뒤로 입력창이 막히는 까닭을 알려야 한다).
 * 이미 그 상태였으면(다른 사람이 먼저 누름) 글을 남기지 않는다.
 */
export function useSetProjectEnded() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, ended, by }: { roomId: string; ended: boolean; by: { id: string; name: string; isAdmin: boolean } }) => {
      const changed = await chatRoomRepo.setProjectEnded(roomId, ended, by);
      if (changed) {
        await postRoomNotice(roomId, ended ? `${by.name}님이 과제를 종료하였습니다` : `${by.name}님이 과제를 다시 진행 중으로 바꿨습니다`).catch((e) => console.warn('[chat] 과제 종료 안내 실패', e));
      }
    },
    onSettled: (_d, _e, { roomId }) => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [ROOM_LOG_KEY, roomId] });
      qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY, roomId] });
    },
  });
}

/**
 * 단체방 내보내기 — 참여자 누구나와 관리자, 부서방은 관리자(canKickMember).
 * 초대·나가기와 같이 "○○님이 △△님을 내보냈습니다" 시스템 메시지를 남긴다. 대화는 보존.
 */
export function useKickMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ roomId, targetId, targetName, kicker }: { roomId: string; targetId: string; targetName: string; kicker: { id: string; name: string; isAdmin: boolean } }) => {
      await chatRoomRepo.kick(roomId, kicker, targetId);
      // 내보내진 사람의 업무도 그대로 둔다(방을 나가도 업무는 남는다)
      // 이미 내보냈다 — 안내 한 줄이 실패해도 실패로 알리지 않는다
      await postRoomNotice(roomId, `${kicker.name}님이 ${targetName}님을 내보냈습니다`).catch((e) => console.warn('[chat] 내보내기 안내 실패', e));
    },
    onSuccess: (_data, { roomId }) => {
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: [CHAT_THREAD_KEY, roomId] });
      qc.invalidateQueries({ queryKey: [CHAT_UNREAD_KEY] });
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
