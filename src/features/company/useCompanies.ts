import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { companyRepo } from '@/data/company/company.repo';
import { bizCategoryRepo, companyClassRepo } from '@/data/company/masters.repo';
import { BANK_GROUP_CODE } from '@/domain/company/banks';
import { childByName, masterPath, newBizCategoryId, type BizCategory } from '@/domain/company/masters';
import { useMemo } from 'react';
import { useCodeOptions, useCommonCodeGroups } from '@/features/commonCode/useCommonCodes';

/** 기업 정보(사업관리) 데이터 훅. */
const COMPANIES = 'companies';
const ACCOUNTS = 'companyBankAccounts';

export function useCompanies() {
  return useQuery({ queryKey: [COMPANIES], queryFn: () => companyRepo.list() });
}

export function useCompanyAccounts() {
  return useQuery({ queryKey: [ACCOUNTS], queryFn: () => companyRepo.listAccounts() });
}

export function useSaveCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof companyRepo.saveCompanyWithAccounts>[0]) => companyRepo.saveCompanyWithAccounts(input),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: [COMPANIES] });
      void qc.invalidateQueries({ queryKey: [ACCOUNTS] });
    },
  });
}

/** 은행 고르기 원천 — 공통코드 BANK 그룹(사용 중만, 순서대로). */
export function useBankOptions() {
  return useCodeOptions(BANK_GROUP_CODE);
}

/** 은행 코드 → 이름(사용 안 함 은행 포함 — 예전에 고른 계좌의 은행 이름을 보여 주려고). */
export function useBankNames(): Map<string, string> {
  const { data: groups = [] } = useCommonCodeGroups();
  return useMemo(() => new Map((groups.find((g) => g.code === BANK_GROUP_CODE)?.codes ?? []).map((c) => [c.code, c.name])), [groups]);
}

/** 기업분류(관리자 콘솔)·사업구분(사업관리) — 목록과 저장. */
export function useCompanyClasses() {
  return useQuery({ queryKey: ['companyClasses'], queryFn: () => companyClassRepo.list() });
}
export function useSaveCompanyClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof companyClassRepo.save>[0]) => companyClassRepo.save(input),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['companyClasses'] }),
  });
}
export function useBizCategories() {
  return useQuery({ queryKey: ['bizCategories'], queryFn: () => bizCategoryRepo.list() });
}
export function useSaveBizCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof bizCategoryRepo.save>[0]) => bizCategoryRepo.save(input),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['bizCategories'] }),
  });
}

/**
 * 고르는 화면에서 하위 사업구분 이름을 직접 적었을 때 — 그 번호를 돌려준다(있으면 그것, 없으면 새로 등록).
 * 화면에 떠 있는 목록이 오래됐을 수 있어(다른 사람이 방금 같은 이름을 등록) 등록 직전에 목록을 새로 읽고 판정한다.
 * 새로 만든 것은 캐시에 바로 넣어, 다시 읽기 전에도 화면이 그 이름을 안다.
 * taken: 같은 이름이 다른 곳(맨 위나 다른 상위 아래)에 있음 — 만들지 않고 그 자리를 알려 준다.
 */
export function useAddBizSubCategory() {
  const qc = useQueryClient();
  return async (parentId: string, name: string, actorId: string): Promise<{ id: string } | { taken: string }> => {
    const key = ['bizCategories'];
    const fresh = await qc.fetchQuery({ queryKey: key, queryFn: () => bizCategoryRepo.list(), staleTime: 0 });
    const hit = childByName(fresh, parentId, name);
    if (hit.kind === 'use') return { id: hit.row.id };
    if (hit.kind === 'taken') return { taken: masterPath(fresh, hit.row.id) };
    const made = await bizCategoryRepo.save({
      item: { id: newBizCategoryId(), name: hit.name, parentId, shortName: '', order: hit.order, use: true, note: '', createdBy: '', createdAt: '', updatedBy: '', updatedAt: '' },
      isNew: true,
      actorId,
    });
    qc.setQueryData<BizCategory[]>(key, (old) => [...(old ?? []).filter((c) => c.id !== made.id), made]);
    return { id: made.id };
  };
}
