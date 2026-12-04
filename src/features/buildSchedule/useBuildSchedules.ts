import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buildScheduleRepo } from '@/data/buildSchedule/buildSchedule.repo';
import type { BuildSchedule } from '@/domain/buildSchedule/schema';

/** 사업관리 › 구축 일정관리 데이터 훅. 칸을 고치면 저장 전에 화면부터 바꾼다(엑셀처럼). */
const KEY = ['buildSchedules'];

export function useBuildSchedules() {
  return useQuery({ queryKey: KEY, queryFn: () => buildScheduleRepo.list() });
}

export function useSaveBuildSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof buildScheduleRepo.save>[0]) => buildScheduleRepo.save(input),
    onMutate: async ({ item }) => {
      await qc.cancelQueries({ queryKey: KEY });
      qc.setQueryData<BuildSchedule[]>(KEY, (list = []) =>
        list.some((r) => r.id === item.id) ? list.map((r) => (r.id === item.id ? item : r)) : [...list, item],
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useRemoveBuildSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => buildScheduleRepo.remove(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: KEY });
      qc.setQueryData<BuildSchedule[]>(KEY, (list = []) => list.filter((r) => r.id !== id));
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}
