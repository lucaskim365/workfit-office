import type { BizCat } from '@/domain/chatRoom/projectSearch';
import { useBizCategories } from '@/features/company/useCompanies';

const NONE: BizCat[] = [];

/** 과제방 사업구분이 쓰는 기준정보(사업관리 › 사업구분) — 아직 못 읽었으면 빈 목록 */
export function useBizCats(): BizCat[] {
  return useBizCategories().data ?? NONE;
}
