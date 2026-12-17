import { PL_ROLE_LABEL, type PlRole } from '@/domain/chatRoom/roomKinds';

const TONE: Record<PlRole, string> = {
  lead: 'bg-emerald-600 text-white',
  mid: 'bg-sky-100 text-sky-700',
  dev: 'bg-emerald-100 text-emerald-700',
};

/** 과제방 PL 표시 — 이름 옆 작은 [총괄PL]·[PL]·[개발PL]. PL 이 아니면 아무것도 그리지 않는다 */
export function PlTag({ role }: { role: PlRole | undefined }) {
  if (!role) return null;
  return <span className={`shrink-0 rounded px-1 text-[0.625rem] font-bold ${TONE[role]}`}>{PL_ROLE_LABEL[role]}</span>;
}
