import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { userRepo } from '@/data/user/user.repo';
import { employeeProfileRepo } from '@/data/employeeProfile/employeeProfile.repo';
import { approvalDocRepo } from '@/data/approvalDoc/approvalDoc.repo';
import { isActiveApprover } from '@/domain/approvalDoc/engine';
import type { ApprovalDoc } from '@/domain/approvalDoc/schema';
import { employeeProfileSchema } from '@/domain/employeeProfile/schema';
import { chatRoomRepo } from '@/data/chatRoom/chatRoom.repo';
import { chatTicketRepo } from '@/data/chatTicket/chatTicket.repo';
import { CHAT_ROOMS_KEY } from '@/features/chat/useChatRooms';

/**
 * 퇴직 처리 — 인명관리에서만 한다(사용자 관리는 계정만 다룬다, 2026-10-15 결정).
 * 계정 쪽(미사용·퇴사일·푸시 토큰 제거·상급자 재연결)과 인사 쪽(재직 상태 '퇴직')을 함께 바꾼다.
 */

/** 퇴직 대상자가 **현재 활성 결재자**인 진행 중 문서 — 퇴직 시 결재가 정체될 위험을 미리 알린다. */
export function useBlockingApprovals(userId: string | undefined) {
  return useQuery({
    queryKey: ['blockingApprovals', userId ?? null],
    queryFn: async (): Promise<ApprovalDoc[]> => {
      if (!userId) return [];
      const all = await approvalDocRepo.list();
      return all.filter((d) => d.status === '진행중' && isActiveApprover(d, userId));
    },
    enabled: !!userId,
  });
}

/** 퇴직하면 나가게 될 대화방(부서방·단체방·공지방, 1:1 제외) — 확인 창에 미리 보여 준다. 바꾸지 않는다. */
export function useRetireeChatRooms(userId: string | undefined) {
  return useQuery({
    queryKey: ['retireeChatRooms', userId ?? null],
    queryFn: async (): Promise<{ id: string; name: string }[]> => {
      if (!userId) return [];
      const preview = await chatRoomRepo.removeMembersFromSharedRooms([userId], { dryRun: true });
      if (preview.length === 0) return [];
      const ids = new Set(preview.map((r) => r.roomId));
      const rooms = await chatRoomRepo.list(undefined, { includeDeleted: true });
      return rooms.filter((r) => ids.has(r.id)).map((r) => ({ id: r.id, name: r.name || '이름 없는 대화방' }));
    },
    enabled: !!userId,
  });
}

/**
 * 퇴직 처리 실행. 계정 비활성화가 먼저 — 그게 실패하면 인사 상태도 바꾸지 않는다.
 * leftChatRooms: 실제로 나간 대화방 수. 메신저 쪽만 실패하면 null(퇴직 처리 자체는 끝난 상태).
 */
export async function retireEmployee(
  userId: string,
  resignDate?: string,
): Promise<{ reconnectedReports: number; leftChatRooms: number | null }> {
  const result = await userRepo.resign(userId, resignDate);
  const user = await userRepo.get(userId);
  // 테스트 계정도 놓치지 않게 전체에서 찾는다 — 못 찾으면 기본값으로 새로 만들어 기존 인사 정보를 덮게 된다.
  const existing = (await employeeProfileRepo.listIncludingTestAccounts()).find((p) => p.id === userId || p.userId === userId);
  const profile = employeeProfileSchema.parse({
    ...(existing ?? {
      id: userId,
      userId,
      empNo: user?.empNo || userId,
      name: user?.name || userId,
      dept: user?.dept || '미지정',
      position: user?.position || '사원',
      jobTitle: user?.jobTitle || '팀원',
    }),
    status: 'RETIRED',
    updatedAt: new Date().toISOString(),
  });
  await employeeProfileRepo.save(profile, { keepAttendanceTarget: true });
  // 부서방·단체방·공지방에서 안내 없이 제외(1:1 방은 유지) — 메신저 쪽 실패가 퇴직 처리(계정·인사) 자체를 실패시키지 않게 한다.
  let leftChatRooms: number | null = null;
  try {
    leftChatRooms = (await chatRoomRepo.removeMembersFromSharedRooms([userId])).length;
  } catch (e) {
    console.warn('퇴직자 대화방 제외 실패:', (e as Error)?.message || e);
  }
  // 업무 — 방을 나가도 업무는 남으므로 퇴직자의 것은 여기서 정리한다(받은 업무에서 빼고, 보낸 업무는 취소). 실패해도 퇴직 처리는 끝난 것으로 둔다
  try {
    await chatTicketRepo.dropRetired(userId, user?.name || '퇴사자');
  } catch (e) {
    console.warn('퇴직자 업무 정리 실패:', (e as Error)?.message || e);
  }
  return { ...result, leftChatRooms };
}

export function useRetireEmployee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, resignDate }: { userId: string; resignDate?: string }) =>
      retireEmployee(userId, resignDate),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['employeeProfiles'] });
      qc.invalidateQueries({ queryKey: ['blockingApprovals'] });
      qc.invalidateQueries({ queryKey: ['retireeChatRooms'] });
      qc.invalidateQueries({ queryKey: [CHAT_ROOMS_KEY] });
      qc.invalidateQueries({ queryKey: ['chatTickets'] });
    },
  });
}
