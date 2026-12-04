import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { buildScheduleRepo } from '@/data/buildSchedule/buildSchedule.repo';

/** 사업관리 › 구축 일정관리 데이터 훅. */
const KEY = ['buildSchedules'];

export function useBuildSchedules() {
  return useQuery({ queryKey: KEY, queryFn: () => buildScheduleRepo.list() });
}

export function useSaveBuildSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof buildScheduleRepo.save>[0]) => buildScheduleRepo.save(input),
    onSettled: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useRemoveBuildSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => buildScheduleRepo.remove(id),
    onSettled: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}
